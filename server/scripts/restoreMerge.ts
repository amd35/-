/**
 * Safe restore merge — copies rows from an old Yalla Phone database into the live one
 * WITHOUT updating, replacing or deleting anything.
 *
 * The old dump is first loaded into a scratch database (see scripts/restore-db.sh), then
 * this script compares the two schemas and merges the data.
 *
 * Rules
 *  - only tables that exist in BOTH databases are touched (the live schema is authoritative)
 *  - only columns that exist in BOTH are copied (missing columns are reported, never guessed)
 *  - a row whose primary key already exists in the live database is left exactly as it is
 *  - all inserts run inside ONE transaction; a failing table rolls back to its own savepoint
 *    and is reported, the remaining tables still apply
 *  - without --apply the whole transaction is rolled back: the run only reports numbers
 *  - password hashes are copied as-is (bcrypt), never read, printed or reset
 *
 * Usage (inside the api container, cwd = server/):
 *   npx tsx scripts/restoreMerge.ts --source-db app_restore            # معاينة فقط
 *   npx tsx scripts/restoreMerge.ts --source-db app_restore --apply    # تطبيق فعلي
 *   npx tsx scripts/restoreMerge.ts --source "postgres://…" --target "postgres://…"
 */
import fs from 'node:fs';
import pg from 'pg';

const { Client } = pg;
type DbClient = InstanceType<typeof pg.Client>;
pg.types.setTypeParser(20, (value: string) => Number(value));
// Keep json/jsonb as their raw text: a JSON `null` and a SQL NULL would otherwise both arrive
// as JS null, and re-serialising an array/scalar would send an invalid JSON literal.
pg.types.setTypeParser(114, (value: string) => value);
pg.types.setTypeParser(3802, (value: string) => value);

type Col = { name: string; type: string };
type Meta = {
  tables: string[];
  cols: Map<string, Col[]>;
  pk: Map<string, string[]>;
  fks: Map<string, Set<string>>;
};

type TableResult = {
  table: string;
  sourceRows: number;
  inserted: number;
  keptExisting: number;
  droppedColumns?: string[];
  skipped?: string;
  error?: string;
};

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : 'true';
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function die(message: string): never {
  console.error(`✖ ${message}`);
  process.exit(1);
}

function swapDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

async function loadMeta(client: DbClient): Promise<Meta> {
  const tables = (
    await client.query<{ name: string }>(
      `select c.relname as name
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relispartition
        order by 1`
    )
  ).rows.map((r) => r.name);

  const cols = new Map<string, Col[]>();
  const colRows = await client.query<{ table: string; name: string; type: string }>(
    `select c.relname as table, a.attname as name, format_type(a.atttypid, a.atttypmod) as type
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
      order by 1, a.attnum`
  );
  for (const row of colRows.rows) {
    const list = cols.get(row.table) ?? [];
    list.push({ name: row.name, type: row.type });
    cols.set(row.table, list);
  }

  const pk = new Map<string, string[]>();
  const pkRows = await client.query<{ table: string; col: string; ord: number }>(
    `select c.relname as table, a.attname as col, array_position(i.indkey, a.attnum) as ord
       from pg_index i
       join pg_class c on c.oid = i.indrelid
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum = any (i.indkey)
      where n.nspname = 'public' and i.indisprimary
      order by 1, 3`
  );
  for (const row of pkRows.rows) {
    const list = pk.get(row.table) ?? [];
    list.push(row.col);
    pk.set(row.table, list);
  }

  const fks = new Map<string, Set<string>>();
  const fkRows = await client.query<{ child: string; parent: string }>(
    `select c.relname as child, p.relname as parent
       from pg_constraint con
       join pg_class c on c.oid = con.conrelid
       join pg_class p on p.oid = con.confrelid
       join pg_namespace n on n.oid = c.relnamespace
      where con.contype = 'f' and n.nspname = 'public'`
  );
  for (const row of fkRows.rows) {
    if (row.child === row.parent) continue;
    const set = fks.get(row.child) ?? new Set<string>();
    set.add(row.parent);
    fks.set(row.child, set);
  }

  return { tables, cols, pk, fks };
}

/** Parents before children, so foreign keys always resolve. */
function orderTables(tables: string[], fks: Map<string, Set<string>>): string[] {
  const remaining = new Set(tables);
  const ordered: string[] = [];
  while (remaining.size) {
    const ready = [...remaining]
      .filter((t) => [...(fks.get(t) ?? [])].every((p) => p === t || !remaining.has(p)))
      .sort();
    if (!ready.length) {
      ordered.push(...[...remaining].sort());
      break;
    }
    for (const table of ready) {
      ordered.push(table);
      remaining.delete(table);
    }
  }
  return ordered;
}

async function walletTotals(client: DbClient) {
  try {
    const { rows } = await client.query<{ diamonds: number; gold: number; rows: number }>(
      `select coalesce(sum(balance), 0)::bigint as diamonds,
              coalesce(sum(gold), 0)::bigint as gold,
              count(*)::bigint as rows
         from public.wallets`
    );
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

/** Accounts whose username / e-mail / phone is already used by a different id (never merged). */
async function accountConflicts(source: DbClient, target: DbClient) {
  const result: { count: number; examples: string[] } = { count: 0, examples: [] };
  try {
    const src = await source.query<{ id: string; username: string | null; email: string | null; phone: string | null }>(
      `select id, username, email, phone from public.users`
    );
    const tgt = await target.query<{ id: string; username: string | null; email: string | null; phone: string | null }>(
      `select id, username, email, phone from public.users`
    );
    const srcCount = src.rowCount ?? 0;
    const tgtCount = tgt.rowCount ?? 0;
    if (srcCount === 0 || srcCount > 50_000 || tgtCount > 50_000) return result;

    const byUsername = new Map<string, string>();
    const byEmail = new Map<string, string>();
    const byPhone = new Map<string, string>();
    for (const row of tgt.rows) {
      if (row.username) byUsername.set(row.username, row.id);
      if (row.email) byEmail.set(row.email.toLowerCase(), row.id);
      if (row.phone) byPhone.set(row.phone, row.id);
    }
    for (const row of src.rows) {
      const hits = [
        row.username ? byUsername.get(row.username) : undefined,
        row.email ? byEmail.get(row.email.toLowerCase()) : undefined,
        row.phone ? byPhone.get(row.phone) : undefined,
      ].filter((id) => id && id !== row.id);
      if (!hits.length) continue;
      result.count += 1;
      if (result.examples.length < 15) {
        result.examples.push(`${row.username ?? row.id} ← الحساب الحالي ${String(hits[0]).slice(0, 8)}…`);
      }
    }
  } catch {
    /* table missing on one side — nothing to compare */
  }
  return result;
}

async function main() {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) die('DATABASE_URL غير متوفر داخل الحاوية');

  const targetDbOverride = arg('target-db');
  const targetUrl = arg('target') ?? (targetDbOverride ? swapDatabase(baseUrl, targetDbOverride) : baseUrl);
  const sourceUrl = arg('source') ?? swapDatabase(baseUrl, arg('source-db', 'app_restore')!);
  const apply = flag('apply');
  const reportPath = arg('report') ?? `/tmp/restore-report-${Date.now()}.json`;

  if (databaseName(sourceUrl) === databaseName(targetUrl)) {
    die('قاعدة المصدر وقاعدة الهدف متطابقتان — تم الإيقاف لحماية البيانات');
  }

  const source = new Client({ connectionString: sourceUrl, application_name: 'restore-merge-src' });
  const target = new Client({ connectionString: targetUrl, application_name: 'restore-merge-tgt' });
  await source.connect();
  await target.connect();

  const sourceMeta = await loadMeta(source);
  const targetMeta = await loadMeta(target);
  if (!sourceMeta.tables.length) die('قاعدة المصدر فارغة — لم يتم تحميل النسخة القديمة');

  const sourceSet = new Set(sourceMeta.tables);
  const targetSet = new Set(targetMeta.tables);
  const common = targetMeta.tables.filter((t) => sourceSet.has(t));
  const sourceOnly = sourceMeta.tables.filter((t) => !targetSet.has(t));
  const targetOnly = targetMeta.tables.filter((t) => !sourceSet.has(t));
  const ordered = orderTables(common, targetMeta.fks);

  const results: TableResult[] = [];
  const sequences: string[] = [];
  const targetBalancesBefore = await walletTotals(target);
  let accountConflictsResult = { count: 0, examples: [] as string[] };

  await target.query('begin');

  for (const table of ordered) {
    const targetCols = targetMeta.cols.get(table) ?? [];
    const sourceCols = sourceMeta.cols.get(table) ?? [];
    const sourceNames = new Set(sourceCols.map((c) => c.name));
    const copy = targetCols.filter((c) => sourceNames.has(c.name));
    const droppedColumns = targetCols.filter((c) => !sourceNames.has(c.name)).map((c) => c.name);
    const pk = targetMeta.pk.get(table) ?? [];
    const entry: TableResult = { table, sourceRows: 0, inserted: 0, keptExisting: 0 };

    if (!pk.length) {
      entry.skipped = 'لا يوجد مفتاح أساسي';
    } else if (pk.some((key) => !sourceNames.has(key))) {
      entry.skipped = 'المفتاح الأساسي غير موجود في النسخة القديمة';
    } else if (!copy.length) {
      entry.skipped = 'لا توجد أعمدة مشتركة';
    } else {
      const columnList = copy.map((c) => `"${c.name}"`).join(', ');
      const orderBy = pk.map((key) => `"${key}"`).join(', ');
      const perBatch = Math.max(1, Math.min(500, Math.floor(60_000 / copy.length)));
      await target.query('savepoint restore_table');
      try {
        for (let offset = 0; ; offset += perBatch) {
          const batch = await source.query(
            `select ${columnList} from public."${table}" order by ${orderBy} limit ${perBatch} offset ${offset}`
          );
          if (!batch.rows.length) break;
          entry.sourceRows += batch.rows.length;

          const values: unknown[] = [];
          const tuples = batch.rows
            .map((row, rowIndex) => {
              for (const column of copy) values.push((row as Record<string, unknown>)[column.name]);
              return `(${copy.map((_, columnIndex) => `$${rowIndex * copy.length + columnIndex + 1}`).join(', ')})`;
            })
            .join(', ');
          const inserted = await target.query(
            `insert into public."${table}" (${columnList}) values ${tuples} on conflict do nothing returning 1`,
            values
          );
          entry.inserted += inserted.rowCount ?? 0;
          entry.keptExisting += batch.rows.length - (inserted.rowCount ?? 0);
        }
        await target.query('release savepoint restore_table');
      } catch (error) {
        await target.query('rollback to savepoint restore_table');
        entry.error = (error as Error).message;
        entry.inserted = 0;
        entry.keptExisting = 0;
      }
    }

    if (droppedColumns.length) entry.droppedColumns = droppedColumns;
    if (entry.sourceRows > 0 || entry.skipped || entry.error) results.push(entry);
  }

  // New rows can sit above a sequence's counter; move it forward so fresh inserts never collide.
  for (const table of ordered) {
    for (const column of targetMeta.cols.get(table) ?? []) {
      const serial = await target.query<{ name: string | null }>(
        `select pg_get_serial_sequence($1, $2) as name`,
        [`public."${table}"`, column.name]
      );
      const sequence = serial.rows[0]?.name;
      if (!sequence) continue;
      const max = await target.query<{ value: number | null }>(
        `select max("${column.name}")::bigint as value from public."${table}"`
      );
      const last = await target.query<{ value: number }>(`select last_value::bigint as value from ${sequence}`);
      const maxValue = Number(max.rows[0]?.value ?? 0);
      const lastValue = Number(last.rows[0]?.value ?? 0);
      if (maxValue > lastValue) {
        await target.query('select setval($1, $2, true)', [sequence, maxValue]);
        sequences.push(`${table}.${column.name} → ${maxValue}`);
      }
    }
  }

  accountConflictsResult = await accountConflicts(source, target);
  const targetBalancesAfter = await walletTotals(target);

  if (apply) await target.query('commit');
  else await target.query('rollback');

  const report = {
    mode: apply ? 'apply' : 'preview',
    startedAt: new Date().toISOString(),
    source: databaseName(sourceUrl),
    target: databaseName(targetUrl),
    tables: { common: common.length, sourceOnly, targetOnly },
    results,
    sequences,
    accountConflicts: accountConflictsResult,
    balances: { before: targetBalancesBefore, after: targetBalancesAfter, source: await walletTotals(source) },
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

  const added = results.reduce((sum, r) => sum + r.inserted, 0);
  const kept = results.reduce((sum, r) => sum + r.keptExisting, 0);
  const failed = results.filter((r) => r.error);
  const skipped = results.filter((r) => r.skipped);
  const balances = report.balances;

  console.log('');
  console.log(`=== تقرير الاستيراد — ${apply ? 'تطبيق فعلي' : 'معاينة فقط (لم يُكتب شيء)'} ===`);
  console.log(`المصدر: ${report.source}  ←  الهدف: ${report.target}`);
  console.log(`جداول مشتركة: ${common.length} | في النسخة القديمة فقط: ${sourceOnly.length} | جديدة فقط: ${targetOnly.length}`);
  console.log(`صفوف مضافة: ${added} | صفوف موجودة مسبقاً (لم تُلمس): ${kept}`);
  if (balances.before && balances.after) {
    console.log(
      `الأرصدة: ألماس ${balances.before.diamonds} ← ${balances.after.diamonds} | ذهب ${balances.before.gold} ← ${balances.after.gold}`
    );
  }
  if (accountConflictsResult.count) {
    console.log(`تعارضات حسابية (لم تُدمج، بقي الحساب الحالي): ${accountConflictsResult.count}`);
    for (const example of accountConflictsResult.examples) console.log(`   • ${example}`);
  }
  if (skipped.length) {
    console.log(`جداول لم تُستورد (${skipped.length}): ${skipped.map((s) => `${s.table} — ${s.skipped}`).join(' | ')}`);
  }
  if (failed.length) {
    console.log(`✖ جداول فشلت وتم التراجع عنها (${failed.length}):`);
    for (const item of failed) console.log(`   • ${item.table}: ${item.error}`);
  }
  if (sequences.length) console.log(`تسلسلات حُدّثت: ${sequences.join(', ')}`);
  console.log(`التقرير الكامل: ${reportPath}`);
  console.log(apply ? '✔ تم الحفظ داخل معاملة واحدة.' : 'ℹ هذه معاينة — أعد التشغيل مع --apply للتطبيق.');

  await source.end();
  await target.end();
  process.exit(failed.length ? 2 : 0);
}

main().catch((error) => die((error as Error).message));
