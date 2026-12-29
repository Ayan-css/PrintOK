// A stand-in for PrintOk on this machine, for trying the Windows app without a
// shop: it accepts any key, has one cash order waiting, and lists what it was
// asked. Used by .github/workflows/agent-screens.yml.
//
//   node agent/tools/stand-in-server.mjs
//   PRINTOK_PrintOkApiUrl=http://localhost:4010 PRINTOK_AgentApiKey=try PRINTOK_PrinterId=prn_try PrintOkAgent.exe
import { createServer } from 'node:http';

let cash = [{ id: 'job_cash', tokenNumber: 'P-101', fileName: 'Bonafide certificate.pdf', pageCount: 2, copies: 3, totalPriceInCents: 1200, customerName: 'Asha' }];
const seen = new Map();

createServer((req, res) => {
  const path = req.url.split('?')[0];
  const key = `${req.method} ${path}`;
  if (!seen.has(key)) console.log(key, req.headers['x-agent-version'] ?? '');
  seen.set(key, (seen.get(key) ?? 0) + 1);

  const send = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (path === '/health') return send({ status: 'ok' });
  if (path === '/api/agent/heartbeat') return send({ ok: true });
  if (path === '/api/agent/jobs/pending') return send({ jobs: [] });
  if (path === '/api/agent/cash-jobs') return send({ jobs: cash });
  if (path.startsWith('/api/agent/cash-jobs/')) { cash = []; return send({ ok: true }); }
  if (path === '/api/agent/update-manifest') return send({ upToDate: true });
  if (path.startsWith('/api/printers/')) return send({ id: 'prn_try', shop: { name: 'Corner Print Shop' } });
  send({ error: 'Not found' }, 404);
}).listen(4010, '127.0.0.1');
