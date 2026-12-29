import pg from 'pg';

/**
 * Copies Supabase Postgres into D1, then reads both back and compares every value.
 *
 * Run by the build pipeline, which already holds both credentials:
 *   DIRECT_URL                                    Postgres, session mode
 *   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID   set by Workers Builds
 *   D1_DATABASE_ID                                from wrangler.jsonc
 *
 * It is a script and not a Worker because a Worker has to go through Hyperdrive,
 * and Hyperdrive on top of Supabase's transaction pooler breaks transactions.
 *
 * Postgres is only ever read, inside one read-only snapshot. Refuses to copy into
 * a database that already has rows. Prints counts and keys, never values.
 */

/** Parents before children: D1 enforces foreign keys. */
const TABLES = [
  'Shop', 'ShopPricing', 'ShopRate', 'ShopPortalConfig', 'Printer', 'PrinterTelemetry',
  'PrintJob', 'JobEvent', 'IdempotencyRecord', 'AgentDevice', 'AgentPairingCode',
  'AgentSecurityEvent', 'AdminUser', 'AdminAuditLog', 'ContactEnquiry', 'MerchantUser',
  'WebhookEvent', 'PrinterDailyToken', 'PasswordResetToken', 'AgentRelease',
];

const PAGE = 500;
/** Kept well under D1's limit on one request. */
const MAX_CHUNK = 200_000;

const quote = (name) => `"${name.replaceAll('"', '""')}"`;

/** Each column in the exact form the API's D1 adapter writes and reads. */
function sourceExpression({ name, type }) {
  const column = quote(name);
  if (type === 'timestamp without time zone') {
    return `to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS') || '+00:00' AS ${column}`;
  }
  if (type === 'timestamp with time zone') {
    return `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS') || '+00:00' AS ${column}`;
  }
  if (type === 'boolean') return `${column}::int AS ${column}`;
  if (type === 'ARRAY') return `to_json(${column})::text AS ${column}`;
  if (type === 'jsonb' || type === 'json') return `${column}::text AS ${column}`;
  return column;
}

async function describe(client, db, table) {
  const source = (await client.query(
    `SELECT column_name AS name, data_type AS type FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`, [table])).rows;
  const target = (await db.prepare(`SELECT name, pk FROM pragma_table_info(?)`).bind(table).all()).results;
  if (!source.length) throw new Error(`${table}: missing from Postgres.`);
  if (!target.length) throw new Error(`${table}: missing from D1. Apply the D1 migrations first.`);

  const names = (list) => list.map((c) => c.name);
  const lost = names(source).filter((n) => !names(target).includes(n));
  const absent = names(target).filter((n) => !names(source).includes(n));
  if (lost.length || absent.length) {
    throw new Error(`${table}: columns differ. Only in Postgres: [${lost}]. Only in D1: [${absent}].`);
  }
  const key = target.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  return { table, columns: source, names: names(source), key };
}

/** Pages through the source by key. COLLATE "C" is byte order, which is how D1 sorts. */
async function* sourcePages(client, { table, columns, key }) {
  const order = key.map((k) => `${quote(k)} COLLATE "C"`).join(', ');
  // Expired replay guards are dead weight; the API deletes them on sight.
  const where = table === 'IdempotencyRecord' ? `WHERE "expiresAt" > (now() AT TIME ZONE 'UTC')` : '';
  for (let offset = 0; ; offset += PAGE) {
    const { rows } = await client.query(
      `SELECT ${columns.map(sourceExpression).join(', ')} FROM ${quote(table)} ${where}
       ORDER BY ${order} LIMIT ${PAGE} OFFSET ${offset}`);
    if (rows.length) yield { rows, offset };
    if (rows.length < PAGE) return;
  }
}

async function copyTable(client, db, info) {
  const insert =
    `INSERT INTO ${quote(info.table)} (${info.names.map(quote).join(', ')})
     SELECT ${info.names.map((n) => `value ->> '$.${quote(n)}'`).join(', ')} FROM json_each(?)`;

  for await (const { rows } of sourcePages(client, info)) {
    let chunk = [];
    let size = 0;
    const flush = async () => {
      if (chunk.length) await db.prepare(insert).bind(`[${chunk.join(',')}]`).run();
      chunk = [];
      size = 0;
    };
    for (const row of rows) {
      const text = JSON.stringify(row);
      if (size + text.length > MAX_CHUNK) await flush();
      chunk.push(text);
      size += text.length + 1;
    }
    await flush();
  }
}

/** Compares every value of every row, and names the first few that differ. */
async function verifyTable(client, db, info) {
  const order = info.key.map(quote).join(', ');
  const select = `SELECT ${info.names.map(quote).join(', ')} FROM ${quote(info.table)} ORDER BY ${order}`;
  const differences = [];
  let rowsInSource = 0;

  for await (const { rows, offset } of sourcePages(client, info)) {
    const copied = (await db.prepare(`${select} LIMIT ${PAGE} OFFSET ${offset}`).all()).results;
    rows.forEach((row, i) => {
      const bad = info.names.filter((n) => (row[n] ?? null) !== (copied[i]?.[n] ?? null));
      // Keys and column names only; the values are customers' data.
      if (bad.length && differences.length < 5) {
        differences.push({ key: info.key.map((k) => row[k]).join('/'), columns: bad });
      }
    });
    rowsInSource += rows.length;
  }
  const rowsInD1 = (await db.prepare(`SELECT COUNT(*) AS n FROM ${quote(info.table)}`).first()).n;
  return { table: info.table, rowsInSource, rowsInD1, matches: rowsInSource === rowsInD1 && !differences.length, differences };
}

/** The part of the D1 binding used above, over D1's HTTP API. */
function remoteD1({ accountId, databaseId, token }) {
  const run = async (sql, params) => {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    });
    const body = await res.json();
    if (!body.success) throw new Error(`D1: ${body.errors?.map((e) => e.message).join('; ') || res.status}`);
    return body.result[0];
  };
  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    all: () => run(sql, params),
    run: () => run(sql, params),
    first: async () => (await run(sql, params)).results[0] ?? null,
  });
  return { prepare: (sql) => statement(sql) };
}

export async function copyEverything(connectionString, db) {
  const url = new URL(connectionString);
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  url.search = '';
  const client = new pg.Client({
    connectionString: url.toString(),
    // Encrypted, but Supabase signs with its own CA, which Node does not know.
    ssl: local ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
    query_timeout: 60_000,
  });
  await client.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');

    const infos = [];
    for (const table of TABLES) infos.push(await describe(client, db, table));
    for (const { table } of infos) {
      if (await db.prepare(`SELECT 1 FROM ${quote(table)} LIMIT 1`).first()) {
        throw new Error(`${table}: D1 already has rows. Refusing to copy over them.`);
      }
    }
    for (const info of infos) await copyTable(client, db, info);

    const tables = [];
    for (const info of infos) tables.push(await verifyTable(client, db, info));
    return { ok: tables.every((t) => t.matches), tables };
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

if (import.meta.main ?? process.argv[1]?.endsWith('copy.mjs')) {
  const need = ['DIRECT_URL', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'D1_DATABASE_ID'];
  const missing = need.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing: ${missing.join(', ')}`);

  const report = await copyEverything(process.env.DIRECT_URL, remoteD1({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    databaseId: process.env.D1_DATABASE_ID,
    token: process.env.CLOUDFLARE_API_TOKEN,
  }));
  for (const t of report.tables) {
    console.log(`${t.matches ? 'ok  ' : 'DIFF'} ${t.table}: ${t.rowsInSource} -> ${t.rowsInD1}`, t.differences.length ? JSON.stringify(t.differences) : '');
  }
  console.log(report.ok ? 'COPY VERIFIED' : 'COPY DOES NOT MATCH');
  if (!report.ok) process.exit(1);
}
