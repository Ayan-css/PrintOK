# Backup and restore

## What is backed up, and by whom

| What | Where | Backup |
|---|---|---|
| Shops, jobs, payments, ledger | D1 `printok` | D1 Time Travel, automatic: any minute in the last 30 days on Workers Paid |
| The same, off Cloudflare | Wherever you keep it | By hand: `npx wrangler d1 export printok --remote --output=printok.sql` |
| Customer documents | R2 `printok-documents` | None, deliberately |

**Documents are deliberately not backed up.** They are deleted on printing and
swept by age, so a backup would be a copy of customers' personal files outliving
the retention promise in the privacy policy. Losing them means asking customers
with orders in flight to upload again.

An export contains customers' names, phone numbers and payment references. Never
commit one, and delete it when it is no longer needed.

## Restoring in place

This overwrites the live database, and everything after the chosen moment is lost.

```bash
npx wrangler d1 time-travel info printok --timestamp=2026-12-29T10:00:00Z     # look first
npx wrangler d1 time-travel restore printok --timestamp=2026-12-29T10:00:00Z  # prints a bookmark: keep it
```

The bookmark it prints undoes the restore. Reconcile afterwards against the
Razorpay dashboard: payments captured after the restore point are real but no
longer recorded here.

## Testing a restore — never against production

```bash
npx wrangler d1 export printok --remote --output=/tmp/printok.sql
npx wrangler d1 create printok-restore-test
npx wrangler d1 execute printok-restore-test --remote --file=/tmp/printok.sql
npx wrangler d1 execute printok-restore-test --remote \
  --command 'SELECT COUNT(*), SUM(totalPriceInCents) FROM PrintJob'            # compare with production
npx wrangler d1 delete printok-restore-test && rm /tmp/printok.sql
```

**Not yet done.** Until someone has run this, the backups are unproven.
