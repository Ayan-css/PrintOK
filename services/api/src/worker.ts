import './polyfills';
import http from 'node:http';
import { handleAsNodeRequest } from 'cloudflare:node';
import { PrismaClient } from '@prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';
import type { PrintJob } from '@printok/shared-types';

import { createApp } from './app';
import { hashDeviceToken } from './agentAuth';
import { setPdfWorkerLoader } from './documentProcessor';
import { DOCUMENT_PATH, readDocumentToken } from './documentLinks';
import { durableRateLimitStore } from './rateLimitStore';
import { PrismaStorage } from './prismaStorage';
import { currentContext, requestContext, requestStorage } from './requestContext';
import { setDocumentBucket } from './s3Storage';
import type { IStorageProvider } from './storage';
import { jobQueuedEvent, JobNotifier } from './ws';

export interface CloudflareEnv {
  /** D1: every shop, job and payment. */
  DB: any;
  /** R2: customers' documents, deleted once printed. */
  DOCUMENTS: any;
  /** One object per printer, holding its agents' push connections. */
  PRINTER_HUB: any;
  RATE_LIMIT: any;
  /** 'true' answers 503 to everything but /health, for the database cutover. */
  MAINTENANCE_MODE?: string;
  [key: string]: unknown;
}

/** Only a routing key inside the isolate; nothing listens on a real port. */
const APP_PORT = 4000;

const REQUIRED_BINDINGS = ['DB', 'DOCUMENTS', 'PRINTER_HUB', 'RATE_LIMIT'] as const;

// Loaded with the first PDF, not at startup: it is large, and most requests have none.
setPdfWorkerLoader(() => import('pdfjs-dist/legacy/build/pdf.worker.mjs'));

let configured = false;
let serving = false;

/** Secrets and bindings, once per isolate. They cannot change during its life. */
function configure(env: CloudflareEnv): void {
  if (configured) return;

  const missing: string[] = REQUIRED_BINDINGS.filter((name) => !env[name]);
  if (typeof env.JWT_SECRET !== 'string' || env.JWT_SECRET.length < 16) missing.push('JWT_SECRET (16+ characters)');
  if (!env.API_BASE_URL) missing.push('API_BASE_URL');
  if (missing.length) throw new Error(`Worker is not configured. Missing: ${missing.join(', ')}.`);

  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') process.env[key] = value;
  }
  setDocumentBucket(env.DOCUMENTS);
  configured = true;
}

/**
 * Builds the Express app on the first request rather than at module load.
 *
 * The payment and email services read their keys in their constructors. Building
 * them at module load, before configure() had run, left both permanently
 * unconfigured however many secrets were set.
 */
function serveApp(env: CloudflareEnv): void {
  if (serving) return;

  const notifier: JobNotifier = {
    notifyJobQueued(job: PrintJob) {
      // A push is a nicety on top of polling, so it must neither delay nor fail
      // the request. waitUntil keeps it alive after the response has gone.
      currentContext().waitUntil(
        env.PRINTER_HUB.getByName(job.printerId)
          .notifyJobQueued(jobQueuedEvent(job))
          .catch((err: any) => console.warn(`[Push] Could not push job ${job.id}:`, err?.message ?? err))
      );
    },
  };

  const app = createApp(requestStorage, notifier, {
    rateLimitStore: (name) => durableRateLimitStore(env.RATE_LIMIT, name),
  });
  http.createServer(app).listen(APP_PORT);
  serving = true;
}

function createStorage(env: CloudflareEnv): IStorageProvider {
  return new PrismaStorage(new PrismaClient({ adapter: new PrismaD1(env.DB) }));
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** Authenticates an agent's push connection and hands it to its printer's hub. */
async function connectAgent(request: Request, env: CloudflareEnv): Promise<Response> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    return json(426, { error: 'This address only accepts WebSocket connections.' });
  }

  // Headers only: a credential in the URL ends up in access logs.
  const deviceToken = request.headers.get('x-agent-device-token');
  const apiKey = request.headers.get('x-agent-api-key');
  const storage = createStorage(env);

  let printer;
  if (deviceToken) {
    const device = await storage.getActiveDeviceByTokenHash(hashDeviceToken(deviceToken));
    printer = device ? await storage.getPrinter(device.printerId) : undefined;
  } else if (apiKey) {
    printer = await storage.getPrinterByApiKey(apiKey);
  }

  // Refused before the upgrade, so the agent backs off. Accepting and then
  // closing resets its backoff and makes it reconnect in a tight loop.
  if (!printer) return json(401, { error: 'Invalid agent credentials.' });

  // A fresh request: nothing the caller sent, credentials included, goes further.
  const target = new URL('https://printer-hub/');
  target.searchParams.set('printerId', printer.id);
  target.searchParams.set('printerName', printer.printerName);
  return env.PRINTER_HUB.getByName(printer.id).fetch(
    new Request(target, { headers: { Upgrade: 'websocket' } })
  );
}

async function serveDocument(token: string, env: CloudflareEnv): Promise<Response> {
  const key = readDocumentToken(token);
  if (!key) return json(403, { error: 'This document link is invalid or has expired.' });

  const object = await env.DOCUMENTS.get(key);
  if (!object) return json(404, { error: 'This document is no longer available.' });

  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
      'Content-Length': String(object.size),
      'Content-Disposition': 'attachment',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}

/**
 * Express reads the caller's address from X-Forwarded-For. A caller can send
 * that header; only Cloudflare can set CF-Connecting-IP.
 */
function withCallerAddress(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.set('X-Forwarded-For', request.headers.get('CF-Connecting-IP') ?? '127.0.0.1');
  return new Request(request, { headers });
}

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: any): Promise<Response> {
    try {
      const { pathname } = new URL(request.url);

      if (env.MAINTENANCE_MODE === 'true' && pathname !== '/health') {
        return json(503, { error: 'PrintOk is being upgraded. Please try again in a few minutes.' }, {
          'Retry-After': '120',
          'Access-Control-Allow-Origin': '*',
        });
      }

      configure(env);
      if (pathname === '/ws/agent') return await connectAgent(request, env);
      if (pathname.startsWith(DOCUMENT_PATH) && request.method === 'GET') {
        return await serveDocument(pathname.slice(DOCUMENT_PATH.length), env);
      }

      serveApp(env);
      return await requestContext.run(
        { storage: createStorage(env), waitUntil: (promise) => ctx.waitUntil(promise) },
        () => handleAsNodeRequest(APP_PORT, withCallerAddress(request))
      );
    } catch (err: any) {
      // Logged in full, answered in general: the message can name internals.
      console.error('[PrintOk Worker] Unhandled error:', err?.stack ?? err);
      return json(500, { error: 'Something went wrong. Please try again.' });
    }
  },

  async scheduled(_event: unknown, env: CloudflareEnv): Promise<void> {
    if (env.MAINTENANCE_MODE === 'true') return;
    configure(env);
    const storage = createStorage(env);

    // Separate, so a storage outage cannot take job recovery down with it.
    try {
      const { requeued, escalated } = await storage.reclaimStaleJobs();
      if (requeued.length || escalated.length) {
        console.log(`[Recovery] Requeued ${requeued.length} job(s); escalated ${escalated.length} to shop action.`);
      }
    } catch (err: any) {
      console.error('[Recovery] Sweep failed:', err?.message ?? err);
    }
    try {
      const { purged } = await storage.purgeAbandonedDocuments();
      if (purged.length) console.log(`[Retention] Purged ${purged.length} abandoned document(s).`);
    } catch (err: any) {
      console.error('[Retention] Purge failed:', err?.message ?? err);
    }
  },
};
