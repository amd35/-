/**
 * Seeds real-looking member accounts (names, gender, age, bio, portrait photo).
 *
 * Usage (inside the api container):
 *   npx tsx src/seedUsers.ts            # top up to SEED_PER_GENDER accounts per gender
 *   npx tsx src/seedUsers.ts --clean    # remove every seeded account again
 *
 * Seeded rows are recognisable by their e-mail domain (seed.…@yalaphone.app), so
 * the script is idempotent and can always be re-run after a database reset.
 * Portraits are downloaded once into the uploads volume and then served locally
 * from /uploads/seed/…, so the avatars keep working without internet access.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { pool, q } from './db';
import { UPLOAD_DIR } from './routes/uploads';

const PER_GENDER = Number(process.env.SEED_PER_GENDER || 2500);
const SEED_PASSWORD = process.env.SEED_USER_PASSWORD || 'Yalla1234';
const EMAIL_DOMAIN = 'yalaphone.app';
const PORTRAITS_PER_GENDER = 100;

const FEMALE_NAMES = [
  'نور', 'مريم', 'فاطمة', 'زينب', 'رقية', 'سارة', 'هبة', 'رنا', 'ريم', 'دينا',
  'شهد', 'آية', 'أسماء', 'لمى', 'غادة', 'رغد', 'سجى', 'آلاء', 'إسراء', 'حوراء',
  'بتول', 'فرح', 'دعاء', 'شيماء', 'صفا', 'زهراء', 'أمينة', 'يقين', 'بنين', 'تبارك',
  'ملاك', 'جنة', 'وئام', 'رهف', 'لينا', 'مايا', 'سيلين', 'تالا', 'لارا', 'جودي',
  'نارين', 'هيفاء', 'بشرى', 'سروة', 'هدى', 'عبير', 'أمل', 'خلود', 'نجلاء', 'منى',
  'سندس', 'رانيا', 'رشا', 'علا', 'دانية', 'ريما', 'شذى', 'سمية', 'ضحى', 'تسنيم',
  'كوثر', 'ليلى', 'هند', 'جميلة', 'إيمان', 'أفراح', 'حنين', 'رفل', 'غفران', 'زهرة',
  'وفاء', 'سوزان', 'شروق', 'نادية', 'ياسمين', 'زينة', 'صبا', 'عدن', 'ميس', 'روبين',
  'فيان', 'بريوان', 'شيلان', 'نيان', 'دليلة', 'كريمة', 'عائشة', 'خديجة', 'زكية', 'حنان',
  'سحر', 'نسرين', 'لبنى', 'رحمة', 'أنوار', 'بيداء', 'مروة', 'سلمى', 'لجين', 'ديما',
];

const MALE_NAMES = [
  'علي', 'محمد', 'أحمد', 'حسين', 'حسن', 'مصطفى', 'كرار', 'حيدر', 'سيف', 'أمير',
  'عباس', 'يوسف', 'عمر', 'خالد', 'مهدي', 'مرتضى', 'زيد', 'جعفر', 'باقر', 'صادق',
  'كاظم', 'قاسم', 'رضا', 'هادي', 'منتظر', 'سلام', 'أيمن', 'أنور', 'بلال', 'طه',
  'ياسر', 'سامر', 'رامي', 'عمار', 'غيث', 'نزار', 'وسام', 'لؤي', 'مهند', 'عبدالله',
  'عبدالرحمن', 'زياد', 'رائد', 'عدي', 'فراس', 'مازن', 'مالك', 'مجتبى', 'هيثم', 'إبراهيم',
  'إسماعيل', 'آدم', 'عثمان', 'حمزة', 'أسامة', 'مروان', 'معاذ', 'بشار', 'سعد', 'سعيد',
  'جاسم', 'نعيم', 'ثائر', 'حاتم', 'رعد', 'عماد', 'نادر', 'فادي', 'جورج', 'بيتر',
  'آري', 'دلير', 'هافال', 'شوان', 'ريبوار', 'كاروان', 'ئاراس', 'ئازاد', 'ديار', 'سردار',
  'أيوب', 'ياسين', 'سجاد', 'عقيل', 'ناجي', 'حارث', 'مؤمل', 'ضياء', 'عصام', 'صفاء',
  'براء', 'تميم', 'جابر', 'حكمت', 'رافد', 'شهد', 'قصي', 'مقداد', 'نبيل', 'وسيم',
];

const FAMILY_NAMES = [
  'العبيدي', 'الجبوري', 'التميمي', 'الدليمي', 'الزبيدي', 'الموسوي', 'الحسني', 'الكعبي',
  'الربيعي', 'الخفاجي', 'الساعدي', 'العامري', 'الشمري', 'العزاوي', 'الحديثي', 'البياتي',
  'التكريتي', 'السامرائي', 'الموصلي', 'البصري', 'الناصري', 'القريشي', 'الطائي', 'الغزي',
  'الجنابي', 'اللامي', 'الأزيرجاوي', 'الفتلاوي', 'الحلي', 'الكناني', 'العقابي', 'الشويلي',
  'السوداني', 'المالكي', 'الهاشمي', 'القيسي', 'العنبكي', 'الدفاعي', 'الزاملي', 'الخزرجي',
  'الجابري', 'الحلفي', 'الصافي', 'المشهداني', 'الجميلي', 'العاني', 'الحسيني', 'البديري',
  'الراشد', 'الشمري', 'السباهي', 'العتابي', 'الخفاجي', 'المياحي', 'الگرعاوي', 'البرزنجي',
  'الكردي', 'الشهرستاني', 'الجبلاوي', 'الرحمه',
];

/** «بطاقة الاكتشاف»: مدينة ومهنة وطول لكل حساب مبذور، حتى تبدو القائمة كالمرجع. */
const CITIES = [
  'بغداد', 'البصرة', 'الموصل', 'أربيل', 'النجف', 'كربلاء',
  'السليمانية', 'الأنبار', 'ديالى', 'ذي قار', 'بابل', 'كركوك',
];

const OCCUPATIONS = [
  'طالبة', 'مهندسة', 'طبيبة', 'مدرسة', 'مصممة', 'محاسبة', 'صيدلانية', 'إعلامية',
  'Free...', 'ممرضة', 'محامية', 'مترجمة',
];

const BIOS = [
  'أحب الهدوء والقهوة ☕',
  'من بغداد ❤️',
  'دائماً مبتسم 😊',
  'أبحث عن أصدقاء جدد',
  'الرياضة حياتي 🏋️',
  'موسيقى وأفلام 🎬',
  'طموح بلا حدود ✨',
  'قهوة أول النهار وبعدها كلشي يمشي',
  'صباح الخير للجميع 🌸',
  'هنا للدردشة والتعرف',
  'القراءة والهدوء 📚',
  'أحب السفر والتصوير 📷',
  'كردستان قلبي 🏔️',
  'من البصرة 🌊',
  'من الموصل 🌿',
  'قهوة وأغاني قديمة ☕🎶',
  'أحب الكلاب والقطط 🐾',
  'لا أحب الكذب',
  'الابتسامة سر الجمال 💫',
  'شكراً لكل من مر من هنا 🌹',
  'أحب الهُدوء والليل 🌙',
  'أصدقائي هم عائلتي',
  'كورة كل يوم ⚽',
  'أحب الطبخ 🍲',
  'أرسم وأكتب ✍️',
  'ضحكتي ما تفارقني 😄',
];

const SEED_MARK = `seed.%@${EMAIL_DOMAIN}`;

interface Portrait {
  gender: 'female' | 'male';
  url: string;
}

async function downloadPortraits(): Promise<Portrait[]> {
  const dir = path.join(UPLOAD_DIR, 'seed');
  fs.mkdirSync(dir, { recursive: true });
  const list: Portrait[] = [];
  const jobs: Array<{ gender: 'female' | 'male'; index: number; file: string }> = [];
  for (const gender of ['female', 'male'] as const) {
    const folder = gender === 'female' ? 'women' : 'men';
    for (let i = 0; i < PORTRAITS_PER_GENDER; i += 1) {
      jobs.push({ gender, index: i, file: path.join(dir, `${folder}-${i}.jpg`) });
    }
  }

  const fetchOne = async (job: (typeof jobs)[number]) => {
    const url = `/uploads/seed/${path.basename(job.file)}`;
    if (fs.existsSync(job.file) && fs.statSync(job.file).size > 1024) {
      list.push({ gender: job.gender, url });
      return;
    }
    const folder = job.gender === 'female' ? 'women' : 'men';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await fetch(
          `https://randomuser.me/api/portraits/${folder}/${job.index}.jpg`,
          { signal: AbortSignal.timeout(15_000) }
        );
        if (!res.ok) throw new Error(`http ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1024) throw new Error('too small');
        fs.writeFileSync(job.file, buf);
        list.push({ gender: job.gender, url });
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
    console.warn(`[seed] portrait failed: ${folder}/${job.index}`);
  };

  for (let i = 0; i < jobs.length; i += 8) {
    await Promise.all(jobs.slice(i, i + 8).map(fetchOne));
  }
  return list;
}

function pick<T>(items: T[]): T {
  return items[crypto.randomInt(0, items.length)];
}

function randomDate(daysAgoMax: number): Date {
  return new Date(Date.now() - crypto.randomInt(0, daysAgoMax * 86_400_000));
}

function lastSeen(): Date {
  const roll = crypto.randomInt(0, 100);
  if (roll < 12) return new Date(Date.now() - crypto.randomInt(0, 80_000));
  if (roll < 40) return new Date(Date.now() - crypto.randomInt(0, 3 * 3_600_000));
  return new Date(Date.now() - crypto.randomInt(3 * 3_600_000, 7 * 86_400_000));
}

function level(): { level: number; xp: number } {
  const lvl = 1 + Math.floor(Math.pow(crypto.randomInt(0, 10_000) / 10_000, 2.2) * 39);
  return { level: lvl, xp: crypto.randomInt(0, Math.max(120, lvl * 420)) };
}

function makeName(gender: 'female' | 'male'): string {
  const first = pick(gender === 'female' ? FEMALE_NAMES : MALE_NAMES);
  const family = pick(FAMILY_NAMES);
  return `${first} ${family}`;
}

export async function cleanSeedMembers(): Promise<number> {
  const removed = await q<{ count: string }>(
    `WITH del AS (DELETE FROM users WHERE email LIKE $1 RETURNING 1) SELECT count(*)::text AS count FROM del`,
    [SEED_MARK]
  );
  const count = Number(removed[0]?.count ?? 0);
  console.log(`[seed] removed ${count} seeded accounts`);
  return count;
}

/** Inserts `perGender` real-looking member accounts per requested gender. Idempotent. */
export async function seedMembers(
  perGender = PER_GENDER,
  genders: Array<'female' | 'male'> = ['female', 'male']
): Promise<number> {
  const portraits = await downloadPortraits();
  console.log(`[seed] portraits ready: ${portraits.length}`);

  const existing = await q<{ gender: string | null; count: string }>(
    `SELECT gender, count(*)::text AS count FROM users WHERE email LIKE $1 GROUP BY gender`,
    [SEED_MARK]
  );
  const have = new Map(existing.map((row) => [row.gender ?? '', Number(row.count)]));
  console.log(`[seed] already seeded: female=${have.get('female') ?? 0} male=${have.get('male') ?? 0}`);

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 8);
  let inserted = 0;

  for (const gender of genders) {
    const missing = Math.max(0, perGender - (have.get(gender) ?? 0));
    const pool_ = portraits.filter((portrait) => portrait.gender === gender);
    if (missing > 0 && pool_.length === 0) {
      console.warn(`[seed] no ${gender} portraits available — skipping ${gender} accounts`);
      continue;
    }
    for (let start = 0; start < missing; start += 200) {
      const size = Math.min(200, missing - start);
      const values: unknown[] = [];
      const rows: string[] = [];
      for (let i = 0; i < size; i += 1) {
        const base = values.length;
        const seen = lastSeen();
        const created = randomDate(120);
        const lv = level();
        rows.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6},` +
            ` $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13},` +
            ` $${base + 14}, $${base + 15}, $${base + 16})`
        );
        values.push(
          `seed.${crypto.randomBytes(6).toString('hex')}@${EMAIL_DOMAIN}`,
          makeName(gender),
          passwordHash,
          pick(pool_).url,
          pick(BIOS),
          gender,
          'IQ',
          crypto.randomInt(18, 43),
          seen,
          created,
          seen,
          lv.level,
          lv.xp,
          crypto.randomInt(150, 181),
          pick(CITIES),
          pick(OCCUPATIONS)
        );
      }
      const created_ = await q<{ id: string }>(
        `INSERT INTO users
           (email, display_name, password_hash, avatar_url, bio, gender, country, age,
            last_seen_at, created_at, last_login_at, level, xp, height_cm, city, occupation)
         VALUES ${rows.join(', ')}
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        values
      );
      if (created_.length) {
        await q('INSERT INTO wallets (user_id) SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING', [
          created_.map((row) => row.id),
        ]);
      }
      inserted += created_.length;
      console.log(`[seed] ${gender}: ${Math.min(start + size, missing)}/${missing}`);
    }
  }

  console.log(`[seed] done — inserted ${inserted} accounts (password: ${SEED_PASSWORD})`);
  return inserted;
}

/**
 * Boot hook: tops the community up to SEED_MEMBERS_PER_GENDER (default 10,000) female
 * member accounts when the table is thin, so a fresh database is never a ghost town.
 * Set `SEED_MEMBERS=off` to keep the table exactly as it is.
 */
/**
 * Older seeded rows were created before the discovery card had a city, an
 * occupation and a height. This fills them once, deterministically from the id,
 * so the member list always shows the full card without touching real accounts.
 */
async function backfillDiscoveryCards(): Promise<void> {
  await q(
    `UPDATE users SET
       height_cm = 150 + (abs(hashtext(id::text)) % 31),
       city = (ARRAY['بغداد','البصرة','الموصل','أربيل','النجف','كربلاء',
                     'السليمانية','الأنبار','ديالى','ذي قار','بابل','كركوك'])
              [1 + (abs(hashtext(id::text || 'city')) % 12)],
       occupation = (ARRAY['طالبة','مهندسة','طبيبة','مدرسة','مصممة','محاسبة',
                           'صيدلانية','إعلامية','Free...','ممرضة','محامية','مترجمة'])
              [1 + (abs(hashtext(id::text || 'job')) % 12)]
     WHERE email LIKE $1 AND height_cm IS NULL`,
    [SEED_MARK]
  );
}

/**
 * A batch insert can be cut short (a boot restart, a concurrent top-up), which left
 * a few seeded accounts without their wallet row. Every read that does not create a
 * wallet on demand (the reward center, the profile card) showed them an empty
 * balance, so the boot tops the rows up — `ON CONFLICT DO NOTHING`, so it is free.
 */
async function backfillSeedWallets(): Promise<void> {
  await q(
    `INSERT INTO wallets (user_id)
     SELECT u.id FROM users u
      WHERE u.email LIKE $1
        AND NOT EXISTS (SELECT 1 FROM wallets w WHERE w.user_id = u.id)
     ON CONFLICT DO NOTHING`,
    [SEED_MARK]
  );
}

export async function ensureSeedMembers(): Promise<void> {
  if (process.env.SEED_MEMBERS === 'off') return;
  const perGender = Number(process.env.SEED_MEMBERS_PER_GENDER || 10_000);
  if (!Number.isFinite(perGender) || perGender <= 0) return;
  await backfillDiscoveryCards().catch((error) => {
    console.warn('[seed] discovery backfill skipped', (error as Error).message);
  });
  await backfillSeedWallets().catch((error) => {
    console.warn('[seed] wallet backfill skipped', (error as Error).message);
  });
  const existing = await q<{ count: string }>(
    `SELECT count(*)::text AS count FROM users WHERE email LIKE $1 AND gender = 'female'`,
    [SEED_MARK]
  );
  const have = Number(existing[0]?.count ?? 0);
  if (have >= perGender) return;
  // `seedMembers` subtracts the accounts already in the table itself.
  const inserted = await seedMembers(perGender, ['female']);
  console.log(`[seed] boot top-up inserted ${inserted} member accounts`);
}

async function main() {
  if (process.argv.includes('--clean')) {
    await cleanSeedMembers();
    return;
  }
  await seedMembers(PER_GENDER);
}

// The module is imported by the boot sequence, so the CLI runs only when invoked directly.
const invokedDirectly = process.argv[1]?.replace(/\\/g, '/').endsWith('/seedUsers.ts') ?? false;
if (invokedDirectly) {
  main()
    .catch((err) => {
      console.error('[seed] failed', err);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
