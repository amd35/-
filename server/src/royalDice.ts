/**
 * ROYAL DICE (النرد الملكي) — the admin's luxury dice designs and the single
 * published payload every client reads.
 *
 * **The result never comes from here.** The game server rolls the dice
 * (`rollLudoDice` in `server/src/ludo.ts`, `crypto.randomInt`) and this module
 * only decides how a throw looks: the six faces, the artwork, the celebration
 * video of a 6 and its sounds. Nothing in this file can change a number, a rule
 * or a payout, and nothing here is ever sent by a client as a result.
 *
 * Two layers on purpose:
 *   • `royal_dice_designs` + `royal_dice_settings` = what the admin is editing
 *     (a saved design can be changed without touching what players see).
 *   • `royal_dice_published` = the one snapshot the game reads, written only by
 *     `publishRoyalDice()`. Every publish/restore/reset also appends its full
 *     payload to `royal_dice_history`, which is both the admin audit log and the
 *     backup that «استعادة التصميم السابق» rolls back to.
 */
import { one, q } from './db';
import { HttpError } from './utils';

export interface RoyalDiceDesign {
  id: string;
  name: string;
  /** Six URLs, index 0 = the face showing 1; '' means the drawn face is used. */
  faces: string[];
  /** One artwork painted on every side (a full dice design). */
  image: string | null;
  videoUrl: string | null;
  rollSoundUrl: string | null;
  sixSoundUrl: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface RoyalDiceSettings {
  enabled: boolean;
  threeD: boolean;
  size: number;
  spinMs: number;
  celebrateMs: number;
  soundEnabled: boolean;
  volume: number;
  /** «تنين ذهبي متوهج» on a 6 — drawn only when the design has no video. */
  dragonOnSix: boolean;
  activeDesignId: string | null;
}

/** The published design as the game reads it (no admin-only fields). */
export interface RoyalDiceDesignView {
  id: string;
  name: string;
  faces: string[];
  image: string | null;
  videoUrl: string | null;
  rollSoundUrl: string | null;
  sixSoundUrl: string | null;
}

export interface RoyalDicePayload extends Omit<RoyalDiceSettings, 'activeDesignId'> {
  design: RoyalDiceDesignView | null;
  publishedAt: string | null;
}

export const ROYAL_DICE_DEFAULTS = {
  enabled: true,
  threeD: true,
  size: 58,
  spinMs: 620,
  celebrateMs: 4200,
  soundEnabled: true,
  volume: 70,
  dragonOnSix: true,
} as const;

const LIMITS = {
  size: [28, 140] as const,
  spinMs: [200, 2000] as const,
  celebrateMs: [800, 15000] as const,
  volume: [0, 100] as const,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Math.trunc(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function readUrl(value: unknown): string | null {
  const text = String(value ?? '').trim().slice(0, 500);
  return text || null;
}

/** Exactly six slots, so face N is always `faces[N - 1]` on the client. */
function readFaces(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [];
  return Array.from({ length: 6 }, (_, index) => String(list[index] ?? '').trim().slice(0, 500));
}

interface DesignRow {
  id: string;
  name: string;
  faces: unknown;
  image: string | null;
  video_url: string | null;
  roll_sound_url: string | null;
  six_sound_url: string | null;
  is_active: boolean;
  created_at: string;
}

function serializeDesign(row: DesignRow): RoyalDiceDesign {
  return {
    id: row.id,
    name: row.name,
    faces: readFaces(row.faces),
    image: row.image ?? null,
    videoUrl: row.video_url ?? null,
    rollSoundUrl: row.roll_sound_url ?? null,
    sixSoundUrl: row.six_sound_url ?? null,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

function designView(design: RoyalDiceDesign): RoyalDiceDesignView {
  return {
    id: design.id,
    name: design.name,
    faces: design.faces,
    image: design.image,
    videoUrl: design.videoUrl,
    rollSoundUrl: design.rollSoundUrl,
    sixSoundUrl: design.sixSoundUrl,
  };
}

/* ---------------------------------------------------------------- settings */

interface SettingsRow {
  enabled: boolean;
  three_d: boolean;
  size: number;
  spin_ms: number;
  celebrate_ms: number;
  sound_enabled: boolean;
  volume: number;
  dragon_on_six: boolean;
  active_design_id: string | null;
}

export async function getRoyalDiceSettings(): Promise<RoyalDiceSettings> {
  const row = await one<SettingsRow>('SELECT * FROM royal_dice_settings WHERE id = true');
  return {
    enabled: row?.enabled ?? ROYAL_DICE_DEFAULTS.enabled,
    threeD: row?.three_d ?? ROYAL_DICE_DEFAULTS.threeD,
    size: Number(row?.size ?? ROYAL_DICE_DEFAULTS.size),
    spinMs: Number(row?.spin_ms ?? ROYAL_DICE_DEFAULTS.spinMs),
    celebrateMs: Number(row?.celebrate_ms ?? ROYAL_DICE_DEFAULTS.celebrateMs),
    soundEnabled: row?.sound_enabled ?? ROYAL_DICE_DEFAULTS.soundEnabled,
    volume: Number(row?.volume ?? ROYAL_DICE_DEFAULTS.volume),
    dragonOnSix: row?.dragon_on_six ?? ROYAL_DICE_DEFAULTS.dragonOnSix,
    activeDesignId: row?.active_design_id ?? null,
  };
}

/** Saves the operational controls. Values are clamped, never trusted. */
export async function updateRoyalDiceSettings(patch: Record<string, unknown>): Promise<RoyalDiceSettings> {
  const current = await getRoyalDiceSettings();
  const next: RoyalDiceSettings = { ...current };
  if ('enabled' in patch) next.enabled = Boolean(patch.enabled);
  if ('threeD' in patch) next.threeD = Boolean(patch.threeD);
  if ('soundEnabled' in patch) next.soundEnabled = Boolean(patch.soundEnabled);
  if ('dragonOnSix' in patch) next.dragonOnSix = Boolean(patch.dragonOnSix);
  if ('size' in patch) next.size = clampInt(patch.size, ...LIMITS.size, current.size);
  if ('spinMs' in patch) next.spinMs = clampInt(patch.spinMs, ...LIMITS.spinMs, current.spinMs);
  if ('celebrateMs' in patch) {
    next.celebrateMs = clampInt(patch.celebrateMs, ...LIMITS.celebrateMs, current.celebrateMs);
  }
  if ('volume' in patch) next.volume = clampInt(patch.volume, ...LIMITS.volume, current.volume);
  if ('activeDesignId' in patch) {
    const id = String(patch.activeDesignId ?? '').trim();
    if (id && !(await designById(id))) {
      throw new HttpError(404, 'التصميم غير موجود', 'design_not_found');
    }
    next.activeDesignId = id || null;
  }
  await q(
    `UPDATE royal_dice_settings
        SET enabled = $1, three_d = $2, size = $3, spin_ms = $4, celebrate_ms = $5,
            sound_enabled = $6, volume = $7, active_design_id = $8, dragon_on_six = $9,
            updated_at = now()
      WHERE id = true`,
    [
      next.enabled,
      next.threeD,
      next.size,
      next.spinMs,
      next.celebrateMs,
      next.soundEnabled,
      next.volume,
      next.activeDesignId,
      next.dragonOnSix,
    ]
  );
  return next;
}

/* ----------------------------------------------------------------- designs */

export async function listRoyalDiceDesigns(): Promise<RoyalDiceDesign[]> {
  const rows = await q<DesignRow>('SELECT * FROM royal_dice_designs ORDER BY created_at DESC');
  return rows.map(serializeDesign);
}

export async function designById(id: string): Promise<RoyalDiceDesign | null> {
  const row = await one<DesignRow>('SELECT * FROM royal_dice_designs WHERE id = $1', [id]);
  return row ? serializeDesign(row) : null;
}

export async function createRoyalDiceDesign(body: Record<string, unknown>): Promise<RoyalDiceDesign> {
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'اكتب اسم التصميم', 'missing_name');
  const created = await one<DesignRow>(
    `INSERT INTO royal_dice_designs (name, faces, image, video_url, roll_sound_url, six_sound_url, is_active)
     VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      name,
      JSON.stringify(readFaces(body.faces)),
      readUrl(body.image),
      readUrl(body.videoUrl),
      readUrl(body.rollSoundUrl),
      readUrl(body.sixSoundUrl),
      body.isActive !== false,
    ]
  );
  return serializeDesign(created!);
}

/** Only the fields sent are changed; an empty string clears that artwork slot. */
export async function updateRoyalDiceDesign(
  id: string,
  body: Record<string, unknown>
): Promise<RoyalDiceDesign> {
  const current = await designById(id);
  if (!current) throw new HttpError(404, 'التصميم غير موجود', 'design_not_found');
  const name = body.name === undefined ? current.name : String(body.name).trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'اكتب اسم التصميم', 'missing_name');
  const updated = await one<DesignRow>(
    `UPDATE royal_dice_designs
        SET name = $2, faces = $3::jsonb, image = $4, video_url = $5, roll_sound_url = $6,
            six_sound_url = $7, is_active = $8, updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [
      id,
      name,
      JSON.stringify(body.faces === undefined ? current.faces : readFaces(body.faces)),
      body.image === undefined ? current.image : readUrl(body.image),
      body.videoUrl === undefined ? current.videoUrl : readUrl(body.videoUrl),
      body.rollSoundUrl === undefined ? current.rollSoundUrl : readUrl(body.rollSoundUrl),
      body.sixSoundUrl === undefined ? current.sixSoundUrl : readUrl(body.sixSoundUrl),
      body.isActive === undefined ? current.isActive : Boolean(body.isActive),
    ]
  );
  return serializeDesign(updated!);
}

export async function deleteRoyalDiceDesign(id: string): Promise<void> {
  const current = await designById(id);
  if (!current) throw new HttpError(404, 'التصميم غير موجود', 'design_not_found');
  await q('DELETE FROM royal_dice_designs WHERE id = $1', [id]);
  // The published snapshot keeps its own copy, so players are unaffected; the
  // settings row simply stops pointing at a design that no longer exists.
  await q('UPDATE royal_dice_settings SET active_design_id = NULL WHERE active_design_id = $1', [id]);
}

/* --------------------------------------------------------------- publishing */

function payloadFrom(settings: RoyalDiceSettings, design: RoyalDiceDesign | null): RoyalDicePayload {
  return {
    enabled: settings.enabled,
    threeD: settings.threeD,
    size: settings.size,
    spinMs: settings.spinMs,
    celebrateMs: settings.celebrateMs,
    soundEnabled: settings.soundEnabled,
    volume: settings.volume,
    dragonOnSix: settings.dragonOnSix,
    design: design ? designView(design) : null,
    publishedAt: new Date().toISOString(),
  };
}

async function writePublished(payload: RoyalDicePayload, actor: string): Promise<void> {
  await q(
    `INSERT INTO royal_dice_published (id, payload, published_at, published_by)
     VALUES (true, $1::jsonb, now(), $2)
     ON CONFLICT (id) DO UPDATE
       SET payload = EXCLUDED.payload, published_at = now(), published_by = EXCLUDED.published_by`,
    [JSON.stringify(payload), actor]
  );
  invalidateRoyalDiceCache();
}

async function logHistory(action: string, actor: string, payload: RoyalDicePayload): Promise<void> {
  await q('INSERT INTO royal_dice_history (action, actor, payload) VALUES ($1, $2, $3::jsonb)', [
    action,
    actor,
    JSON.stringify(payload),
  ]);
}

/** Makes the admin's current design the one every player sees, and keeps a backup. */
export async function publishRoyalDice(actor: string): Promise<RoyalDicePayload> {
  const settings = await getRoyalDiceSettings();
  const design = settings.activeDesignId ? await designById(settings.activeDesignId) : null;
  const payload = payloadFrom(settings, design);
  await writePublished(payload, actor);
  await logHistory('publish', actor, payload);
  return payload;
}

/** Rolls the published payload back to any kept version (a real restore, not a preview). */
export async function restoreRoyalDice(historyId: number, actor: string): Promise<RoyalDicePayload> {
  const row = await one<{ id: string; payload: RoyalDicePayload }>(
    'SELECT id, payload FROM royal_dice_history WHERE id = $1',
    [historyId]
  );
  if (!row) throw new HttpError(404, 'النسخة غير موجودة', 'history_not_found');
  const payload: RoyalDicePayload = {
    ...row.payload,
    design: row.payload.design ?? null,
    publishedAt: new Date().toISOString(),
  };
  await writePublished(payload, actor);
  await logHistory('restore', actor, payload);
  // The panel must show what was restored, so the editable controls follow it.
  await q(
    `UPDATE royal_dice_settings
        SET enabled = $1, three_d = $2, size = $3, spin_ms = $4, celebrate_ms = $5,
            sound_enabled = $6, volume = $7, active_design_id = $8, dragon_on_six = $9,
            updated_at = now()
      WHERE id = true`,
    [
      Boolean(payload.enabled),
      Boolean(payload.threeD),
      clampInt(payload.size, ...LIMITS.size, ROYAL_DICE_DEFAULTS.size),
      clampInt(payload.spinMs, ...LIMITS.spinMs, ROYAL_DICE_DEFAULTS.spinMs),
      clampInt(payload.celebrateMs, ...LIMITS.celebrateMs, ROYAL_DICE_DEFAULTS.celebrateMs),
      Boolean(payload.soundEnabled),
      clampInt(payload.volume, ...LIMITS.volume, ROYAL_DICE_DEFAULTS.volume),
      payload.design?.id ?? null,
      payload.dragonOnSix === undefined ? true : Boolean(payload.dragonOnSix),
    ]
  );
  return payload;
}

/** Back to the shipped defaults. Saved designs stay, nothing is deleted. */
export async function resetRoyalDice(actor: string): Promise<RoyalDicePayload> {
  const defaults: RoyalDicePayload = {
    ...ROYAL_DICE_DEFAULTS,
    design: null,
    publishedAt: new Date().toISOString(),
  };
  await q(
    `UPDATE royal_dice_settings
        SET enabled = $1, three_d = $2, size = $3, spin_ms = $4, celebrate_ms = $5,
            sound_enabled = $6, volume = $7, active_design_id = NULL, dragon_on_six = true,
            updated_at = now()
      WHERE id = true`,
    [
      defaults.enabled,
      defaults.threeD,
      defaults.size,
      defaults.spinMs,
      defaults.celebrateMs,
      defaults.soundEnabled,
      defaults.volume,
    ]
  );
  await writePublished(defaults, actor);
  await logHistory('reset', actor, defaults);
  return defaults;
}

/* -------------------------------------------------------------------- reads */

/** The published payload, normalised so a hand-edited row can never break a phone. */
function normalizePayload(input: unknown): RoyalDicePayload {
  const raw = (input ?? {}) as Record<string, unknown>;
  const design = raw.design as Record<string, unknown> | null | undefined;
  return {
    enabled: raw.enabled === undefined ? ROYAL_DICE_DEFAULTS.enabled : Boolean(raw.enabled),
    threeD: raw.threeD === undefined ? ROYAL_DICE_DEFAULTS.threeD : Boolean(raw.threeD),
    size: clampInt(raw.size, ...LIMITS.size, ROYAL_DICE_DEFAULTS.size),
    spinMs: clampInt(raw.spinMs, ...LIMITS.spinMs, ROYAL_DICE_DEFAULTS.spinMs),
    celebrateMs: clampInt(raw.celebrateMs, ...LIMITS.celebrateMs, ROYAL_DICE_DEFAULTS.celebrateMs),
    soundEnabled: raw.soundEnabled === undefined ? ROYAL_DICE_DEFAULTS.soundEnabled : Boolean(raw.soundEnabled),
    volume: clampInt(raw.volume, ...LIMITS.volume, ROYAL_DICE_DEFAULTS.volume),
    dragonOnSix: raw.dragonOnSix === undefined ? ROYAL_DICE_DEFAULTS.dragonOnSix : Boolean(raw.dragonOnSix),
    design: design && design.id
      ? {
          id: String(design.id),
          name: String(design.name ?? ''),
          faces: readFaces(design.faces),
          image: readUrl(design.image),
          videoUrl: readUrl(design.videoUrl),
          rollSoundUrl: readUrl(design.rollSoundUrl),
          sixSoundUrl: readUrl(design.sixSoundUrl),
        }
      : null,
    publishedAt: raw.publishedAt ? String(raw.publishedAt) : null,
  };
}

/** 30 s in-process cache: the game asks on every table, the row rarely changes. */
const CACHE_MS = 30_000;
let cache: { at: number; value: RoyalDicePayload } | null = null;

export function invalidateRoyalDiceCache(): void {
  cache = null;
}

export async function publicRoyalDice(): Promise<RoyalDicePayload> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const row = await one<{ payload: RoyalDicePayload }>('SELECT payload FROM royal_dice_published WHERE id = true');
  const value = row ? normalizePayload(row.payload) : normalizePayload({});
  cache = { at: Date.now(), value };
  return value;
}

export interface RoyalDiceHistoryEntry {
  id: number;
  action: string;
  actor: string | null;
  createdAt: string;
  designName: string | null;
}

export async function royalDiceHistory(limit = 40): Promise<RoyalDiceHistoryEntry[]> {
  const rows = await q<{
    id: string;
    action: string;
    actor: string | null;
    created_at: string;
    design_name: string | null;
  }>(
    `SELECT id, action, actor, created_at, payload->'design'->>'name' AS design_name
       FROM royal_dice_history
      ORDER BY id DESC
      LIMIT $1`,
    [Math.max(1, Math.min(200, limit))]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    action: row.action,
    actor: row.actor,
    createdAt: row.created_at,
    designName: row.design_name,
  }));
}

/** Everything the admin tab renders in one answer. */
export async function royalDiceAdminView() {
  const [settings, designs, published, history] = await Promise.all([
    getRoyalDiceSettings(),
    listRoyalDiceDesigns(),
    publicRoyalDice(),
    royalDiceHistory(),
  ]);
  return { settings, designs, published, history, defaults: ROYAL_DICE_DEFAULTS };
}
