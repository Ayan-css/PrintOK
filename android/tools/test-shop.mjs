// A shop to try the Android app on: signs one up on the API running on this
// computer, sends it orders, and then plays the part of its PC. Everything it
// makes lives in that API's memory and is gone when it stops.
//
//   node android/tools/test-shop.mjs <password>
//
// Steered while it runs:  /paper/OUT_OF_PAPER  /off  /on  /order/<file name>  /paid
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

// Every page says which it is, with a corner marked, so a page printed twice, upside down or not at all can be seen.
const pdf = (pages) => {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${Array.from({ length: pages }, (_, i) => `${i * 2 + 4} 0 R`).join(' ')}]/Count ${pages}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>'];
  for (let n = 1; n <= pages; n++) {
    const draw = `0.9 0 0.44 rg 20 742 80 80 re f 0 g BT /F 140 Tf 150 420 Td (Page ${n}) Tj ET BT /F 14 Tf 60 60 Td (Bottom of page ${n}) Tj ET 0 0 1 rg 60 300 475 40 re f`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F 3 0 R>>>>/Contents ${n * 2 + 3} 0 R>>`, `<</Length ${draw.length}>>stream\n${draw}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const here = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return here; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out).toString('base64');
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
  // Paid for with everything a customer can ask: both sides, colour, two copies, some of the pages.
  if (what === 'paid') await approve((await order('Project report.pdf', 5, { copies: 2, isColor: true, isDuplex: true, pageRange: '1-2, 4' })).id);
  console.log('steered', what, value ?? '');
  res.end('{"ok":true}');
}).listen(4011, () => console.log('ready', shop.id));
