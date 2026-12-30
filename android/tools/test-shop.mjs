// A shop to try the Android app on: signs one up on the API running on this
// computer, sends it orders, and then plays the part of its PC. Everything it
// makes lives in that API's memory and is gone when it stops.
//
//   node android/tools/test-shop.mjs <password>
//
// Steered while it runs:  /paper/OUT_OF_PAPER  /off  /on  /order/<file name>
import { createServer } from 'node:http';

const API = process.env.API ?? 'http://127.0.0.1:4000';
const password = process.argv[2];
if (!API.match(/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/)) throw new Error('This makes up a shop. It only runs against an API on this computer.');

const call = async (method, path, body, headers = {}) => {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data.error}`);
  return data;
};

const pdf = (pages) => {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ');
  const each = Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n`).join('');
  return Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[${kids}]/Count ${pages}>>endobj\n${each}trailer<</Root 1 0 R>>\n%%EOF`).toString('base64');
};

const signup = await call('POST', '/api/merchant/signup', {
  acceptTerms: true, shopName: 'Sharma Xerox & Prints', ownerEmail: 'owner@example.com', printerName: 'HP LaserJet Pro M404dn', password,
});
const auth = { authorization: `Bearer ${signup.token}` };
const { shop, printers: [printer] } = await call('GET', '/api/merchant/me', undefined, auth);
const { code } = await call('POST', `/api/printers/${printer.id}/pairing-code`, {}, auth);
const pc = await call('POST', '/api/agent/pair', { pairingCode: code, deviceName: 'COUNTER-PC', osVersion: 'Windows 11', agentVersion: '2.1.0' });
const agent = { 'x-agent-device-token': pc.deviceToken };

const order = async (fileName, pages, more = {}) =>
  (await call('POST', '/api/print-jobs?autoApprove=false', { printerId: printer.id, fileName, fileBase64: pdf(pages), copies: 1, isColor: false, paperSize: 'A4', ...more })).job;
const report = (id, printState, errorMessage) => call('POST', `/api/agent/jobs/${id}/status`, { printState, errorMessage }, agent);
const approve = (id) => call('POST', `/api/print-jobs/${id}/manual-override`, {}, auth);

const done = [
  await order('Unit 3 notes, Data Structures.pdf', 4, { isDuplex: true }),
  await order('Rent agreement final.pdf', 14, { copies: 2, isDuplex: true }),
  await order('Aadhaar front and back.pdf', 1, { copies: 2, isColor: true }),
  await order('College fest poster.pdf', 1, { copies: 3, isColor: true }),
];
for (const job of done) await approve(job.id);
await call('GET', '/api/agent/jobs/pending', undefined, agent);
for (const job of done) {
  await report(job.id, 'Printing');
  await (job === done.at(-1) ? report(job.id, 'Failed', 'The printer did not accept the page. Check that it is on and has paper.') : report(job.id, 'Printed'));
}
await order('Passport photos sheet.pdf', 1, { copies: 4 });
await order('Question bank.pdf', 26);

let paper = 'OK', on = true;
const beat = () => on && call('POST', '/api/agent/heartbeat', { paperStatus: paper }, agent).catch((e) => console.log(e.message));
await beat();
setInterval(beat, 5000);

// The PC: collects what it may, and takes a while to print it.
(async () => {
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    if (!on) continue;
    try {
      const { jobs } = await call('GET', '/api/agent/jobs/pending', undefined, agent);
      for (const job of jobs) {
        console.log('printing', job.tokenNumber, job.fileName);
        await report(job.id, 'Printing');
        await new Promise((r) => setTimeout(r, 12000));
        await report(job.id, 'Printed');
      }
    } catch (e) { console.log(e.message); }
  }
})();

createServer(async (req, res) => {
  const [, what, value] = decodeURIComponent(req.url).split('/');
  if (what === 'paper') { paper = value; await beat(); }
  if (what === 'off') on = false;
  if (what === 'on') { on = true; await beat(); }
  if (what === 'order') await order(value, 3);
  console.log('steered', what, value ?? '');
  res.end('{"ok":true}');
}).listen(4011, () => console.log('ready', shop.id));
