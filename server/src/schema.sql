-- Connect+ database schema (PostgreSQL)
-- All monetary / coin movements are integer coin amounts and are recorded in `transactions`.

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  phone text UNIQUE,
  username text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text,
  avatar_url text,
  bio text,
  gender text,
  country text,
  role text NOT NULL DEFAULT 'user',
  is_admin boolean NOT NULL DEFAULT false,
  is_banned boolean NOT NULL DEFAULT false,
  ban_reason text,
  phone_verified boolean NOT NULL DEFAULT false,
  email_verified boolean NOT NULL DEFAULT false,
  provider text NOT NULL DEFAULT 'password',
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_last_seen_idx ON users (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS users_display_name_idx ON users (lower(display_name));
-- Public profile age, shown on the discovery cards.
ALTER TABLE users ADD COLUMN IF NOT EXISTS age integer;
-- Account gender ('male' | 'female'): set at signup, editable from the profile,
-- and used by the directory filter and the random-call matcher.
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender text;
CREATE INDEX IF NOT EXISTS users_gender_idx ON users (gender);
-- Automated companion account (Lina); hidden from discovery and admin user lists.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_bot boolean NOT NULL DEFAULT false;

-- Accounts are identified by a random numeric ID of 6 to 8 digits (kept in
-- `username`); users no longer choose a username. Each signup gets an unused code.
CREATE OR REPLACE FUNCTION generate_user_code() RETURNS text AS $$
DECLARE
  len integer := 6 + floor(random() * 3)::integer;
  code text;
BEGIN
  LOOP
    code := floor(random() * 9 * power(10, len - 1) + power(10, len - 1))::bigint::text;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM users WHERE username = code);
  END LOOP;
  RETURN code;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE users ALTER COLUMN username SET DEFAULT generate_user_code();
-- 1 to 12 digits: generated codes are 6-8 digits, while a premium ID (sold in
-- the store or set by an admin) may be shorter, e.g. "1", and must survive a boot.
UPDATE users SET username = generate_user_code()
WHERE is_bot = false AND username !~ '^[0-9]{1,12}$';
DROP SEQUENCE IF EXISTS user_code_seq;

-- Public profile data, exposed as a view over `users` so there is a single source of truth.
CREATE OR REPLACE VIEW profiles AS
  SELECT id AS user_id, username, display_name, avatar_url, bio, country, gender,
         last_seen_at, created_at
  FROM users;

CREATE TABLE IF NOT EXISTS wallets (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  earned integer NOT NULL DEFAULT 0,
  spent integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  amount integer NOT NULL,
  balance_after integer NOT NULL,
  ref_type text,
  ref_id uuid,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transactions_user_idx ON transactions (user_id, created_at DESC);
-- A financial effect can be applied at most once per (user, type, reference).
-- NULL references stay distinct, so free-form entries are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS transactions_unique_ref_idx
  ON transactions (user_id, type, ref_id);

CREATE TABLE IF NOT EXISTS friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  UNIQUE (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON friendships (addressee_id, status);

CREATE TABLE IF NOT EXISTS follows (
  follower_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);
CREATE INDEX IF NOT EXISTS follows_following_idx ON follows (following_id);

CREATE TABLE IF NOT EXISTS favorites (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, target_id)
);

CREATE TABLE IF NOT EXISTS blocked_users (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS blocked_users_blocked_idx ON blocked_users (blocked_id);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL DEFAULT 'direct',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS conversation_members_user_idx ON conversation_members (user_id);

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'text',
  attachment_url text,
  attachment_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('voice', 'video')),
  status text NOT NULL DEFAULT 'ringing',
  is_free boolean NOT NULL DEFAULT false,
  rate_per_minute integer NOT NULL DEFAULT 100,
  admin_percent integer NOT NULL DEFAULT 50,
  coins_charged integer NOT NULL DEFAULT 0,
  coins_refunded integer NOT NULL DEFAULT 0,
  duration_seconds integer NOT NULL DEFAULT 0,
  end_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS calls_caller_idx ON calls (caller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS calls_callee_idx ON calls (callee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS calls_active_idx ON calls (status) WHERE status IN ('ringing', 'accepted');

CREATE TABLE IF NOT EXISTS call_participants (
  call_id uuid NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  joined_at timestamptz,
  left_at timestamptz,
  PRIMARY KEY (call_id, user_id)
);

-- One row per reserved (pre-paid) minute of a paid call.
CREATE TABLE IF NOT EXISTS call_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  minute_index integer NOT NULL,
  coins_reserved integer NOT NULL,
  coins_charged integer NOT NULL DEFAULT 0,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  UNIQUE (call_id, minute_index)
);

CREATE TABLE IF NOT EXISTS daily_free_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  attempts_used integer NOT NULL DEFAULT 0,
  voice_used integer NOT NULL DEFAULT 0,
  video_used integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, usage_date)
);

-- Guarantees one free attempt can never be consumed twice for the same call.
CREATE TABLE IF NOT EXISTS free_call_uses (
  call_id uuid PRIMARY KEY REFERENCES calls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- «الاتصال العشوائي»: a member can switch off incoming random matches (privacy);
-- the matcher only pairs two members who both have it on.
ALTER TABLE users ADD COLUMN IF NOT EXISTS random_calls_allowed boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_id uuid NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  coins integer NOT NULL,
  percent integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (call_id)
);

CREATE TABLE IF NOT EXISTS admin_earnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES calls(id) ON DELETE CASCADE UNIQUE,
  coins integer NOT NULL,
  percent integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recharge_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  coins integer NOT NULL,
  bonus_coins integer NOT NULL DEFAULT 0,
  price_iqd integer NOT NULL DEFAULT 0,
  price_usd_cents integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payment_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id uuid REFERENCES recharge_packages(id) ON DELETE SET NULL,
  coins integer NOT NULL,
  amount integer NOT NULL,
  currency text NOT NULL DEFAULT 'IQD',
  provider text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'pending',
  provider_ref text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS payment_orders_user_idx ON payment_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_orders_status_idx ON payment_orders (status, created_at DESC);

CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coins integer NOT NULL,
  amount_iqd integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX IF NOT EXISTS withdrawal_requests_status_idx ON withdrawal_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  details text,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS reports_status_idx ON reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name text NOT NULL DEFAULT 'Administrator',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
-- 'secret' = hash comes from the ADMIN_PASSWORD secret on boot; 'custom' = changed in the panel.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS password_source text NOT NULL DEFAULT 'secret';
-- Optional e-mail the admin signs in with instead of the 'admin' username (seeded from ADMIN_EMAIL).
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS email text;
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_email_key ON admin_users (lower(email));

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  code_hash text NOT NULL,
  purpose text NOT NULL DEFAULT 'register',
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otp_codes_phone_idx ON otp_codes (phone, created_at DESC);

CREATE TABLE IF NOT EXISTS password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier text NOT NULL,
  kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_attempts_identifier_idx ON auth_attempts (identifier, created_at DESC);

-- -------------------------------------------------------------- gift codes
-- Admin-issued redeem codes: the user enters the code and the coins land in the wallet.
CREATE TABLE IF NOT EXISTS gift_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  coins integer NOT NULL CHECK (coins > 0),
  max_uses integer NOT NULL DEFAULT 1 CHECK (max_uses > 0),
  used_count integer NOT NULL DEFAULT 0,
  note text,
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gift_codes_created_idx ON gift_codes (created_at DESC);

CREATE TABLE IF NOT EXISTS gift_code_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_code_id uuid NOT NULL REFERENCES gift_codes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coins integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gift_code_id, user_id)
);

-- ------------------------------------------------------------ avatar frames
-- Store catalog. `kind = 'design'` renders one of the built-in animated SVG frames
-- (keyed by `design`); `kind = 'image'` renders an uploaded transparent PNG/WebP.
CREATE TABLE IF NOT EXISTS avatar_frames (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'design' CHECK (kind IN ('design', 'image')),
  design text,
  image_url text,
  price integer NOT NULL DEFAULT 0 CHECK (price >= 0),
  rarity text NOT NULL DEFAULT 'common',
  duration_days integer NOT NULL DEFAULT 0 CHECK (duration_days >= 0),
  is_rare boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  -- 0 = anyone can buy/equip; 1..5 = an active VIP of at least that tier is required.
  min_vip integer NOT NULL DEFAULT 0 CHECK (min_vip BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS avatar_frames_order_idx ON avatar_frames (sort_order, price);

-- The catalog columns below are written by seed blocks further down (royal and
-- admin entries), so they must exist before those blocks run. Every statement is
-- idempotent and repeated later where the cosmetic catalogue is documented.
ALTER TABLE avatar_frames DROP CONSTRAINT IF EXISTS avatar_frames_kind_check;
ALTER TABLE avatar_frames ADD CONSTRAINT avatar_frames_kind_check
  CHECK (kind IN ('design', 'image', 'video'));
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_url text;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_poster_url text;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_duration_seconds integer NOT NULL DEFAULT 0;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_loop boolean NOT NULL DEFAULT false;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_sound boolean NOT NULL DEFAULT false;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS tier text NOT NULL DEFAULT 'purchasable';

-- One row per (user, frame): permanent when expires_at is NULL.
CREATE TABLE IF NOT EXISTS user_avatar_frames (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  frame_id uuid NOT NULL REFERENCES avatar_frames(id) ON DELETE CASCADE,
  expires_at timestamptz,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, frame_id)
);
CREATE INDEX IF NOT EXISTS user_avatar_frames_user_idx ON user_avatar_frames (user_id);

-- The frame the user currently wears. It is only rendered while the matching
-- user_avatar_frames row exists and has not expired.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_frame_id uuid REFERENCES avatar_frames(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS users_avatar_frame_idx ON users (avatar_frame_id);

INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order)
SELECT * FROM (VALUES
  ('eagle-gold',     'أجنحة النسر الذهبية',   'Golden Eagle Wings',  'design', 'eagle-gold',     5000, 'legendary', 0,  true,  10),
  ('eagle-silver',   'أجنحة النسر الفضية',    'Silver Eagle Wings',  'design', 'eagle-silver',   3000, 'epic',      0,  true,  20),
  ('royal-crown',    'النسر الملكي مع التاج', 'Royal Eagle Crown',   'design', 'royal-crown',    8000, 'vip',       0,  true,  30),
  ('diamond-gold',   'ذهبي مرصع بالألماس',    'Diamond Gold',        'design', 'diamond-gold',   4000, 'legendary', 0,  true,  40),
  ('sports-car',     'سيارة رياضية فخمة',     'Luxury Sports Car',   'design', 'sports-car',     2500, 'rare',      30, true,  50),
  ('racing-led',     'سيارة سباق بأضواء LED', 'Racing LED',          'design', 'racing-led',     2000, 'rare',      30, true,  60),
  ('fire',           'إطار ناري متحرك',       'Animated Fire',       'design', 'fire',           1500, 'epic',      0,  false, 70),
  ('lightning',      'البرق الأزرق',          'Blue Lightning',      'design', 'lightning',      1200, 'rare',      0,  false, 80),
  ('royal-purple',   'ملكي باللون البنفسجي',  'Royal Purple',        'design', 'royal-purple',    900, 'rare',      0,  false, 90),
  ('emerald',        'الزمرد الملكي',         'Royal Emerald',       'design', 'emerald',        1000, 'rare',      0,  false, 100),
  ('aurora',         'الشفق القطبي',          'Aurora',              'design', 'aurora',          700, 'common',    0,  false, 110),
  ('galaxy',         'المجرة',                'Galaxy',              'design', 'galaxy',           0, 'common',    0,  false, 120),
  ('rainbow',        'قوس قزح',               'Rainbow',             'design', 'rainbow',          0, 'common',    0,  false, 130)
) AS seed(slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM avatar_frames);

-- ------------------------------------------------- store sections / cosmetics
-- The store catalog is shared: `category` says where an item is worn.
--   frame    → animated avatar frame (users.avatar_frame_id)
--   id       → badge around the numeric account ID
--   namecard → card behind the display name
--   bubble   → chat message bubble style
--   entry    → animation shown when entering a voice room
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'frame';
CREATE INDEX IF NOT EXISTS avatar_frames_category_idx ON avatar_frames (category, sort_order);
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS min_vip integer NOT NULL DEFAULT 0;

-- The item a user wears in each non-frame category (ownership stays in user_avatar_frames).
CREATE TABLE IF NOT EXISTS user_cosmetics (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category text NOT NULL,
  item_id uuid NOT NULL REFERENCES avatar_frames(id) ON DELETE CASCADE,
  equipped_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category)
);

INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category)
SELECT * FROM (VALUES
  ('id-neon',        'معرّف نيون وردي',        'Neon Pink ID',        'design', 'neon',   800,  'epic',      0, false, 10, 'id'),
  ('id-gold',        'معرّف ذهبي',             'Golden ID',           'design', 'gold',   1200, 'legendary', 0, true,  20, 'id'),
  ('id-blue',        'معرّف أزرق متوهج',       'Glowing Blue ID',     'design', 'blue',   500,  'rare',      0, false, 30, 'id'),
  ('id-fire',        'معرّف ناري',             'Fiery ID',            'design', 'fire',   1500, 'legendary', 0, true,  40, 'id'),
  ('id-diamond',     'معرّف ألماسي',           'Diamond ID',          'design', 'diamond',2000, 'vip',       0, true,  50, 'id'),
  ('card-glass',     'بطاقة اسم شفافة',        'Transparent Name Card','design','glass',  600,  'rare',      0, false, 10, 'namecard'),
  ('card-neon',      'بطاقة نيون',             'Neon Name Card',      'design', 'neon',   900,  'epic',      0, false, 20, 'namecard'),
  ('card-gold',      'بطاقة ذهبية',            'Golden Name Card',    'design', 'gold',   1400, 'legendary', 0, true,  30, 'namecard'),
  ('card-holo',      'بطاقة هولوغرافية',       'Holographic Card',    'design', 'holo',   1800, 'vip',       0, true,  40, 'namecard'),
  ('bubble-glass',   'فقاعة زجاجية',           'Glass Bubble',        'design', 'glass',  500,  'common',    0, false, 10, 'bubble'),
  ('bubble-neon',    'فقاعة نيون',             'Neon Bubble',         'design', 'neon',   700,  'rare',      0, false, 20, 'bubble'),
  ('bubble-gradient','فقاعة متدرجة',           'Gradient Bubble',     'design', 'gradient',900, 'epic',      0, false, 30, 'bubble'),
  ('bubble-fire',    'فقاعة نارية',            'Fiery Bubble',        'design', 'fire',   1500, 'legendary', 0, true,  40, 'bubble'),
  ('entry-rose',     'ورود متساقطة',           'Falling Roses',       'design', 'rose',   600,  'common',    0, false, 10, 'entry'),
  ('entry-lightning','برق الدخول',             'Entry Lightning',     'design', 'lightning',800,'rare',      0, false, 20, 'entry'),
  ('entry-fireworks','ألعاب نارية',            'Fireworks Entry',     'design', 'fireworks',1000,'epic',     0, false, 30, 'entry'),
  ('entry-crown',    'تاج ملكي',               'Royal Crown Entry',   'design', 'crown',  2000, 'legendary', 0, true,  40, 'entry')
) AS seed(slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category)
ON CONFLICT (slug) DO NOTHING;

-- Premium designs added with the 3D cosmetic collection.
INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category)
SELECT * FROM (VALUES
  ('bubble-glass-gold',    'فقاعة زجاجية ذهبية',   'Golden Glass Bubble',  'design', 'glass-gold',  900,  'rare',      0, false, 50, 'bubble'),
  ('bubble-glass-silver',  'فقاعة زجاجية فضية',    'Silver Glass Bubble',  'design', 'glass-silver',800,  'rare',      0, false, 60, 'bubble'),
  ('bubble-royal',         'فقاعة ملكية بنفسجية',  'Royal Purple Bubble',  'design', 'royal',       1200, 'epic',      0, false, 70, 'bubble'),
  ('bubble-eagle',         'فقاعة أجنحة النسر',    'Eagle Wing Bubble',    'design', 'eagle',       2600, 'legendary', 0, true,  80, 'bubble'),
  ('bubble-hearts',        'فقاعة القلوب الوردية', 'Pink Hearts Bubble',   'design', 'hearts',      1000, 'epic',      0, false, 90, 'bubble'),
  ('bubble-stars',         'فقاعة النجوم',         'Star Bubble',          'design', 'stars',       1100, 'epic',      0, false, 100, 'bubble'),
  ('bubble-ice',           'فقاعة ثلجية',          'Ice Bubble',           'design', 'ice',         900,  'rare',      0, false, 110, 'bubble'),
  ('bubble-crimson',       'فقاعة ياقوتية حمراء',  'Crimson Bubble',       'design', 'crimson',     950,  'rare',      0, false, 120, 'bubble'),
  ('bubble-black-gold',    'فقاعة سوداء بإضاءة ذهبية','Black Gold Bubble', 'design', 'black-gold',  2200, 'vip',       0, true,  130, 'bubble'),
  ('card-eagle-gold',      'بطاقة أجنحة النسر الذهبية','Golden Eagle Card','design', 'eagle-gold',  3000, 'legendary', 0, true,  50, 'namecard'),
  ('card-crown',           'بطاقة التاج والألماس', 'Crown Diamond Card',   'design', 'crown',       4000, 'vip',       0, true,  60, 'namecard'),
  ('card-fire',            'بطاقة نارية متحركة',   'Animated Fire Card',   'design', 'fire',        2200, 'legendary', 0, true,  70, 'namecard'),
  ('card-ice',             'بطاقة ثلجية زرقاء',    'Ice Blue Card',        'design', 'ice',         1800, 'epic',      0, false, 80, 'namecard'),
  ('card-purple',          'بطاقة بنفسجية',        'Purple Card',          'design', 'purple',      1400, 'epic',      0, false, 90, 'namecard'),
  ('card-pink',            'بطاقة وردية',          'Pink Card',            'design', 'pink',        1400, 'epic',      0, false, 100, 'namecard'),
  ('card-black-gold',      'بطاقة سوداء فاخرة',    'Black Gold Card',      'design', 'black-gold',  2600, 'vip',       0, true,  110, 'namecard'),
  ('id-crown',             'معرّف التاج الملكي',    'Royal Crown ID',       'design', 'crown',       2500, 'vip',       0, true,  60, 'id'),
  ('id-eagle',             'معرّف أجنحة النسر',    'Eagle Wing ID',        'design', 'eagle',       2800, 'legendary', 0, true,  70, 'id'),
  ('id-glass',             'معرّف زجاجي شفاف',     'Glass ID',             'design', 'glass',       900,  'rare',      0, false, 80, 'id'),
  ('id-flame',             'معرّف اللهب والبرق',   'Flame Lightning ID',   'design', 'flame',       1800, 'epic',      0, false, 90, 'id'),
  ('id-silver',            'معرّف فضي',            'Silver ID',            'design', 'silver',      1400, 'epic',      0, false, 100, 'id'),
  ('id-royal',             'معرّف بنفسجي ملكي',    'Royal Purple ID',      'design', 'royal',       2200, 'legendary', 0, true,  110, 'id')
) AS seed(slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category)
ON CONFLICT (slug) DO NOTHING;

-- Legendary eagle-wing VIP frames. `design` keys map to the animated vector artwork in
-- web/src/components/VipEagleFrame.tsx; `min_vip` is the VIP tier needed to buy/equip.
INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category, min_vip)
SELECT * FROM (VALUES
  ('vip-eagle-royal',    'النسر الملكي الذهبي',    'Royal Gold Eagle',    'design', 'vip-eagle-royal',    12000, 'vip', 0, true, 1, 'frame', 1),
  ('vip-eagle-sapphire', 'النسر الأزرق الملكي',   'Sapphire Eagle',      'design', 'vip-eagle-sapphire', 18000, 'vip', 0, true, 2, 'frame', 2),
  ('vip-eagle-emerald',  'النسر الزمردي',         'Emerald Eagle',       'design', 'vip-eagle-emerald',  22000, 'vip', 0, true, 3, 'frame', 2),
  ('vip-eagle-amethyst', 'النسر البنفسجي الملكي', 'Amethyst Eagle',      'design', 'vip-eagle-amethyst', 26000, 'vip', 0, true, 4, 'frame', 3),
  ('vip-eagle-inferno',  'النسر الناري',          'Inferno Eagle',       'design', 'vip-eagle-inferno',  30000, 'vip', 0, true, 5, 'frame', 3),
  ('vip-eagle-frost',    'النسر الجليدي',         'Frost Eagle',         'design', 'vip-eagle-frost',    36000, 'vip', 0, true, 6, 'frame', 4),
  ('vip-eagle-obsidian', 'النسر الأسود الذهبي',   'Obsidian Gold Eagle', 'design', 'vip-eagle-obsidian', 42000, 'vip', 0, true, 7, 'frame', 4),
  ('vip-eagle-diamond',  'النسر الألماسي',        'Diamond Eagle',       'design', 'vip-eagle-diamond',  60000, 'vip', 0, true, 8, 'frame', 5)
) AS seed(slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category, min_vip)
ON CONFLICT (slug) DO NOTHING;

-- ------------------------------------------------------- premium account IDs
-- Special numeric account IDs sold in the store. Buying one moves its code into
-- `users.username` (still unique across users) and marks the row sold.
CREATE TABLE IF NOT EXISTS premium_ids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  price integer NOT NULL DEFAULT 0 CHECK (price >= 0),
  is_sold boolean NOT NULL DEFAULT false,
  sold_to uuid REFERENCES users(id) ON DELETE SET NULL,
  sold_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS premium_ids_available_idx ON premium_ids (is_sold, price);

INSERT INTO premium_ids (code, price)
SELECT * FROM (VALUES
  ('111111', 5000),
  ('222222', 5000),
  ('555555', 6000),
  ('777777', 8000),
  ('999999', 8000),
  ('123456', 3000)
) AS seed(code, price)
ON CONFLICT (code) DO NOTHING;

-- ------------------------------------------------------------------- gifts
-- Animated gift catalog. `design` renders one of the built-in animated scenes;
-- `video_url` (MP4/WebM uploaded from the admin panel) takes priority when set.
CREATE TABLE IF NOT EXISTS gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  design text,
  video_url text,
  cover_url text,
  price integer NOT NULL DEFAULT 0 CHECK (price >= 0),
  -- NULL = use the global `gift_recipient_percent` setting.
  recipient_percent integer CHECK (recipient_percent BETWEEN 0 AND 100),
  rarity text NOT NULL DEFAULT 'common',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gifts_order_idx ON gifts (sort_order, price);

-- One row per gift sent inside a private chat. `request_id` makes the client's
-- retried request idempotent: a second insert hits the unique index and the
-- original send (charge + earnings) is returned instead of charging twice.
CREATE TABLE IF NOT EXISTS gift_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE RESTRICT,
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  message_id uuid,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coins integer NOT NULL CHECK (coins >= 0),
  recipient_coins integer NOT NULL DEFAULT 0,
  admin_coins integer NOT NULL DEFAULT 0,
  recipient_percent integer NOT NULL DEFAULT 0,
  admin_percent integer NOT NULL DEFAULT 0,
  gift_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (sender_id <> recipient_id)
);
-- How many copies of the same gift one send contains (1 by default).
ALTER TABLE gift_sends ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS gift_sends_sender_idx ON gift_sends (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gift_sends_recipient_idx ON gift_sends (recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gift_sends_conversation_idx ON gift_sends (conversation_id, created_at DESC);

-- Gift messages reference the send so the thread can render the animation.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS gift_send_id uuid REFERENCES gift_sends(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS messages_gift_idx ON messages (gift_send_id) WHERE gift_send_id IS NOT NULL;

-- ----------------------------------------------------------------- gift bag
-- «جنطة الهدايا»: gifts the user already owns. A gift package recharge (or an
-- admin grant) adds rows here; sending one from the bag consumes a copy instead
-- of charging diamonds again.
CREATE TABLE IF NOT EXISTS gift_bag (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, gift_id)
);

-- Admin-defined bundles sold for diamonds in the gift shop. Buying one drops its
-- contents into the buyer's bag, so the gifts can be sent later for free.
CREATE TABLE IF NOT EXISTS gift_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  cover_url text,
  price integer NOT NULL DEFAULT 0 CHECK (price >= 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gift_packages_order_idx ON gift_packages (sort_order, price);

CREATE TABLE IF NOT EXISTS gift_package_items (
  package_id uuid NOT NULL REFERENCES gift_packages(id) ON DELETE CASCADE,
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE RESTRICT,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  PRIMARY KEY (package_id, gift_id)
);

-- One row per package recharge (or admin grant). `request_id` makes a retried
-- purchase idempotent, so a double tap can never charge twice.
CREATE TABLE IF NOT EXISTS gift_package_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id uuid NOT NULL REFERENCES gift_packages(id) ON DELETE RESTRICT,
  coins integer NOT NULL DEFAULT 0,
  gift_count integer NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'purchase',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gift_package_purchases_user_idx
  ON gift_package_purchases (user_id, created_at DESC);

-- «إعلانات الغرفة»: horizontal banner ads the administration adds for the room
-- stage. Each ad sells one gift for diamonds and drops it into the buyer's gift
-- bag. The list rotates one ad per Baghdad day, so the featured gift changes
-- daily and no gift repeats until every active ad has had its turn.
CREATE TABLE IF NOT EXISTS room_ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  price integer NOT NULL DEFAULT 0 CHECK (price >= 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_ads_order_idx ON room_ads (sort_order, created_at);

-- One row per ad purchase. `request_id` makes a retried tap idempotent, so a
-- double tap can never charge twice.
CREATE TABLE IF NOT EXISTS room_ad_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  ad_id uuid REFERENCES room_ads(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE RESTRICT,
  price integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_ad_purchases_user_idx
  ON room_ad_purchases (user_id, created_at DESC);

-- Starter bundles, only when the admin has not created any package yet.
INSERT INTO gift_packages (name, name_en, description, price, sort_order)
SELECT * FROM (VALUES
  ('باقة الحب',      'Love Bundle',   'بوسة حب ×5 ووردة حمراء ×3 تدخل جنطتك فوراً', 3000,  10),
  ('باقة الفخامة',   'Luxury Bundle', 'سيارة ذهبية ×1 وماسة ×2 في جنطة هداياك',     15000, 20),
  ('باقة النجوم',    'Stars Bundle',  'تنين الأسطورة ×1 وتاج ملكي ×1 لجنطتك',        9000, 30)
) AS seed(name, name_en, description, price, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM gift_packages);

INSERT INTO gift_package_items (package_id, gift_id, quantity)
SELECT p.id, g.id, seed.quantity
FROM (VALUES
  ('باقة الحب', 'kiss-love', 5),
  ('باقة الحب', 'roses', 3),
  ('باقة الفخامة', 'golden-car', 1),
  ('باقة الفخامة', 'diamond', 2),
  ('باقة النجوم', 'legend-dragon', 1),
  ('باقة النجوم', 'royal-crown', 1)
) AS seed(package_name, gift_slug, quantity)
JOIN gift_packages p ON p.name = seed.package_name
JOIN gifts g ON g.slug = seed.gift_slug
WHERE NOT EXISTS (SELECT 1 FROM gift_package_items)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------- earnings wallet
-- Independent wallet for gift earnings. Coins here are profit, not spendable
-- balance: available can be withdrawn, pending is held by an open request.
CREATE TABLE IF NOT EXISTS profit_wallets (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  total_earned integer NOT NULL DEFAULT 0,
  available integer NOT NULL DEFAULT 0 CHECK (available >= 0),
  pending integer NOT NULL DEFAULT 0 CHECK (pending >= 0),
  withdrawn integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS profit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  amount integer NOT NULL,
  balance_after integer NOT NULL,
  ref_type text,
  ref_id uuid,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profit_transactions_user_idx ON profit_transactions (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS profit_transactions_unique_ref_idx
  ON profit_transactions (user_id, type, ref_id);

-- Withdrawals can come from the spendable coin wallet ('coins') or from gift
-- earnings ('profit'). `amount` is the payout in the chosen currency.
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'coins';
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'IQD';
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'manual';
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS payout_details text NOT NULL DEFAULT '';
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS amount numeric NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS withdrawal_requests_user_idx ON withdrawal_requests (user_id, created_at DESC);

INSERT INTO gifts (slug, name, name_en, description, design, price, rarity, sort_order)
SELECT * FROM (VALUES
  ('sports-car',   'سيارة رياضية فخمة',  'Luxury Sports Car',  'سيارة خارقة تنطلق وسط أضواء النيون', 'sports-car',   5000,  'epic',      10),
  ('golden-car',   'سيارة ذهبية',        'Golden Supercar',    'سيارة من ذهب خالص تلمع تحت الأضواء',  'golden-car',   8000,  'legendary', 20),
  ('private-jet',  'طائرة خاصة',         'Private Jet',        'طائرة خاصة تحلق بين الغيوم',          'private-jet',  12000, 'legendary', 30),
  ('royal-yacht',  'يخت ملكي',           'Royal Yacht',        'يخت فاخر يبحر على أمواج ذهبية',       'royal-yacht',  15000, 'vip',       40),
  ('royal-crown',  'تاج ملكي',           'Royal Crown',        'تاج مرصع بالجواهر يتلألأ',            'royal-crown',  3000,  'epic',      50),
  ('roses',        'باقة ورود متحركة',   'Animated Roses',     'باقة ورود حمراء تتطاير بتلاتها',      'roses',        500,   'common',    60),
  ('golden-lion',  'أسد ذهبي',           'Golden Lion',        'أسد من ذهب بزئير يهز المكان',         'golden-lion',  6000,  'legendary', 70),
  ('golden-eagle', 'نسر بأجنحة ذهبية',   'Golden Eagle',       'نسر يحلق بأجنحة من ذهب',              'golden-eagle', 7000,  'legendary', 80),
  ('diamond',      'ألماس وماسات',       'Diamonds',           'ماسة دوارة تنشر ألوان الطيف',         'diamond',      2000,  'rare',      90),
  ('treasure',     'صندوق كنوز',         'Treasure Chest',     'صندوق كنز ينفتح على بريق الذهب',      'treasure',     4000,  'epic',      100),
  ('hearts',       'قلوب متحركة',        'Floating Hearts',    'موجة من القلوب المتطايرة',            'hearts',       300,   'common',    110),
  ('legend-dragon','التنين الأسطوري',     'Legendary Dragon',   'تنين أسطوري بلهب بنفسجي',             'legend-dragon',25000, 'vip',       120)
) AS seed(slug, name, name_en, description, design, price, rarity, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM gifts);

-- Default cover artwork for every gift (admins can replace it per gift from the panel).
-- Country-flag gifts (`design = 'flag:*'`) keep a NULL cover so the client draws
-- their animated flag scene instead of this artwork.
UPDATE gifts SET cover_url = 'https://media.base44.com/images/public/6addb0a6b0689d303ed3a495/0f0338134_file_000000007c54821081a33f6e0657af7c.png'
WHERE cover_url IS NULL AND (design IS NULL OR design NOT LIKE 'flag:%');

-- «متجر اليومي» sells a real rose bouquet: its own photographic artwork, applied
-- only while the gift still carries the shared default cover, so an admin upload
-- is never overwritten on boot.
UPDATE gifts SET cover_url = '/store/daily-gift.jpg'
WHERE slug = 'roses'
  AND (cover_url IS NULL OR cover_url LIKE '%0f0338134_file_000000007c54821081a33f6e0657af7c%');

-- Romantic photo gifts: real artwork bundled in web/public/gifts (`design = 'photo'`
-- makes the sent animation show the photo itself instead of a built-in scene).
INSERT INTO gifts (slug, name, name_en, description, design, cover_url, price, rarity, sort_order)
SELECT * FROM (VALUES
  ('kiss-heart-balloon', 'بوسة وبالون قلب',    'Kiss with a Heart Balloon', 'بوسة رومانسية مع بالون قلب أحمر',  'photo', '/gifts/kiss-1.jpg',   800, 'rare',  200),
  ('kiss-on-lips',       'بوسة على الشفايف',   'Kiss on the Lips',          'بوسة رومانسية على الشفايف',        'photo', '/gifts/kiss-2.jpg',  1200, 'epic',  210),
  ('kiss-monochrome',    'بوسة أبيض وأسود',    'Black & White Kiss',        'لحظة بوسة بلمسة أبيض وأسود',       'photo', '/gifts/kiss-3.jpg',  1000, 'rare',  220),
  ('kiss-closeup',       'بوسة قريبة',         'Close-up Kiss',             'لقطة قريبة لبوسة حب',              'photo', '/gifts/kiss-4.jpg',  1500, 'epic',  230),
  ('kiss-leather',       'بوسة بالجاكيت الأسود','Leather Jacket Kiss',       'بوسة بالهواء الطلق',               'photo', '/gifts/kiss-5.jpg',  1200, 'rare',  240),
  ('kiss-cozy',          'بوسة بالبيت',        'Cozy Kiss',                 'بوسة رومانسية جوّا البيت',          'photo', '/gifts/kiss-6.jpg',   900, 'common',250),
  ('kiss-embrace',       'عناق وبوسة',         'Embrace & Kiss',            'عناق دافي مع بوسة',                'photo', '/gifts/kiss-7.jpg',  1300, 'rare',  260),
  ('kiss-forest',        'بوسة بالغابة',       'Forest Kiss',               'بوسة بين أشجار الغابة',            'photo', '/gifts/kiss-8.jpg',  1100, 'rare',  270),
  ('kiss-love',          'بوسة حب',            'Love Kiss',                 'بوسة حب صادقة',                    'photo', '/gifts/kiss-9.jpg',  1000, 'rare',  280),
  ('kiss-sunset',        'بوسة عند الغروب',    'Sunset Kiss',               'بوسة ذهبية وقت الغروب',            'photo', '/gifts/kiss-10.jpg', 2000, 'epic',  290)
) AS seed(slug, name, name_en, description, design, cover_url, price, rarity, sort_order)
ON CONFLICT (slug) DO NOTHING;

-- Starter «إعلانات الغرفة»: three banners, only when the admin has added none.
-- Prices follow the gift's own price; the rail rotates one per Baghdad day.
INSERT INTO room_ads (title, gift_id, price, sort_order)
SELECT seed.title, g.id, g.price, seed.sort_order
FROM (VALUES
  ('هدية اليوم — ورود متحركة', 'roses',       10),
  ('تاج ملكي لجنطتك',          'royal-crown', 20),
  ('سيارة ذهبية',              'golden-car',  30)
) AS seed(title, gift_slug, sort_order)
JOIN gifts g ON g.slug = seed.gift_slug
WHERE NOT EXISTS (SELECT 1 FROM room_ads);

-- ---------------------------------------------------------------- settings
INSERT INTO app_settings (key, value) VALUES
  ('gifts_enabled', 'true'::jsonb),
  ('gift_recipient_percent', '60'::jsonb),
  ('gift_admin_percent', '40'::jsonb),
  ('gift_announcements_enabled', 'true'::jsonb),
  ('gift_announcement_duration', '5'::jsonb),
  ('gift_announcement_effects', 'true'::jsonb),
  ('gift_announcement_color', '"#ff2d2d"'::jsonb),
  ('gift_announcement_glow', '"#ffd45e"'::jsonb),
  ('gift_announcement_scope', '"all"'::jsonb),
  ('gift_announcement_gift_ids', '[]'::jsonb),
  ('gift_announcement_rarity_effects', '{"common":"light","rare":"medium","epic":"strong","legendary":"strong","vip":"strong"}'::jsonb),
  ('profile_show_balances', 'true'::jsonb),
  ('level_up_effects', 'true'::jsonb),
  ('coin_to_usd_rate', '0.001'::jsonb),
  ('voice_price', '100'::jsonb),
  ('video_price', '100'::jsonb),
  ('paid_calls_enabled', 'true'::jsonb),
  ('free_calls_enabled', 'true'::jsonb),
  ('free_calls_per_day', '5'::jsonb),
  ('free_calls_shared', 'true'::jsonb),
  ('free_calls_exempt_user_ids', '[]'::jsonb),
  ('admin_percent', '50'::jsonb),
  ('host_percent', '50'::jsonb),
  ('min_withdrawal_coins', '1000'::jsonb),
  ('coin_to_iqd_rate', '5'::jsonb),
  ('app_name', '"يلا فون"'::jsonb),
  ('support_contact', '"support@connectplus.app"'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO recharge_packages (name, coins, bonus_coins, price_iqd, price_usd_cents, sort_order)
SELECT * FROM (VALUES
  ('Starter', 500, 0, 2500, 199, 1),
  ('Popular', 1200, 200, 5000, 399, 2),
  ('Pro', 2500, 500, 10000, 799, 3),
  ('Elite', 6000, 1500, 25000, 1999, 4)
) AS seed(name, coins, bonus_coins, price_iqd, price_usd_cents, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM recharge_packages);

-- ---------------------------------------------------------------- chat rooms
CREATE TABLE IF NOT EXISTS rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  cover_url text,
  rules text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Room owner, animated stage design and shared music track.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES users(id) ON DELETE SET NULL;
-- Who created the room through the app (one user-created room per account).
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS background text NOT NULL DEFAULT 'fire';
-- Mic seat design chosen from the admin panel (transparent variants + accent color).
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS mic_style text NOT NULL DEFAULT 'glass';
ALTER TABLE rooms ALTER COLUMN mic_style SET DEFAULT 'glass';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS mic_color text NOT NULL DEFAULT '#ff3b0f';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS music_url text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS country text NOT NULL DEFAULT 'العراق';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'العربية';
-- The room's public ID is its owner's account ID (one number for both).
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS code text;
-- The room's own profile picture (the round photo in the stage header); the
-- cover behind the stage stays a separate image.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS avatar_url text;
-- The room ID follows the owner's (or creator's) current account ID, so the
-- profile and the room never show two different numbers — unless the room ID was
-- pinned on its own (code_pinned), e.g. rooms 2 and 3 of one owner.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS code_pinned boolean NOT NULL DEFAULT false;
UPDATE rooms r SET code = u.username FROM users u
WHERE u.id = COALESCE(r.owner_id, r.created_by) AND r.code_pinned = false
  AND r.code IS DISTINCT FROM u.username;

-- Delegated room staff: 'admin' runs the room, 'supervisor' moderates mics and chat.
CREATE TABLE IF NOT EXISTS room_roles (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin', 'supervisor')),
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

-- One row per microphone seat. `position` is the seat order the admin arranges;
-- `user_id` is the occupant, cleared automatically when that account is deleted.
CREATE TABLE IF NOT EXISTS room_mics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  position integer NOT NULL,
  label text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'speaker',
  is_locked boolean NOT NULL DEFAULT false,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE room_mics ADD COLUMN IF NOT EXISTS muted boolean NOT NULL DEFAULT false;
-- Minutes of room XP already paid for the current occupancy of this seat.
ALTER TABLE room_mics ADD COLUMN IF NOT EXISTS xp_minutes integer NOT NULL DEFAULT 0;
-- «إعادة الترتيب الافتراضي»: the order the seats were created in. `position` is the
-- order the admin arranges, so the default order needs its own immutable value.
ALTER TABLE room_mics ADD COLUMN IF NOT EXISTS default_position integer;
UPDATE room_mics SET default_position = position WHERE default_position IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS room_mics_position_uidx ON room_mics (room_id, position);
CREATE INDEX IF NOT EXISTS room_mics_user_idx ON room_mics (user_id);

-- A seat changing hands starts a fresh XP session for the new occupant.
CREATE OR REPLACE FUNCTION room_mics_reset_xp_minutes() RETURNS trigger AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    NEW.xp_minutes := 0;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS room_mics_xp_reset ON room_mics;
CREATE TRIGGER room_mics_xp_reset
BEFORE UPDATE ON room_mics
FOR EACH ROW EXECUTE FUNCTION room_mics_reset_xp_minutes();

-- Room level (1..100) is a pure function of this XP: only real activity inside
-- the room earns it (an accepted chat message, or a full minute on a mic while
-- connected). The level decides how many mic seats the room has.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS level_xp integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS room_xp_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('chat', 'mic_minute')),
  -- Chat: the message id. Mic minute: "<mic id>:<session epoch>:<minute>".
  ref_id text NOT NULL,
  xp integer NOT NULL CHECK (xp >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, kind, ref_id)
);
CREATE INDEX IF NOT EXISTS room_xp_events_room_idx ON room_xp_events (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS room_xp_events_chat_idx ON room_xp_events (room_id, kind, user_id, created_at DESC);

-- Room chat: the message list inside a voice room. A row with `type = 'gift'`
-- points at the gift send so the client can replay the gift animation.
CREATE TABLE IF NOT EXISTS room_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'text',
  gift_send_id uuid REFERENCES gift_sends(id) ON DELETE SET NULL,
  -- Administrative announcement: only an official admin position can post one.
  is_announcement boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE room_messages ADD COLUMN IF NOT EXISTS is_announcement boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS room_messages_room_idx ON room_messages (room_id, created_at DESC);

-- ============================================================================
-- Room cup & gold profit sharing
-- ----------------------------------------------------------------------------
-- Every gift sent inside a room writes one ledger row: the gold the sender spent
-- and how it splits between the room owner and the general administration.
-- `gift_send_id` is unique, so a retried send can never split (or pay) twice.
-- A reversed (refunded/cancelled) row stays for auditing but is excluded from
-- the owner payout and from the competition ranking.
ALTER TABLE gift_sends ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES rooms(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS gift_sends_room_idx ON gift_sends (room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS room_cup_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_send_id uuid NOT NULL UNIQUE REFERENCES gift_sends(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coins integer NOT NULL CHECK (coins >= 0),
  owner_coins integer NOT NULL DEFAULT 0 CHECK (owner_coins >= 0),
  admin_coins integer NOT NULL DEFAULT 0 CHECK (admin_coins >= 0),
  owner_percent integer NOT NULL DEFAULT 50,
  admin_percent integer NOT NULL DEFAULT 50,
  status text NOT NULL DEFAULT 'settled' CHECK (status IN ('settled', 'reversed')),
  reversed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (owner_coins + admin_coins = coins)
);
CREATE INDEX IF NOT EXISTS room_cup_ledger_room_idx ON room_cup_ledger (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS room_cup_ledger_owner_idx ON room_cup_ledger (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS room_cup_ledger_sender_idx ON room_cup_ledger (sender_id, created_at DESC);

-- One competition per room at a time; the partial unique index is what enforces it.
CREATE TABLE IF NOT EXISTS room_cup_competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period IN ('daily', 'weekly', 'monthly')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS room_cup_competitions_open_uidx
  ON room_cup_competitions (room_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS room_cup_competitions_due_idx ON room_cup_competitions (status, ends_at);

CREATE TABLE IF NOT EXISTS room_cup_winners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES room_cup_competitions(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  rank integer NOT NULL CHECK (rank BETWEEN 1 AND 3),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coins bigint NOT NULL DEFAULT 0,
  prize integer NOT NULL DEFAULT 0 CHECK (prize >= 0),
  awarded boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (competition_id, rank),
  UNIQUE (competition_id, user_id)
);
CREATE INDEX IF NOT EXISTS room_cup_winners_room_idx ON room_cup_winners (room_id, created_at DESC);

-- Defaults for the cup settings; an existing value is never overwritten.
INSERT INTO app_settings (key, value) VALUES
  ('cup_enabled', 'true'::jsonb),
  ('cup_owner_percent', '50'::jsonb),
  ('cup_period', '"weekly"'::jsonb),
  ('cup_prize_1', '5000'::jsonb),
  ('cup_prize_2', '2000'::jsonb),
  ('cup_prize_3', '1000'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- A starter room (with 15 seats: 3 rows of 5) so the feature is usable right
-- away. Seeded only when no room exists yet, so a room the admin deletes never
-- comes back.
WITH created AS (
  INSERT INTO rooms (name, description, rules, sort_order)
  SELECT 'الخدمة العملاء الرسمية', 'الغرفة الرسمية للخدمة العملاء — خذ مايك وتحدّث مع الفريق',
         'احترم الجميع ولا تخرج عن الآداب العامة', 10
  WHERE NOT EXISTS (SELECT 1 FROM rooms)
  RETURNING id
)
INSERT INTO room_mics (room_id, position, default_position, label, kind)
SELECT created.id, seat.position, seat.position, labels.label, CASE WHEN seat.position = 1 THEN 'host' ELSE 'speaker' END
FROM created
CROSS JOIN generate_series(1, 15) AS seat(position)
CROSS JOIN LATERAL (
  SELECT CASE WHEN seat.position = 1 THEN 'المايك الرئيسي' ELSE 'مايك ' || seat.position END AS label
) AS labels;

-- The starter room is a 15-seat stage; top it up once if an older checkout left
-- it with fewer seats (rooms the admin deliberately trimmed are left alone).
WITH starter AS (
  SELECT id FROM rooms WHERE name = 'الخدمة العملاء الرسمية' ORDER BY created_at ASC LIMIT 1
), missing AS (
  SELECT starter.id AS room_id, seat.position
  FROM starter
  CROSS JOIN generate_series(1, 15) AS seat(position)
  WHERE NOT EXISTS (
    SELECT 1 FROM room_mics m WHERE m.room_id = starter.id AND m.position = seat.position
  )
  AND (SELECT count(*) FROM room_mics m WHERE m.room_id = starter.id) < 15
)
INSERT INTO room_mics (room_id, position, default_position, label, kind)
SELECT room_id, position, position, 'مايك ' || position, 'speaker' FROM missing;

-- ============================================================================
-- Official ranks & daily boxes
-- ----------------------------------------------------------------------------
-- A rank is granted by the administration only. A user wears one active rank
-- at a time (senior-management positions included); `user_ranks` keeps the full
-- history, so a revoked or expired rank is never lost. Every daily box claim is
-- keyed by the Baghdad calendar date, so a retried request or a device in
-- another timezone can never pay twice.
CREATE TABLE IF NOT EXISTS ranks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name_ar text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  -- 'rank' = one of the five official ranks; 'position' = a senior-management job.
  kind text NOT NULL DEFAULT 'rank',
  tier integer NOT NULL DEFAULT 1,
  -- Authority level: a manager can never grant a rank at or above their own power.
  power integer NOT NULL DEFAULT 10,
  description text NOT NULL DEFAULT '',
  daily_coins integer NOT NULL DEFAULT 0 CHECK (daily_coins >= 0),
  commission_percent integer NOT NULL DEFAULT 0 CHECK (commission_percent BETWEEN 0 AND 100),
  color text NOT NULL DEFAULT '#ffc107',
  badge_image_url text,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  duration_days integer NOT NULL DEFAULT 0 CHECK (duration_days >= 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_ranks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rank_key text NOT NULL REFERENCES ranks(key) ON DELETE CASCADE,
  granted_by_admin uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  granted_by_user uuid REFERENCES users(id) ON DELETE SET NULL,
  note text,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz
);
-- One active rank per user; expired rows are deactivated before the next grant.
CREATE UNIQUE INDEX IF NOT EXISTS user_ranks_active_uidx ON user_ranks (user_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS user_ranks_rank_idx ON user_ranks (rank_key, is_active);

CREATE TABLE IF NOT EXISTS rank_boxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rank_key text NOT NULL REFERENCES ranks(key) ON DELETE CASCADE,
  name text NOT NULL,
  coins integer NOT NULL DEFAULT 0 CHECK (coins >= 0),
  -- [{ "type": "coins", "amount": 5000 }, { "type": "cosmetic", "itemId": "<uuid>" }]
  extras jsonb NOT NULL DEFAULT '[]'::jsonb,
  image_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rank_boxes_rank_uidx ON rank_boxes (rank_key);

CREATE TABLE IF NOT EXISTS rank_box_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  box_id uuid REFERENCES rank_boxes(id) ON DELETE SET NULL,
  rank_key text NOT NULL,
  claim_date date NOT NULL,
  coins integer NOT NULL DEFAULT 0,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One box per user per Baghdad day, enforced by the database itself.
CREATE UNIQUE INDEX IF NOT EXISTS rank_box_claims_day_uidx ON rank_box_claims (user_id, claim_date);
CREATE INDEX IF NOT EXISTS rank_box_claims_rank_idx ON rank_box_claims (rank_key, claim_date DESC);

CREATE TABLE IF NOT EXISTS rank_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_kind text NOT NULL DEFAULT 'admin',
  actor_id uuid,
  actor_name text NOT NULL DEFAULT '',
  action text NOT NULL,
  target_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  rank_key text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rank_audit_created_idx ON rank_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS rank_audit_user_idx ON rank_audit (target_user_id, created_at DESC);

-- The official catalog: five ranks plus the five senior-management positions.
-- ON CONFLICT DO NOTHING keeps every edit the administration makes in the panel.
INSERT INTO ranks (key, name_ar, name_en, kind, tier, power, description, daily_coins, commission_percent, color, permissions, sort_order)
SELECT * FROM (VALUES
  ('new_user', 'المستخدم الجديد', 'New User', 'rank', 1, 10,
   'صلاحيات المستخدم الأساسية فقط', 50000, 0, '#ffc107', '[]'::jsonb, 10),
  ('support', 'خدمة العملاء الرسمية', 'Official Customer Service', 'rank', 2, 20,
   'استقبال طلبات المستخدمين ومتابعة الشكاوى والاستفسارات', 100000, 0, '#3b82f6',
   '["support_tickets","view_users"]'::jsonb, 20),
  ('rooms_manager', 'إدارة غرف الأنشطة', 'Activity Rooms Management', 'rank', 3, 30,
   'إدارة غرف المسابقات والفعاليات وتنظيم الجوائز', 150000, 0, '#a855f7',
   '["manage_rooms","manage_events"]'::jsonb, 30),
  ('recharge_agent', 'وكيل الشحن الرسمي', 'Official Recharge Agent', 'rank', 4, 40,
   'لوحة الوكيل وطلبات الشحن والأرباح والعمولات', 200000, 5, '#22c55e',
   '["agent_panel","view_recharge_orders"]'::jsonb, 40),
  ('senior_admin', 'الإدارة العليا', 'Senior Management', 'rank', 5, 50,
   'الرتبة الخامسة — مناصب إدارية مستقلة', 0, 0, '#ef4444', '[]'::jsonb, 50),
  ('room_supervisor', 'مشرف غرف', 'Room Supervisor', 'position', 5, 55,
   'إدارة الغرف والمستخدمين', 250000, 0, '#a855f7',
   '["manage_rooms","support_tickets","view_users"]'::jsonb, 60),
  ('general_supervisor', 'مشرف عام', 'General Supervisor', 'position', 5, 65,
   'الإشراف العام والمتابعة', 300000, 0, '#22c55e',
   '["manage_rooms","support_tickets","view_users","view_recharge_orders"]'::jsonb, 70),
  ('general_manager', 'مدير عام', 'General Manager', 'position', 5, 75,
   'إدارة شاملة للتطبيق', 400000, 0, '#ef4444',
   '["manage_rooms","manage_events","support_tickets","view_users","view_recharge_orders","manage_boxes"]'::jsonb, 80),
  ('super_admin', 'سوبر أدمن', 'Super Admin', 'position', 5, 100,
   'صلاحيات كاملة على النظام', 500000, 0, '#3b82f6', '["*"]'::jsonb, 90),
  ('official_admin', 'إداري رسمي', 'Official Admin', 'position', 5, 85,
   'إدارة النظام والمحتوى والرتب', 350000, 0, '#f4b942',
   '["manage_ranks","manage_boxes","manage_users","manage_rooms","manage_events","support_tickets","view_users","view_recharge_orders"]'::jsonb, 100),
  -- The four roles of the permission tiers (see `server/src/permissionCatalog.ts`).
  -- Their bundles are the same ones the admin panel's «preset» buttons grant.
  ('official_staff', 'موظف رسمي', 'Official Staff', 'rank', 3, 35,
   'الدعم والمستخدمون والغرف والتقارير', 150000, 0, '#38bdf8',
   '["support_tickets","view_users","manage_reports","manage_rooms","manage_music","view_reports"]'::jsonb, 45),
  ('agency_staff', 'موظف وكالة', 'Agency Staff', 'rank', 4, 38,
   'موظف يعمل داخل وكالة شحن أو وكالة مضيفين', 120000, 2, '#14b8a6',
   '["agent_panel","view_recharge_orders"]'::jsonb, 46),
  ('host_agent', 'وكيل المضيفين', 'Official Host Agent', 'rank', 4, 42,
   'وكالة مضيفين: إدارة المضيفين وأرباحهم', 200000, 5, '#f472b6',
   '["agent_panel","manage_host_agents","manage_host_earnings","view_users"]'::jsonb, 47),
  ('admin_staff', 'أدمن رسمي', 'Official Admin Staff', 'position', 5, 88,
   'المال والهدايا والمستويات والألعاب', 350000, 0, '#a855f7',
   '["manage_balances","manage_withdrawals","manage_gifts","manage_gift_packages","manage_gift_announcements","manage_lucky_gifts","manage_vip","manage_user_levels","manage_royal","manage_love","manage_games","manage_families","view_reports","manage_users"]'::jsonb, 105)
) AS seed(key, name_ar, name_en, kind, tier, power, description, daily_coins, commission_percent, color, permissions, sort_order)
ON CONFLICT (key) DO NOTHING;

-- One daily box per rank, starting with the official daily reward.
INSERT INTO rank_boxes (rank_key, name, coins)
SELECT r.key, 'بوكس ' || r.name_ar, r.daily_coins
FROM ranks r
ON CONFLICT (rank_key) DO NOTHING;

-- ============================================================================
-- Levels (XP) & VIP — two independent systems
-- ----------------------------------------------------------------------------
-- LEVEL is driven by XP only. XP is written by `xp_events`, whose unique
-- (user, kind, ref) index makes every real operation count exactly once: a
-- replayed webhook, a retried gift request or the same chat message can never
-- award twice. VIP is a paid/granted subscription kept in `user_vips` and has
-- no effect on XP or on the level. Both are fully configurable from the admin
-- panel.
ALTER TABLE users ADD COLUMN IF NOT EXISTS xp bigint NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS level integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS levels (
  level integer PRIMARY KEY CHECK (level BETWEEN 1 AND 100),
  name_ar text NOT NULL DEFAULT '',
  name_en text NOT NULL DEFAULT '',
  -- Total XP needed to reach this level (level 1 = 0).
  xp_required bigint NOT NULL DEFAULT 0 CHECK (xp_required >= 0),
  reward_coins integer NOT NULL DEFAULT 0 CHECK (reward_coins >= 0),
  badge_color text NOT NULL DEFAULT '#ffd75e',
  badge_image_url text,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO levels (level, name_ar, name_en, xp_required, reward_coins)
SELECT n,
       'المستوى ' || n,
       'Level ' || n,
       COALESCE((SELECT SUM(100 + (k - 2) * 40) FROM generate_series(2, n) AS k), 0),
       CASE WHEN n % 10 = 0 THEN 5000 WHEN n % 5 = 0 THEN 1500 ELSE 0 END
FROM generate_series(1, 100) AS n
ON CONFLICT (level) DO NOTHING;

-- Every level ships its own royal badge artwork (web/public/levels, served by the web
-- app and by the API at the same path for the Android shell). Admins can override any.
UPDATE levels
   SET badge_image_url = '/levels/level-' || level || '.png'
 WHERE badge_image_url IS NULL OR badge_image_url = '';

CREATE TABLE IF NOT EXISTS xp_settings (
  key text PRIMARY KEY,
  value integer NOT NULL DEFAULT 0 CHECK (value >= 0),
  description text NOT NULL DEFAULT ''
);

INSERT INTO xp_settings (key, value, description)
SELECT * FROM (VALUES
  ('daily_activity', 50, 'XP يمنح مرة واحدة في اليوم عند أول نشاط'),
  ('recharge_per_100', 20, 'XP لكل 100 ماس يتم شحنها بعد تأكيد الدفع'),
  ('gift_per_100', 25, 'XP لكل 100 ماس من قيمة الهدية المرسلة'),
  ('chat_message', 2, 'XP لكل رسالة دردشة محفوظة على الخادم'),
  ('chat_daily_cap', 100, 'أقصى XP يومي من رسائل الدردشة'),
  ('achievement', 100, 'XP افتراضي للإنجاز أو المهمة المحققة'),
  ('daily_xp_cap', 3000, 'أقصى نقاط يكسبها المستخدم في اليوم الواحد (0 = بلا حد) — تتجدد كل يوم بغداد'),
  ('game_play', 20, 'نقاط عند إتمام مباراة لعبة'),
  ('game_win', 60, 'نقاط عند الفوز بمباراة لعبة'),
  ('mic_task_minutes', 30, 'دقائق المايك المطلوبة لإنجاز مهمة الغرفة'),
  ('mic_task_xp', 800, 'نقاط تُمنح عند إنجاز مهمة المايك')
) AS seed(key, value, description)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS xp_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  ref_id text NOT NULL,
  xp integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One award per real operation. This is the anti-double-count guard.
CREATE UNIQUE INDEX IF NOT EXISTS xp_events_unique_idx ON xp_events (user_id, kind, ref_id);
CREATE INDEX IF NOT EXISTS xp_events_user_idx ON xp_events (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS level_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level integer NOT NULL,
  xp bigint NOT NULL,
  reward_coins integer NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'xp',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS level_history_user_idx ON level_history (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS level_history_created_idx ON level_history (created_at DESC);

-- Admin-granted level. While `level_granted` is set the account keeps that level
-- even if XP awards arrive; `users.level` is always the effective level every
-- screen reads. Revoking clears both and recomputes the level from XP.
ALTER TABLE users ADD COLUMN IF NOT EXISTS level_granted integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS level_before_grant integer;

-- Every grant / revoke, with the admin who did it, the before/after levels and
-- the optional reason. This is the admin-side audit trail.
CREATE TABLE IF NOT EXISTS level_grant_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  admin_id uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  admin_name text NOT NULL DEFAULT '',
  action text NOT NULL CHECK (action IN ('grant', 'revoke')),
  previous_level integer NOT NULL,
  new_level integer NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS level_grant_log_created_idx ON level_grant_log (created_at DESC);
CREATE INDEX IF NOT EXISTS level_grant_log_user_idx ON level_grant_log (user_id, created_at DESC);

-- Server-side permission for changing user levels. The general admin keeps it;
-- any other admin account only gets it when the general admin enables it.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS can_manage_levels boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS vip_tiers (
  tier integer PRIMARY KEY CHECK (tier BETWEEN 1 AND 5),
  name_ar text NOT NULL DEFAULT '',
  name_en text NOT NULL DEFAULT '',
  price_coins integer NOT NULL DEFAULT 0 CHECK (price_coins >= 0),
  duration_days integer NOT NULL DEFAULT 30 CHECK (duration_days > 0),
  color text NOT NULL DEFAULT '#ffd75e',
  badge_image_url text,
  frame_image_url text,
  bubble_image_url text,
  title_ar text NOT NULL DEFAULT '',
  title_en text NOT NULL DEFAULT '',
  perks jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO vip_tiers (tier, name_ar, name_en, price_coins, duration_days, color, title_ar, title_en, perks, sort_order)
SELECT * FROM (VALUES
  (1, 'VIP 1', 'VIP 1', 50000, 30, '#22c55e', 'النخبة', 'Elite',
   '["شارة VIP بجانب الاسم","إطار صورة ذهبي","لقب ملكي"]'::jsonb, 10),
  (2, 'VIP 2', 'VIP 2', 150000, 30, '#38bdf8', 'النبيل', 'Noble',
   '["شارة VIP مميزة","إطار متحرك","دخولية خاصة"]'::jsonb, 20),
  (3, 'VIP 3', 'VIP 3', 400000, 30, '#ffd75e', 'الفارس الذهبي', 'Golden Knight',
   '["تأثيرات دخول الغرف","هدايا مميزة","مظهر فاخر"]'::jsonb, 30),
  (4, 'VIP 4', 'VIP 4', 900000, 30, '#a855f7', 'الأمير', 'Prince',
   '["دخوليات ملكية","إطارات فاخرة","امتيازات إضافية"]'::jsonb, 40),
  (5, 'VIP 5', 'VIP 5', 2000000, 30, '#ef4444', 'الملك', 'King',
   '["تاج ملكي","مؤثرات أسطورية","مميزات حصرية كاملة"]'::jsonb, 50)
) AS seed(tier, name_ar, name_en, price_coins, duration_days, color, title_ar, title_en, perks, sort_order)
ON CONFLICT (tier) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_vips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier integer NOT NULL REFERENCES vip_tiers(tier) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'purchase',
  granted_by_admin uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One active VIP at a time per user.
CREATE UNIQUE INDEX IF NOT EXISTS user_vips_active_uidx ON user_vips (user_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS vip_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier integer NOT NULL,
  action text NOT NULL,
  actor_kind text NOT NULL DEFAULT 'system',
  actor_id uuid,
  actor_name text NOT NULL DEFAULT '',
  coins integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vip_history_user_idx ON vip_history (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vip_history_created_idx ON vip_history (created_at DESC);

-- ============================================================================
-- Royal administration identity (YALLA PHONE)
-- ----------------------------------------------------------------------------
-- A set of admin-only designs (frame / name card / chat bubble / room entry)
-- that ordinary users can never buy. Each item belongs to one official admin
-- position; `admin_looks` is the design the General Admin chose for that
-- position, and it is applied to every active holder of it. `admin_look_grants`
-- lets the General Admin hand a specific design to a specific user (and take it
-- back) without changing the position defaults.
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS admin_only boolean NOT NULL DEFAULT false;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS admin_rank text;
CREATE INDEX IF NOT EXISTS avatar_frames_admin_idx ON avatar_frames (admin_only, category, admin_rank);

-- The five royal positions that own the identity.
INSERT INTO ranks (key, name_ar, name_en, kind, tier, power, description, daily_coins, commission_percent, color, permissions, sort_order)
VALUES
  ('admin_manager',    'المدير',        'Manager',                  'position', 5, 95,  'إدارة شاملة تحت قيادة الادمن العام', 450000, 0, '#ef4444', '["manage_users","manage_rooms","manage_events","manage_ranks","manage_boxes","support_tickets","view_users"]'::jsonb, 120),
  ('admin_deputy',     'نائب المدير',   'Deputy Manager',           'position', 5, 90,  'نائب المدير — متابعة الإدارة اليومية', 400000, 0, '#f97316', '["manage_users","manage_rooms","support_tickets","view_users","view_recharge_orders"]'::jsonb, 130),
  ('admin_supervisor', 'المشرف',        'Supervisor',               'position', 5, 85,  'الإشراف على الغرف والمستخدمين', 350000, 0, '#f59e0b', '["manage_rooms","support_tickets","view_users"]'::jsonb, 140),
  ('admin_official',   'الإدارة الرسمية','Official Administration', 'position', 5, 80,  'فريق الإدارة الرسمي — تمثيل التطبيق', 300000, 0, '#b45309', '["support_tickets","view_users"]'::jsonb, 150)
ON CONFLICT (key) DO NOTHING;

INSERT INTO rank_boxes (rank_key, name, coins)
SELECT r.key, 'بوكس ' || r.name_ar, 0
FROM ranks r
WHERE r.key IN ('admin_manager','admin_deputy','admin_supervisor','admin_official')
ON CONFLICT (rank_key) DO NOTHING;

-- The royal catalog. Vector designs: transparent centre, no image download.
INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category, admin_only, admin_rank)
SELECT * FROM (VALUES
  ('admin-frame-royal',      'إطار الادمن العام الملكي', 'General Admin Royal Frame', 'design', 'admin-royal',      0, 'vip', 0, true, 900, 'frame',    true, 'super_admin'),
  ('admin-frame-manager',    'إطار المدير الملكي',      'Manager Royal Frame',       'design', 'admin-manager',    0, 'vip', 0, true, 901, 'frame',    true, 'admin_manager'),
  ('admin-frame-deputy',     'إطار نائب المدير',        'Deputy Royal Frame',        'design', 'admin-deputy',     0, 'vip', 0, true, 902, 'frame',    true, 'admin_deputy'),
  ('admin-frame-supervisor', 'إطار المشرف',             'Supervisor Royal Frame',    'design', 'admin-supervisor', 0, 'vip', 0, true, 903, 'frame',    true, 'admin_supervisor'),
  ('admin-frame-official',   'إطار الإدارة الرسمية',    'Official Royal Frame',      'design', 'admin-official',   0, 'vip', 0, true, 904, 'frame',    true, 'admin_official'),
  ('admin-card-royal',       'بطاقة الادمن العام',      'General Admin Name Card',   'design', 'admin-royal',      0, 'vip', 0, true, 910, 'namecard', true, 'super_admin'),
  ('admin-card-manager',     'بطاقة المدير',            'Manager Name Card',         'design', 'admin-manager',    0, 'vip', 0, true, 911, 'namecard', true, 'admin_manager'),
  ('admin-card-deputy',      'بطاقة نائب المدير',       'Deputy Name Card',          'design', 'admin-deputy',     0, 'vip', 0, true, 912, 'namecard', true, 'admin_deputy'),
  ('admin-card-supervisor',  'بطاقة المشرف',            'Supervisor Name Card',      'design', 'admin-supervisor', 0, 'vip', 0, true, 913, 'namecard', true, 'admin_supervisor'),
  ('admin-card-official',    'بطاقة الإدارة الرسمية',   'Official Name Card',        'design', 'admin-official',   0, 'vip', 0, true, 914, 'namecard', true, 'admin_official'),
  ('admin-bubble-royal',     'فقاعة الادمن العام',      'General Admin Bubble',      'design', 'admin-royal',      0, 'vip', 0, true, 920, 'bubble',   true, NULL),
  ('admin-bubble-announce',  'فقاعة الإعلانات الإدارية','Admin Announcement Bubble', 'design', 'admin-announce',   0, 'vip', 0, true, 921, 'bubble',   true, NULL),
  ('admin-entry-eagle',      'دخولية النسر الناري',     'Fiery Eagle Entry',         'design', 'admin-eagle',      0, 'vip', 0, true, 930, 'entry',    true, NULL),
  ('admin-entry-crown',      'دخولية التاج الملكي',     'Royal Crown Entry',         'design', 'admin-crown',      0, 'vip', 0, true, 931, 'entry',    true, NULL),
  ('admin-entry-wings',      'دخولية الأجنحة الذهبية',  'Golden Wings Entry',        'design', 'admin-wings',      0, 'vip', 0, true, 932, 'entry',    true, NULL)
) AS seed(slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category, admin_only, admin_rank)
ON CONFLICT (slug) DO NOTHING;

-- Rows seeded before the top rank was renamed: move them to super_admin.
UPDATE avatar_frames SET admin_rank = 'super_admin'
WHERE admin_rank = 'admin_general' AND slug IN ('admin-frame-royal','admin-card-royal');

-- The look each royal position wears by default (editable in «مظهر الإدارة»).
CREATE TABLE IF NOT EXISTS admin_looks (
  rank_key text PRIMARY KEY REFERENCES ranks(key) ON DELETE CASCADE,
  frame_id uuid REFERENCES avatar_frames(id) ON DELETE SET NULL,
  namecard_id uuid REFERENCES avatar_frames(id) ON DELETE SET NULL,
  bubble_id uuid REFERENCES avatar_frames(id) ON DELETE SET NULL,
  entry_id uuid REFERENCES avatar_frames(id) ON DELETE SET NULL,
  effects_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_look_grants (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES avatar_frames(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);

-- The existing top rank (super_admin) *is* the General Admin of this identity.
UPDATE ranks SET name_ar = 'الادمن العام', name_en = 'General Admin', color = '#e11d48'
WHERE key = 'super_admin' AND name_ar = 'سوبر أدمن';

-- Fold a previously seeded parallel general row into the top rank, if any.
INSERT INTO admin_looks (rank_key, frame_id, namecard_id, bubble_id, entry_id, effects_enabled)
SELECT 'super_admin', frame_id, namecard_id, bubble_id, entry_id, effects_enabled
FROM admin_looks WHERE rank_key = 'admin_general'
ON CONFLICT (rank_key) DO NOTHING;
DELETE FROM admin_looks WHERE rank_key = 'admin_general';
DELETE FROM rank_boxes WHERE rank_key = 'admin_general';
DELETE FROM ranks WHERE key = 'admin_general'
  AND NOT EXISTS (SELECT 1 FROM user_ranks WHERE rank_key = 'admin_general');

INSERT INTO admin_looks (rank_key, frame_id, namecard_id, bubble_id, entry_id, effects_enabled)
SELECT p.rank_key,
  (SELECT id FROM avatar_frames WHERE slug = 'admin-frame-' || p.suffix),
  (SELECT id FROM avatar_frames WHERE slug = 'admin-card-' || p.suffix),
  (SELECT id FROM avatar_frames WHERE slug = 'admin-bubble-royal'),
  (SELECT id FROM avatar_frames WHERE slug = 'admin-entry-eagle'),
  true
FROM (VALUES
  ('super_admin', 'royal'),
  ('admin_manager', 'manager'),
  ('admin_deputy', 'deputy'),
  ('admin_supervisor', 'supervisor'),
  ('admin_official', 'official')
) AS p(rank_key, suffix)
ON CONFLICT (rank_key) DO NOTHING;

-- ------------------------------------------------ royal rank entries (الدخوليات)
-- Twenty arrivals in the style of the General Admin video: a gold arch over a
-- red carpet, TON VIP banners and a black limousine. One row per official rank
-- and per administrative permission, ordered from the highest authority down;
-- `design = vip-<stars>` drives the star count, the row's `name` is the title
-- drawn on the arch, and every holder of the rank wears it automatically.
INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare,
                           sort_order, category, admin_only, admin_rank, description,
                           video_url, video_poster_url, video_duration_seconds)
VALUES ('rank-entry-super_admin', 'دخولية الادمن العام', 'General Admin Entry', 'video', NULL, 0, 'vip', 0, true,
        1000, 'entry', true, 'super_admin', 'دخولية الادمن العام — الفيديو الملكي: قوس ذهبي وسجادة حمراء وسيارة فاخرة',
        '/entries/general-admin.mp4', '/entries/general-admin.jpg', 5)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare,
                           sort_order, category, admin_only, admin_rank, description)
SELECT * FROM (VALUES
  ('rank-entry-general_manager',   'دخولية المدير العام',        'General Manager Entry',      'design', 'vip-5', 0, 'vip', 0, true, 1001, 'entry', true, 'general_manager',   'دخولية المدير العام الملكية'),
  ('rank-entry-admin_manager',     'دخولية المدير',              'Manager Entry',              'design', 'vip-5', 0, 'vip', 0, true, 1002, 'entry', true, 'admin_manager',     'دخولية المدير الملكية'),
  ('rank-entry-admin_deputy',      'دخولية نائب المدير',         'Deputy Manager Entry',       'design', 'vip-4', 0, 'vip', 0, true, 1003, 'entry', true, 'admin_deputy',      'دخولية نائب المدير الملكية'),
  ('rank-entry-senior_admin',      'دخولية الإدارة العليا',      'Senior Management Entry',    'design', 'vip-4', 0, 'vip', 0, true, 1004, 'entry', true, 'senior_admin',      'دخولية الإدارة العليا'),
  ('rank-entry-general_supervisor','دخولية المشرف العام',        'General Supervisor Entry',   'design', 'vip-4', 0, 'vip', 0, true, 1005, 'entry', true, 'general_supervisor','دخولية المشرف العام'),
  ('rank-entry-admin_supervisor',  'دخولية المشرف',              'Supervisor Entry',           'design', 'vip-4', 0, 'vip', 0, true, 1006, 'entry', true, 'admin_supervisor',  'دخولية المشرف'),
  ('rank-entry-admin_official',    'دخولية الإدارة الرسمية',     'Official Administration Entry','design','vip-3', 0, 'vip', 0, true, 1007, 'entry', true, 'admin_official',    'دخولية الإدارة الرسمية'),
  ('rank-entry-official_admin',    'دخولية إداري رسمي',          'Official Admin Entry',       'design', 'vip-3', 0, 'vip', 0, true, 1008, 'entry', true, 'official_admin',    'دخولية الإداري الرسمي'),
  ('rank-entry-room_supervisor',   'دخولية مشرف غرف',            'Room Supervisor Entry',      'design', 'vip-3', 0, 'vip', 0, true, 1009, 'entry', true, 'room_supervisor',   'دخولية مشرف الغرف'),
  ('rank-entry-krar123',           'دخولية سوبر أدمن',           'Super Admin Entry',          'design', 'vip-3', 0, 'vip', 0, true, 1010, 'entry', true, 'krar123',           'دخولية سوبر أدمن'),
  ('rank-entry-rooms_manager',     'دخولية إدارة غرف الأنشطة',   'Activity Rooms Entry',       'design', 'vip-2', 0, 'vip', 0, true, 1011, 'entry', true, 'rooms_manager',     'دخولية إدارة غرف الأنشطة'),
  ('rank-entry-recharge_agent',    'دخولية وكيل الشحن الرسمي',   'Recharge Agent Entry',       'design', 'vip-2', 0, 'vip', 0, true, 1012, 'entry', true, 'recharge_agent',    'دخولية وكيل الشحن الرسمي'),
  ('rank-entry-support',           'دخولية خدمة العملاء الرسمية','Customer Service Entry',     'design', 'vip-2', 0, 'vip', 0, true, 1013, 'entry', true, 'support',           'دخولية خدمة العملاء الرسمية'),
  ('perm-entry-manage_balances',   'دخولية إدارة الأرصدة',       'Balance Management Entry',   'design', 'vip-2', 0, 'vip', 0, true, 1014, 'entry', true, NULL,                'دخولية صلاحية إدارة الأرصدة'),
  ('perm-entry-manage_events',     'دخولية إدارة الفعاليات',     'Events Management Entry',    'design', 'vip-2', 0, 'vip', 0, true, 1015, 'entry', true, NULL,                'دخولية صلاحية إدارة الفعاليات'),
  ('perm-entry-manage_ranks',      'دخولية إدارة الرتب',         'Rank Management Entry',      'design', 'vip-2', 0, 'vip', 0, true, 1016, 'entry', true, NULL,                'دخولية صلاحية إدارة الرتب'),
  ('perm-entry-system_settings',   'دخولية إعدادات النظام',      'System Settings Entry',      'design', 'vip-2', 0, 'vip', 0, true, 1017, 'entry', true, NULL,                'دخولية صلاحية إعدادات النظام'),
  ('perm-entry-manage_boxes',      'دخولية البوكسات اليومية',    'Daily Boxes Entry',          'design', 'vip-2', 0, 'vip', 0, true, 1018, 'entry', true, NULL,                'دخولية صلاحية إدارة البوكسات اليومية'),
  ('rank-entry-new_user',          'دخولية المستخدم الجديد',     'New Member Entry',           'design', 'vip-1', 0, 'vip', 0, true, 1019, 'entry', true, 'new_user',          'دخولية كل مستخدم جديد')
) AS seed(slug, name, name_en, kind, design, price, rarity, duration_days, is_rare,
          sort_order, category, admin_only, admin_rank, description)
ON CONFLICT (slug) DO NOTHING;

-- The five official positions keep their saved look row (frame, card, bubble,
-- entry) and now wear the new entry. A rank that is not a position gets no
-- admin_looks row at all — its entry is resolved from the entry item's own
-- `admin_rank` — so a ranked member never turns into an "admin identity" on the
-- profile. A position's row only moves while it still holds an old emblem.
UPDATE admin_looks l
SET entry_id = f.id, updated_at = now()
FROM avatar_frames f
WHERE f.slug = 'rank-entry-' || l.rank_key
  AND l.rank_key IN ('super_admin','admin_manager','admin_deputy','admin_supervisor','admin_official')
  AND (l.entry_id IS NULL
       OR l.entry_id IN (SELECT id FROM avatar_frames WHERE slug IN ('admin-entry-eagle','admin-entry-crown','admin-entry-wings')));

-- The older uploaded copy of the same General Admin video is superseded.
UPDATE avatar_frames f SET is_active = false
WHERE f.category = 'entry' AND f.kind = 'video' AND f.slug LIKE 'custom-%'
  AND f.name = 'دخولية الادمن العام'
  AND f.slug <> 'rank-entry-super_admin'
  AND NOT EXISTS (SELECT 1 FROM user_cosmetics uc WHERE uc.item_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM admin_looks al WHERE al.entry_id = f.id);

-- Give every current holder their rank's entry (once): ownership in
-- user_avatar_frames, the worn slot in user_cosmetics. A rank entry replaces
-- another rank entry, never a look the member bought or chose from the store.
INSERT INTO user_avatar_frames (user_id, frame_id)
SELECT h.user_id, h.item_id
FROM (
  SELECT DISTINCT ON (ur.user_id) ur.user_id,
         COALESCE(
           (SELECT al.entry_id FROM admin_looks al WHERE al.rank_key = ur.rank_key),
           (SELECT af.id FROM avatar_frames af
             WHERE af.category = 'entry' AND af.is_active = true AND af.admin_rank = ur.rank_key
             ORDER BY af.sort_order LIMIT 1)
         ) AS item_id
  FROM user_ranks ur
  JOIN ranks r ON r.key = ur.rank_key AND r.is_active = true
  WHERE ur.is_active AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ORDER BY ur.user_id, r.sort_order ASC
) h
WHERE h.item_id IS NOT NULL
ON CONFLICT (user_id, frame_id) DO NOTHING;

INSERT INTO user_cosmetics (user_id, category, item_id)
SELECT h.user_id, 'entry', h.item_id
FROM (
  SELECT DISTINCT ON (ur.user_id) ur.user_id,
         COALESCE(
           (SELECT al.entry_id FROM admin_looks al WHERE al.rank_key = ur.rank_key),
           (SELECT af.id FROM avatar_frames af
             WHERE af.category = 'entry' AND af.is_active = true AND af.admin_rank = ur.rank_key
             ORDER BY af.sort_order LIMIT 1)
         ) AS item_id
  FROM user_ranks ur
  JOIN ranks r ON r.key = ur.rank_key AND r.is_active = true
  WHERE ur.is_active AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ORDER BY ur.user_id, r.sort_order ASC
) h
WHERE h.item_id IS NOT NULL
ON CONFLICT (user_id, category) DO UPDATE
  SET item_id = EXCLUDED.item_id, equipped_at = now()
  WHERE user_cosmetics.item_id IS DISTINCT FROM EXCLUDED.item_id
    AND user_cosmetics.item_id IN (SELECT id FROM avatar_frames WHERE admin_only = true);

-- ------------------------------------------------------- coin column widths
-- Coin amounts outgrew 32-bit integers (an admin can grant billions of coins), so
-- every wallet, ledger and payout column holds 64-bit values. These ALTERs are
-- idempotent and keep the existing CHECK constraints.
ALTER TABLE wallets ALTER COLUMN balance TYPE bigint;
ALTER TABLE wallets ALTER COLUMN reserved TYPE bigint;
ALTER TABLE wallets ALTER COLUMN earned TYPE bigint;
ALTER TABLE wallets ALTER COLUMN spent TYPE bigint;
ALTER TABLE transactions ALTER COLUMN amount TYPE bigint;
ALTER TABLE transactions ALTER COLUMN balance_after TYPE bigint;
ALTER TABLE calls ALTER COLUMN coins_charged TYPE bigint;
ALTER TABLE calls ALTER COLUMN coins_refunded TYPE bigint;
ALTER TABLE call_sessions ALTER COLUMN coins_reserved TYPE bigint;
ALTER TABLE call_sessions ALTER COLUMN coins_charged TYPE bigint;
ALTER TABLE earnings ALTER COLUMN coins TYPE bigint;
ALTER TABLE admin_earnings ALTER COLUMN coins TYPE bigint;
ALTER TABLE gift_sends ALTER COLUMN coins TYPE bigint;
ALTER TABLE gift_sends ALTER COLUMN recipient_coins TYPE bigint;
ALTER TABLE gift_sends ALTER COLUMN admin_coins TYPE bigint;
ALTER TABLE gift_codes ALTER COLUMN coins TYPE bigint;
ALTER TABLE gift_code_redemptions ALTER COLUMN coins TYPE bigint;
ALTER TABLE profit_wallets ALTER COLUMN total_earned TYPE bigint;
ALTER TABLE profit_wallets ALTER COLUMN available TYPE bigint;
ALTER TABLE profit_wallets ALTER COLUMN pending TYPE bigint;
ALTER TABLE profit_wallets ALTER COLUMN withdrawn TYPE bigint;
ALTER TABLE profit_transactions ALTER COLUMN amount TYPE bigint;
ALTER TABLE profit_transactions ALTER COLUMN balance_after TYPE bigint;
ALTER TABLE room_cup_ledger ALTER COLUMN coins TYPE bigint;
ALTER TABLE room_cup_ledger ALTER COLUMN owner_coins TYPE bigint;
ALTER TABLE room_cup_ledger ALTER COLUMN admin_coins TYPE bigint;
ALTER TABLE room_cup_winners ALTER COLUMN prize TYPE bigint;
ALTER TABLE withdrawal_requests ALTER COLUMN coins TYPE bigint;
ALTER TABLE withdrawal_requests ALTER COLUMN amount_iqd TYPE bigint;
ALTER TABLE payment_orders ALTER COLUMN coins TYPE bigint;
ALTER TABLE payment_orders ALTER COLUMN amount TYPE bigint;
ALTER TABLE recharge_packages ALTER COLUMN coins TYPE bigint;
ALTER TABLE recharge_packages ALTER COLUMN bonus_coins TYPE bigint;
ALTER TABLE gifts ALTER COLUMN price TYPE bigint;

-- ---------------------------------------------------- room gift frames
-- A frame catalog gifted inside voice rooms, completely separate from the gift
-- store: the administration uploads a transparent PNG, sets a name and a price,
-- and members send it to a person on a mic for coins.
CREATE TABLE IF NOT EXISTS room_frames (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  image_url text NOT NULL,
  price integer NOT NULL DEFAULT 99 CHECK (price >= 0),
  -- The reveal length belongs to the server; the client never receives a timer.
  duration_seconds integer NOT NULL DEFAULT 60 CHECK (duration_seconds > 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_frames_order_idx ON room_frames (sort_order, created_at);

-- One row per sent frame. `starts_at`/`expires_at` are written by the server, so
-- the remaining time survives a rejoin and can never be changed by the client.
CREATE TABLE IF NOT EXISTS room_frame_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  frame_id uuid NOT NULL REFERENCES room_frames(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  price integer NOT NULL CHECK (price >= 0),
  duration_seconds integer NOT NULL DEFAULT 60,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_frame_sends_live_idx
  ON room_frame_sends (room_id, recipient_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS room_frame_sends_log_idx ON room_frame_sends (created_at DESC);

-- App backgrounds managed from the admin panel. One published row per slot is
-- live; every other row stays as history so a previous background can be restored.
CREATE TABLE IF NOT EXISTS app_backgrounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot text NOT NULL,
  title text NOT NULL DEFAULT '',
  image_url text NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  starts_at timestamptz,
  ends_at timestamptz,
  -- Set the first time a row is published; saved-only drafts never fall back in.
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE app_backgrounds ADD COLUMN IF NOT EXISTS published_at timestamptz;
CREATE INDEX IF NOT EXISTS app_backgrounds_slot_idx ON app_backgrounds (slot, created_at DESC);
CREATE INDEX IF NOT EXISTS app_backgrounds_active_idx ON app_backgrounds (is_active);

-- Ads & events managed from the admin panel: one row per ad, shown in the home
-- carousel, as the app-open popup and on the dedicated ads page.
CREATE TABLE IF NOT EXISTS ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_ar text NOT NULL DEFAULT '',
  title_en text NOT NULL DEFAULT '',
  body_ar text NOT NULL DEFAULT '',
  body_en text NOT NULL DEFAULT '',
  media_type text NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  media_url text NOT NULL,
  link_url text,
  starts_at timestamptz,
  ends_at timestamptz,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  show_banner boolean NOT NULL DEFAULT true,
  show_popup boolean NOT NULL DEFAULT false,
  view_count integer NOT NULL DEFAULT 0,
  click_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ads_live_idx ON ads (is_active, sort_order, created_at DESC);

-- One row per tracked interaction. The partial unique index makes a view count
-- once per user per day; clicks are always inserted.
CREATE TABLE IF NOT EXISTS ad_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ad_id uuid NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('view', 'click')),
  day date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ad_events_daily_view_idx
  ON ad_events (ad_id, user_id, day) WHERE kind = 'view';
CREATE INDEX IF NOT EXISTS ad_events_ad_idx ON ad_events (ad_id, created_at DESC);

-- Official support account (one reserved row, hidden from discovery and pinned in chat).
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_support boolean NOT NULL DEFAULT false;

-- Delivery receipt for chat messages: set when the recipient is online at send
-- time or when the thread is opened. `read_at` still marks "seen".
ALTER TABLE messages ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

-- One support ticket per user: the private conversation with the support account.
-- `unread_admin` counts user messages the admin has not opened yet.
CREATE TABLE IF NOT EXISTS support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open',
  subject text,
  unread_admin integer NOT NULL DEFAULT 0,
  unread_user integer NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets (status, last_message_at DESC);

-- Audit trail of every support action (reply, broadcast, status change…).
CREATE TABLE IF NOT EXISTS support_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  action text NOT NULL,
  ticket_id uuid,
  user_id uuid,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_events_created_idx ON support_events (created_at DESC);

-- «مركز الدعم» على شاشات الدخول: a visitor who cannot sign in still needs to talk
-- to the desk. The row maps the browser's secret key to a real guest account, so
-- the conversation is an ordinary support ticket the team answers in the panel.
CREATE TABLE IF NOT EXISTS support_guest_sessions (
  key text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text,
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_guest_sessions_user_idx ON support_guest_sessions (user_id);

-- Deleting a frame from the admin panel must not erase the send/charge history,
-- so the log keeps its own copy of the name and the catalog link may go away.
ALTER TABLE room_frame_sends ADD COLUMN IF NOT EXISTS frame_name text NOT NULL DEFAULT '';
ALTER TABLE room_frame_sends ALTER COLUMN frame_id DROP NOT NULL;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'room_frame_sends_frame_id_fkey' AND confdeltype = 'c'
  ) THEN
    ALTER TABLE room_frame_sends DROP CONSTRAINT room_frame_sends_frame_id_fkey;
    ALTER TABLE room_frame_sends
      ADD CONSTRAINT room_frame_sends_frame_id_fkey
      FOREIGN KEY (frame_id) REFERENCES room_frames(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ===== Official recharge agents (وكلاء الشحن الرسميون) =====
-- A row here IS the agent status: 'revoked' hides the panel and the badge but keeps
-- the money history, so an admin can never erase the audit trail.
CREATE TABLE IF NOT EXISTS agents (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active',
  commission_percent numeric(5,2) NOT NULL DEFAULT 10 CHECK (commission_percent >= 0 AND commission_percent <= 90),
  coins_balance bigint NOT NULL DEFAULT 0 CHECK (coins_balance >= 0),
  gold_balance bigint NOT NULL DEFAULT 0 CHECK (gold_balance >= 0),
  total_sales_coins bigint NOT NULL DEFAULT 0,
  total_commission bigint NOT NULL DEFAULT 0,
  paid_commission bigint NOT NULL DEFAULT 0,
  note text,
  assigned_by text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS agents_status_idx ON agents (status, created_at DESC);

-- Recharge packages an agent sells: `amount` units cost `cost_coins` from the agent balance.
CREATE TABLE IF NOT EXISTS agent_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  currency text NOT NULL DEFAULT 'coins',
  amount bigint NOT NULL CHECK (amount > 0),
  cost_coins bigint NOT NULL CHECK (cost_coins > 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Append-only money trail of the agent balance and the commission account.
CREATE TABLE IF NOT EXISTS agent_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  currency text NOT NULL DEFAULT 'coins',
  amount bigint NOT NULL,
  balance_after bigint NOT NULL,
  ref_type text,
  ref_id uuid,
  note text,
  actor text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_ledger_agent_idx ON agent_ledger (agent_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS agent_ledger_unique_idx ON agent_ledger (agent_id, kind, ref_id);

-- One row per delivered recharge (direct by the agent, or a completed user request).
CREATE TABLE IF NOT EXISTS agent_recharges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id uuid REFERENCES agent_packages(id) ON DELETE SET NULL,
  currency text NOT NULL DEFAULT 'coins',
  amount bigint NOT NULL CHECK (amount > 0),
  cost_coins bigint NOT NULL CHECK (cost_coins >= 0),
  commission_coins bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'completed',
  idempotency_key text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_recharges_agent_idx ON agent_recharges (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_recharges_user_idx ON agent_recharges (user_id, created_at DESC);
-- The same confirmation can never be applied twice.
CREATE UNIQUE INDEX IF NOT EXISTS agent_recharges_key_idx ON agent_recharges (agent_id, idempotency_key);

-- Customer recharge requests sent from the official agents page.
CREATE TABLE IF NOT EXISTS agent_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  package_id uuid REFERENCES agent_packages(id) ON DELETE SET NULL,
  currency text NOT NULL DEFAULT 'coins',
  amount bigint NOT NULL CHECK (amount > 0),
  cost_coins bigint NOT NULL CHECK (cost_coins >= 0),
  status text NOT NULL DEFAULT 'pending',
  note text,
  agent_note text,
  recharge_id uuid REFERENCES agent_recharges(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_requests_agent_idx ON agent_requests (agent_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_requests_user_idx ON agent_requests (user_id, created_at DESC);

-- An agent asks the administration to top up the agency stock. Only the admin approves it,
-- and the approval credits the agency balance through the normal agent ledger.
CREATE TABLE IF NOT EXISTS agent_topup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  currency text NOT NULL DEFAULT 'coins',
  amount bigint NOT NULL CHECK (amount > 0),
  note text,
  status text NOT NULL DEFAULT 'pending',
  admin_note text,
  resolved_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_topup_requests_agent_idx ON agent_topup_requests (agent_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_topup_requests_status_idx ON agent_topup_requests (status, created_at DESC);

-- Gold is a second currency users receive from agents; coins stay in wallets.balance.
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS gold bigint NOT NULL DEFAULT 0 CHECK (gold >= 0);

-- ============================================================================
-- YALLA PHONE AI SECURITY — automatic moderation, penalties and appeals.
-- Every decision is written server-side; the app only renders it.
-- ============================================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_until timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS security_strikes integer NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS security_last_violation_at timestamptz;

CREATE TABLE IF NOT EXISTS security_violations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  engine text NOT NULL,
  category text NOT NULL,
  severity text NOT NULL,
  confidence numeric(4,3) NOT NULL DEFAULT 0.5,
  surface text NOT NULL,
  excerpt text,
  matches jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision text NOT NULL,
  strike integer NOT NULL DEFAULT 1,
  restriction_id uuid,
  status text NOT NULL DEFAULT 'auto',
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_violations_user_idx ON security_violations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS security_violations_created_idx ON security_violations (created_at DESC);
CREATE INDEX IF NOT EXISTS security_violations_category_idx ON security_violations (category, created_at DESC);

CREATE TABLE IF NOT EXISTS security_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability text NOT NULL,
  reason text NOT NULL,
  violation_id uuid,
  expires_at timestamptz,
  lifted_at timestamptz,
  lifted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS security_restrictions_user_idx ON security_restrictions (user_id, capability, expires_at);

CREATE TABLE IF NOT EXISTS security_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  violation_id uuid,
  restriction_id uuid,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  resolution text,
  resolved_by uuid,
  auto_resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS security_appeals_user_idx ON security_appeals (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS security_appeals_status_idx ON security_appeals (status, created_at DESC);

CREATE TABLE IF NOT EXISTS security_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS security_media_hashes (
  hash text PRIMARY KEY,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- YALLA PHONE multi-currency economy
--   GOLD    → wallets.gold            (gifts / games)
--   DIAMOND → wallets.balance         (gifts in rooms and private chats)
--   BEANS   → profit_wallets.available (gift profits, withdrawable)
-- Every currency has its own append-only ledger with a reference, a timestamp
-- and the balance before/after the movement. No conversion between currencies.
-- ============================================================================

-- Gold ledger. `(user_id, type, ref_id)` is unique so a retried request can
-- never credit or debit the same reference twice.
CREATE TABLE IF NOT EXISTS gold_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  amount bigint NOT NULL,
  balance_before bigint NOT NULL DEFAULT 0,
  balance_after bigint NOT NULL DEFAULT 0,
  ref_type text,
  ref_id uuid,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gold_transactions_user_idx ON gold_transactions (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS gold_transactions_unique_ref_idx
  ON gold_transactions (user_id, type, ref_id);

-- Balances before the movement, so a statement can always be reconstructed.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS balance_before bigint NOT NULL DEFAULT 0;
ALTER TABLE profit_transactions ADD COLUMN IF NOT EXISTS balance_before bigint NOT NULL DEFAULT 0;

-- Gift profit split: recipient (bean share), room owner (bean share) and the
-- administration (remainder). `host_percent` overrides the global default.
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS host_percent integer;
ALTER TABLE gift_sends ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'diamond';
ALTER TABLE gift_sends ADD COLUMN IF NOT EXISTS host_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE gift_sends ADD COLUMN IF NOT EXISTS host_coins bigint NOT NULL DEFAULT 0;
ALTER TABLE gift_sends ADD COLUMN IF NOT EXISTS host_percent integer NOT NULL DEFAULT 0;

-- Withdrawal review trail: the rate and fee are frozen when the request is
-- created, and the payout proof/transfer reference is recorded when it is paid.
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS rate numeric NOT NULL DEFAULT 0;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS fee_percent numeric NOT NULL DEFAULT 0;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS fee_amount numeric NOT NULL DEFAULT 0;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS net_amount numeric NOT NULL DEFAULT 0;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS balance_before bigint NOT NULL DEFAULT 0;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS reject_reason text;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS transfer_ref text;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS proof_url text;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS reviewed_by uuid;
ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
CREATE INDEX IF NOT EXISTS withdrawal_requests_created_idx
  ON withdrawal_requests (created_at DESC);

-- Staff roles: superadmin (everything), moderator (operations, no money),
-- accountant (money and payouts only).
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'superadmin';
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
UPDATE admin_users SET role = 'superadmin' WHERE role IS NULL OR role = '';

-- Exchange rates, payout limits, fees and gift profit shares (admin managed).
INSERT INTO app_settings (key, value) VALUES
  ('beans_per_usd',        '1000'::jsonb),
  ('bean_to_iqd_rate',     '1'::jsonb),
  ('min_withdrawal_beans', '1000'::jsonb),
  ('max_withdrawal_beans', '5000000'::jsonb),
  ('withdrawal_fee_percent', '0'::jsonb),
  ('withdrawal_methods',   '[{"id":"manual","label":"تحويل يدوي / كاش","labelEn":"Manual transfer / cash","enabled":true,"note":"حوّل المبلغ ثم أرسل رقم الطلب للإدارة"},{"id":"zaincash","label":"ZainCash","labelEn":"ZainCash","enabled":true,"note":"محفظة زين كاش"},{"id":"fastpay","label":"FastPay","labelEn":"FastPay","enabled":true,"note":"محفظة فاست باي"},{"id":"bank","label":"حساب مصرفي","labelEn":"Bank account","enabled":true,"note":"تحويل مصرفي"}]'::jsonb),
  ('gold_gifts_enabled',   'true'::jsonb),
  ('gift_host_percent',    '10'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- Room membership, likes and the room upgrade store
-- ----------------------------------------------------------------------------
-- Presence (who has the room open right now) is live over the websocket; a
-- stored membership is what makes someone an «عضو» of the room, and the room's
-- capacity is decided by the upgrade tier it owns (1000 members when free).
-- ============================================================================
CREATE TABLE IF NOT EXISTS room_members (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS room_members_user_idx ON room_members (user_id);

-- The heart in the member list: one like per user per room.
CREATE TABLE IF NOT EXISTS room_likes (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

-- Rooms the user pinned from the stage (حفظ الغرفة). The saved room floats in the
-- app as a round bubble so it can be reopened with one tap.
CREATE TABLE IF NOT EXISTS saved_rooms (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, room_id)
);

-- Admin-defined upgrades sold inside a room's own store. `member_capacity` is
-- the member limit the tier unlocks; `price_diamonds` is charged once per room.
CREATE TABLE IF NOT EXISTS room_upgrade_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  image_url text,
  price_diamonds integer NOT NULL DEFAULT 0 CHECK (price_diamonds >= 0),
  member_capacity integer NOT NULL DEFAULT 1000 CHECK (member_capacity > 0),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_upgrades (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  tier_id uuid NOT NULL REFERENCES room_upgrade_tiers(id) ON DELETE CASCADE,
  purchased_by uuid REFERENCES users(id) ON DELETE SET NULL,
  price_paid integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, tier_id)
);
-- `id` is the wallet-ledger reference of the purchase, so a retry cannot charge twice.
ALTER TABLE room_upgrades ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS room_upgrades_id_uidx ON room_upgrades (id);

-- Temporary room bans: a banned visitor cannot join until `until`.
CREATE TABLE IF NOT EXISTS room_bans (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  until timestamptz NOT NULL,
  banned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

-- Direct room invitations: a real card inside the private conversation, linked
-- to the room it points at. `status` flips to 'joined' when the recipient opens
-- that same room, so the sender sees the invitation was accepted.
CREATE TABLE IF NOT EXISTS room_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id uuid REFERENCES messages(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'joined')),
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_invites_message_idx ON room_invites (message_id);
CREATE INDEX IF NOT EXISTS room_invites_recipient_idx ON room_invites (recipient_id, status);

-- ---------------------------------------------------------------- «أم الحجار» game
-- A real-time two-player stone game. Gold entry fees, prizes and refunds all go
-- through `gold_transactions` (wallet.moveGold), never through a client balance.
CREATE TABLE IF NOT EXISTS game_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  entry_fee integer NOT NULL DEFAULT 100 CHECK (entry_fee >= 0),
  min_entry integer NOT NULL DEFAULT 50 CHECK (min_entry >= 0),
  max_entry integer NOT NULL DEFAULT 5000 CHECK (max_entry >= 0),
  app_percent integer NOT NULL DEFAULT 10 CHECK (app_percent BETWEEN 0 AND 50),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO game_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS game_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL DEFAULT 'quick' CHECK (mode IN ('quick', 'private')),
  code text,
  host_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished', 'cancelled')),
  entry_fee integer NOT NULL DEFAULT 0 CHECK (entry_fee >= 0),
  pot integer NOT NULL DEFAULT 0,
  app_cut integer NOT NULL DEFAULT 0,
  prize integer NOT NULL DEFAULT 0,
  winner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  turn_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_action_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS game_matches_status_idx ON game_matches (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS game_matches_code_uidx
  ON game_matches (code) WHERE code IS NOT NULL AND status = 'waiting';

CREATE TABLE IF NOT EXISTS game_players (
  match_id uuid NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  color text NOT NULL CHECK (color IN ('white', 'black')),
  score integer NOT NULL DEFAULT 0,
  paid integer NOT NULL DEFAULT 0,
  shots integer NOT NULL DEFAULT 0,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);
CREATE INDEX IF NOT EXISTS game_players_user_idx ON game_players (user_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS game_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'emoji', 'system')),
  body text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_messages_match_idx ON game_messages (match_id, created_at);

CREATE TABLE IF NOT EXISTS game_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid REFERENCES game_matches(id) ON DELETE SET NULL,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS game_bans (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT '',
  until timestamptz NOT NULL,
  banned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------- TON LUDO GOLD (لودو)
-- One row of settings for the Ludo stage. `entry_fee` is paid in gold (the games
-- currency) by every seat when the room fills up; the winner takes the pot.
CREATE TABLE IF NOT EXISTS ludo_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  entry_fee integer NOT NULL DEFAULT 0 CHECK (entry_fee >= 0),
  min_entry integer NOT NULL DEFAULT 0 CHECK (min_entry >= 0),
  max_entry integer NOT NULL DEFAULT 5000 CHECK (max_entry >= 0),
  app_percent integer NOT NULL DEFAULT 10 CHECK (app_percent BETWEEN 0 AND 50),
  turn_seconds integer NOT NULL DEFAULT 25 CHECK (turn_seconds BETWEEN 10 AND 90),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- «تعبئة المقاعد»: after this many seconds of searching, the matchmaker seats the
-- computer accounts in the empty seats of a **free** table so one member can always
-- play a 2- or 4-seat round. 0 turns the fill off.
ALTER TABLE ludo_settings ADD COLUMN IF NOT EXISTS bot_fill_seconds integer NOT NULL DEFAULT 6;
-- «إعادة الرمي بالجواهر»: تكلفة الرمية بالجواهر (تُخصم من محفظة العضو) ومهلة نافذة
-- الثلاث ستات بالثواني، وهي المدة التي يملك فيها اللاعب فرصة إعادة الرمي قبل أن ينتقل الدور.
ALTER TABLE ludo_settings ADD COLUMN IF NOT EXISTS reroll_cost integer NOT NULL DEFAULT 2;
ALTER TABLE ludo_settings ADD COLUMN IF NOT EXISTS six_out_seconds integer NOT NULL DEFAULT 10;
INSERT INTO ludo_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- A room is opened by its host and waits until `max_players` seats are taken.
-- `state` holds the whole board, so a player who drops out resumes exactly where
-- the round stood; the server is the only writer of it.
CREATE TABLE IF NOT EXISTS ludo_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL DEFAULT 'public' CHECK (mode IN ('public', 'private')),
  code text,
  host_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished', 'cancelled')),
  max_players integer NOT NULL DEFAULT 2 CHECK (max_players BETWEEN 2 AND 4),
  entry_fee integer NOT NULL DEFAULT 0 CHECK (entry_fee >= 0),
  pot integer NOT NULL DEFAULT 0,
  app_cut integer NOT NULL DEFAULT 0,
  prize integer NOT NULL DEFAULT 0,
  winner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  turn_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  turn_deadline timestamptz,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_action_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS ludo_matches_status_idx ON ludo_matches (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ludo_matches_code_uidx
  ON ludo_matches (code) WHERE code IS NOT NULL AND status = 'waiting';

CREATE TABLE IF NOT EXISTS ludo_players (
  match_id uuid NOT NULL REFERENCES ludo_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  color text NOT NULL CHECK (color IN ('green', 'red', 'blue', 'yellow')),
  seat integer NOT NULL DEFAULT 0,
  paid integer NOT NULL DEFAULT 0,
  pieces_home integer NOT NULL DEFAULT 0,
  result text CHECK (result IN ('win', 'loss', 'left')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id),
  UNIQUE (match_id, seat)
);
CREATE INDEX IF NOT EXISTS ludo_players_user_idx ON ludo_players (user_id, joined_at DESC);

-- JACKAROO (جاكارو): a four-player card-driven board game. The whole match lives in
-- `state` (deck, hands, marbles, the card being played), so a dropped player reopens the
-- same table; every hand is only ever sent to its owner.
CREATE TABLE IF NOT EXISTS jackaroo_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL DEFAULT 'public' CHECK (mode IN ('public', 'private')),
  code text,
  host_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished', 'cancelled')),
  winner_team integer,
  turn_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  turn_deadline timestamptz,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_action_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS jackaroo_matches_status_idx ON jackaroo_matches (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS jackaroo_matches_code_uidx
  ON jackaroo_matches (code) WHERE code IS NOT NULL AND status = 'waiting';

CREATE TABLE IF NOT EXISTS jackaroo_players (
  match_id uuid NOT NULL REFERENCES jackaroo_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  color text NOT NULL CHECK (color IN ('blue', 'yellow', 'green', 'red')),
  seat integer NOT NULL DEFAULT 0,
  team integer NOT NULL DEFAULT 0,
  result text CHECK (result IN ('win', 'loss', 'left')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id),
  UNIQUE (match_id, seat)
);
CREATE INDEX IF NOT EXISTS jackaroo_players_user_idx ON jackaroo_players (user_id, joined_at DESC);

-- Matchmaking queue (البحث التلقائي عن منافسين). One row per searching member:
-- the primary key is the account, so one member can never sit in two queues, and
-- `last_seen_at` is the heartbeat of the open search sheet. A row that stops
-- polling is deleted by the matchmaker loop, so a closed app never holds a seat.
CREATE TABLE IF NOT EXISTS ludo_queue (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  max_players integer NOT NULL CHECK (max_players BETWEEN 2 AND 4),
  entry_fee integer NOT NULL DEFAULT 0 CHECK (entry_fee >= 0),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ludo_queue_bucket_idx ON ludo_queue (max_players, entry_fee, joined_at);
CREATE INDEX IF NOT EXISTS ludo_queue_seen_idx ON ludo_queue (last_seen_at);

CREATE TABLE IF NOT EXISTS ludo_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES ludo_matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'emoji', 'system')),
  body text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ludo_messages_match_idx ON ludo_messages (match_id, created_at);

-- Cosmetic shop: dice skins and piece skins bought with diamonds.
CREATE TABLE IF NOT EXISTS ludo_cosmetics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('dice', 'piece', 'effect', 'board', 'table', 'roll', 'entry')),
  price integer NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'diamond' CHECK (currency IN ('diamond', 'gold')),
  art jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Cosmetics are paid with diamonds or gold, and «تأثيرات الفوز» are a third kind.
ALTER TABLE ludo_cosmetics ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'diamond';
ALTER TABLE ludo_cosmetics DROP CONSTRAINT IF EXISTS ludo_cosmetics_kind_check;
ALTER TABLE ludo_cosmetics ADD CONSTRAINT ludo_cosmetics_kind_check
  CHECK (kind IN ('dice', 'piece', 'effect', 'board', 'table', 'roll', 'entry'));
ALTER TABLE ludo_cosmetics DROP CONSTRAINT IF EXISTS ludo_cosmetics_currency_check;
ALTER TABLE ludo_cosmetics ADD CONSTRAINT ludo_cosmetics_currency_check CHECK (currency IN ('diamond', 'gold'));

CREATE TABLE IF NOT EXISTS user_ludo_cosmetics (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cosmetic_id uuid NOT NULL REFERENCES ludo_cosmetics(id) ON DELETE CASCADE,
  equipped boolean NOT NULL DEFAULT false,
  purchased_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cosmetic_id)
);

-- --------------------------------------------------------------- lucky gifts
-- «هدايا الحظ» inside voice rooms: every spin is one paid try. `request_id`
-- makes a retried request idempotent (one row, one charge, one prize).
CREATE TABLE IF NOT EXISTS lucky_gift_spins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  room_id uuid REFERENCES rooms(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cost integer NOT NULL CHECK (cost >= 0),
  prize integer NOT NULL DEFAULT 0 CHECK (prize >= 0),
  tier_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lucky_gift_spins_user_idx ON lucky_gift_spins (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS lucky_gift_spins_room_idx ON lucky_gift_spins (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS lucky_gift_spins_created_idx ON lucky_gift_spins (created_at DESC);

INSERT INTO app_settings (key, value)
SELECT * FROM (VALUES
  ('lucky_gift_enabled', 'true'::jsonb),
  ('lucky_gift_price', '1000'::jsonb),
  ('lucky_gift_prizes', '[{"amount":0,"weight":28},{"amount":500,"weight":24},{"amount":1000,"weight":20},{"amount":2000,"weight":14},{"amount":5000,"weight":9},{"amount":10000,"weight":4},{"amount":25000,"weight":1}]'::jsonb)
) AS seed(key, value)
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------ weekly login rewards
-- «مكافأة الدخول الأسبوعية»: one claim per Baghdad day. `login_reward_state`
-- holds the cursor (week + last day), `login_reward_claims` is the history and
-- the idempotency guard, so a retried claim can never pay twice.
CREATE TABLE IF NOT EXISTS login_reward_state (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  cycle_no integer NOT NULL DEFAULT 1 CHECK (cycle_no >= 1),
  day_no integer NOT NULL DEFAULT 0 CHECK (day_no BETWEEN 0 AND 7),
  last_claim_on date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS login_reward_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cycle_no integer NOT NULL,
  day_no integer NOT NULL CHECK (day_no BETWEEN 1 AND 7),
  claimed_on date NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, cycle_no, day_no)
);
CREATE INDEX IF NOT EXISTS login_reward_claims_user_idx ON login_reward_claims (user_id, claimed_at DESC);

-- «هدايا اليوم»: a daily-limited gift is flagged on the catalog row itself, so the
-- admin can move any gift in or out of the daily section without a deploy.
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS is_daily boolean NOT NULL DEFAULT false;

-- «الماس للهدايا والذهب للألعاب»: every gift is priced in diamonds unless the
-- admin prices that specific gift in gold from the gifts tab. The sender can
-- never pick the currency, so gold only reaches a gift the admin chose.
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'diamond';

-- «هدايا المستويات»: the royal level a gift needs. Below it the gift is hidden
-- from the gift shop and the send routes refuse it; 1 = open to every member.
ALTER TABLE gifts ADD COLUMN IF NOT EXISTS min_royal_level integer NOT NULL DEFAULT 1;

-- One free daily gift per user per Baghdad day. The primary key is the idempotency
-- guard, so a double tap can never hand out two gifts.
CREATE TABLE IF NOT EXISTS daily_gift_claims (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_day text NOT NULL,
  gift_id uuid NOT NULL REFERENCES gifts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, claim_day)
);

-- ============================================================================
-- Activities: «نشاط الشحن» and «نشاط دعم الاستهلاك»
-- ----------------------------------------------------------------------------
-- Two independent loyalty activities, each with its own chest ladder:
--   recharge    → diamonds the user actually paid for (payment_orders.status = 'paid')
--   consumption → diamonds actually spent on gifts sent inside voice rooms
--                 (the gift_send ledger row, so bag sends and gold gifts never count)
-- Progress is always computed from the real ledger — nothing is stored twice, so
-- editing a chest's threshold never rewrites a user's history. A claim is stored
-- once per (user, chest) and keeps a snapshot of what was granted.
CREATE TABLE IF NOT EXISTS activity_chests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity text NOT NULL CHECK (activity IN ('recharge', 'consumption')),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  subtitle text NOT NULL DEFAULT '',
  threshold bigint NOT NULL CHECK (threshold > 0),
  image_url text,
  accent text NOT NULL DEFAULT '#ffd75e',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_chests_activity_idx ON activity_chests (activity, sort_order, threshold);

CREATE TABLE IF NOT EXISTS activity_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chest_id uuid NOT NULL REFERENCES activity_chests(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('frame', 'badge', 'title', 'effect')),
  name text NOT NULL,
  image_url text,
  -- Frame rewards are granted for real: the claim adds the frame to the user.
  frame_id uuid REFERENCES avatar_frames(id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_rewards_chest_idx ON activity_rewards (chest_id, sort_order);

CREATE TABLE IF NOT EXISTS activity_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chest_id uuid NOT NULL REFERENCES activity_chests(id) ON DELETE CASCADE,
  activity text NOT NULL,
  threshold bigint NOT NULL,
  progress bigint NOT NULL,
  rewards jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, chest_id)
);
CREATE INDEX IF NOT EXISTS activity_claims_user_idx ON activity_claims (user_id, created_at DESC);

-- Every granted reward is kept on the user's account (title, badge, frame, effect).
CREATE TABLE IF NOT EXISTS user_activity_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chest_id uuid REFERENCES activity_chests(id) ON DELETE SET NULL,
  activity text NOT NULL,
  kind text NOT NULL,
  name text NOT NULL,
  image_url text,
  frame_id uuid REFERENCES avatar_frames(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_activity_rewards_user_idx ON user_activity_rewards (user_id, created_at DESC);

-- Header (title, subtitle, artwork) of the three sections on the activities screen:
-- «نشاط الشحن» / «التصنيفات والترتيب» / «نشاط دعم الاستهلاك». Admin-editable.
CREATE TABLE IF NOT EXISTS activity_sections (
  activity text PRIMARY KEY CHECK (activity IN ('recharge', 'leaderboards', 'consumption')),
  title text NOT NULL DEFAULT '',
  subtitle text NOT NULL DEFAULT '',
  image_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO activity_sections (activity, title, subtitle) VALUES
  ('recharge', 'نشاط الشحن', 'الشحن أكثر .. واحصل على مكافآت مميزة'),
  ('leaderboards', 'التصنيفات والترتيب', 'أفضل الداعمين وأقوى الغرف'),
  ('consumption', 'نشاط دعم الاستهلاك', 'استهلك أكثر .. واحصل على مكافآت أروع')
ON CONFLICT (activity) DO NOTHING;

-- Each section is switched on/off, has its own activity window and its own ranking
-- rules (period, how many places, tie rules). Stored per section, never shared.
ALTER TABLE activity_sections ADD COLUMN IF NOT EXISTS is_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE activity_sections ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE activity_sections ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE activity_sections ADD COLUMN IF NOT EXISTS rules jsonb NOT NULL DEFAULT '{}'::jsonb;

-- The royal title a member earned from an activity chest; shown in voice rooms.
ALTER TABLE users ADD COLUMN IF NOT EXISTS title text;

-- Seed the two ladders only while the table is empty, so admin edits (names,
-- thresholds, images, enable/disable) are never overwritten by a boot.
INSERT INTO activity_chests (activity, slug, name, name_en, subtitle, threshold, accent, sort_order)
SELECT * FROM (VALUES
  ('recharge', 'recharge-gold', 'الصندوق الذهبي', 'Gold Chest', 'شحن 1,000,000 ماسة', 1000000::bigint, '#ffd75e', 10),
  ('recharge', 'recharge-royal', 'الصندوق الملكي', 'Royal Chest', 'شحن 5,000,000 ماسة', 5000000::bigint, '#ff5d7a', 20),
  ('recharge', 'recharge-legendary', 'الصندوق الأسطوري', 'Legendary Chest', 'شحن 10,000,000 ماسة', 10000000::bigint, '#a855f7', 30),
  ('consumption', 'support-gold', 'صندوق الداعم الذهبي', 'Gold Supporter', 'استهلاك 1,000,000 ماسة', 1000000::bigint, '#ffd75e', 10),
  ('consumption', 'support-royal', 'صندوق الداعم الملكي', 'Royal Supporter', 'استهلاك 5,000,000 ماسة', 5000000::bigint, '#ff5d7a', 20),
  ('consumption', 'support-legendary', 'صندوق الداعم الأسطوري', 'Legendary Supporter', 'استهلاك 10,000,000 ماسة', 10000000::bigint, '#a855f7', 30),
  ('consumption', 'support-diamond', 'صندوق الداعم الماسي', 'Diamond Supporter', 'استهلاك 20,000,000 ماسة', 20000000::bigint, '#38bdf8', 40),
  ('consumption', 'support-imperial', 'صندوق الداعم الإمبراطوري', 'Imperial Supporter', 'استهلاك 50,000,000 ماسة', 50000000::bigint, '#f59e0b', 50)
) AS seed(activity, slug, name, name_en, subtitle, threshold, accent, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM activity_chests);

INSERT INTO activity_rewards (chest_id, kind, name, sort_order)
SELECT c.id, r.kind, r.name, r.sort_order
FROM activity_chests c
JOIN (VALUES
  ('recharge-gold', 'frame', 'إطار دخول ذهبي حصري', 10),
  ('recharge-gold', 'badge', 'شارة VIP ذهبية', 20),
  ('recharge-gold', 'title', 'لقب مليونير', 30),
  ('recharge-royal', 'frame', 'إطار دخول ملكي متحرك', 10),
  ('recharge-royal', 'badge', 'شارة VIP ملكية', 20),
  ('recharge-royal', 'effect', 'تأثير دخول خاص', 30),
  ('recharge-legendary', 'frame', 'إطار دخول أسطوري', 10),
  ('recharge-legendary', 'title', 'لقب VIP أسطوري', 20),
  ('recharge-legendary', 'effect', 'تأثير دخول مميز', 30),
  ('recharge-legendary', 'badge', 'شارة أسطورية حصرية', 40),
  ('support-gold', 'frame', 'إطار داعم ذهبي', 10),
  ('support-gold', 'badge', 'شارة الداعم الذهبي', 20),
  ('support-gold', 'title', 'لقب داعم ذهبي', 30),
  ('support-royal', 'frame', 'إطار داعم ملكي متحرك', 10),
  ('support-royal', 'title', 'لقب داعم ملكي', 20),
  ('support-royal', 'effect', 'تأثير دخول خاص', 30),
  ('support-legendary', 'frame', 'إطار داعم أسطوري', 10),
  ('support-legendary', 'title', 'لقب ملك الاستهلاك', 20),
  ('support-legendary', 'badge', 'شارة أسطورية حصرية', 30),
  ('support-diamond', 'frame', 'إطار داعم ماسي', 10),
  ('support-diamond', 'title', 'لقب داعم الماس', 20),
  ('support-diamond', 'badge', 'شارة الداعم الماسي', 30),
  ('support-imperial', 'frame', 'إطار داعم إمبراطوري', 10),
  ('support-imperial', 'title', 'لقب الإمبراطور', 20),
  ('support-imperial', 'badge', 'شارة الداعم الإمبراطوري', 30),
  ('support-imperial', 'effect', 'تأثير دخول إمبراطوري', 40)
) AS r(slug, kind, name, sort_order) ON r.slug = c.slug
WHERE NOT EXISTS (SELECT 1 FROM activity_rewards ar WHERE ar.chest_id = c.id);

-- ===================================================== leaderboards
-- The supporters ranking sums the diamonds actually spent on gifts, so the
-- period filters stay a plain index scan instead of a full table sort.
CREATE INDEX IF NOT EXISTS gift_sends_currency_time_idx ON gift_sends (currency, created_at DESC);
CREATE INDEX IF NOT EXISTS room_members_room_idx ON room_members (room_id);

-- ===================================================== room betting games (ألعاب الرهن)
-- Every game is a group round inside one voice room: a member opens the round
-- with a bet, other members join while it is open, and the server draws the
-- result and pays the winners. The administration edits the limits here.
CREATE TABLE IF NOT EXISTS room_game_settings (
  game_key text PRIMARY KEY,
  name_ar text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  subtitle_ar text NOT NULL DEFAULT '',
  min_bet integer NOT NULL DEFAULT 100 CHECK (min_bet > 0),
  max_bet integer NOT NULL DEFAULT 100000 CHECK (max_bet >= min_bet),
  multiplier numeric NOT NULL DEFAULT 2 CHECK (multiplier >= 1),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO room_game_settings (game_key, name_ar, name_en, subtitle_ar, min_bet, max_bet, multiplier, sort_order)
SELECT * FROM (VALUES
  ('jackpot', 'JACKPOT', 'Jackpot', 'روليت الفواكه', 100, 500000, 10::numeric, 10),
  ('roulette', 'روليت الحظ', 'Lucky Roulette', 'عجلة الجوائز', 100, 500000, 5::numeric, 20),
  ('dice', 'لعبة النرد', 'Dice Game', 'تحدي الأرقام', 100, 500000, 5::numeric, 30),
  ('lucky_box', 'صندوق الحظ', 'Lucky Box', 'اختيار الصناديق', 100, 500000, 5::numeric, 40),
  ('cards', 'لعبة الكروت', 'Card Game', 'جولات جماعية', 100, 500000, 2::numeric, 50)
) AS seed(game_key, name_ar, name_en, subtitle_ar, min_bet, max_bet, multiplier, sort_order)
ON CONFLICT (game_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS room_game_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  game_key text NOT NULL REFERENCES room_game_settings(game_key) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_by uuid REFERENCES users(id) ON DELETE SET NULL,
  settles_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
CREATE INDEX IF NOT EXISTS room_game_rounds_open_idx ON room_game_rounds (status, settles_at);

CREATE TABLE IF NOT EXISTS room_game_bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES room_game_rounds(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  game_key text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bet integer NOT NULL CHECK (bet > 0),
  pick text NOT NULL DEFAULT '',
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'win', 'lose')),
  payout integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, user_id)
);
CREATE INDEX IF NOT EXISTS room_game_bets_user_idx ON room_game_bets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS room_game_bets_room_idx ON room_game_bets (room_id, created_at DESC);

-- ===================================================== families (العائلات)
CREATE TABLE IF NOT EXISTS families (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  name_key text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  logo_url text,
  badge_url text,
  leader_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  suspended_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS families_active_idx ON families (is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS family_members (
  family_id uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'deputy', 'supervisor', 'member')),
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  contributions bigint NOT NULL DEFAULT 0,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, user_id)
);
-- One active family per player.
CREATE UNIQUE INDEX IF NOT EXISTS family_members_one_uidx ON family_members (user_id);

CREATE TABLE IF NOT EXISTS family_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS family_requests_pending_uidx
  ON family_requests (family_id, user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS family_requests_family_idx ON family_requests (family_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS family_bans (
  family_id uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  banned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, user_id)
);

CREATE TABLE IF NOT EXISTS family_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_messages_idx ON family_messages (family_id, created_at DESC);

-- Server-written family activity log (membership events, leadership moves).
CREATE TABLE IF NOT EXISTS family_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_events_idx ON family_events (family_id, created_at DESC);

-- ============================================================================
-- ROYAL LEVEL SYSTEM (نظام الأرستقراطية الملكية — 50 مستوى)
-- ----------------------------------------------------------------------------
-- The royal level is never stored as "the truth": it is derived from the real
-- ledger (paid recharge + diamond consumption). user_royal_state only caches the
-- last applied level (so the monthly decay can step it down one level), the
-- pin flag an admin can set, and the current royal ID.
-- ============================================================================
CREATE TABLE IF NOT EXISTS royal_levels (
  level integer PRIMARY KEY CHECK (level BETWEEN 1 AND 50),
  name_ar text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT '#ffd75e',
  title_ar text,
  -- Total diamonds (paid recharge + real consumption) needed to reach this level.
  required_diamonds bigint NOT NULL DEFAULT 0 CHECK (required_diamonds >= 0),
  privileges jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO royal_levels (level, name_ar, name_en, color, title_ar, required_diamonds, privileges)
SELECT n,
       CASE n
         WHEN 1 THEN 'مبتدئ ملكي' WHEN 5 THEN 'فارس' WHEN 10 THEN 'نبيل ذهبي'
         WHEN 20 THEN 'كونت' WHEN 30 THEN 'دوق VIP' WHEN 40 THEN 'أمير'
         WHEN 45 THEN 'ملك الأساطير' WHEN 49 THEN 'سلطان العروش'
         WHEN 50 THEN 'الإمبراطور الخالد'
         ELSE 'المستوى ' || n
       END,
       'Royal Level ' || n,
       CASE
         WHEN n = 50 THEN '#ffd700'
         WHEN n >= 40 THEN '#e0399a'
         WHEN n >= 30 THEN '#a855f7'
         WHEN n >= 20 THEN '#3b82f6'
         WHEN n >= 10 THEN '#22c55e'
         ELSE '#ffc107'
       END,
       CASE n
         WHEN 10 THEN 'النبيل الذهبي' WHEN 20 THEN 'الكونت' WHEN 30 THEN 'دوق VIP'
         WHEN 40 THEN 'اللقب الملكي' WHEN 45 THEN 'ملك الأساطير'
         WHEN 49 THEN 'سلطان العروش' WHEN 50 THEN 'الأبدي — الإمبراطور الخالد'
         ELSE NULL
       END,
       (n - 1)::bigint * (n - 1) * 10000000,
       '[]'::jsonb
FROM generate_series(1, 50) AS n
ON CONFLICT (level) DO NOTHING;

CREATE TABLE IF NOT EXISTS royal_privileges (
  key text PRIMARY KEY,
  name_ar text NOT NULL,
  kind text NOT NULL DEFAULT 'badge',
  icon text NOT NULL DEFAULT 'star',
  level integer NOT NULL DEFAULT 1,
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO royal_privileges (key, name_ar, kind, icon, level, description) VALUES
  ('badge',        'شارات بجانب الاسم',            'badge',      'star',   3,  'شارة ملكية تظهر بجانب اسمك'),
  ('frame',        'إطارات الصور الشخصية',         'frame',      'frame',  5,  'إطار خاص للملف الشخصي'),
  ('name_color',   'ألوان أسماء مميزة',            'color',      'sparkle',8,  'لون اسم خاص في الدردشة والغرف'),
  ('name_card',    'بطاقات شخصية فاخرة',           'card',       'card',   12, 'بطاقة اسم ملكية'),
  ('profile_bg',   'خلفيات خاصة للملف الشخصي',     'background', 'image',  15, 'خلفية ملكية لملفك'),
  ('entry_effect', 'مؤثرات دخول الغرف',            'entry',      'play',   18, 'تأثير ظهور عند دخول الغرفة'),
  ('entry_sound',  'مؤثرات صوتية للدخول',          'sound',      'bell',   20, 'صوت خاص مع دخوليتك'),
  ('entry_anim',   'دخوليات متحركة',               'entry',      'sparkle',22, 'دخولية متحركة كاملة'),
  ('bubble',       'فقاعات دردشة مميزة',           'bubble',     'chat',   25, 'فقاعة دردشة ملكية'),
  ('sticker',      'ملصقات وإيموجيات حصرية',       'sticker',    'smile',  27, 'حزمة ملصقات ملكية'),
  ('royal_gift',   'هدايا خاصة بالمستويات',        'gift',       'gift',   30, 'هدايا تُفتح في متجر الهدايا'),
  ('royal_box',    'صناديق ومكافآت خاصة',          'box',        'package',32, 'صندوق مكافآت ملكي'),
  ('crown',        'تيجان وألقاب ملكية',           'crown',      'crown',  35, 'تاج ولقب ملكي'),
  ('gift_effect',  'تأثيرات بصرية عند إرسال الهدايا','effect',   'sparkle',38, 'تأثير خاص عند إرسال هدية'),
  ('room_list',    'ظهور مميز في قوائم الغرف',     'list',       'rooms',  40, 'غرفتك تظهر أولاً'),
  ('supporters',   'امتيازات ترتيب الداعمين',      'supporters', 'chart',  45, 'أولوية في ترتيب الداعمين')
ON CONFLICT (key) DO NOTHING;

-- The rest of the 1..50 ladder: one concrete unlock per level, so every level
-- has its own privilege in the database (admin edits survive a boot).
INSERT INTO royal_privileges (key, name_ar, kind, icon, level, description) VALUES
  ('badge_entry',         'شارة العضوية الملكية',   'badge',      'star',    1,  'شارة تظهر بجانب اسمك في الدردشة والغرف'),
  ('name_color_bronze',   'لون اسم برونزي',         'color',      'sparkle', 2,  'لون اسم برونزي في الدردشة والغرف'),
  ('emoji_bronze',        'إيموجيات ملكية أساسية',  'sticker',    'smile',   4,  'حزمة إيموجيات برونزية'),
  ('room_badge_bronze',   'شارة غرفة برونزية',      'badge',      'rooms',   6,  'شارة تظهر في غرفتك'),
  ('entry_glow_bronze',   'توهج دخول برونزي',       'entry',      'sparkle', 7,  'توهج بسيط عند دخولك الغرفة'),
  ('name_card_bronze',    'بطاقة اسم برونزية',      'card',       'card',    9,  'بطاقة اسم برونزية في الملف'),
  ('frame_silver',        'إطار فضي',               'frame',      'frame',   10, 'إطار فضي للصورة الشخصية'),
  ('profile_bg_silver',   'خلفية ملف فضية',         'background', 'image',   11, 'خلفية فضية للملف الشخصي'),
  ('bubble_silver',       'فقاعة دردشة فضية',       'bubble',     'chat',    13, 'فقاعة دردشة فضية'),
  ('entry_sound_silver',  'صوت دخول فضي',           'sound',      'bell',    14, 'صوت خاص عند دخولك الغرفة'),
  ('royal_daily_gift',    'هدية يومية ملكية',       'box',        'package', 16, 'مكافأة يومية إضافية من صندوق المستوى'),
  ('name_color_gold',     'لون اسم ذهبي',           'color',      'sparkle', 17, 'لون اسم ذهبي في الدردشة والغرف'),
  ('frame_gold',          'إطار ذهبي',              'frame',      'frame',   19, 'إطار ذهبي للصورة الشخصية'),
  ('bubble_gold',         'فقاعة دردشة ذهبية',      'bubble',     'chat',    21, 'فقاعة دردشة ذهبية'),
  ('title_gold',          'لقب ذهبي',               'crown',      'crown',   23, 'لقب ذهبي تحت اسمك'),
  ('royal_gift_silver',   'هدايا ملكية فضية',       'gift',       'gift',    24, 'هدايا تُفتح في متجر الهدايا'),
  ('gift_effect_silver',  'تأثير هدية فضي',         'effect',     'sparkle', 26, 'تأثير فضي عند إرسال هدية'),
  ('room_list_silver',    'تمييز الغرفة',           'list',       'rooms',   28, 'غرفتك تظهر قبل الغرف العادية'),
  ('profile_bg_gold',     'خلفية ملف ذهبية',        'background', 'image',   29, 'خلفية ذهبية للملف الشخصي'),
  ('crown_gold',          'تاج ذهبي',               'crown',      'crown',   31, 'تاج ذهبي بجانب اسمك'),
  ('name_color_diamond',  'لون اسم ألماسي',         'color',      'sparkle', 33, 'لون اسم ألماسي'),
  ('entry_anim_gold',     'دخولية ذهبية متحركة',    'entry',      'sparkle', 34, 'دخولية ذهبية متحركة كاملة'),
  ('bubble_diamond',      'فقاعة دردشة ألماسية',    'bubble',     'chat',    36, 'فقاعة دردشة ألماسية'),
  ('frame_diamond',       'إطار ألماسي',            'frame',      'frame',   37, 'إطار ألماسي للصورة الشخصية'),
  ('gift_effect_gold',    'تأثير هدية ذهبي',        'effect',     'sparkle', 39, 'تأثير ذهبي عند إرسال هدية'),
  ('title_royal',         'لقب ملكي',               'crown',      'crown',   41, 'لقب ملكي يظهر في كل مكان'),
  ('supporters_silver',   'أولوية ترتيب الداعمين',  'supporters', 'chart',   42, 'أولوية في لوحة الداعمين'),
  ('royal_box_gold',      'صندوق ملكي ذهبي',        'box',        'package', 43, 'صندوق مكافآت ذهبي'),
  ('frame_legend',        'إطار أسطوري',            'frame',      'frame',   44, 'إطار أسطوري للصورة الشخصية'),
  ('entry_anim_legend',   'دخولية أسطورية',         'entry',      'sparkle', 46, 'دخولية أسطورية كاملة'),
  ('gift_effect_legend',  'تأثير هدية أسطوري',      'effect',     'sparkle', 47, 'تأثير أسطوري عند إرسال هدية'),
  ('crown_legend',        'تاج أسطوري',             'crown',      'crown',   48, 'تاج أسطوري فوق اسمك'),
  ('room_list_legend',    'غرفتك أولاً دائماً',     'list',       'rooms',   49, 'غرفتك تتصدر قائمة الغرف'),
  ('emperor_crown',       'التاج الإمبراطوري',      'crown',      'crown',   50, 'التاج الإمبراطوري و VIP 5 الدائم')
ON CONFLICT (key) DO NOTHING;

-- «صورة شخصية متحركة» — opens at royal level 4 (and every level above it), so an
-- aristocratic account can wear a moving picture in its profile and lists.
INSERT INTO royal_privileges (key, name_ar, kind, icon, level, description) VALUES
  ('animated_avatar', 'صورة شخصية متحركة', 'avatar', 'image', 4, 'صورة ملفك تتحرك (GIF) في كل مكان')
ON CONFLICT (key) DO NOTHING;

-- The ladder's privilege arrays are derived, so add the new key to every level
-- that unlocks it without touching anything the admin already edited.
UPDATE royal_levels
   SET privileges = privileges || '["animated_avatar"]'::jsonb
 WHERE level >= 4
   AND NOT privileges @> '["animated_avatar"]'::jsonb;

-- Each level row carries the privilege keys available at that level (cumulative),
-- so the whole 1..50 ladder is defined in the database itself.
UPDATE royal_levels rl
   SET privileges = (
         SELECT COALESCE(jsonb_agg(p.key ORDER BY p.level, p.key), '[]'::jsonb)
           FROM royal_privileges p
          WHERE p.is_active AND p.level <= rl.level
       ),
       updated_at = now()
 WHERE rl.privileges = '[]'::jsonb;

-- Hard ladder: 25M × (n-1)² × 1.08^(n-1) diamonds (L2 = 27M, L10 ≈ 4.0B,
-- L20 ≈ 39B, L50 ≈ 2.6T). Only rows still on the old (n-1)²×10M default move,
-- so an admin's edited requirement is never overwritten.
UPDATE royal_levels
   SET required_diamonds = (round(25000000::numeric * power(level - 1, 2) * power(1.08::numeric, level - 1) / 1000000) * 1000000)::bigint,
       updated_at = now()
 WHERE level > 1
   AND required_diamonds = ((level - 1)::bigint * (level - 1) * 10000000);

CREATE TABLE IF NOT EXISTS user_royal_state (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level integer NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 50),
  -- An admin can pin a level: the monthly decay never touches a pinned account.
  pinned boolean NOT NULL DEFAULT false,
  cycle_start date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Baghdad')::date,
  royal_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_royal_state_id_idx
  ON user_royal_state (royal_id) WHERE royal_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS royal_level_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level integer NOT NULL,
  previous_level integer,
  source text NOT NULL DEFAULT 'auto',
  actor_admin uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS royal_level_history_user_idx
  ON royal_level_history (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS royal_id_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  royal_id text NOT NULL,
  level integer,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  replaced_at timestamptz
);
CREATE INDEX IF NOT EXISTS royal_id_history_user_idx ON royal_id_history (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS royal_id_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  royal_id text NOT NULL CHECK (royal_id ~ '^[0-9]{4}$'),
  status text NOT NULL DEFAULT 'pending',
  note text,
  admin_note text,
  reviewed_by uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS royal_id_requests_status_idx ON royal_id_requests (status, created_at DESC);

INSERT INTO app_settings (key, value) VALUES
  ('royal_system_enabled', 'true'::jsonb),
  ('royal_cycle_days',     '30'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- «رابط الحالة»: one row per new account that signed up through a member's link.
-- `referred_id` is unique, so an account can only ever pay one bonus.
CREATE TABLE IF NOT EXISTS referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  reward integer NOT NULL DEFAULT 50000,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals (referrer_id, created_at DESC);

-- «رابط الحالة» short code: 4 letters + 4 digits (e.g. YALA4821), one per account.
-- It is separate from `username` (the login ID), so the link never exposes the account ID.
CREATE OR REPLACE FUNCTION gen_referral_code() RETURNS text AS $$
DECLARE
  letters text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  code text := '';
BEGIN
  FOR i IN 1..4 LOOP
    code := code || substr(letters, 1 + floor(random() * length(letters))::integer, 1);
  END LOOP;
  RETURN code || lpad(floor(random() * 10000)::integer::text, 4, '0');
END;
$$ LANGUAGE plpgsql VOLATILE;

ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code text;
UPDATE users SET referral_code = gen_referral_code() WHERE referral_code IS NULL;
ALTER TABLE users ALTER COLUMN referral_code SET DEFAULT gen_referral_code();
CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_key ON users (referral_code);

-- «دعوة الأصدقاء»: each invitation is its own unique link (its own code), so the owner
-- sees exactly which friend joined and what that invitation paid. `accepted_by` is
-- unique, so one account can only ever accept a single invitation.
CREATE TABLE IF NOT EXISTS friend_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  note text,
  accepted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  reward integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS friend_invites_inviter_idx ON friend_invites (inviter_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS friend_invites_accepted_key
  ON friend_invites (accepted_by) WHERE accepted_by IS NOT NULL;

-- ------------------------------------------------------------ authentication
-- Sessions: bumping `token_version` signs the account out of every other device.
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
-- Google account subject (`sub`), so one Google identity maps to one UID only.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub text;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_key ON users (google_sub) WHERE google_sub IS NOT NULL;

-- One-shot email confirmation links; signup and «ربط البريد» both use this table.
CREATE TABLE IF NOT EXISTS email_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_verifications_user_idx ON email_verifications (user_id, created_at DESC);

-- Login history for the admin accounts section (never stores passwords or OTPs).
CREATE TABLE IF NOT EXISTS login_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method text NOT NULL,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_events_user_idx ON login_events (user_id, created_at DESC);

-- «حساب واحد · جلسة نشطة واحدة»: one row per sign-in. The user JWT carries the
-- session id (`sid`); once the row is revoked here (a newer sign-in, the member
-- signing out, or the admin ending it) every API call and socket of that device is
-- refused, so a replaced device can never send messages, call or move money.
CREATE TABLE IF NOT EXISTS user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_version integer NOT NULL DEFAULT 0,
  device text,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoke_reason text
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_sessions_active_idx ON user_sessions (user_id) WHERE revoked_at IS NULL;

-- --------------------------------------------- AI companions (مكالمات الذكاء الاصطناعي)
-- Virtual personas live in their own table: no login accounts, no wallet, no fake users.
CREATE TABLE IF NOT EXISTS ai_personas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  gender text NOT NULL DEFAULT 'female',
  age integer NOT NULL DEFAULT 22,
  country text,
  dialect text,
  personality text,
  style text,
  greeting text,
  voice_pitch numeric(4, 2) NOT NULL DEFAULT 1.00,
  voice_rate numeric(4, 2) NOT NULL DEFAULT 1.00,
  voice_hint text,
  look jsonb NOT NULL DEFAULT '{}'::jsonb,
  avatar_url text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_personas_active_idx ON ai_personas (is_active, gender, sort_order, name);

CREATE TABLE IF NOT EXISTS ai_persona_favorites (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES ai_personas(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, persona_id)
);

CREATE TABLE IF NOT EXISTS ai_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES ai_personas(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'video',
  mode text NOT NULL DEFAULT 'voice',
  seconds integer NOT NULL DEFAULT 0,
  turns integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS ai_calls_user_idx ON ai_calls (user_id, started_at DESC);

-- Room music library (الموسيقى المحفوظة). Every song a room plays is kept here, so the
-- list survives closing the app, a sign-out, a restart and everyone leaving the room.
-- Deleting a row only removes it from the list: the audio file in /uploads (or the
-- remote URL) is never deleted.
CREATE TABLE IF NOT EXISTS room_music_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  title text NOT NULL,
  url text NOT NULL,
  cover_url text,
  duration_seconds integer NOT NULL DEFAULT 0,
  added_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One row per file per room: adding the same song again never duplicates it.
CREATE UNIQUE INDEX IF NOT EXISTS room_music_tracks_room_url_idx ON room_music_tracks (room_id, url);
CREATE INDEX IF NOT EXISTS room_music_tracks_room_idx ON room_music_tracks (room_id, created_at DESC);

-- What the room plays now, where it stopped and whether it was playing, so a member who
-- walks back in (or signs in on another device) resumes the same song at the same spot.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS music_track_id uuid;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS music_position_seconds integer NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS music_playing boolean NOT NULL DEFAULT false;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS music_updated_at timestamptz;

-- «مشاهدة يوتيوب»: each member's own watch history and favourites. One row per
-- (member, video), so the same video is never stored twice and the history and the
-- favourites list both read the same record. Only the public video id and its title
-- are kept — no video file, no download link and no YouTube account is involved.
CREATE TABLE IF NOT EXISTS youtube_videos (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id text NOT NULL,
  title text,
  favorite boolean NOT NULL DEFAULT false,
  watch_count integer NOT NULL DEFAULT 1,
  watched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, video_id)
);
CREATE INDEX IF NOT EXISTS youtube_videos_user_idx ON youtube_videos (user_id, watched_at DESC);

-- ============================================================================
-- ROYAL REWARDS, VAULT, ID RULES, MONTHLY CYCLES AND ADMIN AUDIT
-- ----------------------------------------------------------------------------
-- Every level 1..50 owns real reward rows. Granting one writes a claim row
-- (`royal_reward_claims`, unique per user + reward) and moves the actual value
-- into the existing systems: the diamond wallet, the gold wallet, the gift bag,
-- the avatar-frame collection or the member's royal vault. A reward is never
-- shown before it has been delivered, and a claim can never be paid twice.
-- ============================================================================

-- Digits of the royal identity a level issues (0 = the level issues none).
-- 1..30 → a unique 5-digit ID, 31..39 → admin-defined, 40..50 → 4 digits.
ALTER TABLE royal_levels ADD COLUMN IF NOT EXISTS id_digits integer NOT NULL DEFAULT 0;
UPDATE royal_levels
   SET id_digits = CASE WHEN level >= 40 THEN 4 ELSE 5 END
 WHERE id_digits = 0;

-- The highest level whose rewards have already been delivered, so a boot or a
-- page reload never re-walks the whole ladder.
ALTER TABLE user_royal_state ADD COLUMN IF NOT EXISTS rewards_level integer NOT NULL DEFAULT 0;
-- A level-50 identity approved by the general admin is final and never replaced.
ALTER TABLE user_royal_state ADD COLUMN IF NOT EXISTS royal_id_final boolean NOT NULL DEFAULT false;
-- One pre-cycle reminder per monthly cycle.
ALTER TABLE user_royal_state ADD COLUMN IF NOT EXISTS cycle_reminded boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS royal_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level integer NOT NULL REFERENCES royal_levels(level) ON DELETE CASCADE,
  -- diamonds | gold | frame | gift | title | badge | entry | background | card |
  -- crown | bubble | sticker | effect | sound | color | box | privilege
  kind text NOT NULL,
  name text NOT NULL,
  amount bigint NOT NULL DEFAULT 0 CHECK (amount >= 0),
  -- Cosmetic catalog key (avatar_frames.slug) for frame/card/bubble/entry rewards.
  frame_slug text,
  -- Gift catalog key (gifts.slug) for gift rewards.
  gift_slug text,
  -- Privilege key (royal_privileges.key) for privilege rewards.
  privilege_key text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS royal_rewards_key_idx ON royal_rewards (level, kind, name);
CREATE INDEX IF NOT EXISTS royal_rewards_level_idx ON royal_rewards (level, sort_order, created_at);

-- One row per delivered reward. This table is both the reward log and the
-- idempotency ledger: the unique (user, reward) index makes a second payout
-- impossible even if a request is retried or two tabs sync at once.
CREATE TABLE IF NOT EXISTS royal_reward_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level integer NOT NULL,
  reward_id uuid NOT NULL REFERENCES royal_rewards(id) ON DELETE RESTRICT,
  kind text NOT NULL,
  name text NOT NULL,
  amount bigint NOT NULL DEFAULT 0,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  granted_by text NOT NULL DEFAULT 'auto',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS royal_reward_claims_once_idx
  ON royal_reward_claims (user_id, reward_id);
CREATE INDEX IF NOT EXISTS royal_reward_claims_user_idx
  ON royal_reward_claims (user_id, created_at DESC);

-- «خزانة الامتيازات»: every badge, crown, title, background, effect, sticker,
-- colour, sound, box or privilege the member owns. Frames/cards/bubbles/entries
-- stay in the existing cosmetic collection (user_avatar_frames), so nothing is
-- duplicated and every acquired item keeps working after a level drop.
CREATE TABLE IF NOT EXISTS user_royal_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  item_key text NOT NULL,
  name text NOT NULL,
  level integer NOT NULL DEFAULT 1,
  source text NOT NULL DEFAULT 'level_reward',
  equipped boolean NOT NULL DEFAULT false,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_royal_items_key_idx
  ON user_royal_items (user_id, kind, item_key);
CREATE INDEX IF NOT EXISTS user_royal_items_user_idx
  ON user_royal_items (user_id, equipped DESC, level DESC);

-- Every royal change made from the panel: who, what, old → new, why, when.
CREATE TABLE IF NOT EXISTS royal_admin_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  admin_name text NOT NULL DEFAULT '',
  action text NOT NULL,
  target_user uuid REFERENCES users(id) ON DELETE SET NULL,
  target_name text,
  old_value text,
  new_value text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS royal_admin_logs_idx ON royal_admin_logs (created_at DESC);

-- One row per monthly review run (the per-user result stays in
-- royal_level_history), so the admin can see every cycle that actually ran.
CREATE TABLE IF NOT EXISTS royal_monthly_cycles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_start date NOT NULL,
  cycle_end date NOT NULL,
  cycle_days integer NOT NULL,
  reviewed integer NOT NULL DEFAULT 0,
  downgraded integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS royal_monthly_cycles_idx ON royal_monthly_cycles (created_at DESC);

-- ---------------------------------------------------------------- reward seeds
-- Diamonds at every level: no level is ever reward-less. The admin edits or
-- replaces any of these rows from ROYAL ADMIN CONTROL PANEL.
INSERT INTO royal_rewards (level, kind, name, amount, sort_order)
SELECT n, 'diamonds', 'مكافأة المستوى ' || n || ' — ماسات', (n * 100000)::bigint, 10
  FROM generate_series(1, 50) AS n
ON CONFLICT (level, kind, name) DO NOTHING;

-- Gold every five levels (the games currency), credited to wallets.gold.
INSERT INTO royal_rewards (level, kind, name, amount, sort_order)
SELECT n, 'gold', 'مكافأة ذهبية — المستوى ' || n, (n * 100)::bigint, 15
  FROM generate_series(5, 50, 5) AS n
ON CONFLICT (level, kind, name) DO NOTHING;

-- Real cosmetics, gifts, titles and collectibles on the ladder. Frame slugs are
-- avatar_frames.slug (they are delivered to the frame collection), gift slugs
-- are gifts.slug (delivered to the gift bag, sendable like any owned gift).
INSERT INTO royal_rewards (level, kind, name, amount, frame_slug, gift_slug, sort_order)
SELECT * FROM (VALUES
  (5::int,  'gift'::text,  'باقة ورود ملكية'::text,        0::bigint, NULL::text, 'roses'::text,       20),
  (10,      'frame',       'إطار النار الملكي',            0,         'fire',      NULL,                20),
  (10,      'badge',       'شارة النبيل',                  0,         NULL,        NULL,                30),
  (12,      'bubble',      'فقاعة نيون ملكية',             0,         'bubble-neon', NULL,              20),
  (15,      'gift',        'قلوب متطايرة',                 0,         NULL,        'hearts',            20),
  (15,      'card',        'بطاقة اسم زجاجية',             0,         'card-glass', NULL,               30),
  (17,      'color',       'لون الاسم الذهبي',             0,         NULL,        NULL,                20),
  (20,      'frame',       'إطار النسر الفضي',             0,         'eagle-silver', NULL,             20),
  (20,      'title',       'كونت',                         0,         NULL,        NULL,                30),
  (20,      'entry',       'دخولية الورود الملكية',        0,         'entry-rose', NULL,               40),
  (22,      'sound',       'صوت الدخول الفضي',             0,         NULL,        NULL,                20),
  (24,      'bubble',      'فقاعة متدرجة ملكية',           0,         'bubble-gradient', NULL,          20),
  (25,      'gift',        'ماسة متحركة',                  0,         NULL,        'diamond',           20),
  (25,      'card',        'بطاقة اسم ذهبية',              0,         'card-gold', NULL,                30),
  (27,      'sticker',     'ملصقات ملكية',                 0,         NULL,        NULL,                20),
  (30,      'frame',       'إطار النسر الذهبي',            0,         'eagle-gold', NULL,               20),
  (30,      'title',       'دوق VIP',                      0,         NULL,        NULL,                30),
  (30,      'badge',       'شارة الدوق',                   0,         NULL,        NULL,                40),
  (30,      'entry',       'دخولية البرق الملكي',          0,         'entry-lightning', NULL,          50),
  (33,      'color',       'لون الاسم الألماسي',           0,         NULL,        NULL,                20),
  (33,      'box',         'صندوق الكنز الملكي',           0,         NULL,        NULL,                30),
  (35,      'card',        'بطاقة التاج والألماس',         0,         'card-crown', NULL,               20),
  (35,      'gift',        'أسد ذهبي',                     0,         NULL,        'golden-lion',       30),
  (35,      'effect',      'تأثير الهدية الذهبي',          0,         NULL,        NULL,                40),
  (36,      'bubble',      'فقاعة ملكية بنفسجية',          0,         'bubble-royal', NULL,             20),
  (40,      'frame',       'إطار الألماس الملكي',          0,         'diamond-gold', NULL,             20),
  (40,      'title',       'أمير ملكي',                    0,         NULL,        NULL,                30),
  (40,      'crown',       'تاج الأمير',                   0,         NULL,        NULL,                40),
  (40,      'entry',       'دخولية الألعاب النارية',       0,         'entry-fireworks', NULL,          50),
  (40,      'background',  'خلفية الأمير الملكية',         0,         NULL,        NULL,                60),
  (43,      'box',         'صندوق الإمبراطور',             0,         NULL,        NULL,                20),
  (44,      'sound',       'صوت الدخول الملكي',            0,         NULL,        NULL,                20),
  (45,      'gift',        'يخت ملكي',                     0,         NULL,        'royal-yacht',       20),
  (45,      'card',        'بطاقة سوداء فاخرة',            0,         'card-black-gold', NULL,          30),
  (45,      'sticker',     'ملصقات الإمبراطور',            0,         NULL,        NULL,                40),
  (48,      'bubble',      'فقاعة نارية إمبراطورية',       0,         'bubble-fire', NULL,              20),
  (50,      'frame',       'الإطار الإمبراطوري الأبدي',    0,         'royal-crown', NULL,              20),
  (50,      'title',       'الأبدي — الإمبراطور الخالد',   0,         NULL,        NULL,                30),
  (50,      'crown',       'التاج الأبدي',                 0,         NULL,        NULL,                40),
  (50,      'entry',       'دخولية إمبراطورية',            0,         'entry-crown', NULL,              50),
  (50,      'card',        'بطاقة الإمبراطور',             0,         'card-holo', NULL,                60),
  (50,      'background',  'خلفية القصر الملكي',           0,         NULL,        NULL,                70),
  (50,      'color',       'لون الإمبراطور',               0,         NULL,        NULL,                80),
  (50,      'badge',       'الشارة الإمبراطورية',          0,         NULL,        NULL,                90),
  (50,      'effect',      'تأثير الإمبراطور',             0,         NULL,        NULL,               100),
  (50,      'gift',        'كنز الإمبراطور',               0,         NULL,        'treasure',         110)
) AS seed(level, kind, name, amount, frame_slug, gift_slug, sort_order)
ON CONFLICT (level, kind, name) DO NOTHING;

-- ----------------------------------------------------------------------------
-- Royal calculation mode + admin-controlled monthly window.
-- 'combined' (default) qualifies a level by `required_diamonds` (paid recharge +
-- real diamond consumption). 'separate' qualifies it by BOTH independent
-- thresholds below, so the general admin can require e.g. 5M recharge AND 5M
-- consumption for the same level. 0 means "no condition" for that metric.
-- ----------------------------------------------------------------------------
ALTER TABLE royal_levels ADD COLUMN IF NOT EXISTS required_recharge bigint NOT NULL DEFAULT 0;
ALTER TABLE royal_levels ADD COLUMN IF NOT EXISTS required_consumption bigint NOT NULL DEFAULT 0;

INSERT INTO app_settings (key, value) VALUES
  ('royal_calc_mode',   '"combined"'::jsonb),
  ('royal_cycle_start', 'null'::jsonb),
  ('royal_cycle_end',   'null'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- A monthly drop holds the lost level: the lifetime ledger alone can never
-- re-promote the member. New recharge/consumption after the review clears it.
ALTER TABLE user_royal_state ADD COLUMN IF NOT EXISTS decay_hold boolean NOT NULL DEFAULT false;

-- ============================================================================
-- «مركز المظاهر والدخوليات VIP» — unified looks & VIP entries
-- ----------------------------------------------------------------------------
-- One catalog (avatar_frames) keeps every cosmetic type: frames, royal frames,
-- ID badges, profile cards, chat bubbles, room/profile entries, titles, name
-- styles, backgrounds, gift/entry/visual effects, badges and crowns. Ownership
-- stays in user_avatar_frames, the worn slot in users.avatar_frame_id or
-- user_cosmetics(category). Nothing is duplicated.
-- ============================================================================
ALTER TABLE avatar_frames DROP CONSTRAINT IF EXISTS avatar_frames_kind_check;
ALTER TABLE avatar_frames ADD CONSTRAINT avatar_frames_kind_check
  CHECK (kind IN ('design', 'image', 'video'));

ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_url text;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_poster_url text;
-- 0 = play the whole file; otherwise stop after this many seconds.
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_duration_seconds integer NOT NULL DEFAULT 0;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_loop boolean NOT NULL DEFAULT false;
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS video_sound boolean NOT NULL DEFAULT false;
-- free | exclusive (grant only) | purchasable — mirrors price/admin_only.
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS tier text NOT NULL DEFAULT 'purchasable';
CREATE INDEX IF NOT EXISTS avatar_frames_cat_active_idx ON avatar_frames (category, is_active, sort_order);

-- Append-only log of every catalog change made by an administrator.
CREATE TABLE IF NOT EXISTS cosmetic_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid,
  item_name text NOT NULL DEFAULT '',
  action text NOT NULL CHECK (action IN ('create', 'update', 'delete', 'grant', 'revoke')),
  admin_id uuid,
  admin_name text NOT NULL DEFAULT '',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cosmetic_audit_time_idx ON cosmetic_audit (created_at DESC);

-- A few free items so the new sections are never empty. Admins replace them.
INSERT INTO avatar_frames (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category, description, tier)
SELECT * FROM (VALUES
  ('title-royal-member', 'عضو ملكي',      'Royal Member',  'design', NULL, 0, 'common', 0, false, 10, 'title',      'لقب يظهر تحت اسمك في الملف والغرف', 'free'),
  ('title-vip-star',     'نجم VIP',       'VIP Star',      'design', NULL, 0, 'rare',   0, false, 20, 'title',      'لقب مميز لأعضاء VIP',                'free'),
  ('name-gold',          'اسم ذهبي',      'Golden Name',   'design', 'gold', 0, 'rare', 0, false, 10, 'name_style', 'تدرّج ذهبي لاسمك',                   'free'),
  ('name-neon',          'اسم نيون وردي', 'Neon Pink Name','design', 'neon', 0, 'rare', 0, false, 20, 'name_style', 'توهّج نيون وردي لاسمك',              'free'),
  ('profilebg-night',    'خلفية ليلية',   'Night Profile', 'design', 'night',0, 'common',0, false, 10, 'profile_bg','خلفية داكنة أنيقة للملف الشخصي',     'free'),
  ('badge-vip-gold',     'وسام VIP الذهبي','Gold VIP Badge','design', 'gold', 0, 'vip',  0, false, 10, 'badge',      'وسام ذهبي بجانب اسمك',               'free')
) AS seed(slug, name, name_en, kind, design, price, rarity, duration_days, is_rare, sort_order, category, description, tier)
ON CONFLICT (slug) DO NOTHING;

-- ============================================================================
-- «الدخوليات الملكية 1–50» — one exclusive room entry per royal level
-- ----------------------------------------------------------------------------
-- Each level of the royal ladder owns its own arrival scene. The catalog row is
-- the single source (category = 'entry', design = 'royal-<level>', royal_level
-- = the level that unlocks it); the client draws the scene from that number, so
-- all fifty stay razor sharp without downloading a single video.
-- The entries are `exclusive`: they are granted by the ladder, never sold.
-- ============================================================================
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS royal_level integer;
CREATE INDEX IF NOT EXISTS avatar_frames_royal_level_idx
  ON avatar_frames (royal_level) WHERE royal_level IS NOT NULL;

INSERT INTO avatar_frames
  (slug, name, name_en, kind, design, price, rarity, duration_days, is_rare,
   sort_order, category, description, tier, royal_level, is_active)
SELECT
  'royal-entry-' || rl.level,
  'دخولية ' || rl.name_ar,
  'Royal Entry ' || rl.level,
  'design',
  'royal-' || rl.level,
  0, 'vip', 0, true,
  1000 + rl.level,
  'entry',
  'دخولية ملكية حصرية تفتح في المستوى ' || rl.level || ' — تُمنح تلقائياً ولا تُشترى',
  'exclusive',
  rl.level,
  true
FROM royal_levels rl
ON CONFLICT (slug) DO NOTHING;

-- Everyone already on the ladder owns every entry up to their level (permanent).
INSERT INTO user_avatar_frames (user_id, frame_id)
SELECT s.user_id, f.id
  FROM user_royal_state s
  JOIN avatar_frames f ON f.royal_level IS NOT NULL AND f.royal_level <= s.level
 WHERE s.level >= 1
ON CONFLICT (user_id, frame_id) DO NOTHING;

-- ... and wears the entry of their current level unless they chose another look.
INSERT INTO user_cosmetics (user_id, category, item_id)
SELECT s.user_id, 'entry', f.id
  FROM user_royal_state s
  JOIN avatar_frames f ON f.category = 'entry' AND f.royal_level = s.level
 WHERE s.level >= 1
   AND NOT EXISTS (
     SELECT 1 FROM user_cosmetics uc WHERE uc.user_id = s.user_id AND uc.category = 'entry'
   )
ON CONFLICT (user_id, category) DO NOTHING;

-- A royal entry already worn follows the level up; a look the member picked stays.
UPDATE user_cosmetics uc
   SET item_id = up.id, equipped_at = now()
  FROM user_royal_state s, avatar_frames up, avatar_frames cur
 WHERE uc.user_id = s.user_id
   AND uc.category = 'entry'
   AND up.category = 'entry' AND up.royal_level = s.level
   AND cur.id = uc.item_id
   AND cur.royal_level IS NOT NULL
   AND cur.royal_level < s.level;

-- The ladder hands the entries out itself: whenever a member's royal level is
-- created or changes, the trigger grants every entry up to that level and moves
-- the worn one up (a look the member chose on purpose is never replaced).
CREATE OR REPLACE FUNCTION grant_royal_entries() RETURNS trigger AS $$
BEGIN
  IF NEW.level >= 1 THEN
    INSERT INTO user_avatar_frames (user_id, frame_id)
    SELECT NEW.user_id, f.id FROM avatar_frames f
     WHERE f.royal_level IS NOT NULL AND f.royal_level <= NEW.level
    ON CONFLICT (user_id, frame_id) DO NOTHING;

    INSERT INTO user_cosmetics (user_id, category, item_id)
    SELECT NEW.user_id, 'entry', f.id FROM avatar_frames f
     WHERE f.category = 'entry' AND f.royal_level = NEW.level
    ON CONFLICT (user_id, category) DO NOTHING;

    UPDATE user_cosmetics uc
       SET item_id = up.id, equipped_at = now()
      FROM avatar_frames up, avatar_frames cur
     WHERE uc.user_id = NEW.user_id AND uc.category = 'entry'
       AND up.category = 'entry' AND up.royal_level = NEW.level
       AND cur.id = uc.item_id
       AND cur.royal_level IS NOT NULL AND cur.royal_level < NEW.level;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS royal_entries_grant ON user_royal_state;
CREATE TRIGGER royal_entries_grant
  AFTER INSERT OR UPDATE OF level ON user_royal_state
  FOR EACH ROW EXECUTE FUNCTION grant_royal_entries();

-- A brand-new account is level 1 on the ladder, so it receives the level-1 royal
-- entry the moment it is created (no royal state row is forced here: the ladder
-- still creates that lazily, exactly as before). Bots stay out of the ladder.
CREATE OR REPLACE FUNCTION grant_start_royal_entry() RETURNS trigger AS $$
BEGIN
  IF NOT NEW.is_bot THEN
    INSERT INTO user_avatar_frames (user_id, frame_id)
    SELECT NEW.id, f.id FROM avatar_frames f
     WHERE f.category = 'entry' AND f.royal_level = 1
    ON CONFLICT (user_id, frame_id) DO NOTHING;

    INSERT INTO user_cosmetics (user_id, category, item_id)
    SELECT NEW.id, 'entry', f.id FROM avatar_frames f
     WHERE f.category = 'entry' AND f.royal_level = 1
       AND NOT EXISTS (
         SELECT 1 FROM user_cosmetics uc WHERE uc.user_id = NEW.id AND uc.category = 'entry'
       )
    ON CONFLICT (user_id, category) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_royal_entry ON users;
CREATE TRIGGER users_royal_entry
  AFTER INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION grant_start_royal_entry();

-- One-time backfill: every existing member who wears no entry at all gets the
-- level-1 one (the level trigger handles everyone above level 1).
INSERT INTO user_avatar_frames (user_id, frame_id)
SELECT u.id, f.id FROM users u
  JOIN avatar_frames f ON f.category = 'entry' AND f.royal_level = 1
 WHERE NOT u.is_bot
   AND NOT EXISTS (SELECT 1 FROM user_cosmetics uc WHERE uc.user_id = u.id AND uc.category = 'entry')
ON CONFLICT (user_id, frame_id) DO NOTHING;

INSERT INTO user_cosmetics (user_id, category, item_id)
SELECT u.id, 'entry', f.id FROM users u
  JOIN avatar_frames f ON f.category = 'entry' AND f.royal_level = 1
 WHERE NOT u.is_bot
   AND NOT EXISTS (SELECT 1 FROM user_cosmetics uc WHERE uc.user_id = u.id AND uc.category = 'entry')
ON CONFLICT (user_id, category) DO NOTHING;

-- ------------------------------------- AI companions (2500 شخصية افتراضية)
-- A companion is a virtual persona, never a real account: no login, no wallet,
-- no `users` row. The photo columns record who licensed the photograph; while a
-- photo is still `pending` the client draws the persona's marked placeholder.
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS bio text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS interests text[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS traits text[] NOT NULL DEFAULT '{}';
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS tone text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS photo_status text NOT NULL DEFAULT 'pending';
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS photo_license text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS photo_credit text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS is_banned boolean NOT NULL DEFAULT false;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS ban_reason text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS messages_sent integer NOT NULL DEFAULT 0;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
-- The same licensed photograph can never be attached to two companions.
CREATE UNIQUE INDEX IF NOT EXISTS ai_personas_photo_unique
  ON ai_personas (avatar_url) WHERE avatar_url IS NOT NULL;

-- One private conversation per member per companion. `memory` holds the facts the
-- member shared (name, city, likes…) so the companion remembers across restarts.
CREATE TABLE IF NOT EXISTS ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES ai_personas(id) ON DELETE CASCADE,
  memory jsonb NOT NULL DEFAULT '{}'::jsonb,
  turns integer NOT NULL DEFAULT 0,
  auto_enabled boolean NOT NULL DEFAULT true,
  blocked boolean NOT NULL DEFAULT false,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, persona_id)
);
CREATE INDEX IF NOT EXISTS ai_conversations_user_idx
  ON ai_conversations (user_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'persona')),
  body text NOT NULL,
  provider text,
  model text,
  tokens_in integer NOT NULL DEFAULT 0,
  tokens_out integer NOT NULL DEFAULT 0,
  cost_usd numeric(10, 6) NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS ai_messages_conversation_idx
  ON ai_messages (conversation_id, created_at DESC);

-- The hourly planner writes one row per message and the dispatcher sends it when
-- its scheduled time arrives — also while the member's app is closed. The unique
-- key makes the 10-per-hour ceiling and a retried planner both safe.
CREATE TABLE IF NOT EXISTS ai_message_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  persona_id uuid NOT NULL REFERENCES ai_personas(id) ON DELETE CASCADE,
  hour_bucket timestamptz NOT NULL,
  slot integer NOT NULL,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  body text,
  error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, hour_bucket, slot)
);
CREATE INDEX IF NOT EXISTS ai_message_outbox_due_idx
  ON ai_message_outbox (status, scheduled_at);

-- AI spend, one row per Baghdad day: the economy that stops an API bill runaway.
CREATE TABLE IF NOT EXISTS ai_usage_daily (
  day date PRIMARY KEY,
  calls integer NOT NULL DEFAULT 0,
  tokens_in bigint NOT NULL DEFAULT 0,
  tokens_out bigint NOT NULL DEFAULT 0,
  cost_usd numeric(12, 6) NOT NULL DEFAULT 0,
  failures integer NOT NULL DEFAULT 0
);

-- Errors and quality signals the admin panel shows (provider failures, empty
-- replies, repeated replies, budget stops).
CREATE TABLE IF NOT EXISTS ai_events (
  id bigserial PRIMARY KEY,
  kind text NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  persona_id uuid REFERENCES ai_personas(id) ON DELETE SET NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_events_created_idx ON ai_events (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_events_kind_idx ON ai_events (kind, created_at DESC);

-- A member opts in to the automatic companion messages (male accounts by default).
CREATE TABLE IF NOT EXISTS ai_companion_subscriptions (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ═══════════════════════════════════════════════════════════════════════════
-- YALLA PHONE — ROYAL LOVE (المتابعة الإجبارية + الحب المزدوج + الارتباط الملكي)
-- Every heart is awarded by the server from a real, stored event; the pair's
-- balance, the daily cap and the money hold all live in these tables.
-- ═══════════════════════════════════════════════════════════════════════════

-- One row: the admin's knobs for the whole system.
CREATE TABLE IF NOT EXISTS love_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT true,
  challenges_enabled boolean NOT NULL DEFAULT true,
  target_hearts integer NOT NULL DEFAULT 100,
  daily_cap integer NOT NULL DEFAULT 20,
  hearts_message integer NOT NULL DEFAULT 2,
  hearts_gift integer NOT NULL DEFAULT 3,
  hearts_challenge integer NOT NULL DEFAULT 5,
  hearts_daily integer NOT NULL DEFAULT 2,
  relationship_price integer NOT NULL DEFAULT 10000000,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO love_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- One row per couple. `user_a < user_b` keeps a single row per unordered pair.
CREATE TABLE IF NOT EXISTS love_pairs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hearts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_a <> user_b),
  UNIQUE (user_a, user_b)
);
CREATE INDEX IF NOT EXISTS love_pairs_b_idx ON love_pairs (user_b);

-- Every heart movement. The unique (pair, kind, ref) key is the anti-cheat:
-- a retried message, a replayed gift or a double claim can only count once.
CREATE TABLE IF NOT EXISTS love_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_id uuid NOT NULL REFERENCES love_pairs(id) ON DELETE CASCADE,
  kind text NOT NULL,
  ref_id text NOT NULL,
  hearts integer NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  day date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pair_id, kind, ref_id)
);
CREATE INDEX IF NOT EXISTS love_events_pair_idx ON love_events (pair_id, created_at DESC);

-- Hearts earned per Baghdad day, used to enforce the admin's daily ceiling.
CREATE TABLE IF NOT EXISTS love_daily (
  pair_id uuid NOT NULL REFERENCES love_pairs(id) ON DELETE CASCADE,
  day date NOT NULL,
  hearts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (pair_id, day)
);

-- The catalog of shared daily challenges (admin managed).
CREATE TABLE IF NOT EXISTS love_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  kind text NOT NULL,             -- messages | gift | question | activity
  target integer NOT NULL DEFAULT 1,
  hearts integer NOT NULL DEFAULT 5,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO love_challenges (key, title, description, kind, target, hearts, sort_order) VALUES
  ('messages_5', 'تبادل رسائل متبادلة', 'أرسلوا 5 رسائل متبادلة اليوم بين الطرفين.', 'messages', 5, 5, 1),
  ('gift_1', 'هدية داخل الدردشة', 'أرسل الطرفان هدية واحدة على الأقل داخل المحادثة.', 'gift', 1, 5, 2),
  ('question_1', 'سؤال التعارف', 'أجب أنت وشريكك عن سؤال اليوم.', 'question', 2, 5, 3),
  ('activity_1', 'نشاط يومي مشترك', 'تفاعل الطرفان اليوم: رسالة أو مكالمة من كل طرف.', 'activity', 2, 5, 4)
ON CONFLICT (key) DO NOTHING;

-- Each partner's answer to the daily acquaintance question.
CREATE TABLE IF NOT EXISTS love_answers (
  pair_id uuid NOT NULL REFERENCES love_pairs(id) ON DELETE CASCADE,
  day date NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (pair_id, day, user_id)
);

-- The relationship frames/badges the admin publishes (design, image or video).
CREATE TABLE IF NOT EXISTS love_frames (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  kind text NOT NULL DEFAULT 'design',  -- design | image | video
  design text,                          -- animated vector scene key
  image_url text,
  video_url text,
  min_hearts integer NOT NULL DEFAULT 100,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO love_frames (name, kind, design, min_hearts, sort_order) VALUES
  ('الإطار الملكي', 'design', 'royal', 100, 1),
  ('القلب الذهبي', 'design', 'golden', 100, 2),
  ('الحب الأبدي', 'design', 'eternal', 100, 3)
ON CONFLICT (name) DO NOTHING;

-- Active and past relationships. Two partial unique indexes stop a member from
-- holding two active relationships at once (they can never switch partner silently).
CREATE TABLE IF NOT EXISTS love_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_id uuid NOT NULL REFERENCES love_pairs(id) ON DELETE CASCADE,
  user_a uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  frame_id uuid REFERENCES love_frames(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active',   -- active | ended
  request_id uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid REFERENCES users(id) ON DELETE SET NULL,
  end_reason text,
  CHECK (user_a <> user_b)
);
CREATE UNIQUE INDEX IF NOT EXISTS love_relationships_active_a_idx
  ON love_relationships (user_a) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS love_relationships_active_b_idx
  ON love_relationships (user_b) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS love_relationships_pair_idx ON love_relationships (pair_id, started_at DESC);

-- A royal proposal. The requester's coins are moved to an escrow hold when the
-- request is created and settled only on accept (refunded on reject/cancel).
CREATE TABLE IF NOT EXISTS love_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_id uuid NOT NULL REFERENCES love_pairs(id) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  price integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',  -- pending | accepted | rejected | cancelled
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (requester_id <> target_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS love_requests_pending_idx
  ON love_requests (pair_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS love_requests_target_idx ON love_requests (target_id, status);
CREATE INDEX IF NOT EXISTS love_requests_requester_idx ON love_requests (requester_id, status);

-- Full admin audit trail for every love setting, frame, challenge and account action.
CREATE TABLE IF NOT EXISTS love_admin_logs (
  id bigserial PRIMARY KEY,
  admin_id uuid,
  admin_name text,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS love_admin_logs_created_idx ON love_admin_logs (created_at DESC);

-- «غرفة مشاهدة يوتيوب»: one video per room, watched together. While playing, the
-- real position is position_seconds + (now() - updated_at), so a member who walks
-- in late or reconnects joins at the right second.
CREATE TABLE IF NOT EXISTS room_watch_state (
  room_id uuid PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
  video_id text,
  title text,
  playing boolean NOT NULL DEFAULT false,
  position_seconds integer NOT NULL DEFAULT 0,
  set_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- «غرفة البليارد»: a real 1 ضد 1 table inside a room. One live match per room
-- (the partial unique index); every finished table stays as the match history.
CREATE TABLE IF NOT EXISTS billiards_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  challenger_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opponent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',  -- pending | playing | finished | declined | cancelled
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  turn_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  winner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK (challenger_id <> opponent_id)
);
CREATE INDEX IF NOT EXISTS billiards_matches_room_idx ON billiards_matches (room_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS billiards_matches_live_idx
  ON billiards_matches (room_id) WHERE status IN ('pending', 'playing');

-- «نظام الأعضاء الخمسة + قائمة العين»: the real entry ledger of a voice room.
-- One open row per visit (`left_at IS NULL`); `seq` keeps the order exact when
-- several people walk in inside the same timestamp. The first five open rows are
-- the strip above the stage, everyone else is the eye list. Rejoining after a
-- leave opens a NEW row, so the member is treated as a fresh entry.
CREATE TABLE IF NOT EXISTS room_presence (
  seq bigserial PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS room_presence_active_idx
  ON room_presence (room_id, user_id) WHERE left_at IS NULL;
CREATE INDEX IF NOT EXISTS room_presence_room_idx ON room_presence (room_id, joined_at, seq);
CREATE INDEX IF NOT EXISTS room_presence_user_idx ON room_presence (user_id);

-- «كتم» — the room-level restriction (not the mic mute). While a row is active
-- (`revoked_at IS NULL` and not expired) the member cannot chat, take a mic,
-- send gifts, invite or play in that room; every route re-checks it server-side.
CREATE TABLE IF NOT EXISTS room_mutes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS room_mutes_room_idx ON room_mutes (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS room_mutes_active_idx
  ON room_mutes (room_id, user_id) WHERE revoked_at IS NULL;

-- No socket survives a restart, so an open visit from before it is a ghost.
UPDATE room_presence SET left_at = now() WHERE left_at IS NULL;

-- =====================================================================
-- Royal profile: dynamic functions + per-user permission grants
-- =====================================================================
-- The profile's «الوظائف شائعة الاستخدام» grid is data, not hardcoded: the
-- built-in tiles are seeded once (admin edits win), and every tile may require
-- a permission. A tile is shown only when the caller really holds it.
CREATE TABLE IF NOT EXISTS profile_functions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name_ar text NOT NULL DEFAULT '',
  name_en text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'sparkle',
  url text NOT NULL DEFAULT '/',
  permission text,
  kind text NOT NULL DEFAULT 'builtin' CHECK (kind IN ('builtin', 'admin')),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO profile_functions (key, name_ar, name_en, icon, url, permission, kind, sort_order)
SELECT * FROM (VALUES
  ('agency_center', 'مركز الوكالة والضيف', 'Agency & guest center', 'users', '/agents', NULL, 'builtin', 10),
  ('charm_level', 'مستوى الجاذبية', 'Charm level', 'sparkle', '/levels', NULL, 'builtin', 20),
  ('wealth_level', 'مستوى الثروة', 'Wealth level', 'star', '/royal', NULL, 'builtin', 30),
  ('backpack', 'حقيبة الظهر', 'Backpack', 'package', '/frames', NULL, 'builtin', 40),
  ('customer_service', 'خدمة العملاء', 'Customer service', 'shield', '/settings', NULL, 'builtin', 50),
  ('badge', 'الشارة', 'Badge', 'check', '/frames', NULL, 'builtin', 60),
  ('gift_gallery', 'معرض الهدايا', 'Gift gallery', 'gift', '#gifts', NULL, 'builtin', 70),
  ('store', 'المتجر', 'Store', 'card', '/ads', NULL, 'builtin', 80),
  ('events_center', 'مركز الفعاليات', 'Events center', 'play', '/activities', NULL, 'builtin', 90),
  ('duo_space', 'مساحة الثنائي', 'Duo space', 'heart', '/love', NULL, 'builtin', 100),
  ('close_friends', 'علاقة صداقة مقربة', 'Close friendship', 'users', '/families', NULL, 'builtin', 110)
) AS seed(key, name_ar, name_en, icon, url, permission, kind, sort_order)
ON CONFLICT (key) DO NOTHING;

-- Administrative sections: their tiles appear only for a member the permission
-- is granted to (directly or through an active rank). Each opens «لوحة الطاقم».
INSERT INTO profile_functions (key, name_ar, name_en, icon, url, permission, kind, sort_order)
SELECT * FROM (VALUES
  ('admin_rooms', 'إدارة الغرف', 'Manage rooms', 'mic', '/admin?tab=rooms', 'manage_rooms', 'admin', 200),
  ('admin_users', 'إدارة المستخدمين', 'Manage users', 'users', '/admin?tab=users', 'manage_users', 'admin', 210),
  ('admin_staff', 'إدارة المشرفين', 'Manage staff', 'userCheck', '/admin?tab=ranks', 'manage_staff', 'admin', 220),
  ('admin_agents', 'إدارة الوكالات', 'Manage agencies', 'briefcase', '/admin?tab=agents', 'manage_agents', 'admin', 230),
  ('admin_gifts', 'إدارة الهدايا', 'Manage gifts', 'gift', '/admin?tab=gift-store', 'manage_gifts', 'admin', 240),
  ('admin_store', 'إدارة المتجر', 'Manage store', 'shoppingBag', '/admin?tab=room-ads', 'manage_store', 'admin', 250),
  ('admin_cards', 'إدارة الكروت والإطارات', 'Manage cards & frames', 'frame', '/admin?tab=frames', 'manage_cards', 'admin', 260),
  ('admin_vip', 'إدارة VIP', 'Manage VIP', 'crown', '/admin?tab=levels-vip', 'manage_vip', 'admin', 270),
  ('admin_events', 'إدارة الفعاليات', 'Manage events', 'calendar', '/admin?tab=activities', 'manage_events', 'admin', 280),
  ('admin_recharge', 'إدارة الشحن', 'Manage recharge', 'wallet', '/admin?tab=orders', 'manage_recharge', 'admin', 290),
  ('admin_music', 'إدارة الموسيقى', 'Manage music', 'music', '/admin?tab=music', 'manage_music', 'admin', 300),
  ('admin_games', 'إدارة الألعاب', 'Manage games', 'game', '/admin?tab=ludo', 'manage_games', 'admin', 310),
  ('admin_calls', 'إدارة المكالمات', 'Manage calls', 'phone', '/admin?tab=calls', 'manage_calls', 'admin', 320),
  ('admin_chat', 'إدارة الدردشة', 'Manage chat', 'chat', '/admin?tab=reports', 'manage_chat', 'admin', 330),
  ('admin_security', 'الحماية والاعتراضات', 'Safety & appeals', 'shieldCheck', '/admin?tab=ai-security', 'manage_security', 'admin', 340),
  ('admin_reports', 'الإحصائيات والتقارير', 'Stats & reports', 'chart', '/admin?tab=overview', 'view_reports', 'admin', 350)
) AS seed(key, name_ar, name_en, icon, url, permission, kind, sort_order)
ON CONFLICT (key) DO NOTHING;

-- Every administrative tile used to open the same generic staff panel. Each one now
-- opens its own section of the admin panel (`/admin?tab=…`). Only rows still on the
-- old default are rewritten, so a URL an admin typed by hand is never overwritten.
UPDATE profile_functions AS f
   SET url = v.url, updated_at = now()
  FROM (VALUES
    ('admin_rooms', '/admin?tab=rooms'),
    ('admin_users', '/admin?tab=users'),
    ('admin_staff', '/admin?tab=ranks'),
    ('admin_agents', '/admin?tab=agents'),
    ('admin_gifts', '/admin?tab=gift-store'),
    ('admin_store', '/admin?tab=room-ads'),
    ('admin_cards', '/admin?tab=frames'),
    ('admin_vip', '/admin?tab=levels-vip'),
    ('admin_events', '/admin?tab=activities'),
    ('admin_recharge', '/admin?tab=orders'),
    ('admin_music', '/admin?tab=music'),
    ('admin_games', '/admin?tab=ludo'),
    ('admin_calls', '/admin?tab=calls'),
    ('admin_chat', '/admin?tab=reports'),
    ('admin_security', '/admin?tab=ai-security'),
    ('admin_reports', '/admin?tab=overview')
  ) AS v(key, url)
 WHERE f.key = v.key AND f.url = '/staff';

-- Per-user grants, independent of a rank. The server re-checks every one.
CREATE TABLE IF NOT EXISTS user_permissions (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission text NOT NULL,
  granted_by uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission)
);

CREATE TABLE IF NOT EXISTS permission_grants_log (
  id bigserial PRIMARY KEY,
  actor_kind text NOT NULL DEFAULT 'admin',
  actor_id uuid,
  actor_name text NOT NULL DEFAULT '',
  target_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  permission text NOT NULL,
  action text NOT NULL CHECK (action IN ('grant', 'revoke')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS permission_grants_log_target_idx
  ON permission_grants_log (target_user_id, created_at DESC);

-- «تاريخ الزوار»: one row per visitor, refreshed on every profile open.
CREATE TABLE IF NOT EXISTS profile_visits (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visitor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visits integer NOT NULL DEFAULT 1,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, visitor_id)
);
CREATE INDEX IF NOT EXISTS profile_visits_user_idx ON profile_visits (user_id, last_seen_at DESC);

-- ============================================================================
-- «الإطارات المتحركة الفاخرة» (premium animated avatar frames)
-- Seven built-in canvas effects (real motion, transparent background) plus the
-- admin's own uploaded WebM/PNG frames. `currency` says which wallet pays:
-- diamonds (gifts currency) or gold (games currency) — never mixed.
-- ============================================================================
ALTER TABLE avatar_frames ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'diamond';
ALTER TABLE avatar_frames DROP CONSTRAINT IF EXISTS avatar_frames_currency_check;
ALTER TABLE avatar_frames ADD CONSTRAINT avatar_frames_currency_check
  CHECK (currency IN ('diamond', 'gold'));

INSERT INTO avatar_frames
  (slug, name, name_en, kind, design, price, currency, rarity, duration_days, is_rare, is_active,
   sort_order, category, min_vip, description, tier)
SELECT * FROM (VALUES
  ('premium-fire',      'إطار النيران الملكية',  'Royal Fire',        'design', 'premium-fire',      1200, 'diamond', 'epic',      0,  false, true, 200, 'frame', 0, 'نيران حقيقية متحركة تلتف حول صورتك وتصعد للأعلى.', 'purchasable'),
  ('premium-ice',       'إطار الجليد المتجمد',   'Frozen Ice',        'design', 'premium-ice',       1400, 'diamond', 'epic',      30, false, true, 210, 'frame', 0, 'بلورات جليدية تتشكل وتتساقط الثلوج حول صورتك.', 'purchasable'),
  ('premium-lightning', 'إطار الصواعق الكهربائية','Electric Storm',    'design', 'premium-lightning',  900, 'diamond', 'rare',       7, false, true, 220, 'frame', 0, 'صواعق كهربائية تومض وتتحرك حول الصورة باستمرار.', 'purchasable'),
  ('premium-gold',      'إطار الطاقة الذهبية',   'Golden Energy',     'design', 'premium-gold',       600, 'gold',    'legendary', 30, true,  true, 230, 'frame', 0, 'طاقة ذهبية وجزيئات تدور حول صورتك بلمعان فاخر.', 'purchasable'),
  ('premium-galaxy',    'إطار المجرة الكونية',   'Galaxy',            'design', 'premium-galaxy',    2500, 'diamond', 'legendary',  0, true,  true, 240, 'frame', 0, 'مجرة ونجوم وكواكب وجزيئات فضائية متحركة.', 'purchasable'),
  ('premium-emerald',   'إطار الزمرد الأخضر',    'Emerald Energy',    'design', 'premium-emerald',      0, 'diamond', 'rare',       0, false, true, 250, 'frame', 0, 'دخان أخضر وطاقة زمردية تتحرك حول صورتك — إطار مجاني.', 'free'),
  ('premium-purple',    'إطار بنفسجي ملكي',      'Royal Violet',      'design', 'premium-purple',     900, 'gold',    'vip',       30, true,  true, 260, 'frame', 2, 'طاقة بنفسجية ملكية متحركة مع لمعان وموجات ضوئية.', 'purchasable')
) AS seed(slug, name, name_en, kind, design, price, currency, rarity, duration_days, is_rare, is_active,
          sort_order, category, min_vip, description, tier)
ON CONFLICT (slug) DO NOTHING;

-- ============================================================================
-- «إدارة إشعارات الهاتف» — real FCM push (device tokens, admin campaigns,
-- delivery log). Secrets stay on the server; the client only receives a token.
-- ============================================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE user_vips ADD COLUMN IF NOT EXISTS expiry_reminded_at timestamptz;

-- The delivery master switch is a real settings row, so the admin toggle can
-- UPDATE it (an UPDATE on a missing key would silently change nothing).
INSERT INTO app_settings (key, value) VALUES ('push_enabled', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Staff may not send notifications until the general admin grants it.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'admin_users' AND column_name = 'can_send_push'
  ) THEN
    ALTER TABLE admin_users ADD COLUMN can_send_push boolean NOT NULL DEFAULT false;
    UPDATE admin_users SET can_send_push = true WHERE role = 'superadmin';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS device_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform text NOT NULL DEFAULT 'android',
  device_label text,
  app_version text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS device_tokens_user_idx ON device_tokens (user_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS push_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  image_url text,
  route text,
  kind text NOT NULL DEFAULT 'admin',
  priority text NOT NULL DEFAULT 'high',
  audience jsonb NOT NULL DEFAULT '{"type":"all"}'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_by uuid,
  created_by_name text,
  target_count integer NOT NULL DEFAULT 0,
  success_count integer NOT NULL DEFAULT 0,
  failure_count integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_campaigns_status_idx ON push_campaigns (status, scheduled_at);
CREATE INDEX IF NOT EXISTS push_campaigns_created_idx ON push_campaigns (created_at DESC);

CREATE TABLE IF NOT EXISTS push_deliveries (
  id bigserial PRIMARY KEY,
  campaign_id uuid REFERENCES push_campaigns(id) ON DELETE CASCADE,
  user_id uuid,
  token text NOT NULL,
  dedupe_key text,
  status text NOT NULL DEFAULT 'pending',
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One row per (event, device): a retried or repeated send can never duplicate.
CREATE UNIQUE INDEX IF NOT EXISTS push_deliveries_dedupe_idx ON push_deliveries (dedupe_key, token);
CREATE INDEX IF NOT EXISTS push_deliveries_campaign_idx ON push_deliveries (campaign_id);
CREATE INDEX IF NOT EXISTS push_deliveries_created_idx ON push_deliveries (created_at DESC);

-- «بانرات الرئيسية»: the large banner rail on the home screen. Admin content —
-- one row per banner (artwork, headline, destination, order). Nothing else writes
-- here, so the home screen always shows exactly what the administration published.
CREATE TABLE IF NOT EXISTS home_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  subtitle text NOT NULL DEFAULT '',
  badge text NOT NULL DEFAULT '',
  image_url text,
  link_url text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS home_banners_order_idx ON home_banners (sort_order, created_at);

-- One starter banner, seeded only while the table is empty (admin edits win).
INSERT INTO home_banners (title, subtitle, badge, image_url, link_url, sort_order)
SELECT 'نشاط إعادة الشحن', 'اشحن الآن واجمع هدايا المستويات الملكية', 'نشاط', '/store/daily-store.jpg', '/activities', 10
WHERE NOT EXISTS (SELECT 1 FROM home_banners);

-- Home layout switches: which sections the home screen shows, and in what order.
-- Empty object = every section visible in the default order.
INSERT INTO app_settings (key, value) VALUES ('home_layout', '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ==========================================================================
-- YALLA PHONE — verified female earnings (نظام أرباح الإناث الموثّقات)
-- A self-contained money system: identity verification, a separate earnings
-- wallet, message/gift rewards decided by the server, and USD withdrawals.
-- Nothing here writes the normal diamond wallet or the beans (profit) wallet.
-- ==========================================================================

-- One verification per account. The video lives OUTSIDE the public uploads path
-- and is only streamed by the owner or an administrator, and only until
-- `retention_until` (the boot purge deletes it afterwards).
CREATE TABLE IF NOT EXISTS female_verifications (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  video_path text,
  video_mime text,
  age_confirmed boolean NOT NULL DEFAULT false,
  full_name text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  admin_note text NOT NULL DEFAULT '',
  reviewed_by uuid,
  reviewed_at timestamptz,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  retention_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT female_verifications_status_check
    CHECK (status IN ('pending', 'verified', 'rejected', 'recheck'))
);
CREATE INDEX IF NOT EXISTS female_verifications_status_idx ON female_verifications (status, submitted_at DESC);

-- The administration's single settings row: rewards, daily limit, rate, limits.
CREATE TABLE IF NOT EXISTS female_earning_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT true,
  message_reward bigint NOT NULL DEFAULT 5,
  gift_reward bigint NOT NULL DEFAULT 50,
  gift_diamond_step bigint NOT NULL DEFAULT 1000,
  daily_message_limit integer NOT NULL DEFAULT 200,
  diamonds_per_usd numeric NOT NULL DEFAULT 1000,
  min_withdrawal_usd numeric NOT NULL DEFAULT 10,
  max_withdrawal_usd numeric NOT NULL DEFAULT 100,
  video_retention_days integer NOT NULL DEFAULT 90,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO female_earning_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- The earnings wallet: separate from wallets (diamonds) and profit_wallets (beans).
CREATE TABLE IF NOT EXISTS female_earning_wallets (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  available bigint NOT NULL DEFAULT 0 CHECK (available >= 0),
  pending bigint NOT NULL DEFAULT 0 CHECK (pending >= 0),
  total_earned bigint NOT NULL DEFAULT 0,
  message_earned bigint NOT NULL DEFAULT 0,
  gift_earned bigint NOT NULL DEFAULT 0,
  gift_progress bigint NOT NULL DEFAULT 0,
  withdrawn_usd numeric(12, 2) NOT NULL DEFAULT 0,
  paused boolean NOT NULL DEFAULT false,
  paused_reason text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Append-only ledger. The unique reference makes a retried credit a no-op, so a
-- message or a gift can never pay twice.
CREATE TABLE IF NOT EXISTS female_earning_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  amount bigint NOT NULL,
  available_before bigint NOT NULL DEFAULT 0,
  available_after bigint NOT NULL DEFAULT 0,
  ref_type text,
  ref_id uuid,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT female_earning_tx_kind_check
    CHECK (kind IN ('message', 'gift', 'withdrawal_hold', 'withdrawal_release', 'withdrawal_paid', 'adjustment'))
);
CREATE UNIQUE INDEX IF NOT EXISTS female_earning_tx_ref_idx
  ON female_earning_transactions (user_id, kind, ref_id) WHERE ref_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS female_earning_tx_user_idx
  ON female_earning_transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS female_earning_tx_kind_idx
  ON female_earning_transactions (kind, created_at DESC);

-- Every gift send counted once, so the remainder carry-over can never be replayed.
CREATE TABLE IF NOT EXISTS female_gift_credits (
  gift_send_id uuid PRIMARY KEY REFERENCES gift_sends(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  diamonds bigint NOT NULL,
  awarded bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS female_gift_credits_user_idx ON female_gift_credits (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS female_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  diamonds bigint NOT NULL CHECK (diamonds > 0),
  usd_amount numeric(12, 2) NOT NULL CHECK (usd_amount > 0),
  rate numeric NOT NULL,
  method text NOT NULL,
  details text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  admin_note text NOT NULL DEFAULT '',
  transfer_ref text NOT NULL DEFAULT '',
  reviewed_by uuid,
  reviewed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT female_withdrawals_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'paid'))
);
CREATE INDEX IF NOT EXISTS female_withdrawals_status_idx ON female_withdrawals (status, created_at DESC);
CREATE INDEX IF NOT EXISTS female_withdrawals_user_idx ON female_withdrawals (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS female_earning_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  action text NOT NULL,
  target_user uuid,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS female_earning_audit_idx ON female_earning_audit (created_at DESC);

-- «دخول زائر»: a temporary read-only account created by POST /auth/guest. It has
-- no password, no balance and no write access (the server blocks every write), and
-- it expires on its own so no guest row becomes a permanent account.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS guest_expires_at timestamptz;
CREATE INDEX IF NOT EXISTS users_is_guest_idx ON users (is_guest);
-- «كلمة مرور مؤقتة»: set by the administration; the member must replace it on the
-- first sign-in before any write is accepted (enforced in currentUser()).
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

-- «ألعاب الرهان»: مكينة الحظ · روليت الحظ · الصاروخ. Every round is drawn on the
-- server (crypto) and settled in the GOLD wallet through `gold_transactions`, so
-- the unique (user_id, type, ref_id) index makes a retried request unable to
-- charge or pay twice. `secret` holds the rocket crash point and is never sent
-- to the client before the round is over.
CREATE TABLE IF NOT EXISTS bet_game_settings (
  game_key text PRIMARY KEY CHECK (game_key IN ('jackpot', 'roulette', 'rocket')),
  is_enabled boolean NOT NULL DEFAULT true,
  min_bet bigint NOT NULL DEFAULT 50 CHECK (min_bet >= 1),
  max_bet bigint NOT NULL DEFAULT 5000 CHECK (max_bet >= 1),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bet_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_key text NOT NULL CHECK (game_key IN ('jackpot', 'roulette', 'rocket')),
  bet bigint NOT NULL CHECK (bet > 0),
  pick jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret numeric,
  multiplier numeric(12, 2) NOT NULL DEFAULT 0,
  payout bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'settled' CHECK (status IN ('playing', 'settled', 'lost')),
  request_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  UNIQUE (user_id, request_id)
);
CREATE INDEX IF NOT EXISTS bet_rounds_user_idx ON bet_rounds (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bet_rounds_game_idx ON bet_rounds (game_key, created_at DESC);
CREATE INDEX IF NOT EXISTS bet_rounds_open_idx ON bet_rounds (status) WHERE status = 'playing';

CREATE TABLE IF NOT EXISTS bet_game_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  game_key text,
  kind text NOT NULL,
  detail text NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bet_game_events_idx ON bet_game_events (created_at DESC);

-- ============================================================================
-- INTERACTIVE SYSTEM (النظام التفاعلي) — virtual accounts, rooms, cards, tasks
-- ============================================================================

CREATE TABLE IF NOT EXISTS interactive_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled boolean NOT NULL DEFAULT true,
  account_target integer NOT NULL DEFAULT 10000,
  room_target integer NOT NULL DEFAULT 12,
  messages_per_card integer NOT NULL DEFAULT 10,
  super_card_days integer NOT NULL DEFAULT 7,
  super_card_messages integer NOT NULL DEFAULT 50,
  daily_reply_cap integer NOT NULL DEFAULT 80,
  min_seconds_between_messages integer NOT NULL DEFAULT 15,
  auto_messages boolean NOT NULL DEFAULT true,
  room_join_messages boolean NOT NULL DEFAULT true,
  games_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO interactive_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS interactive_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  cover_url text,
  category text NOT NULL DEFAULT 'chat',
  moderators jsonb NOT NULL DEFAULT '[]'::jsonb,
  member_target integer NOT NULL DEFAULT 800,
  members_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS interactive_rooms_active_idx ON interactive_rooms (is_active, sort_order);

CREATE TABLE IF NOT EXISTS interactive_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  gender text NOT NULL DEFAULT 'male' CHECK (gender IN ('male', 'female')),
  age integer NOT NULL DEFAULT 24,
  country text NOT NULL DEFAULT 'IQ',
  city text,
  style text NOT NULL DEFAULT 'friendly',
  personality text NOT NULL DEFAULT 'ودود',
  interests text[] NOT NULL DEFAULT '{}',
  bio text NOT NULL DEFAULT '',
  avatar_seed integer NOT NULL DEFAULT 0,
  room_id uuid REFERENCES interactive_rooms(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  is_banned boolean NOT NULL DEFAULT false,
  messages_sent bigint NOT NULL DEFAULT 0,
  last_active_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS interactive_accounts_room_idx ON interactive_accounts (room_id);
CREATE INDEX IF NOT EXISTS interactive_accounts_active_idx ON interactive_accounts (is_active, is_banned);
CREATE INDEX IF NOT EXISTS interactive_accounts_name_idx ON interactive_accounts (name);

CREATE TABLE IF NOT EXISTS interactive_profiles (
  account_id uuid PRIMARY KEY REFERENCES interactive_accounts(id) ON DELETE CASCADE,
  bio text NOT NULL DEFAULT '',
  interests text[] NOT NULL DEFAULT '{}',
  traits text[] NOT NULL DEFAULT '{}',
  reply_style text NOT NULL DEFAULT 'friendly',
  greeting text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messaging_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'normal' CHECK (kind IN ('normal', 'task', 'super')),
  source text NOT NULL DEFAULT 'admin',
  messages_total integer NOT NULL DEFAULT 10 CHECK (messages_total > 0),
  messages_used integer NOT NULL DEFAULT 0 CHECK (messages_used >= 0),
  recharge_id uuid,
  activated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messaging_cards_user_idx ON messaging_cards (user_id, is_active);
CREATE UNIQUE INDEX IF NOT EXISTS messaging_cards_recharge_idx ON messaging_cards (recharge_id) WHERE recharge_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS card_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id uuid REFERENCES messaging_cards(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('grant', 'use', 'expire', 'reset')),
  messages integer NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS card_transactions_user_idx ON card_transactions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_wallets (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  messages_balance integer NOT NULL DEFAULT 0,
  cards_normal integer NOT NULL DEFAULT 0,
  cards_task integer NOT NULL DEFAULT 0,
  cards_super integer NOT NULL DEFAULT 0,
  total_messages_sent bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_wallets ADD COLUMN IF NOT EXISTS auto_messages boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS recharge_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id uuid,
  package_name text NOT NULL DEFAULT '',
  coins integer NOT NULL DEFAULT 0,
  amount numeric(12, 2) NOT NULL DEFAULT 0,
  super_card_id uuid REFERENCES messaging_cards(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'paid',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, order_id)
);
CREATE INDEX IF NOT EXISTS recharge_history_user_idx ON recharge_history (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS interactive_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES interactive_accounts(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('user', 'account', 'system')),
  body text NOT NULL,
  intent text,
  card_id uuid REFERENCES messaging_cards(id) ON DELETE SET NULL,
  reply_to uuid REFERENCES interactive_messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS interactive_messages_reply_idx ON interactive_messages (account_id, user_id, reply_to);
ALTER TABLE interactive_messages ADD COLUMN IF NOT EXISTS client_ref text;
CREATE UNIQUE INDEX IF NOT EXISTS interactive_messages_client_ref_idx
  ON interactive_messages (user_id, client_ref) WHERE client_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS interactive_messages_thread_idx ON interactive_messages (user_id, account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS interactive_games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'quiz' CHECK (kind IN ('quiz', 'trivia', 'lucky', 'challenge', 'group', 'room')),
  is_enabled boolean NOT NULL DEFAULT true,
  players integer NOT NULL DEFAULT 5,
  entry_messages integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS interactive_game_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES interactive_games(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct_index integer NOT NULL DEFAULT 0,
  user_index integer,
  participants jsonb NOT NULL DEFAULT '[]'::jsonb,
  scores jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz
);
CREATE INDEX IF NOT EXISTS interactive_game_sessions_user_idx ON interactive_game_sessions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_key text NOT NULL,
  title text NOT NULL,
  reward_messages integer NOT NULL DEFAULT 10,
  reward_gold integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, task_key)
);
CREATE INDEX IF NOT EXISTS user_tasks_user_idx ON user_tasks (user_id, status);

CREATE TABLE IF NOT EXISTS user_task_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_key text NOT NULL,
  card_id uuid REFERENCES messaging_cards(id) ON DELETE SET NULL,
  messages integer NOT NULL DEFAULT 0,
  gold integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, task_key)
);

-- ============================================================================
-- «مركز المزايا» · «دعوة الأصدقاء» · «هدايا الترحيب»
-- ----------------------------------------------------------------------------
-- The 7-day attendance calendar stays the existing login_rewards system (one
-- claim per Baghdad day, gifts into the bag). What lives here is everything the
-- new screens add on top of it: the daily/weekly tasks with server-verified
-- progress, the temporary benefits, the welcome-gift popup (cards + a 7-day
-- frame), the member album shown on the profile and at the top of a chat, and
-- the extra invite rewards paid when an invited friend recharges.
-- ============================================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS height_cm integer;
ALTER TABLE users ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS occupation text;

-- «صور الألبوم»: the photo strip on the profile and above a private conversation.
CREATE TABLE IF NOT EXISTS user_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, url)
);
CREATE INDEX IF NOT EXISTS user_photos_user_idx ON user_photos (user_id, sort_order, created_at);

-- One admin-editable row with every rule of the reward center.
CREATE TABLE IF NOT EXISTS reward_center_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  tasks jsonb NOT NULL DEFAULT '[]'::jsonb,
  benefits jsonb NOT NULL DEFAULT '{}'::jsonb,
  invite jsonb NOT NULL DEFAULT '{}'::jsonb,
  welcome_gift jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One claim per (member, task, period). The primary key is the idempotency guard,
-- so a double tap can never pay a task twice.
CREATE TABLE IF NOT EXISTS reward_task_claims (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_key text NOT NULL,
  period_key text NOT NULL,
  coins integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, task_key, period_key)
);
CREATE INDEX IF NOT EXISTS reward_task_claims_user_idx ON reward_task_claims (user_id, created_at DESC);

-- «بطاقات الدردشة والمطابقة» owned by a member (welcome gift or admin grant).
CREATE TABLE IF NOT EXISTS user_gift_cards (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('chat', 'audio_match', 'video_match')),
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);

-- The welcome-gift popup can be received once per account, ever.
CREATE TABLE IF NOT EXISTS welcome_gift_claims (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Extra invite rewards (first recharge + a share of it). The unique key makes the
-- payment once per invited friend, so a replayed webhook cannot pay twice.
CREATE TABLE IF NOT EXISTS invite_reward_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  coins integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invitee_id, kind)
);
CREATE INDEX IF NOT EXISTS invite_reward_log_inviter_idx ON invite_reward_log (inviter_id, created_at DESC);

INSERT INTO reward_center_settings (id, tasks, benefits, invite, welcome_gift)
VALUES (
  true,
  '[
    {"key":"photo","title":"رفع صورة شخصية حقيقية","description":"ارفع صورتك الحقيقية لتظهر في الملف","coins":10,"metric":"avatar","target":1,"kind":"daily","icon":"user"},
    {"key":"album","title":"إكمال الألبوم","description":"ارفع 3 صور في ألبومك","coins":10,"metric":"album","target":3,"kind":"daily","icon":"image"},
    {"key":"profile","title":"إكمال الملف الشخصي","description":"أضف نبذتك وعمرك ودولتك","coins":10,"metric":"profile","target":1,"kind":"daily","icon":"card"},
    {"key":"messages","title":"أرسل 10 رسائل","description":"تفاعل مع أعضائك المفضلين","coins":20,"metric":"messages","target":10,"kind":"daily","icon":"chat"},
    {"key":"invite","title":"ادعُ صديقاً","description":"دعوة واحدة تُكتمل هذا الأسبوع","coins":100,"metric":"invite","target":1,"kind":"weekly","icon":"gift"}
  ]'::jsonb,
  '{
    "temporary":[{"key":"badge_glow","title":"شارة الداعم","description":"شارة متوهجة بجانب اسمك","hours":24}],
    "daily":[{"key":"double_xp","title":"مضاعف الخبرة","description":"خبرة مضاعفة في الغرف اليوم","hours":24}],
    "weekly":[{"key":"vip_week","title":"تأثير دخول أسبوعي","description":"تأثير دخول الغرفة لمدة 7 أيام","hours":168}]
  }'::jsonb,
  '{"firstRechargeCoins":100,"rechargePercent":10,"rechargeCap":1000}'::jsonb,
  '{
    "title":"هدايا عمار الترحيبية",
    "subtitle":"مجاناً تماماً خصيصاً لك",
    "lines":["جميع أنواع هدايا","حسابات مميزة"],
    "items":[
      {"key":"frame_7d","kind":"frame","label":"إطار 7 أيام","quantity":1,"slug":"aurora","days":7},
      {"key":"chat_card","kind":"card","label":"بطاقة دردشة","quantity":1,"card":"chat"},
      {"key":"audio_card","kind":"card","label":"بطاقة مطابقة الصوت","quantity":1,"card":"audio_match"},
      {"key":"video_card","kind":"card","label":"بطاقة مطابقة الفيديو","quantity":20,"card":"video_match"}
    ]
  }'::jsonb
)
ON CONFLICT (id) DO NOTHING;

-- «جوائز الحضور»: 7 أرقام يعدّلها الأدمن لتمنح أيام تسجيل الحضور عدداً مختلفاً من الماسات.
ALTER TABLE reward_center_settings ADD COLUMN IF NOT EXISTS checkin jsonb NOT NULL DEFAULT '[]'::jsonb;

-- «الدخول ببصمة الإصبع»: one row per enrolled device credential. Only the PUBLIC key
-- is stored — the fingerprint itself never leaves the phone's secure authenticator.
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  public_key text NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  rp_id text,
  label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS webauthn_credentials_user_idx ON webauthn_credentials (user_id);

-- «تقدّم الألعاب» (per-game progression: levels, missions, achievement points).
-- One row per member and game; `xp` drives the level ladder
-- (xpForGameLevel in server/src/gameProgress.ts) and `points` are the achievement
-- points the game awards. Both are only ever written by `awardGameProgress`.
CREATE TABLE IF NOT EXISTS game_progress (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game text NOT NULL,
  xp integer NOT NULL DEFAULT 0,
  points integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, game)
);

-- Every game award ever made. The unique key is the anti-double-count guard, so a
-- retried request, a replayed socket event or a repeated read can never award the
-- same match, mission or achievement twice.
CREATE TABLE IF NOT EXISTS game_xp_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game text NOT NULL,
  kind text NOT NULL,
  ref_id text NOT NULL,
  xp integer NOT NULL DEFAULT 0,
  points integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, game, kind, ref_id)
);
CREATE INDEX IF NOT EXISTS game_xp_events_user_idx ON game_xp_events (user_id, game, created_at DESC);

-- One claim per (member, game, mission, period). The primary key is the idempotency
-- guard, so a double tap can never pay a mission twice (same pattern as
-- `reward_task_claims`). The gold reward itself goes through the gold ledger.
CREATE TABLE IF NOT EXISTS game_mission_claims (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game text NOT NULL,
  mission_key text NOT NULL,
  period_key text NOT NULL,
  gold integer NOT NULL DEFAULT 0,
  points integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game, mission_key, period_key)
);

-- «اللعب الآلي الذكي» (Smart Auto Player). One row per member and match: when the
-- member leaves the table (5 s without a touch, a hidden page or another app) their
-- client sets `enabled = true` and the server plays their own turn until they come
-- back and touch the screen. Only the member themselves can write it (the route checks
-- that they are a player of that match), and the game loops join on `turn_user_id`, so
-- the bot can never move for an opponent or twice at once.
CREATE TABLE IF NOT EXISTS game_auto_play (
  match_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);
CREATE INDEX IF NOT EXISTS game_auto_play_turn_idx ON game_auto_play (game, enabled) WHERE enabled;

-- ---------------------------------------------------------------- ICE TOPUP ---
-- «ICE TOPUP»: flexible diamond top-up without fixed packages. The member asks for
-- any amount inside the admin's limits, the server prices it from
-- `topup_settings.price_per_1000_iqd`, an official agency reviews the payment proof
-- and only its approval credits the wallet — through the normal `transactions`
-- ledger, keyed by the request id, so a retry can never credit twice.
CREATE TABLE IF NOT EXISTS topup_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT true,
  min_diamonds bigint NOT NULL DEFAULT 100 CHECK (min_diamonds > 0),
  max_diamonds bigint NOT NULL DEFAULT 500000 CHECK (max_diamonds > 0),
  price_per_1000_iqd bigint NOT NULL DEFAULT 15000 CHECK (price_per_1000_iqd > 0),
  commission_percent numeric(5,2) NOT NULL DEFAULT 10
    CHECK (commission_percent >= 0 AND commission_percent <= 90),
  auto_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO topup_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS topup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  diamonds bigint NOT NULL CHECK (diamonds > 0),
  amount_iqd bigint NOT NULL CHECK (amount_iqd >= 0),
  price_per_1000_iqd bigint NOT NULL,
  commission_iqd bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  user_note text,
  contact text,
  proof_url text,
  proof_note text,
  agent_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS topup_requests_user_idx ON topup_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS topup_requests_agent_idx ON topup_requests (agent_id, status, created_at DESC);
-- One live request per member: a second one can never be opened by a double tap.
CREATE UNIQUE INDEX IF NOT EXISTS topup_requests_one_active
  ON topup_requests (user_id) WHERE status IN ('pending', 'reviewing');

CREATE TABLE IF NOT EXISTS topup_events (
  id bigserial PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES topup_requests(id) ON DELETE CASCADE,
  actor_id uuid,
  actor_kind text NOT NULL,
  action text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS topup_events_request_idx ON topup_events (request_id, created_at);

-- ------------------------------------------------- ICE TOPUP · agents & stock ---
-- «الوكلاء المعتمدون»: the public directory reads these columns, the blue badge is
-- set by the administration only, and the stock is what an agency actually owns —
-- bought from the administration, then shipped to members.
ALTER TABLE agents ADD COLUMN IF NOT EXISTS whatsapp text;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS telegram text;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS bio text;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS verified_by text;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS available boolean NOT NULL DEFAULT true;
ALTER TABLE agents ADD COLUMN IF NOT EXISTS listed boolean NOT NULL DEFAULT true;

ALTER TABLE topup_settings ADD COLUMN IF NOT EXISTS celebration_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE topup_settings ADD COLUMN IF NOT EXISTS celebration_sound boolean NOT NULL DEFAULT true;
ALTER TABLE topup_settings ADD COLUMN IF NOT EXISTS celebration_vibration boolean NOT NULL DEFAULT true;
ALTER TABLE topup_settings ADD COLUMN IF NOT EXISTS celebration_medium_from bigint NOT NULL DEFAULT 5000;
ALTER TABLE topup_settings ADD COLUMN IF NOT EXISTS celebration_large_from bigint NOT NULL DEFAULT 25000;
ALTER TABLE topup_settings ADD COLUMN IF NOT EXISTS celebration_epic_from bigint NOT NULL DEFAULT 100000;

ALTER TABLE topup_requests ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
ALTER TABLE topup_requests ADD COLUMN IF NOT EXISTS stock_ref uuid;
ALTER TABLE topup_requests ADD COLUMN IF NOT EXISTS invoice_no text;

-- مخزون الوكيل: what it bought from the administration minus what it shipped.
CREATE TABLE IF NOT EXISTS ice_stock (
  agent_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  diamonds bigint NOT NULL DEFAULT 0 CHECK (diamonds >= 0),
  total_purchased bigint NOT NULL DEFAULT 0,
  total_shipped bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- شراء الوكيل من الإدارة: a real purchase order with a payment proof the admin reviews.
-- Nothing is added to the stock before the administration approves it.
CREATE TABLE IF NOT EXISTS ice_stock_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  diamonds bigint NOT NULL CHECK (diamonds > 0),
  amount_iqd bigint NOT NULL CHECK (amount_iqd >= 0),
  price_per_1000_iqd bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  method text,
  proof_url text,
  agent_note text,
  admin_note text,
  invoice_no text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text
);
CREATE INDEX IF NOT EXISTS ice_stock_purchases_agent_idx ON ice_stock_purchases (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ice_stock_purchases_status_idx ON ice_stock_purchases (status, created_at DESC);

-- سجل المخزون: every stock change with the balance before and after it, append-only.
CREATE TABLE IF NOT EXISTS ice_stock_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  diamonds bigint NOT NULL,
  balance_before bigint NOT NULL,
  balance_after bigint NOT NULL,
  ref_type text,
  ref_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ice_stock_ledger_ref
  ON ice_stock_ledger (agent_id, kind, ref_id);

-- تقييم الوكيل: one rating per completed top-up, and only its own member.
CREATE TABLE IF NOT EXISTS agent_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topup_id uuid NOT NULL UNIQUE REFERENCES topup_requests(id) ON DELETE CASCADE,
  stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_ratings_agent_idx ON agent_ratings (agent_id, created_at DESC);

-- بلاغ ضد وكيل: reviewed by the administration.
CREATE TABLE IF NOT EXISTS agent_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topup_id uuid REFERENCES topup_requests(id) ON DELETE SET NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_reports_status_idx ON agent_reports (status, created_at DESC);

-- A request that is confirmed but not shipped is still live: one live request per
-- member, so a second one can never be opened while the first waits for shipping.
DROP INDEX IF EXISTS topup_requests_one_active;
CREATE UNIQUE INDEX IF NOT EXISTS topup_requests_one_open
  ON topup_requests (user_id) WHERE status IN ('pending', 'reviewing', 'confirmed');

-- ============================================================================
-- الأوسمة والموظفون والصلاحيات — BADGES, STAFF & RBAC
-- CRIMSON RED LUXURY CRYSTAL identity.
--
-- The catalog tables (`staff_departments`, `staff_roles`, `permissions`,
-- `role_permissions`, `badge_categories`, `badges`) are seeded at boot from
-- `staffCatalog.ts` / `badgeCatalog.ts` with ON CONFLICT DO NOTHING, so an edit
-- made in the admin panel always survives a restart. Everything the client can
-- change lives in the runtime tables (`staff_members`, `staff_tasks`, …).
-- ============================================================================

-- الأقسام الثلاثون التي تُضبط صلاحياتها.
CREATE TABLE IF NOT EXISTS staff_departments (
  key text PRIMARY KEY,
  name_ar text NOT NULL,
  icon text,
  sort_order int NOT NULL DEFAULT 0
);

-- المناصب الثلاثون. `level` 1 = أعلى سلطة (المالك).
CREATE TABLE IF NOT EXISTS staff_roles (
  key text PRIMARY KEY,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  level int NOT NULL,
  tier text NOT NULL DEFAULT 'staff',
  color text NOT NULL DEFAULT '#c2183b',
  badge_key text,
  summary text,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_roles_level_idx ON staff_roles (level, sort_order);

-- كتالوج الصلاحيات: 30 قسماً × 12 إجراءً.
CREATE TABLE IF NOT EXISTS permissions (
  key text PRIMARY KEY,
  section text NOT NULL,
  action text NOT NULL,
  label_ar text NOT NULL,
  sort_order int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS permissions_section_idx ON permissions (section, sort_order);

-- صلاحيات كل منصب (تُقرأ عند كل طلب — التعديل يسري فوراً بلا إعادة تشغيل).
CREATE TABLE IF NOT EXISTS role_permissions (
  role_key text NOT NULL REFERENCES staff_roles(key) ON DELETE CASCADE,
  permission_key text NOT NULL,
  PRIMARY KEY (role_key, permission_key)
);

-- الموظف: ربط حساب حقيقي بمنصب. الوسام لا يمنح صلاحية — هذا الجدول فقط يفعل.
CREATE TABLE IF NOT EXISTS staff_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role_key text NOT NULL REFERENCES staff_roles(key),
  department text,
  status text NOT NULL DEFAULT 'active',
  notes text,
  hired_by uuid REFERENCES users(id) ON DELETE SET NULL,
  hired_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  last_login_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_members_role_idx ON staff_members (role_key, status);
CREATE INDEX IF NOT EXISTS staff_members_status_idx ON staff_members (status, hired_at DESC);

-- صلاحيات فردية فوق المنصب: grant يزيد، revoke يسحب صلاحية منصب.
CREATE TABLE IF NOT EXISTS staff_custom_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
  permission_key text NOT NULL,
  effect text NOT NULL DEFAULT 'grant' CHECK (effect IN ('grant', 'revoke')),
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, permission_key, effect)
);

-- المهام الداخلية بين الإدارة والموظفين.
CREATE TABLE IF NOT EXISTS staff_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  details text,
  department text,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_progress', 'waiting_review', 'completed', 'rejected', 'cancelled')),
  assigned_to uuid REFERENCES staff_members(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note text,
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS staff_tasks_assigned_idx ON staff_tasks (assigned_to, status, created_at DESC);
CREATE INDEX IF NOT EXISTS staff_tasks_status_idx ON staff_tasks (status, created_at DESC);

-- سجل الإجراءات: append-only. لا يوجد أي مسار لحذفه أو تعديله.
CREATE TABLE IF NOT EXISTS staff_activity_logs (
  id bigserial PRIMARY KEY,
  staff_id uuid REFERENCES staff_members(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name text,
  action text NOT NULL,
  entity text,
  target_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  target_label text,
  department text,
  before_value jsonb,
  after_value jsonb,
  reason text,
  result text NOT NULL DEFAULT 'ok',
  ip text,
  session_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_logs_actor_idx ON staff_activity_logs (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS staff_logs_action_idx ON staff_activity_logs (action, created_at DESC);

-- جلسات الموظفين: تُلغى فور سحب الصلاحية.
CREATE TABLE IF NOT EXISTS staff_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_reason text
);
CREATE INDEX IF NOT EXISTS staff_sessions_live_idx ON staff_sessions (staff_id, revoked_at);

-- ============================== الأوسمة ====================================
CREATE TABLE IF NOT EXISTS badge_categories (
  key text PRIMARY KEY,
  name_ar text NOT NULL,
  icon text,
  accent text NOT NULL DEFAULT '#c2183b',
  sort_order int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS badges (
  key text PRIMARY KEY,
  name_ar text NOT NULL,
  name_en text,
  category_key text NOT NULL REFERENCES badge_categories(key) ON DELETE CASCADE,
  rarity text NOT NULL DEFAULT 'common',
  design jsonb NOT NULL DEFAULT '{}'::jsonb,
  image_url text,
  condition_kind text NOT NULL DEFAULT 'manual',
  condition_text text,
  condition_target int NOT NULL DEFAULT 0,
  is_staff boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  is_temporary boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS badges_category_idx ON badges (category_key, sort_order);
CREATE INDEX IF NOT EXISTS badges_rarity_idx ON badges (rarity);

CREATE TABLE IF NOT EXISTS badge_conditions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  badge_key text NOT NULL REFERENCES badges(key) ON DELETE CASCADE,
  kind text NOT NULL,
  target int NOT NULL DEFAULT 0,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (badge_key, kind)
);

-- الوسام المكتسب. صف واحد حيّ لكل (مستخدم، وسام)؛ السحب يبقي السجل.
CREATE TABLE IF NOT EXISTS user_badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_key text NOT NULL REFERENCES badges(key) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'auto',
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  is_primary boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_badges_live
  ON user_badges (user_id, badge_key) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS user_badges_user_idx ON user_badges (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS user_badges_one_primary
  ON user_badges (user_id) WHERE is_primary AND revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS badge_grant_logs (
  id bigserial PRIMARY KEY,
  badge_key text NOT NULL,
  user_id uuid NOT NULL,
  action text NOT NULL,
  actor_user_id uuid,
  actor_name text,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS badge_grant_logs_badge_idx ON badge_grant_logs (badge_key, created_at DESC);

-- الوسام الرئيسي المختار (يظهر بجانب الاسم في كل الأقسام).
ALTER TABLE users ADD COLUMN IF NOT EXISTS primary_badge_key text;

-- «مستوى الرويال» (ROYAL 1–5): the five original crown cards shown inside the profile.
-- The tier is never stored on the member — it is derived from the real royal level
-- (`user_royal_state.level`), so nobody can be handed a fake crown. `crown_url` is the
-- untouched artwork shipped in `web/public/royal/`; `min_level` is the real royal level
-- that opens the tier, and the admin owns it.
CREATE TABLE IF NOT EXISTS royal_tiers (
  tier integer PRIMARY KEY CHECK (tier BETWEEN 1 AND 5),
  name_ar text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  crown_url text NOT NULL,
  min_level integer NOT NULL DEFAULT 1 CHECK (min_level BETWEEN 1 AND 50),
  privileges jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO royal_tiers (tier, name_ar, name_en, crown_url, min_level, privileges) VALUES
  (1, 'رويال 1', 'ROYAL 1', '/royal/royal-1.webp', 1,
   '["شارة رويال بجانب اسمك في الملف الشخصي","دخولية المستوى الملكي 1","ظهور مستواك في بطاقة ملفك"]'::jsonb),
  (2, 'رويال 2', 'ROYAL 2', '/royal/royal-2.webp', 10,
   '["دخولية المستوى الملكي 10","هدايا المستويات الملكية حتى المستوى 10","شارة رويال 2 بجانب اسمك"]'::jsonb),
  (3, 'رويال 3', 'ROYAL 3', '/royal/royal-3.webp', 20,
   '["دخولية المستوى الملكي 20","هدايا المستويات الملكية حتى المستوى 20","شارة رويال 3 بجانب اسمك"]'::jsonb),
  (4, 'رويال 4', 'ROYAL 4', '/royal/royal-4.webp', 35,
   '["دخولية المستوى الملكي 35","صورة شخصية متحركة (GIF)","هدايا المستويات الملكية حتى المستوى 35"]'::jsonb),
  (5, 'رويال 5', 'ROYAL 5', '/royal/royal-5.webp', 50,
   '["دخولية المستوى الملكي 50","قصر الملك في قاعة الشرف","عضوية VIP 5","طلب رقم ملكي دائم"]'::jsonb)
ON CONFLICT (tier) DO NOTHING;

-- «مكافأة كل رويال»: the diamonds each tier pays once, edited by the admin
-- (`/admin?tab=royal-tiers`). The old default was `tier × 100,000`; it is only
-- filled where the column is still NULL, so an admin's own number survives a boot.
ALTER TABLE royal_tiers ADD COLUMN IF NOT EXISTS reward_diamonds bigint;
UPDATE royal_tiers SET reward_diamonds = tier::bigint * 100000 WHERE reward_diamonds IS NULL;
ALTER TABLE royal_tiers ALTER COLUMN reward_diamonds SET DEFAULT 0;
ALTER TABLE royal_tiers ALTER COLUMN reward_diamonds SET NOT NULL;

-- «نقاط الرويال»: ROYAL opens by **recharge only** — every 1,000,000 paid diamonds
-- add 250 points and every 7,000 points open the next tier (`server/src/royalPoints.ts`).
-- `points_tier` is the highest tier already paid and announced, so a tier can never
-- be paid twice; `royal_tier_claims` is that payout ledger.
ALTER TABLE user_royal_state ADD COLUMN IF NOT EXISTS points_tier integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS royal_tier_claims (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier integer NOT NULL CHECK (tier BETWEEN 1 AND 5),
  reward_diamonds bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tier)
);

-- ═══ ROYAL DICE (النرد الملكي) ═══════════════════════════════════════════════
-- The dice RESULT is never stored here: the game server rolls it (`server/src/ludo.ts`).
-- These tables only decide how a throw looks — faces, artwork, the 6 celebration video
-- and its sounds — so a design can never change the number a player gets.
--
--   royal_dice_settings   the admin's operational controls (one row, id = true)
--   royal_dice_designs    every saved design: 6 faces, full artwork, video, sounds
--   royal_dice_published  the ONE payload every client reads (a snapshot, not a join)
--   royal_dice_history    append-only audit + backup: each publish/restore/reset keeps
--                         the full payload, so «استعادة التصميم السابق» is a real rollback
CREATE TABLE IF NOT EXISTS royal_dice_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  three_d boolean NOT NULL DEFAULT true,
  size integer NOT NULL DEFAULT 58,
  spin_ms integer NOT NULL DEFAULT 620,
  celebrate_ms integer NOT NULL DEFAULT 4200,
  sound_enabled boolean NOT NULL DEFAULT true,
  volume integer NOT NULL DEFAULT 70,
  active_design_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO royal_dice_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS royal_dice_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  faces jsonb NOT NULL DEFAULT '[]'::jsonb,
  image text,
  video_url text,
  roll_sound_url text,
  six_sound_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS royal_dice_published (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  payload jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  published_by text
);

CREATE TABLE IF NOT EXISTS royal_dice_history (
  id bigserial PRIMARY KEY,
  action text NOT NULL,
  actor text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS royal_dice_history_created_idx ON royal_dice_history (created_at DESC);

-- ---------------------------------------------------------------------------
-- «إعدادات قسم الألعاب» (the games hub board)
--   games_hub_settings  one row of JSON: the game cards, the section switches and
--                       the reward overrides the admin publishes from the panel.
--                       It holds no rule, price or result: entry fees stay in
--                       `ludo_settings` / `game_settings`, and every number the
--                       member sees is computed from the real game tables.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS games_hub_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO games_hub_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- «احتفال التنين» على الرقم 6: the built-in golden dragon, used when the design
-- has no celebration video of its own. The result is never affected.
ALTER TABLE royal_dice_settings ADD COLUMN IF NOT EXISTS dragon_on_six boolean NOT NULL DEFAULT true;
