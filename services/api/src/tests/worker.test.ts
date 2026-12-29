import test from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import WebSocket from 'ws';

/**
 * The deployed artefact, end to end: worker.ts running in workerd with local
 * D1, R2 and Durable Objects. Everything here was broken, or could not exist,
 * while only the Node server was tested.
 */
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const WRANGLER = path.join(REPO_ROOT, 'node_modules/wrangler/bin/wrangler.js');
const WEBHOOK_SECRET = 'worker_test_webhook_secret';

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n' +
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>endobj\n4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>endobj\n' +
  'trailer<</Root 1 0 R>>\n%%EOF'
);

// Seven pages, written the way modern software does: every object compressed, so
// the page count exists only for something that can really parse a PDF.
const COMPRESSED_PDF = 'JVBERi0xLjUKJb/3ov4KMSAwIG9iago8PCAvVHlwZSAvT2JqU3RtIC9MZW5ndGggMTkyIC9GaWx0ZXIgL0ZsYXRlRGVjb2RlIC9OIDkgL0ZpcnN0IDUyID4+CnN0cmVhbQp4nLXOzWoCMRRA4b1Pcd5g8p8JDLOoSymIdCcuggYRZKaYCPbtixFLwa3ZnGzu/W4UAo02GKS0WJTwOFQIeHSQ9JheE7DeIgXO+cUw0K3jMWU0gg3d1893olvGEs/zkXGsE8v5OhU83ep0yGwxddbWulpf29eGWinqs3uSjyt/4FTSVDJSPs5+psMpfsw3ttz3nFT4oO7b63hJU3l+b5PyfL3sU2YYGMf/+KutGtq6oW0a2rah7Rra/q32L5Tv1a8KZW5kc3RyZWFtCmVuZG9iagoxMSAwIG9iago8PCAvTGVuZ3RoIDAgL0ZpbHRlciAvRmxhdGVEZWNvZGUgPj4Kc3RyZWFtCgplbmRzdHJlYW0KZW5kb2JqCjEyIDAgb2JqCjw8IC9MZW5ndGggMCAvRmlsdGVyIC9GbGF0ZURlY29kZSA+PgpzdHJlYW0KCmVuZHN0cmVhbQplbmRvYmoKMTMgMCBvYmoKPDwgL0xlbmd0aCAwIC9GaWx0ZXIgL0ZsYXRlRGVjb2RlID4+CnN0cmVhbQoKZW5kc3RyZWFtCmVuZG9iagoxNCAwIG9iago8PCAvTGVuZ3RoIDAgL0ZpbHRlciAvRmxhdGVEZWNvZGUgPj4Kc3RyZWFtCgplbmRzdHJlYW0KZW5kb2JqCjE1IDAgb2JqCjw8IC9MZW5ndGggMCAvRmlsdGVyIC9GbGF0ZURlY29kZSA+PgpzdHJlYW0KCmVuZHN0cmVhbQplbmRvYmoKMTYgMCBvYmoKPDwgL0xlbmd0aCAwIC9GaWx0ZXIgL0ZsYXRlRGVjb2RlID4+CnN0cmVhbQoKZW5kc3RyZWFtCmVuZG9iagoxNyAwIG9iago8PCAvTGVuZ3RoIDAgL0ZpbHRlciAvRmxhdGVEZWNvZGUgPj4Kc3RyZWFtCgplbmRzdHJlYW0KZW5kb2JqCjE4IDAgb2JqCjw8IC9UeXBlIC9YUmVmIC9MZW5ndGggNDMgL0ZpbHRlciAvRmxhdGVEZWNvZGUgL0RlY29kZVBhcm1zIDw8IC9Db2x1bW5zIDQgL1ByZWRpY3RvciAxMiA+PiAvVyBbIDEgMiAxIF0gL1Jvb3QgMiAwIFIgL1NpemUgMTkgL0lEIFs8ZTMxMzQzZjM4ODNlNWY0NjczM2ViNDZkNTY0NzQ0NDE+PGUzMTM0M2YzODgzZTVmNDY3MzNlYjQ2ZDU2NDc0NDQxPl0gPj4Kc3RyZWFtCnicY2JgYGBgYmTgBxGfGJgYGBgYiSH+Mxr/YGJgcGeAEoxwFooYAM9CBVAKZW5kc3RyZWFtCmVuZG9iagpzdGFydHhyZWYKODA1CiUlRU9GCg==';

async function call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + url, {
    method, headers: { 'Content-Type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  const text = await res.text();
  let data: any = text;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: data, headers: res.headers };
}

function openSocket(headers: Record<string, string>) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/agent`, { headers });
  const messages: any[] = [];
  const waiting: Array<() => void> = [];
  ws.on('message', (d) => { messages.push(JSON.parse(d.toString())); waiting.splice(0).forEach((f) => f()); });
  const next = async (type: string) => {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const found = messages.find((m) => m.type === type);
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`No ${type} within 10s; got ${JSON.stringify(messages)}`);
      await new Promise<void>((r) => { waiting.push(r); setTimeout(r, 250); });
    }
  };
  return { ws, next };
}

test('the Worker, end to end', async (t) => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'printok-worker-'));
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
  execFileSync(process.execPath, [WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state],
    { cwd: REPO_ROOT, env, stdio: 'pipe' });

  const vars = {
    JWT_SECRET: 'worker-test-jwt-secret-0123456789', API_BASE_URL: BASE,
    RAZORPAY_KEY_ID: 'rzp_live_x', RAZORPAY_KEY_SECRET: 'x', RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    EMAIL_PROVIDER: 'brevo', EMAIL_API_KEY: 'x', EMAIL_FROM: 'PrintOk <a@example.test>',
    API_RATE_LIMIT_PER_MINUTE: '100000',
  };
  const server = spawn(process.execPath, [
    WRANGLER, 'dev', '-c', 'wrangler.jsonc', '-c', 'services/realtime/wrangler.jsonc', '--port', String(PORT), '--inspector-port', '0', '--persist-to', state, '--test-scheduled',
    ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`]),
  ], { cwd: REPO_ROOT, env, stdio: 'pipe', detached: true });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  t.after(() => {
    try { process.kill(-server.pid!, 'SIGTERM'); } catch { /* already gone */ }
    fs.rmSync(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  for (let i = 0; ; i++) {
    if (await fetch(`${BASE}/health`).then((r) => r.ok, () => false)) break;
    if (i > 120) throw new Error(`The Worker did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }

  await t.test('sees its database and its configuration', async () => {
    const { body } = await call('GET', '/health');
    assert.strictEqual(body.status, 'ok');
    assert.strictEqual(body.storage, 'd1');
    // Always false before: the services were built before any secret was loaded.
    assert.deepStrictEqual(body.email, { canSend: true, provider: 'brevo' });
  });

  await t.test('verifies payment webhooks with the configured secret', async () => {
    const payload = JSON.stringify({ event: 'payment.captured', payload: {} });
    const sign = (secret: string) => crypto.createHmac('sha256', secret).update(payload).digest('hex');
    const send = (signature: string) =>
      call('POST', '/api/payments/webhook', payload, { 'x-razorpay-signature': signature });

    assert.match((await send(sign('printok_webhook_secret_dev'))).body.error, /signature/i);
    assert.doesNotMatch(JSON.stringify((await send(sign(WEBHOOK_SECRET))).body), /signature/i);
  });

  const shop = (await call('POST', '/api/merchant/signup', {
    shopName: 'Worker Shop', ownerEmail: 'owner@example.test', email: 'owner@example.test', password: 'Correct-horse-9',
    phone: '9820000003', contactPhone: '9820000003', printerName: 'Counter', acceptedTerms: true, acceptTerms: true, termsAccepted: true,
  }));
  assert.strictEqual(shop.status, 201, JSON.stringify(shop.body));
  const token = shop.body.token as string;
  const reg = await call('POST', '/api/shops/register', {
    shopName: 'Agent Shop', ownerEmail: 'agent@example.test', printerName: 'Counter',
  });
  assert.strictEqual(reg.status, 201, JSON.stringify(reg.body));
  const printer = reg.body.printer;
  assert.ok(token && printer?.apiKey, JSON.stringify(reg.body));
  const agent = { 'x-agent-api-key': printer.apiKey as string };

  const submit = (n = 0) => call('POST', '/api/print-jobs?autoApprove=false', {
    printerId: printer.id, fileName: `doc-${n}.pdf`, fileBase64: PDF.toString('base64'),
    copies: 1, isColor: false, paperSize: 'A4',
  });

  await t.test('refuses an unauthenticated push connection before upgrading it', async () => {
    const { ws } = openSocket({ 'x-agent-api-key': 'wrong' });
    const status = await new Promise((r) => {
      ws.on('unexpected-response', (_q, res) => { r(res.statusCode); ws.terminate(); });
      ws.on('open', () => r('opened'));
      ws.on('error', () => undefined);
    });
    assert.strictEqual(status, 401);
  });

  await t.test('pushes a paid job, serves its document, and deletes it once printed', async () => {
    // The shop releases jobs without payment, so no gateway is involved.
    const { D1 } = { D1: (sql: string) => execFileSync(process.execPath,
      [WRANGLER, 'd1', 'execute', 'DB', '--local', '--persist-to', state, '--command', sql], { cwd: REPO_ROOT, env, stdio: 'pipe' }) };
    D1(`INSERT INTO ShopPortalConfig (shopId, autoPrintMode) VALUES ('${printer.shopId}', 'all')
        ON CONFLICT(shopId) DO UPDATE SET autoPrintMode = 'all'`);

    const { ws, next } = openSocket(agent);
    assert.strictEqual((await next('AUTH_SUCCESS')).payload.printerId, printer.id);
    ws.send(JSON.stringify({ type: 'PING' }));
    await next('PONG');

    const created = await submit();
    assert.strictEqual(created.status, 201, JSON.stringify(created.body));
    assert.strictEqual(created.body.job.pageCount, 2);
    const push = await next('JOB_QUEUED');
    assert.strictEqual(push.payload.jobId, created.body.job.id);
    assert.strictEqual(push.payload.fileUrl, '', 'a push must not carry the document');

    const polled = await call('GET', '/api/agent/jobs/pending', undefined, agent);
    const job = polled.body.jobs[0];
    assert.strictEqual(job.id, created.body.job.id);
    const file = Buffer.from(await (await fetch(job.fileUrl)).arrayBuffer());
    assert.strictEqual(crypto.createHash('sha256').update(file).digest('hex'), job.fileChecksum);
    assert.strictEqual((await fetch(`${job.fileUrl}x`)).status, 403);

    for (const status of ['Printing', 'Completed']) {
      const r = await call('POST', `/api/agent/jobs/${job.id}/status`, { status, printState: status }, agent);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    }
    assert.strictEqual((await fetch(job.fileUrl)).status, 404, 'the document must be gone from R2');
    ws.close();
  });

  await t.test('counts the pages of a compressed PDF, which is what it charges for', async () => {
    const r = await call('POST', '/api/print-jobs?autoApprove=false', {
      printerId: printer.id, fileName: 'modern.pdf', fileBase64: COMPRESSED_PDF, copies: 1, isColor: false,
    });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.strictEqual(r.body.job.pageCount, 7);
  });

  await t.test('serves many requests at once without mixing them up', async () => {
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => (
      i % 3 === 0 ? submit(i)
        : i % 3 === 1 ? call('GET', `/api/printers/${printer.id}`)
          : call('GET', '/api/merchant/me', undefined, { Authorization: `Bearer ${token}` })
    )));
    assert.deepStrictEqual(results.filter((r) => r.status >= 400).map((r) => [r.status, r.body]), []);
    const tokens = results.filter((_, i) => i % 3 === 0).map((r) => r.body.job.tokenNumber);
    assert.strictEqual(new Set(tokens).size, tokens.length);
  });

  await t.test('accepts the largest upload the site allows', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(24 * 1024 * 1024, 0x20)]);
    const r = await call('POST', '/api/print-jobs?autoApprove=false', {
      printerId: printer.id, fileName: 'big.pdf', fileBase64: big.toString('base64'), copies: 1, isColor: false,
    });
    // Created, or refused by the shop's plan. Never a crash.
    assert.ok([201, 402].includes(r.status), `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  });

  await t.test('limits password guesses per caller, not per isolate, and forgives successes', async () => {
    const login = (password: string) => call('POST', '/api/merchant/login', { email: 'owner@example.test', password });
    for (let i = 0; i < 7; i++) assert.strictEqual((await login('Correct-horse-9')).status, 200);
    const guesses = [];
    for (let i = 0; i < 7; i++) guesses.push((await login('nope')).status);
    assert.deepStrictEqual(guesses, [401, 401, 401, 401, 401, 429, 429]);
  });

  await t.test('runs its scheduled sweep', async () => {
    const r = await fetch(`${BASE}/__scheduled?cron=*+*+*+*+*`);
    assert.strictEqual(r.status, 200);
    assert.doesNotMatch(log, /Sweep failed|Purge failed/);
  });

  await t.test('logs no unhandled errors', () => {
    assert.doesNotMatch(log, /Unhandled error|different request|global scope/i);
  });
});
