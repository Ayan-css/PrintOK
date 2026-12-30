import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaD1 } from '@prisma/adapter-d1';

import { PrintState, PaymentState, FailureCategory } from '@printok/shared-types';
import { ASSIGNED_STALE_MS, PRINTING_STALE_MS } from '../jobRecovery';

/**
 * PrismaStorage integration tests, against a real local D1.
 *
 * The in-memory suite never touches this provider, which is how it once came to
 * ignore shop rate cards and silently drop tokenNumber, isDuplex and paperSize.
 *
 * The database is the one `wrangler dev` uses, created empty for this run and
 * migrated with the same files production is.
 */

type Storage = InstanceType<typeof import('../prismaStorage').PrismaStorage>;

const REPO_ROOT = path.resolve(__dirname, '../../../..');

test('PrismaStorage (D1) integration', async (t) => {
  // No configPath bindings are needed beyond DB, and nothing here is remote.
  const { getPlatformProxy } = await import('wrangler');
  const platform = await getPlatformProxy<{ DB: any }>({
    configPath: path.join(REPO_ROOT, 'wrangler.jsonc'), persist: false,
  });
  t.after(() => platform.dispose());

  const migrations = path.resolve(__dirname, '../../prisma/migrations');
  for (const file of fs.readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(migrations, file), 'utf8').replace(/^--.*$/gm, '');
    const statements = sql.split(/;\s*$/m).map((x) => x.trim()).filter(Boolean);
    await platform.env.DB.batch(statements.map((x) => platform.env.DB.prepare(x)));
  }

  const prisma = new PrismaClient({ adapter: new PrismaD1(platform.env.DB) });
  const storage: Storage = new (await import('../prismaStorage')).PrismaStorage(prisma);

  const suffix = Date.now().toString(36);

  const shop = await storage.createShop(`Rate Test Shop ${suffix}`, `rates-${suffix}@example.com`);
  const printer = await storage.createPrinter(shop.id, 'Canon 2525', 'https://printok.test');

  await t.test('a shop is created with its own persisted rate card', async () => {
    const pricing = await storage.getShopPricing(shop.id);
    assert.strictEqual(pricing.bwSinglePerPageCents, 200);
    assert.strictEqual(pricing.colorSinglePerPageCents, 1000);
  });

  await t.test('a pause is kept, and lifted', async () => {
    const until = new Date(Date.now() + 60_000);
    assert.strictEqual((await storage.setPrinterPause(printer.id, until))?.pausedUntil, until.toISOString());
    assert.strictEqual((await storage.listPrintersForShop(shop.id))[0].pausedUntil, until.toISOString());
    assert.strictEqual((await storage.setPrinterPause(printer.id, null))?.pausedUntil, undefined);
    assert.strictEqual(await storage.setPrinterPause('prn_none', until), undefined);
  });

  await t.test('rate card edits persist across reads', async () => {
    // Previously updateShopPricing returned the merged object without writing
    // it, so the merchant Rates Matrix appeared to save and then reverted.
    await storage.updateShopPricing(shop.id, {
      bwSinglePerPageCents: 500,
      bwDuplexPerPageCents: 300,
      colorSinglePerPageCents: 2500,
    });

    const reread = await storage.getShopPricing(shop.id);
    assert.strictEqual(reread.bwSinglePerPageCents, 500);
    assert.strictEqual(reread.bwDuplexPerPageCents, 300);
    assert.strictEqual(reread.colorSinglePerPageCents, 2500);
  });

  await t.test('job pricing uses the shop rate card, not hardcoded constants', async () => {
    const pdf = Buffer.from('%PDF-1.4 rate card test').toString('base64');

    const job = await storage.createPrintJob(
      printer.id, 'rates.pdf', pdf, /* pageCount */ 4, /* copies */ 2,
      /* isColor */ false, /* autoApprove */ true, /* isDuplex */ false, 'A4'
    );

    // 4 pages x 2 copies x 500 (the shop's configured B&W single rate).
    assert.strictEqual(job.totalPriceInCents, 4000);
    assert.notStrictEqual(job.totalPriceInCents, 1600, 'must not use the old hardcoded 200c rate');
  });

  await t.test('duplex rate is applied and the config is persisted', async () => {
    const pdf = Buffer.from('%PDF-1.4 duplex test').toString('base64');

    const job = await storage.createPrintJob(
      printer.id, 'duplex.pdf', pdf, 10, 1, false, true, /* isDuplex */ true, 'A4'
    );

    // 10 pages x 1 copy x 300 (configured duplex rate).
    assert.strictEqual(job.totalPriceInCents, 3000);

    // These three were dropped entirely by the previous Postgres mapping.
    const reread = await storage.getPrintJob(job.id);
    assert.strictEqual(reread!.isDuplex, true, 'isDuplex must persist');
    assert.strictEqual(reread!.paperSize, 'A4', 'paperSize must persist');
    assert.ok(reread!.tokenNumber, 'tokenNumber must persist');
    assert.ok(reread!.orderId.startsWith('ord_'), 'job must carry an order reference');
    assert.strictEqual(reread!.shopId, shop.id, 'job must be attributable to its shop');
  });

  await t.test('the price snapshot is frozen against later rate changes', async () => {
    const pdf = Buffer.from('%PDF-1.4 snapshot test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'snap.pdf', pdf, 2, 1, false, true, false, 'A4');

    const quotedTotal = job.totalPriceInCents;
    assert.ok(job.priceSnapshot, 'job must record how its price was derived');
    assert.strictEqual(job.priceSnapshot!.perPageRateCents, 500);

    // Raising rates afterwards must not restate what this customer was quoted.
    await storage.updateShopPricing(shop.id, { bwSinglePerPageCents: 9999 });

    const reread = await storage.getPrintJob(job.id);
    assert.strictEqual(reread!.totalPriceInCents, quotedTotal);
    assert.strictEqual(reread!.priceSnapshot!.perPageRateCents, 500);

    await storage.updateShopPricing(shop.id, { bwSinglePerPageCents: 500 });
  });

  await t.test('an idempotency key collapses repeated submissions', async () => {
    const pdf = Buffer.from('%PDF-1.4 idempotency test').toString('base64');
    const key = `idem_${suffix}`;

    const first = await storage.createPrintJob(
      printer.id, 'idem.pdf', pdf, 3, 1, false, true, false, 'A4', { idempotencyKey: key }
    );
    const second = await storage.createPrintJob(
      printer.id, 'idem.pdf', pdf, 3, 1, false, true, false, 'A4', { idempotencyKey: key }
    );

    assert.strictEqual(second.id, first.id, 'a replayed submission must not create a second job');
  });

  await t.test('only one device can claim a queued job', async () => {
    const pdf = Buffer.from('%PDF-1.4 claim test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'claim.pdf', pdf, 1, 1, false, true, false, 'A4');

    const first = await storage.assignJobToDevice(job.id, 'device-A');
    assert.strictEqual(first.ok, true);

    const second = await storage.assignJobToDevice(job.id, 'device-B');
    assert.strictEqual(second.ok, false, 'a second device must not claim the same job');

    const reread = await storage.getPrintJob(job.id);
    assert.strictEqual(reread!.deviceId, 'device-A');
    assert.strictEqual(reread!.printState, PrintState.Assigned);
  });

  await t.test('illegal transitions are refused and terminal states are final', async () => {
    const pdf = Buffer.from('%PDF-1.4 transition test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'fsm.pdf', pdf, 1, 1, false, true, false, 'A4');

    await storage.assignJobToDevice(job.id, 'device-A');

    const printing = await storage.updateJobPrintState(job.id, PrintState.Printing);
    assert.strictEqual(printing.ok, true);

    const completed = await storage.updateJobPrintState(job.id, PrintState.Completed);
    assert.strictEqual(completed.ok, true);

    const replay = await storage.updateJobPrintState(job.id, PrintState.Printing);
    assert.strictEqual(replay.ok, false);
    if (!replay.ok) {
      assert.strictEqual(replay.code, 'ILLEGAL_TRANSITION');
    }
  });

  await t.test('lifecycle events are recorded for every transition', async () => {
    const pdf = Buffer.from('%PDF-1.4 events test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'events.pdf', pdf, 1, 1, false, true, false, 'A4');

    await storage.assignJobToDevice(job.id, 'device-A');
    await storage.updateJobPrintState(job.id, PrintState.Printing, undefined, { actor: 'agent:device-A' });
    await storage.updateJobPrintState(job.id, PrintState.Completed, undefined, { actor: 'agent:device-A' });

    const events = await storage.getJobEvents(job.id);
    const types = events.map((e) => e.type);

    assert.ok(types.includes('JOB_CREATED'), 'creation must be recorded');
    assert.ok(types.includes('ASSIGNED'), 'assignment must be recorded');
    assert.ok(types.includes('PRINT_STATE_CHANGED'), 'transitions must be recorded');

    // Events are append-only and ordered.
    const timestamps = events.map((e) => new Date(e.createdAt).getTime());
    assert.deepStrictEqual([...timestamps].sort((a, b) => a - b), timestamps);
  });

  await t.test('completing a job purges the stored document', async () => {
    const pdf = Buffer.from('%PDF-1.4 purge test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'purge.pdf', pdf, 1, 1, false, true, false, 'A4');

    await storage.assignJobToDevice(job.id, 'device-A');
    await storage.updateJobPrintState(job.id, PrintState.Printing);
    await storage.updateJobPrintState(job.id, PrintState.Completed);

    const reread = await storage.getPrintJob(job.id);
    assert.ok(reread!.documentDeletedAt, 'document retention must be closed out on completion');

    // A row that records the document as purged while still carrying a usable
    // link to it is not purged. On the local-disk fallback that link was the
    // entire document, inlined as a base64 data URI.
    assert.strictEqual(reread!.fileUrl, '', 'the usable document reference must be cleared');

    // And nothing can mint a new link for it either.
    const link = await storage.createJobDownloadUrl(job.id);
    assert.strictEqual(link, null, 'a purged document cannot be handed out again');
  });

  await t.test('payment confirmation queues the job without asserting it printed', async () => {
    const pdf = Buffer.from('%PDF-1.4 payment test').toString('base64');
    const job = await storage.createPrintJob(
      printer.id, 'pay.pdf', pdf, 1, 1, false, /* autoApprove */ false, false, 'A4'
    );

    assert.strictEqual(job.paymentState, PaymentState.Pending);
    assert.strictEqual(job.printState, PrintState.AwaitingPayment);

    const result = await storage.confirmPaymentAndQueueJob(job.id, { actor: 'webhook' });
    assert.strictEqual(result.ok, true);
    if (result.ok) {
      assert.strictEqual(result.job.paymentState, PaymentState.Paid);
      assert.strictEqual(result.job.printState, PrintState.Queued, 'paid means queued, never printed');
      assert.ok(result.job.queuedAt);
    }
  });

  await t.test('device pairing is single-use and revocation is scoped', async () => {
    const code = 'TEST-' + suffix.slice(-4).toUpperCase();
    await storage.createPairingCode(printer.id, code, new Date(Date.now() + 60_000));

    const claimed = await storage.consumePairingCode(code, 'dev_one');
    assert.ok(claimed, 'a fresh code must be claimable');
    assert.strictEqual(claimed!.printerId, printer.id);

    // A second machine racing on the same code must lose.
    const reclaim = await storage.consumePairingCode(code, 'dev_two');
    assert.strictEqual(reclaim, undefined, 'a pairing code must be single use');

    const device = await storage.createAgentDevice({
      printerId: printer.id,
      deviceId: 'dev_one',
      tokenHash: 'hash_one',
      tokenExpiresAt: new Date(Date.now() + 86_400_000),
      deviceName: 'SHOP-PC',
    });
    assert.strictEqual(device.status, 'active');

    const resolved = await storage.getActiveDeviceByTokenHash('hash_one');
    assert.strictEqual(resolved?.id, 'dev_one');

    await storage.revokeAgentDevice('dev_one', 'replaced');
    const afterRevoke = await storage.getActiveDeviceByTokenHash('hash_one');
    assert.strictEqual(afterRevoke, undefined, 'a revoked token must stop resolving');

    // The printer's own key is untouched, so other installs keep working.
    const stillThere = await storage.getPrinterByApiKey(printer.apiKey);
    assert.strictEqual(stillThere?.id, printer.id);
  });

  await t.test('an expired pairing code cannot be claimed', async () => {
    const code = 'EXPD-' + suffix.slice(-4).toUpperCase();
    await storage.createPairingCode(printer.id, code, new Date(Date.now() - 1000));

    const claimed = await storage.consumePairingCode(code, 'dev_late');
    assert.strictEqual(claimed, undefined, 'an expired code must be refused');
  });

  await t.test('an expired device token stops authenticating', async () => {
    await storage.createAgentDevice({
      printerId: printer.id,
      deviceId: 'dev_expired',
      tokenHash: 'hash_expired',
      tokenExpiresAt: new Date(Date.now() - 1000),
    });

    const resolved = await storage.getActiveDeviceByTokenHash('hash_expired');
    assert.strictEqual(resolved, undefined, 'an expired token must not authenticate');
  });

  await t.test('security events are auditable per printer', async () => {
    await storage.recordSecurityEvent({
      printerId: printer.id,
      deviceId: 'dev_one',
      type: 'AUTH_REJECTED',
      severity: 'warning',
      detail: { reason: 'test' },
    });

    const events = await storage.listSecurityEvents(printer.id, 10);
    assert.ok(events.length > 0);
    assert.ok(events.some((e) => e.type === 'AUTH_REJECTED'));
  });

  await t.test('an agent that dies before printing returns its job to the queue', async () => {
    const pdf = Buffer.from('%PDF-1.4 reclaim test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'reclaim.pdf', pdf, 1, 1, false, true, false, 'A4');

    await storage.assignJobToDevice(job.id, 'device-dead');

    // Nothing happened for longer than the Assigned threshold.
    const later = new Date(Date.now() + ASSIGNED_STALE_MS + 60_000);
    const result = await storage.reclaimStaleJobs(later);

    assert.ok(result.requeued.includes(job.id), 'an abandoned claim must be requeued');

    const reread = await storage.getPrintJob(job.id);
    assert.strictEqual(reread!.printState, PrintState.Queued);
    assert.strictEqual(reread!.deviceId, undefined, 'the dead device must release its claim');

    // And it is collectable again.
    const pending = await storage.getPendingJobsForPrinter(printer.id);
    assert.ok(pending.some((j) => j.id === job.id));
  });

  await t.test('an agent that dies WHILE printing is escalated, never reprinted', async () => {
    const pdf = Buffer.from('%PDF-1.4 ambiguous test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'ambiguous.pdf', pdf, 1, 1, false, true, false, 'A4');

    await storage.assignJobToDevice(job.id, 'device-dead');
    await storage.updateJobPrintState(job.id, PrintState.Printing);

    const later = new Date(Date.now() + PRINTING_STALE_MS + 60_000);
    const result = await storage.reclaimStaleJobs(later);

    // Paper may already have come out. Reprinting would double-charge and
    // double-print, so this must go to a human instead (PRD 11, 12).
    assert.ok(result.escalated.includes(job.id), 'an ambiguous stall must escalate');
    assert.ok(!result.requeued.includes(job.id), 'an ambiguous stall must NOT be requeued');

    const reread = await storage.getPrintJob(job.id);
    assert.strictEqual(reread!.printState, PrintState.RequiresShopAction);
    assert.strictEqual(reread!.failureCategory, FailureCategory.SafetyCritical);

    const needsAction = await storage.getJobsRequiringAction(shop.id);
    assert.ok(needsAction.some((j) => j.id === job.id), 'it must surface to the shop');
  });

  await t.test('a job still making progress is left alone', async () => {
    const pdf = Buffer.from('%PDF-1.4 healthy test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'healthy.pdf', pdf, 1, 1, false, true, false, 'A4');
    await storage.assignJobToDevice(job.id, 'device-alive');

    // Sweeping now, well inside the threshold, must not disturb it.
    const result = await storage.reclaimStaleJobs(new Date());
    assert.ok(!result.requeued.includes(job.id));
    assert.ok(!result.escalated.includes(job.id));

    const reread = await storage.getPrintJob(job.id);
    assert.strictEqual(reread!.printState, PrintState.Assigned);
  });

  await t.test('a job out of retries is escalated instead of looping forever', async () => {
    const pdf = Buffer.from('%PDF-1.4 retry test').toString('base64');
    const job = await storage.createPrintJob(printer.id, 'retry.pdf', pdf, 1, 1, false, true, false, 'A4');

    // Exhaust the attempt budget by repeatedly claiming and abandoning.
    for (let i = 0; i < 3; i++) {
      await storage.assignJobToDevice(job.id, `device-${i}`);
      await storage.reclaimStaleJobs(new Date(Date.now() + ASSIGNED_STALE_MS + 60_000));
    }

    const reread = await storage.getPrintJob(job.id);
    assert.strictEqual(
      reread!.printState,
      PrintState.RequiresShopAction,
      'a job that keeps being abandoned must stop retrying and ask for help'
    );
  });

  await t.test('a QR code can be regenerated against a corrected web URL', async () => {
    const before = await storage.getPrinter(printer.id);
    assert.ok(before!.qrTargetUrl.includes('printok.test'));

    const updated = await storage.regeneratePrinterQr(
      printer.id,
      'https://real.example.com',
      async (url) => `data:image/png;base64,${Buffer.from(url).toString('base64')}`
    );

    assert.ok(updated!.qrTargetUrl.startsWith('https://real.example.com/?printer='));
    assert.ok(!updated!.qrTargetUrl.includes('localhost'));

    const reread = await storage.getPrinter(printer.id);
    assert.strictEqual(reread!.qrTargetUrl, updated!.qrTargetUrl, 'the new URL must persist');
  });

  await t.test('shop stats aggregate from the database', async () => {
    const stats = await storage.getShopStats(shop.id);
    assert.strictEqual(stats.shopId, shop.id);
    assert.ok(stats.todayJobsCount > 0, 'jobs created above must be counted');
    assert.ok(stats.todayRevenueCents > 0);
  });

  await t.test('concurrent submissions never share a counter token', async () => {
    // The token came from SELECT COUNT(*) over the day's jobs, read and then
    // used, with no transaction and no constraint. Two customers submitting at
    // the same printer in the same moment both read the same count and both got
    // #007 — and the token is what a shop calls out when handing documents
    // over, so the wrong customer collects someone else's printout.
    //
    // Only a real database can show this: Node runs each handler body to
    // completion, so MemoryStorage cannot race with itself.
    const pdf = Buffer.from('%PDF-1.4 token race').toString('base64');

    const submit = () => storage.createPrintJob(
      printer.id, 'race.pdf', pdf, 1, 1, false, false, false, 'A4'
    );

    const jobs = await Promise.all([
      submit(), submit(), submit(), submit(), submit(),
      submit(), submit(), submit(), submit(), submit(),
    ]);

    const tokens = jobs.map((j) => j.tokenNumber);
    assert.strictEqual(
      new Set(tokens).size,
      tokens.length,
      `ten concurrent submissions must get ten distinct tokens, got ${tokens.join(', ')}`
    );

    // And they are a clean run rather than ten random numbers, so the counter
    // is still a counter.
    const numbers = tokens.map((t) => Number(String(t).replace('#', ''))).sort((a, b) => a - b);
    for (let i = 1; i < numbers.length; i++) {
      assert.strictEqual(numbers[i], numbers[i - 1] + 1, 'tokens must be consecutive');
    }

    // Every job records which day its token belongs to, which is what makes
    // the uniqueness constraint possible at all — tokens restart each morning.
    for (const job of jobs) {
      assert.match(String(job.tokenDay), /^\d{4}-\d{2}-\d{2}$/);
    }
  });

  await t.test('shop contact details and Route fields read back', async () => {
    // mapShop never read these columns, so every shop looked as if
    // it had no phone or address — breaking the profile screen, Route
    // onboarding and the customer page's shop location.
    const contactShop = await storage.createShop(
      `Contact Shop ${suffix}`, `contact-${suffix}@example.com`, undefined, undefined, undefined,
      { contactPhone: '9820000003', addressCity: 'Chembur', addressState: 'Maharashtra', gstin: '27AAAAA0000A1Z5' }
    );
    const read = await storage.getShop(contactShop.id);
    assert.strictEqual(read?.contactPhone, '9820000003');
    assert.strictEqual(read?.addressCity, 'Chembur');
    assert.strictEqual(read?.addressState, 'Maharashtra');
    assert.strictEqual(read?.gstin, '27AAAAA0000A1Z5');

    await storage.updateShopRazorpayAccount(contactShop.id, {
      accountId: `acc_${suffix}`, stakeholderId: `sth_${suffix}`, productId: `acc_prd_${suffix}`,
      status: 'needs_clarification', requirements: [{ field_reference: 'kyc.pan' }],
    });
    const linked = await storage.getShopByRazorpayAccountId(`acc_${suffix}`);
    assert.strictEqual(linked?.id, contactShop.id);
    assert.strictEqual(linked?.razorpayAccountStatus, 'needs_clarification', 'stored verbatim');
    assert.strictEqual(linked?.razorpayProductId, `acc_prd_${suffix}`);
    assert.deepStrictEqual(linked?.razorpayAccountRequirements, [{ field_reference: 'kyc.pan' }]);
  });

  await t.test('a Route transfer is claimed once, recorded, and reversed once', async () => {
    // mapPrintJob never read transferId, so the refund guard that checks for
    // one could not see it.
    const job = await storage.createPrintJob(
      printer.id, 'route.pdf', Buffer.from('%PDF-1.4 route').toString('base64'), 1, 1, false, false, false, 'A4'
    );
    await storage.attachGatewayOrder(job.id, `order_${suffix}`, job.totalPriceInCents, `acc_${suffix}`);
    assert.strictEqual((await storage.getPrintJob(job.id))?.payeeAccountId, `acc_${suffix}`);

    const claims = await Promise.all([storage.claimRouteTransfer(job.id), storage.claimRouteTransfer(job.id)]);
    assert.deepStrictEqual(claims.filter(Boolean).length, 1, 'exactly one caller may create the transfer');

    await storage.updateJobRouteSettlement(job.id, {
      transferId: `trf_${suffix}`, transferStatus: 'created', transferOnHold: true,
      transferAmountCents: 150, serviceFeeCents: 4, settledAt: new Date().toISOString(),
    });
    const recorded = await storage.getJobByTransferId(`trf_${suffix}`);
    assert.strictEqual(recorded?.id, job.id);
    assert.strictEqual(recorded?.transferOnHold, true);
    assert.strictEqual(recorded?.transferAmountCents, 150);
    assert.ok(recorded?.settledAt);

    const reversals = await Promise.all([storage.claimTransferReversal(job.id), storage.claimTransferReversal(job.id)]);
    assert.strictEqual(reversals.filter(Boolean).length, 1, 'a transfer is reversed at most once');
  });

  await t.test('a rate grid is saved whole, and a partial edit keeps the rest', async () => {
    const gridShop = await storage.createShop(`Grid ${suffix}`, `grid-${suffix}@example.com`);
    const before = await storage.getShopRateCard(gridShop.id);
    const edited = { ...before.rates[0], perPageCents: 777, enabled: false };

    const after = await storage.updateShopRateCard(gridShop.id, { rates: [edited], bulkEnabled: true });
    assert.strictEqual(after.rates.length, before.rates.length);
    assert.strictEqual(after.bulkEnabled, true);
    const same = (r: any) =>
      r.paperSize === edited.paperSize && r.isColor === edited.isColor && r.isDuplex === edited.isDuplex;
    assert.strictEqual(after.rates.find(same)!.perPageCents, 777);
    assert.strictEqual(after.rates.find(same)!.enabled, false);
    assert.strictEqual(after.rates.find(same)!.bulkPerPageCents, before.rates.find(same)!.bulkPerPageCents);

    // Again, so the update half of the upsert runs as well as the insert.
    const again = await storage.updateShopRateCard(gridShop.id, { rates: [{ ...edited, perPageCents: 888 }] });
    assert.strictEqual(again.rates.find(same)!.perPageCents, 888);
  });

  await t.test('portal services survive the move from a Postgres array to JSON', async () => {
    await storage.updateShopPortalConfig(shop.id, { enabledServices: ['a4-bw', 'a4-colour'] });
    assert.deepStrictEqual((await storage.getShopPortalConfig(shop.id)).enabledServices, ['a4-bw', 'a4-colour']);
  });

  await t.test('a payment settles one job only', async () => {
    const pdf = Buffer.from('%PDF-1.4 pay once').toString('base64');
    const [one, two] = await Promise.all([1, 2].map(() =>
      storage.createPrintJob(printer.id, 'once.pdf', pdf, 1, 1, false, false, false, 'A4')));
    const claims = await Promise.all([
      storage.claimGatewayPayment(one.id, `pay_${suffix}`), storage.claimGatewayPayment(two.id, `pay_${suffix}`),
    ]);
    assert.strictEqual(claims.filter((c) => c.ok).length, 1);
    assert.match(claims.find((c) => !c.ok)!.reason!, /already been used/);

    const deliveries = await Promise.all([1, 2, 3].map(() =>
      storage.markWebhookEventProcessed(`evt_${suffix}`, 'payment.captured')));
    assert.strictEqual(deliveries.filter(Boolean).length, 1, 'a webhook delivery is acted on once');
  });

  await t.test('admin reports work past the hundred-parameter limit D1 sets', async () => {
    for (let i = 0; i < 130; i++) {
      const s = await storage.createShop(`Bulk ${i}`, `bulk-${i}-${suffix}@example.com`);
      const p = await storage.createPrinter(s.id, 'P', 'https://printok.test');
      await storage.createAgentDevice({
        printerId: p.id, deviceId: `bulk-dev-${i}`, tokenHash: `bulk-${i}`, tokenExpiresAt: new Date(Date.now() + 1e6),
      });
    }
    const summaries = await storage.listAdminShopSummaries(200);
    assert.ok(summaries.length >= 130);
    assert.ok(summaries.filter((x) => x.shop.name.startsWith('Bulk')).every((x) => x.pairedDeviceCount === 1));
    const own = summaries.find((x) => x.shop.id === shop.id)!;
    assert.ok(own.totalJobs > 0 && own.grossRevenueCents > 0);
    assert.match(own.lastJobAt!, /^\d{4}-.*Z$/);

    const fleet = await storage.listAgentFleet();
    assert.ok(fleet.filter((d) => d.deviceId.startsWith('bulk')).every((d) => d.shopName?.startsWith('Bulk')));

    assert.ok((await storage.getAdminOverview()).totalShops >= 130);
    const today = new Date().toISOString().slice(0, 10);
    assert.ok((await storage.getDailyShopEarnings(today)).summary.totalGrossCents > 0);
  });

  await t.test('deleting a shop takes its printers, jobs and events with it', async () => {
    const doomed = await storage.createShop(`Doomed ${suffix}`, `doomed-${suffix}@example.com`);
    const p = await storage.createPrinter(doomed.id, 'P', 'https://printok.test');
    const job = await storage.createPrintJob(
      p.id, 'x.pdf', Buffer.from('%PDF-1.4 x').toString('base64'), 1, 1, false, false, false, 'A4');
    assert.strictEqual((await storage.hardDeleteShop(doomed.id)).ok, true);
    assert.strictEqual(await storage.getPrinter(p.id), undefined);
    assert.strictEqual(await storage.getPrintJob(job.id), undefined);
    assert.deepStrictEqual(await storage.getJobEvents(job.id), []);
  });

  await t.test('concurrent admin bootstrap produces exactly one owner', async () => {
    // This is the test that needs a real database. The old code counted admins
    // and then inserted, with no transaction and no lock: under READ COMMITTED
    // a COUNT takes no lock and cannot see another transaction's uncommitted
    // insert, and two different emails do not conflict on the only unique
    // constraint that exists — so both requests committed an 'owner'.
    //
    // MemoryStorage cannot demonstrate it at all, because Node runs each
    // handler body to completion. Only a real database can.
    const before = await storage.countAdminUsers();
    assert.strictEqual(before, 0, 'this suite starts with no administrators');

    const claim = (email: string) => storage.createFirstAdminUser({
      email,
      passwordHash: 'not-a-real-hash',
      name: 'Racer',
    });

    const results = await Promise.all([
      claim('race-one@printok.test'),
      claim('race-two@printok.test'),
      claim('race-three@printok.test'),
    ]);

    const won = results.filter((r) => r.ok);
    assert.strictEqual(won.length, 1, 'exactly one concurrent bootstrap may succeed');
    assert.strictEqual(await storage.countAdminUsers(), 1, 'and the table holds exactly one');

    const loser = results.find((r) => !r.ok);
    assert.match((loser as { reason: string }).reason, /already exists/i);

    // A later attempt is refused too, not merely raced.
    const late = await claim('race-late@printok.test');
    assert.strictEqual(late.ok, false);
  });
});
