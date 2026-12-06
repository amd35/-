import { Router } from 'express';
import { one, q } from '../db';
import { reqAdmin, requireAdmin } from '../auth';
import {
  logLoveAdmin,
  loveAdminOverview,
  setLoveSettings,
  type LoveSettings,
} from '../love';
import { HttpError, asyncHandler, isUuid } from '../utils';

const router = Router();
router.use(requireAdmin());

function adminOf(req: Parameters<typeof reqAdmin>[0]) {
  const admin = reqAdmin(req);
  return { id: admin.id, username: admin.display_name || admin.username };
}

/** Everything the «ROYAL LOVE» admin tab renders. */
router.get(
  '/love',
  asyncHandler(async (_req, res) => {
    res.json(await loveAdminOverview());
  })
);

router.patch(
  '/love/settings',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Partial<LoveSettings> = {};
    const bool = (value: unknown) => (value === undefined ? undefined : Boolean(value));
    const num = (value: unknown) =>
      value === undefined || value === null || value === ''
        ? undefined
        : Math.max(0, Math.round(Number(value)));

    const enabled = bool(body.enabled);
    const challengesEnabled = bool(body.challengesEnabled);
    const targetHearts = num(body.targetHearts);
    const dailyCap = num(body.dailyCap);
    const heartsMessage = num(body.heartsMessage);
    const heartsGift = num(body.heartsGift);
    const heartsChallenge = num(body.heartsChallenge);
    const heartsDaily = num(body.heartsDaily);
    const relationshipPrice = num(body.relationshipPrice);
    if (enabled !== undefined) patch.enabled = enabled;
    if (challengesEnabled !== undefined) patch.challengesEnabled = challengesEnabled;
    if (targetHearts !== undefined) patch.targetHearts = targetHearts;
    if (dailyCap !== undefined) patch.dailyCap = dailyCap;
    if (heartsMessage !== undefined) patch.heartsMessage = heartsMessage;
    if (heartsGift !== undefined) patch.heartsGift = heartsGift;
    if (heartsChallenge !== undefined) patch.heartsChallenge = heartsChallenge;
    if (heartsDaily !== undefined) patch.heartsDaily = heartsDaily;
    if (relationshipPrice !== undefined) patch.relationshipPrice = relationshipPrice;
    if (!Object.keys(patch).length) throw new HttpError(400, 'Nothing to update', 'empty_patch');

    const settings = await setLoveSettings(patch);
    await logLoveAdmin(adminOf(req), 'settings', patch as Record<string, unknown>);
    res.json({ settings });
  })
);

router.post(
  '/love/challenges',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const key = String(body.key ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 40);
    const title = String(body.title ?? '').trim().slice(0, 120);
    const kind = ['messages', 'gift', 'question', 'activity'].includes(String(body.kind))
      ? String(body.kind)
      : 'messages';
    if (!key || !title) throw new HttpError(400, 'المفتاح والعنوان مطلوبان', 'missing_fields');
    const row = await one(
      `INSERT INTO love_challenges (key, title, description, kind, target, hearts, active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (key) DO NOTHING
       RETURNING *`,
      [
        key,
        title,
        String(body.description ?? '').slice(0, 400),
        kind,
        Math.max(1, Math.round(Number(body.target) || 1)),
        Math.max(0, Math.round(Number(body.hearts) || 5)),
        body.active === undefined ? true : Boolean(body.active),
        Math.round(Number(body.sortOrder) || 0),
      ]
    );
    if (!row) throw new HttpError(409, 'هذا المفتاح مستخدم', 'duplicate_key');
    await logLoveAdmin(adminOf(req), 'challenge_create', { key });
    res.status(201).json({ challenge: row });
  })
);

router.patch(
  '/love/challenges/:id',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Challenge not found', 'not_found');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await one(
      `UPDATE love_challenges SET
         title = COALESCE($2, title),
         description = COALESCE($3, description),
         kind = COALESCE($4, kind),
         target = COALESCE($5, target),
         hearts = COALESCE($6, hearts),
         active = COALESCE($7, active),
         sort_order = COALESCE($8, sort_order)
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.title === undefined ? null : String(body.title).slice(0, 120),
        body.description === undefined ? null : String(body.description).slice(0, 400),
        ['messages', 'gift', 'question', 'activity'].includes(String(body.kind))
          ? String(body.kind)
          : null,
        body.target === undefined ? null : Math.max(1, Math.round(Number(body.target) || 1)),
        body.hearts === undefined ? null : Math.max(0, Math.round(Number(body.hearts) || 0)),
        body.active === undefined ? null : Boolean(body.active),
        body.sortOrder === undefined ? null : Math.round(Number(body.sortOrder) || 0),
      ]
    );
    if (!row) throw new HttpError(404, 'Challenge not found', 'not_found');
    await logLoveAdmin(adminOf(req), 'challenge_update', { id: req.params.id });
    res.json({ challenge: row });
  })
);

router.delete(
  '/love/challenges/:id',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Challenge not found', 'not_found');
    // Disable instead of delete: past claims reference the challenge by key.
    const row = await one(
      'UPDATE love_challenges SET active = false WHERE id = $1 RETURNING id',
      [req.params.id]
    );
    if (!row) throw new HttpError(404, 'Challenge not found', 'not_found');
    await logLoveAdmin(adminOf(req), 'challenge_disable', { id: req.params.id });
    res.json({ ok: true });
  })
);

router.post(
  '/love/frames',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = String(body.name ?? '').trim().slice(0, 120);
    if (!name) throw new HttpError(400, 'اسم الإطار مطلوب', 'missing_fields');
    const kind = ['design', 'image', 'video'].includes(String(body.kind))
      ? String(body.kind)
      : 'design';
    const row = await one(
      `INSERT INTO love_frames (name, kind, design, image_url, video_url, min_hearts, active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (name) DO NOTHING
       RETURNING *`,
      [
        name,
        kind,
        body.design ? String(body.design).slice(0, 40) : null,
        body.imageUrl ? String(body.imageUrl).slice(0, 500) : null,
        body.videoUrl ? String(body.videoUrl).slice(0, 500) : null,
        Math.min(100, Math.max(0, Math.round(Number(body.minHearts) || 100))),
        body.active === undefined ? true : Boolean(body.active),
        Math.round(Number(body.sortOrder) || 0),
      ]
    );
    if (!row) throw new HttpError(409, 'يوجد إطار بهذا الاسم', 'duplicate_name');
    await logLoveAdmin(adminOf(req), 'frame_create', { name });
    res.status(201).json({ frame: row });
  })
);

router.patch(
  '/love/frames/:id',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Frame not found', 'not_found');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await one(
      `UPDATE love_frames SET
         name = COALESCE($2, name),
         kind = COALESCE($3, kind),
         design = COALESCE($4, design),
         image_url = COALESCE($5, image_url),
         video_url = COALESCE($6, video_url),
         min_hearts = COALESCE($7, min_hearts),
         active = COALESCE($8, active),
         sort_order = COALESCE($9, sort_order)
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        body.name === undefined ? null : String(body.name).slice(0, 120),
        ['design', 'image', 'video'].includes(String(body.kind)) ? String(body.kind) : null,
        body.design === undefined ? null : body.design ? String(body.design).slice(0, 40) : null,
        body.imageUrl === undefined ? null : body.imageUrl ? String(body.imageUrl).slice(0, 500) : null,
        body.videoUrl === undefined ? null : body.videoUrl ? String(body.videoUrl).slice(0, 500) : null,
        body.minHearts === undefined
          ? null
          : Math.min(100, Math.max(0, Math.round(Number(body.minHearts) || 0))),
        body.active === undefined ? null : Boolean(body.active),
        body.sortOrder === undefined ? null : Math.round(Number(body.sortOrder) || 0),
      ]
    );
    if (!row) throw new HttpError(404, 'Frame not found', 'not_found');
    await logLoveAdmin(adminOf(req), 'frame_update', { id: req.params.id });
    res.json({ frame: row });
  })
);

router.delete(
  '/love/frames/:id',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Frame not found', 'not_found');
    // A frame already worn by a relationship is hidden, never dropped.
    const used = await one(
      'SELECT 1 FROM love_relationships WHERE frame_id = $1 LIMIT 1',
      [req.params.id]
    );
    if (used) {
      await q('UPDATE love_frames SET active = false WHERE id = $1', [req.params.id]);
    } else {
      await q('DELETE FROM love_frames WHERE id = $1', [req.params.id]);
    }
    await logLoveAdmin(adminOf(req), used ? 'frame_disable' : 'frame_delete', {
      id: req.params.id,
    });
    res.json({ ok: true, disabled: Boolean(used) });
  })
);

/** The ledger view: every hold, fee and refund of the relationship price. */
router.get(
  '/love/transactions',
  asyncHandler(async (_req, res) => {
    const rows = await q(
      `SELECT t.id, t.type, t.amount, t.created_at, t.ref_id, t.meta,
              u.display_name, u.username
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       WHERE t.type IN ('love_relationship_hold', 'love_relationship_fee', 'love_relationship_refund')
       ORDER BY t.created_at DESC LIMIT 200`
    );
    res.json({ transactions: rows });
  })
);

export default router;
