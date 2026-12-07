/**
 * استيراد حسابات المستخدمين من ملف تصدير (CSV) — مثل تصدير «المستخدمون» من لوحة AppCreator24.
 *
 * يُنشئ الحسابات فقط، ولا يمسّ أي حساب موجود: صفٌّ له نفس الإيميل أو نفس الجوال يُتخطّى.
 * كلمات المرور لا تُصدَّر من المنصات الأخرى، لذلك كل حساب جديد يُنشأ بكلمة مرور عشوائية غير قابلة
 * للاستخدام ويدخل صاحبه عبر «نسيت كلمة المرور» بجواله أو إيميله. الأسماء والتواريخ تُحفظ كما هي.
 *
 * الاستخدام (داخل حاوية api، والمجلد الحالي server/):
 *   npx tsx scripts/importUsersCsv.ts --file /tmp/users.csv            # معاينة فقط
 *   npx tsx scripts/importUsersCsv.ts --file /tmp/users.csv --apply    # تطبيق فعلي
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const { Client } = pg;

const args = process.argv.slice(2);
function arg(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
const FILE = arg('file');
const APPLY = args.includes('--apply');

if (!FILE) {
  console.error('✖ حدد الملف: --file /tmp/users.csv');
  process.exit(1);
}
if (!fs.existsSync(FILE)) {
  console.error(`✖ الملف غير موجود: ${FILE}`);
  process.exit(1);
}

/** أعمدة التصدير بأسماء عربية/إنجليزية/إسبانية (AppCreator24). */
const COLUMNS: Record<string, string[]> = {
  name: ['name', 'nombre', 'display name', 'displayname', 'user', 'usuario', 'nick', 'nickname', 'apodo', 'الاسم', 'اسم', 'الاسم المستعار'],
  email: ['email', 'e mail', 'correo', 'correo electronico', 'mail', 'الايميل', 'الإيميل', 'البريد', 'البريد الالكتروني'],
  phone: ['phone', 'telefono', 'movil', 'celular', 'numero', 'whatsapp', 'الجوال', 'الهاتف', 'الموبايل', 'رقم الهاتف', 'رقم الجوال'],
  date: ['date', 'fecha', 'created', 'created at', 'createdat', 'registro', 'fecha de registro', 'التاريخ', 'تاريخ التسجيل', 'تاريخ الانضمام'],
  id: ['id', 'user id', 'userid', 'identificador', 'codigo', 'المعرف', 'معرف', 'الرقم'],
};

function normalize(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const semicolons = (firstLine.match(/;/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const tabs = (firstLine.match(/\t/g) || []).length;
  const delimiter = tabs > semicolons && tabs > commas ? '\t' : semicolons > commas ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function cleanPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^\d+]/g, '');
  const normalized = digits.startsWith('00') ? `+${digits.slice(2)}` : digits;
  return normalized.replace(/\D/g, '').length >= 6 ? normalized : null;
}

function cleanEmail(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

function cleanDate(raw: string): Date | null {
  const value = raw.trim();
  if (!value) return null;
  const date = new Date(value.replace(/\//g, '-'));
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  return year >= 2000 && year <= 2100 ? date : null;
}

async function main(): Promise<void> {
  const rows = parseCsv(fs.readFileSync(FILE as string, 'utf8'));
  if (rows.length < 2) {
    console.error('✖ الملف لا يحتوي بيانات (سطر العنوان فقط أو أقل)');
    process.exit(1);
  }

  const header = rows[0].map(normalize);
  const index: Record<string, number> = {};
  for (const [key, names] of Object.entries(COLUMNS)) {
    const found = header.findIndex((cell) => names.includes(cell));
    if (found >= 0) index[key] = found;
  }
  if (index.name === undefined && index.email === undefined && index.phone === undefined) {
    console.error('✖ لم أتعرّف على أعمدة الاسم/الإيميل/الجوال. أعمدة الملف:');
    console.error(`   ${rows[0].join(' | ')}`);
    process.exit(1);
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  let imported = 0;
  let duplicates = 0;
  let invalid = 0;
  const seen = new Set<string>();

  try {
    await client.query('BEGIN');

    for (const row of rows.slice(1)) {
      const pick = (key: string): string => (index[key] === undefined ? '' : (row[index[key]] ?? ''));
      const name = pick('name').trim();
      const email = cleanEmail(pick('email'));
      const phone = cleanPhone(pick('phone'));
      if (!name && !email && !phone) {
        invalid += 1;
        continue;
      }

      const keys = [email && `e:${email}`, phone && `p:${phone}`].filter(Boolean) as string[];
      if (keys.some((key) => seen.has(key))) {
        duplicates += 1;
        continue;
      }

      const existing = await client.query(
        `select 1 from users
          where ($1::text is not null and lower(email) = $1)
             or ($2::text is not null and phone = $2)
          limit 1`,
        [email, phone]
      );
      if (existing.rowCount) {
        duplicates += 1;
        keys.forEach((key) => seen.add(key));
        continue;
      }

      const password = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
      const created = cleanDate(pick('date'));
      const { rows: createdRows } = await client.query<{ id: string }>(
        `insert into users (display_name, email, phone, password_hash, created_at)
         values ($1, $2, $3, $4, coalesce($5::timestamptz, now()))
         returning id`,
        [name || email || (phone as string), email, phone, password, created]
      );
      await client.query('insert into wallets (user_id) values ($1) on conflict (user_id) do nothing', [
        createdRows[0].id,
      ]);
      keys.forEach((key) => seen.add(key));
      imported += 1;
    }

    if (APPLY) await client.query('COMMIT');
    else await client.query('ROLLBACK');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }

  console.log(`\n${APPLY ? '✔ تطبيق فعلي' : 'ℹ معاينة فقط — لم يُكتب شيء'}`);
  console.log(`الملف: ${FILE}`);
  console.log(`حسابات جديدة: ${imported} | موجودة مسبقاً (تُخطّيت): ${duplicates} | صفوف غير صالحة: ${invalid}`);
  if (!APPLY) console.log('للتطبيق الفعلي أعد الأمر مع --apply');
}

main().catch((error: unknown) => {
  console.error('✖ فشل الاستيراد:', error instanceof Error ? error.message : error);
  process.exit(1);
});
