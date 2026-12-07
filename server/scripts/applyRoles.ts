/**
 * تعيين الصلاحيات الكاملة لحسابات محددة بعد انتهاء استيراد البيانات:
 *  - `--admin` : يجعل الحساب أدمن داخل التطبيق (`users.is_admin = true`).
 *  - `--agent` : ينشئ/يفعّل سجل الوكيل الرسمي في جدول `agents` (نفس ما تفعله لوحة الأدمن).
 *
 * لا يلمس أي حساب آخر، ولا يحذف شيئاً. المعرّف يمكن أن يكون: رقم الحساب (users.username)
 * أو الـ uuid أو الإيميل أو الجوال — ويجب أن يطابق حساباً واحداً فقط.
 *
 * الاستخدام (داخل حاوية api، والمجلد الحالي server/):
 *   npx tsx scripts/applyRoles.ts --admin 1,000123 --agent 000456 --commission 12   # معاينة
 *   npx tsx scripts/applyRoles.ts --admin 1,000123 --agent 000456 --apply           # تطبيق
 *   خيارات الوكيل: --commission <0-90> (افتراضي 10) --coins <عدد> --gold <عدد>
 */
import pg from 'pg';

const { Client } = pg;
pg.types.setTypeParser(20, (value: string) => Number(value));

const args = process.argv.slice(2);
function arg(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
function list(name: string): string[] {
  return (arg(name) || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const ADMINS = list('admin');
const AGENTS = list('agent');
const APPLY = args.includes('--apply');
const COMMISSION = Number(arg('commission') ?? 10);
const COINS = arg('coins') !== undefined ? Number(arg('coins')) : null;
const GOLD = arg('gold') !== undefined ? Number(arg('gold')) : null;

if (!ADMINS.length && !AGENTS.length) {
  console.error('✖ حدد على الأقل: --admin <معرّفات> و/أو --agent <معرّفات>');
  process.exit(1);
}
if (!Number.isFinite(COMMISSION) || COMMISSION < 0 || COMMISSION > 90) {
  console.error('✖ نسبة العمولة يجب أن تكون بين 0 و 90');
  process.exit(1);
}
for (const [name, value] of [['coins', COINS], ['gold', GOLD]] as const) {
  if (value !== null && (!Number.isFinite(value) || value < 0)) {
    console.error(`✖ قيمة --${name} غير صحيحة`);
    process.exit(1);
  }
}

type User = { id: string; username: string; display_name: string; email: string | null; phone: string | null; is_admin: boolean };

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL غير متوفر داخل الحاوية');
  const c = new Client({ connectionString: url, application_name: 'apply-roles' });
  await c.connect();

  /** يحوّل المعرّف إلى حساب واحد بالضبط، أو يفشل برسالة واضحة. */
  async function resolve(token: string): Promise<User> {
    const { rows } = await c.query<User>(
      `select id, username, display_name, email, phone, is_admin
         from users
        where username = $1 or id::text = $1 or lower(email) = lower($1) or phone = $1`,
      [token]
    );
    if (!rows.length) throw new Error(`«${token}»: لا يوجد حساب بهذا المعرّف (تأكد أن الاستيراد اكتمل)`);
    if (rows.length > 1) throw new Error(`«${token}»: يطابق ${rows.length} حسابات — استخدم رقم الحساب أو الـ uuid`);
    return rows[0];
  }

  await c.query('BEGIN');
  const report: string[] = [];
  try {
    for (const token of ADMINS) {
      const u = await resolve(token);
      if (u.is_admin) {
        report.push(`أدمن: ${u.username} — ${u.display_name} (كان أدمن بالفعل)`);
        continue;
      }
      await c.query('update users set is_admin = true where id = $1', [u.id]);
      report.push(`أدمن: ${u.username} — ${u.display_name} ✓`);
    }

    for (const token of AGENTS) {
      const u = await resolve(token);
      const { rows: existing } = await c.query<{ status: string }>('select status from agents where user_id = $1', [u.id]);
      await c.query(
        `insert into agents (user_id, status, commission_percent, coins_balance, gold_balance, assigned_by)
         values ($1, 'active', $2, $3, $4, 'admin')
         on conflict (user_id) do update
            set status = 'active',
                commission_percent = excluded.commission_percent,
                coins_balance = coalesce($5, agents.coins_balance),
                gold_balance = coalesce($6, agents.gold_balance),
                revoked_at = null,
                updated_at = now()`,
        [u.id, COMMISSION, COINS ?? 0, GOLD ?? 0, COINS, GOLD]
      );
      report.push(
        `وكيل: ${u.username} — ${u.display_name} ✓ (${existing.length ? `كان ${existing[0].status}` : 'جديد'}, عمولة ${COMMISSION}%)`
      );
    }
  } finally {
    await c.query(APPLY ? 'COMMIT' : 'ROLLBACK');
  }

  console.log(report.join('\n'));
  console.log(APPLY ? '\n✔ تم التطبيق.' : '\n(معاينة فقط — أضف --apply لتثبيت التغييرات)');
  await c.end();
}

main().catch((err) => {
  console.error('✖', (err as Error).message);
  process.exit(1);
});
