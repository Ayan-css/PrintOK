import pg from 'pg';

/**
 * Copies Supabase Postgres into D1, then reads both back and compares every row.
 *
 * Has no public address. A cron trigger starts it, it runs exactly once, and it
 * leaves its result in the D1 table _copy_report. Drop that table to run again.
 *
 * Postgres is only ever read, inside one read-only snapshot. Anything written to
 * it after that is not copied.
 * See docs/cloudflare-migration.md.
 */

/** Parents before children: D1 enforces foreign keys. */
const TABLES = [
  'Shop', 'ShopPricing', 'ShopRate', 'ShopPortalConfig', 'Printer', 'PrinterTelemetry',
  'PrintJob', 'JobEvent', 'IdempotencyRecord', 'AgentDevice', 'AgentPairingCode',
  'AgentSecurityEvent', 'AdminUser', 'AdminAuditLog', 'ContactEnquiry', 'MerchantUser',
  'WebhookEvent', 'PrinterDailyToken', 'PasswordResetToken', 'AgentRelease',
];

const PAGE = 500;
/** D1 accepts 2MB per bound value; half leaves room for multi-byte text. */
const MAX_CHUNK = 1_000_000;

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
  const select = `SELECT ${info.names.map(quote).join(', ')} FROM ${quote(info.table)} ORDER BY ${order} LIMIT ? OFFSET ?`;
  const differences = [];
  let rowsInSource = 0;

  for await (const { rows, offset } of sourcePages(client, info)) {
    const copied = (await db.prepare(select).bind(PAGE, offset).all()).results;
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

async function copyEverything(env) {
  const client = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
  try {
    await client.connect();
    // One snapshot, and inside a transaction Hyperdrive does not serve cached rows.
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');

    const infos = [];
    for (const table of TABLES) infos.push(await describe(client, env.DB, table));
    for (const { table } of infos) {
      if (await env.DB.prepare(`SELECT 1 FROM ${quote(table)} LIMIT 1`).first()) {
        throw new Error(`${table}: D1 already has rows. Refusing to copy over them.`);
      }
    }
    for (const info of infos) await copyTable(client, env.DB, info);

    const tables = [];
    for (const info of infos) tables.push(await verifyTable(client, env.DB, info));
    return { ok: tables.every((t) => t.matches), tables };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

export default {
  async scheduled(_event, env) {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS _copy_report (id INTEGER PRIMARY KEY, report TEXT NOT NULL)').run();
    // The claim is the insert: a second run, even an overlapping one, stops here.
    const claim = await env.DB.prepare(`INSERT OR IGNORE INTO _copy_report VALUES (1, '{"running":true}')`).run();
    if (!claim.meta.changes) return;

    const report = await copyEverything(env);
    await env.DB.prepare('UPDATE _copy_report SET report = ? WHERE id = 1').bind(JSON.stringify(report)).run();
  },
};
