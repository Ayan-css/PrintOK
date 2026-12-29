# Cutover: Supabase to D1

Deploys run in Cloudflare's own pipeline (Workers Builds on the `printok` Worker),
which is connected to this repository. Its build command is `npm run build` and
its deploy command is `npm run deploy:ci`.

1. **Copy.** `npm run deploy:realtime`, apply the D1 migrations, then
   `npm run deploy:copier`. The copier has no public address: a cron trigger starts
   it, it runs once, and it compares every value of every row it copied. Read the result:

   ```bash
   npx wrangler d1 execute DB --remote --command 'SELECT report FROM _copy_report'
   ```

   Anything other than `"ok":true` means stop: the live API is still on Supabase.
2. **Switch.** `npx wrangler deploy`. `/health` must say `"storage":"d1"`.
   Anything written to Supabase after step 1 is not on D1. With live traffic, first
   deploy with `--var MAINTENANCE_MODE:true` so nothing is written in between.
3. **Clean up.** Delete the `printok-migrate` Worker, which can read the old
   database, and drop `_copy_report`.

## Going back

Before any order is taken on D1: roll the `printok` Worker back to its last version
from before the cutover, which still has its Supabase connection. (Possible because
the Durable Objects are in their own Worker; Cloudflare refuses to roll back past
the deploy that creates them.) After orders are taken on D1, rolling back loses
them. Fix forward instead.

## Later

Delete `services/migrate-to-d1`, the Hyperdrive config, the `DATABASE_URL`,
`DIRECT_URL` and `S3_*` settings on both the Worker and its build configuration,
and only then the Supabase project.
