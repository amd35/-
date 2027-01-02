-- ============================================================================
-- YALLA PREMIUM ROOM — «نظام الغرف الصوتية الاحترافي»
-- ----------------------------------------------------------------------------
-- Additive only. Every statement is idempotent, so a boot on an existing
-- database keeps every room, member, message, gift and ledger row it holds.
-- Nothing here replaces an existing table: the room system already has
-- rooms / room_mics / room_members / room_presence / room_roles / room_mutes /
-- room_bans / room_invites / room_messages / room_likes / saved_rooms, and this
-- file only adds what those tables cannot express yet.
-- ============================================================================

-- ------------------------------------------------------------------ room shape
-- `room_type` is what the room *is* (discovery category), `privacy` is who may
-- enter. They are separate on purpose: an official podcast room is public,
-- a private gaming room is not.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS room_type text NOT NULL DEFAULT 'public';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS privacy text NOT NULL DEFAULT 'public';
-- Optional join password. bcrypt hash only — never the plain password.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS password_hash text;
-- Owner-requested seat cap (the room level still decides the real allowance).
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS max_seats integer NOT NULL DEFAULT 20;
-- Operating mode template: open | podcast | party | meeting | competition | private.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'open';
-- Lifecycle: created | waiting | active | full | paused | closing | closed | suspended.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS allow_invites boolean NOT NULL DEFAULT true;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS allow_comments boolean NOT NULL DEFAULT true;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS allow_gifts boolean NOT NULL DEFAULT true;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS show_members boolean NOT NULL DEFAULT true;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS entry_sound boolean NOT NULL DEFAULT true;
-- Seat design template (classic | circular | royal | glass | crystal | minimal | stage | podcast).
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS mic_template text NOT NULL DEFAULT 'classic';
-- Last real activity (a message, a mic change, someone entering) — drives the
-- «نشطة الآن» list and the abandoned-room sweep. Never a client value.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS last_active_at timestamptz NOT NULL DEFAULT now();
-- The room's saved design (background/mic/entry/chat choices from the studio).
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS design jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS rooms_active_idx ON rooms (is_active, last_active_at DESC);
CREATE INDEX IF NOT EXISTS rooms_type_idx ON rooms (room_type, privacy);

-- ------------------------------------------------------- «طلب الصعود للمايك»
-- One live request per member per room (the partial unique index). A request is
-- never deleted: approving/rejecting/cancelling keeps the history.
CREATE TABLE IF NOT EXISTS room_mic_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  note text NOT NULL DEFAULT '',
  seat_position integer,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS room_mic_requests_pending_uidx
  ON room_mic_requests (room_id, user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS room_mic_requests_room_idx
  ON room_mic_requests (room_id, status, created_at);

-- ------------------------------------------------------- «حجز المقعد»
-- A seat held for one member until `expires_at` (null = until released).
-- One row per seat, so two people can never reserve the same chair.
CREATE TABLE IF NOT EXISTS room_seat_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  position integer NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reserved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, position)
);
CREATE INDEX IF NOT EXISTS room_seat_reservations_user_idx
  ON room_seat_reservations (room_id, user_id);

-- ------------------------------------------------- «صلاحيات المشرفين» (12)
-- Absent row = the role default. `granted = false` removes a default permission
-- from that one moderator, `granted = true` adds one. Least privilege by default.
CREATE TABLE IF NOT EXISTS room_mod_permissions (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission text NOT NULL,
  granted boolean NOT NULL DEFAULT true,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id, permission)
);
CREATE INDEX IF NOT EXISTS room_mod_permissions_user_idx ON room_mod_permissions (user_id);

-- ------------------------------------------------------- «سجل نشاط الغرفة»
-- Append-only: every administrative action inside the room lands here.
CREATE TABLE IF NOT EXISTS room_activity_logs (
  id bigserial PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_id uuid,
  target_label text NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_activity_logs_room_idx
  ON room_activity_logs (room_id, created_at DESC);

-- --------------------------------------------------------------- «التصويت»
CREATE TABLE IF NOT EXISTS room_polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  question text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  closes_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_polls_room_idx ON room_polls (room_id, created_at DESC);

-- One vote per member per poll: the primary key is the duplicate guard.
CREATE TABLE IF NOT EXISTS room_poll_votes (
  poll_id uuid NOT NULL REFERENCES room_polls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  option_index integer NOT NULL CHECK (option_index >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (poll_id, user_id)
);

-- ------------------------------------------------------------- «الفعاليات»
CREATE TABLE IF NOT EXISTS room_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'community'
    CHECK (kind IN ('podcast', 'discussion', 'quiz', 'game', 'community')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'live', 'done', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_events_room_idx ON room_events (room_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS room_events_upcoming_idx ON room_events (starts_at) WHERE status = 'scheduled';

-- ------------------------------------------------------- «متابعة الغرفة»
-- Following is what makes the room's start/event notifications allowed.
CREATE TABLE IF NOT EXISTS room_follows (
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notify boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS room_follows_user_idx ON room_follows (user_id);

-- ---------------------------------------------------------- «البلاغات»
CREATE TABLE IF NOT EXISTS room_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  reporter_id uuid REFERENCES users(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (target_type IN ('user', 'message', 'room')),
  target_id uuid,
  reason text NOT NULL,
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'reviewing', 'resolved', 'rejected')),
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS room_reports_room_idx ON room_reports (room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS room_reports_status_idx ON room_reports (status, created_at DESC);

-- ------------------------------------------------- «استوديو تصميم الغرفة»
CREATE TABLE IF NOT EXISTS room_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  name text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_designs_room_idx ON room_designs (room_id, created_at DESC);
