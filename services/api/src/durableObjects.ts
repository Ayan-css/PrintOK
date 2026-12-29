import { DurableObject, DurableObjectState } from 'cloudflare:workers';
import type { AgentWsMessage, JobQueuedEvent } from '@printok/shared-types';

/**
 * Holds the push connections for one printer (one object per printer id).
 *
 * A Worker has nowhere to keep a socket between requests, so push went missing
 * when the API moved here and every agent fell back to polling every three
 * seconds. This object hibernates while idle: the sockets stay open at no cost.
 *
 * Callers are authenticated by the Worker before they are routed here.
 */
export class PrinterHub extends DurableObject {
  constructor(ctx: DurableObjectState, env: any) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(JSON.stringify({ type: 'PING' }), JSON.stringify({ type: 'PONG' }))
    );
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({
      type: 'AUTH_SUCCESS',
      payload: { printerId: url.searchParams.get('printerId'), printerName: url.searchParams.get('printerName') },
    } satisfies AgentWsMessage));
    return new Response(null, { status: 101, webSocket: client } as any);
  }

  /** Tells every connected agent for this printer. Returns how many were told. */
  async notifyJobQueued(event: JobQueuedEvent): Promise<number> {
    const message = JSON.stringify({ type: 'JOB_QUEUED', payload: event } satisfies AgentWsMessage);
    let told = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message);
        told++;
      } catch {
        // Closing. The agent reconnects, and polls in the meantime.
      }
    }
    return told;
  }

  webSocketMessage(ws: any, message: string | ArrayBuffer): void {
    try {
      if (JSON.parse(String(message)).type === 'PING') ws.send(JSON.stringify({ type: 'PONG' }));
    } catch {
      // Malformed: ignored, as the Node server does.
    }
  }

  webSocketClose(ws: any): void {
    try { ws.close(); } catch { /* already closed */ }
  }
}

/**
 * One rate-limit window for one caller on one limiter.
 *
 * express-rate-limit's default store lives in the isolate's memory. Cloudflare
 * runs many isolates and discards them freely, so "five password attempts a
 * minute" was five per isolate, restarting whenever one was recycled.
 */
export class RateLimitWindow extends DurableObject {
  async hit(windowMs: number): Promise<{ totalHits: number; resetAt: number }> {
    const now = Date.now();
    const current = await this.ctx.storage.get<{ totalHits: number; resetAt: number }>('window');
    const next = current && current.resetAt > now
      ? { totalHits: current.totalHits + 1, resetAt: current.resetAt }
      : { totalHits: 1, resetAt: now + windowMs };
    await this.ctx.storage.put('window', next);
    if (next.totalHits === 1) await this.ctx.storage.setAlarm(next.resetAt + 1000);
    return next;
  }

  async undo(): Promise<void> {
    const current = await this.ctx.storage.get<{ totalHits: number; resetAt: number }>('window');
    if (current && current.totalHits > 0) {
      await this.ctx.storage.put('window', { ...current, totalHits: current.totalHits - 1 });
    }
  }

  async reset(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  async alarm(): Promise<void> {
    // The window is over; leave nothing behind for an address that is not coming back.
    await this.ctx.storage.deleteAll();
  }
}

/** This Worker only hosts the classes above; it answers nothing itself. */
export default {
  fetch: (): Response => new Response('Not found', { status: 404 }),
};
