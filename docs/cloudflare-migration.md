# Cutover: Supabase to D1

Deploys run in Cloudflare's own pipeline (Workers Builds on the `printok` Worker),
which is connected to this repository. Its build command is `npm run build` and
its deploy command is `npm run deploy:ci`.

1. **Copy.** In the pipeline, which already holds both credentials, set the deploy
   command to `npm run deploy:realtime && npx wrangler d1 migrations apply DB --remote
   && npm run copy:supabase` and start a build. The script compares every value of
   every row it copied. Its log must end in `COPY VERIFIED`. Anything else means
   stop: the live API is still on Supabase.
2. **Switch.** `npx wrangler deploy`. `/health` must say `"storage":"d1"`.
   Anything written to Supabase after step 1 is not on D1. With live traffic, first
   deploy with `--var MAINTENANCE_MODE:true` so nothing is written in between.
3. Set the deploy command to `npm run deploy:ci`, so later pushes also migrate D1.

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
