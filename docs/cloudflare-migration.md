# Cutover: Supabase to D1

Takes the API offline for a few minutes. Nothing is deleted from Supabase, so
going back is possible until new orders have been taken on D1.

## Before

1. The account is on **Workers Paid**.
2. `EMAIL_API_KEY` and `EMAIL_FROM` are set, or password resets still cannot be sent.
3. The Razorpay webhook points at `https://api.printok.store/api/payments/webhook`.
4. The print queue is empty. Documents waiting to print stay in the old storage;
   their jobs would arrive on D1 without a file and ask the shop to act.

## Copy

1. Create the database and note its id: `npx wrangler d1 create printok --location apac`.
   Add it to `wrangler.jsonc` as `database_id`.
2. In `services/migrate-to-d1/wrangler.jsonc`, fill in that id and the id of the
   `printok-db` Hyperdrive config.
3. Apply the schema: `npx wrangler d1 migrations apply DB --remote`.
4. **Stop writes.** Deploy the new API in maintenance mode:
   `npm run build`, then `npx wrangler deploy -c services/realtime/wrangler.jsonc`,
   then `npx wrangler deploy --var MAINTENANCE_MODE:true`.
   Every request now gets a 503; agents keep retrying by themselves.
5. Deploy the copier and give it a token:

   ```bash
   cd services/migrate-to-d1
   npx wrangler deploy
   openssl rand -hex 32 | tee /dev/stderr | npx wrangler secret put MIGRATION_TOKEN
   curl -X POST -H "Authorization: Bearer <token>" https://printok-migrate.<subdomain>.workers.dev/copy
   ```

   It must answer `"ok": true`. That means every value of every row was read back
   from D1 and matched. Anything else: stop, and see "Going back".

## Switch

6. `npx wrangler deploy --var MAINTENANCE_MODE:false`
7. `curl https://api.printok.store/health` says `"storage":"d1"`, `"status":"ok"`.
8. Sign in to a shop, upload a document, pay the smallest amount, print it.
9. **Remove the copier**, which can read the whole database:
   `npx wrangler delete printok-migrate`.

## Going back

Before any order is taken on D1: `npx wrangler rollback` to the last version from
before the cutover. It still has its Supabase connection. (This works because the
Durable Objects are in their own Worker; Cloudflare refuses to roll back past the
deploy that creates them.) Then, to retry the
copy, empty D1 by deleting and recreating it.

After orders are taken on D1, rolling back loses them. Fix forward instead.

## Later

Once you are satisfied: delete `services/migrate-to-d1`, the Hyperdrive config,
the `DATABASE_URL`, `DIRECT_URL` and `S3_*` secrets, and only then the Supabase
project. Take a final `pg_dump` first and keep it somewhere private.
