import { Router } from 'express';
import { requireAdmin } from '../auth';
import { one, q } from '../db';
import { ensureLudoCosmetics, getLudoSettings, updateLudoSettings } from '../ludo';
import { HttpError, asyncHandler } from '../utils';
import { imageUpload } from './uploads';

/**
 * Admin control of TON LUDO GOLD: the table settings, the cosmetic catalogue
 * (board covers, table backgrounds, dice, pieces, throw/entry/win effects) with
 * uploaded artwork, and its full display order.
 *
 * Artwork is stored in `ludo_cosmetics.art` exactly as the game reads it:
 * `image` for a board cover / table background / dice face, `sprite` (with
 * `{color}`) or `spriteGreen`/`spriteRed`/`spriteBlue`/`spriteYellow` for pieces,
 * plus the `light`/`dark`/`glow`/`style` colours of the drawn skins.
 */
const router = Router();

router.use(requireAdmin());

const KINDS = ['dice', 'piece', 'effect', 'board', 'table', 'roll', 'entry'] as const;
type Kind = (typeof KINDS)[number];

const ART_KEYS = [
  'image',
  'sprite',
  'spriteGreen',
  'spriteRed',
  'spriteBlue',
  'spriteYellow',
  'light',
  'dark',
  'glow',
  'style',
] as const;

interface CosmeticRow {
  id: string;
  slug: string;
  name: string;
  kind: Kind;
  price: number;
  currency: 'diamond' | 'gold';
  art: Record<string, string>;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  owners?: string;
}

function serialize(row: CosmeticRow) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    kind: row.kind,
    price: Number(row.price),
    currency: row.currency === 'gold' ? 'gold' : 'diamond',
    art: row.art ?? {},
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order),
    owners: Number(row.owners ?? 0),
  };
}

/** Only the keys the game understands survive; an empty value clears that key. */
function readArt(input: unknown): Record<string, string> {
  const source = (input ?? {}) as Record<string, unknown>;
  const art: Record<string, string> = {};
  for (const key of ART_KEYS) {
    if (!(key in source)) continue;
    const value = String(source[key] ?? '').trim().slice(0, 500);
    if (value) art[key] = value;
  }
  return art;
}

function readKind(input: unknown): Kind {
  const kind = String(input ?? '') as Kind;
  if (!KINDS.includes(kind)) throw new HttpError(400, 'نوع التصميم غير معروف', 'invalid_kind');
  return kind;
}

function readPrice(input: unknown): number {
  return Math.max(0, Math.min(100_000_000, Math.trunc(Number(input) || 0)));
}

function readCurrency(input: unknown): 'diamond' | 'gold' {
  return input === 'gold' ? 'gold' : 'diamond';
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    await ensureLudoCosmetics();
    const cosmetics = await q<CosmeticRow>(
      `SELECT k.*, (SELECT count(*)::text FROM user_ludo_cosmetics u WHERE u.cosmetic_id = k.id) AS owners
         FROM ludo_cosmetics k
        ORDER BY k.kind ASC, k.sort_order ASC, k.created_at ASC`
    );
    const stats = await one<{
      matches: string;
      live: string;
      players_today: string;
      members: string;
      bots: string;
    }>(
      `SELECT
         (SELECT count(*)::text FROM ludo_matches) AS matches,
         (SELECT count(*)::text FROM ludo_matches WHERE status IN ('waiting', 'playing')) AS live,
         (SELECT count(*)::text FROM ludo_players WHERE joined_at > now() - interval '1 day') AS players_today,
         (SELECT count(*)::text FROM users WHERE is_bot = false) AS members,
         (SELECT count(*)::text FROM users WHERE is_bot = true) AS bots`
    );
    res.json({
      settings: await getLudoSettings(),
      cosmetics: cosmetics.map(serialize),
      stats: {
        matches: Number(stats?.matches ?? 0),
        live: Number(stats?.live ?? 0),
        playersToday: Number(stats?.players_today ?? 0),
        members: Number(stats?.members ?? 0),
        bots: Number(stats?.bots ?? 0),
      },
    });
  })
);

router.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    res.json({ settings: await updateLudoSettings(req.body ?? {}) });
  })
);

/** Uploads one artwork file (board cover, table background, dice face, piece sprite). */
router.post(
  '/upload',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'لم يصل أي ملف', 'missing_file');
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  })
);

router.post(
  '/cosmetics',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = String(body.name ?? '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'اسم التصميم مطلوب', 'missing_name');
    const kind = readKind(body.kind);
    const art = readArt(body.art);
    if (kind === 'board' || kind === 'table') {
      if (!art.image) throw new HttpError(400, 'ارفع صورة التصميم أولاً', 'missing_image');
    }
    const slug =
      String(body.slug ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '')
        .slice(0, 40) || `ludo-${kind}-${Date.now().toString(36)}`;
    const created = await one<CosmeticRow>(
      `INSERT INTO ludo_cosmetics (slug, name, kind, price, currency, art, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7,
               COALESCE((SELECT max(sort_order) + 1 FROM ludo_cosmetics WHERE kind = $3), 1))
       RETURNING *`,
      [slug, name, kind, readPrice(body.price), readCurrency(body.currency), JSON.stringify(art), body.isActive !== false]
    );
    res.status(201).json({ cosmetic: serialize(created!) });
  })
);

router.patch(
  '/cosmetics/:id',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const current = await one<CosmeticRow>('SELECT * FROM ludo_cosmetics WHERE id = $1', [req.params.id]);
    if (!current) throw new HttpError(404, 'التصميم غير موجود', 'cosmetic_not_found');

    const name = body.name === undefined ? current.name : String(body.name).trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'اسم التصميم مطلوب', 'missing_name');
    let art: Record<string, string> = current.art ?? {};
    if (body.art !== undefined) {
      const source = (body.art ?? {}) as Record<string, unknown>;
      art = { ...art, ...readArt(source) };
      // An empty value removes that artwork key instead of keeping the old one.
      for (const key of ART_KEYS) {
        if (key in source && !String(source[key] ?? '').trim()) delete art[key];
      }
    }
    const updated = await one<CosmeticRow>(
      `UPDATE ludo_cosmetics
          SET name = $2, price = $3, currency = $4, art = $5::jsonb, is_active = $6, sort_order = $7
        WHERE id = $1
        RETURNING *`,
      [
        current.id,
        name,
        body.price === undefined ? Number(current.price) : readPrice(body.price),
        body.currency === undefined ? current.currency : readCurrency(body.currency),
        JSON.stringify(art),
        body.isActive === undefined ? current.is_active : Boolean(body.isActive),
        body.sortOrder === undefined ? Number(current.sort_order) : Math.trunc(Number(body.sortOrder) || 0),
      ]
    );
    res.json({ cosmetic: serialize(updated!) });
  })
);

/** Full display order: the ids are written as 1..n inside their own kind. */
router.post(
  '/cosmetics/order',
  asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).map((id) => String(id)) : [];
    if (!ids.length) throw new HttpError(400, 'لا يوجد ترتيب لحفظه', 'missing_ids');
    for (let index = 0; index < ids.length; index += 1) {
      await q('UPDATE ludo_cosmetics SET sort_order = $2 WHERE id = $1', [ids[index], index + 1]);
    }
    res.json({ ok: true, count: ids.length });
  })
);

/** A design nobody owns is removed; one already bought is only hidden from the shop. */
router.delete(
  '/cosmetics/:id',
  asyncHandler(async (req, res) => {
    const row = await one<CosmeticRow>(
      `SELECT k.*, (SELECT count(*)::text FROM user_ludo_cosmetics u WHERE u.cosmetic_id = k.id) AS owners
         FROM ludo_cosmetics k WHERE k.id = $1`,
      [req.params.id]
    );
    if (!row) throw new HttpError(404, 'التصميم غير موجود', 'cosmetic_not_found');
    if (Number(row.owners ?? 0) > 0) {
      await q('UPDATE ludo_cosmetics SET is_active = false WHERE id = $1', [row.id]);
      res.json({ ok: true, deactivated: true });
      return;
    }
    await q('DELETE FROM ludo_cosmetics WHERE id = $1', [row.id]);
    res.json({ ok: true, deactivated: false });
  })
);

export default router;
