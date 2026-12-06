import { Router } from 'express';
import { one, q } from '../db';
import { requireAdmin } from '../auth';
import { adminFamilies, normalizeFamilyName } from '../families';
import { gameSettings, serializeGame } from '../roomGames';
import { HttpError, asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

function text(value: unknown, max = 200): string {
  return String(value ?? '').trim().slice(0, max);
}

/** «العائلات»: every family with its real activity, searchable by name. */
router.get(
  '/families',
  asyncHandler(async (req, res) => {
    res.json({ families: await adminFamilies(String(req.query.query ?? '')) });
  })
);

/** Pending join requests across every family, for a central review queue. */
router.get(
  '/families/requests',
  asyncHandler(async (_req, res) => {
    const rows = await q<{
      id: string;
      family_id: string;
      family_name: string;
      user_id: string;
      display_name: string | null;
      username: string | null;
      message: string;
      created_at: string;
    }>(
      `SELECT r.id, r.family_id, f.name AS family_name, r.user_id,
              u.display_name, u.username, r.message, r.created_at
         FROM family_requests r
         JOIN families f ON f.id = r.family_id
         JOIN users u ON u.id = r.user_id
        WHERE r.status = 'pending'
        ORDER BY r.created_at ASC
        LIMIT 200`
    );
    res.json({ requests: rows });
  })
);

router.patch(
  '/families/:id',
  asyncHandler(async (req, res) => {
    const family = await one<{ id: string }>('SELECT id FROM families WHERE id = $1', [req.params.id]);
    if (!family) throw new HttpError(404, 'Family not found', 'family_not_found');
    const sets: string[] = [];
    const values: unknown[] = [req.params.id];
    if (req.body?.name !== undefined) {
      const name = text(req.body.name, 24);
      if (name.length < 3) throw new HttpError(400, 'اسم العائلة قصير جداً', 'invalid_family_name');
      values.push(name, normalizeFamilyName(name));
      sets.push(`name = $${values.length - 1}`, `name_key = $${values.length}`);
    }
    if (req.body?.description !== undefined) {
      values.push(text(req.body.description, 300));
      sets.push(`description = $${values.length}`);
    }
    if (req.body?.logoUrl !== undefined) {
      values.push(req.body.logoUrl ? text(req.body.logoUrl, 500) : null);
      sets.push(`logo_url = $${values.length}`);
    }
    if (req.body?.isActive !== undefined) {
      values.push(Boolean(req.body.isActive));
      sets.push(`is_active = $${values.length}`);
    }
    if (req.body?.suspendedReason !== undefined) {
      values.push(text(req.body.suspendedReason, 300) || null);
      sets.push(`suspended_reason = $${values.length}`);
    }
    if (!sets.length) {
      res.json({ ok: true });
      return;
    }
    sets.push('updated_at = now()');
    await q(`UPDATE families SET ${sets.join(', ')} WHERE id = $1`, values).catch((error) => {
      if (String((error as Error).message).includes('name_key')) {
        throw new HttpError(409, 'اسم العائلة محجوز', 'family_name_taken');
      }
      throw error;
    });
    res.json({ ok: true });
  })
);

router.delete(
  '/families/:id',
  asyncHandler(async (req, res) => {
    await q('DELETE FROM families WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  })
);

/** «ألعاب الرهن»: the limits and multipliers the administration controls. */
router.get(
  '/room-games',
  asyncHandler(async (_req, res) => {
    const [settings, bets] = await Promise.all([
      gameSettings(),
      q<{
        id: string;
        game_key: string;
        bet: number;
        pick: string;
        outcome: string;
        payout: number;
        created_at: string;
        display_name: string | null;
        username: string | null;
        room_name: string | null;
      }>(
        `SELECT b.id, b.game_key, b.bet, b.pick, b.outcome, b.payout, b.created_at,
                u.display_name, u.username, r.name AS room_name
           FROM room_game_bets b
           JOIN users u ON u.id = b.user_id
           LEFT JOIN rooms r ON r.id = b.room_id
          ORDER BY b.created_at DESC
          LIMIT 100`
      ),
    ]);
    res.json({
      games: settings.map(serializeGame),
      bets: bets.map((bet) => ({
        id: bet.id,
        game: bet.game_key,
        bet: Number(bet.bet),
        pick: bet.pick,
        outcome: bet.outcome,
        payout: Number(bet.payout),
        roomName: bet.room_name || '',
        userName: bet.display_name || bet.username || '',
        createdAt: bet.created_at,
      })),
    });
  })
);

router.patch(
  '/room-games/:key',
  asyncHandler(async (req, res) => {
    const setting = await one<{ game_key: string }>(
      'SELECT game_key FROM room_game_settings WHERE game_key = $1',
      [req.params.key]
    );
    if (!setting) throw new HttpError(404, 'Game not found', 'game_not_found');
    const minBet = req.body?.minBet === undefined ? null : Math.max(1, Math.trunc(Number(req.body.minBet)));
    const maxBet = req.body?.maxBet === undefined ? null : Math.max(1, Math.trunc(Number(req.body.maxBet)));
    if (minBet !== null && maxBet !== null && maxBet < minBet) {
      throw new HttpError(400, 'أعلى رهان يجب أن يكون أكبر من أدناه', 'invalid_limits');
    }
    const multiplier =
      req.body?.multiplier === undefined ? null : Math.max(1, Math.min(100, Number(req.body.multiplier)));
    await q(
      `UPDATE room_game_settings
          SET min_bet = COALESCE($2, min_bet),
              max_bet = COALESCE($3, max_bet),
              multiplier = COALESCE($4, multiplier),
              is_active = COALESCE($5, is_active),
              updated_at = now()
        WHERE game_key = $1`,
      [req.params.key, minBet, maxBet, multiplier, req.body?.isActive === undefined ? null : Boolean(req.body.isActive)]
    );
    res.json({ ok: true });
  })
);

/** The diamond ledger: gift sends, betting and wins, for review. */
router.get(
  '/diamond-transactions',
  asyncHandler(async (req, res) => {
    const types = ['room_game_bet', 'room_game_win', 'gift_send', 'lucky_gift', 'room_ad_gift'];
    const requested = String(req.query.type ?? '');
    const filter = types.includes(requested) ? [requested] : types;
    const rows = await q<{
      id: string;
      user_id: string;
      type: string;
      amount: number;
      balance_after: number;
      meta: Record<string, unknown>;
      created_at: string;
      display_name: string | null;
      username: string | null;
    }>(
      `SELECT t.id, t.user_id, t.type, t.amount, t.balance_after, t.meta, t.created_at,
              u.display_name, u.username
         FROM transactions t
         JOIN users u ON u.id = t.user_id
        WHERE t.type = ANY($1::text[])
        ORDER BY t.created_at DESC
        LIMIT 100`,
      [filter]
    );
    res.json({
      transactions: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        userName: row.display_name || row.username || '',
        type: row.type,
        amount: Number(row.amount),
        balanceAfter: Number(row.balance_after),
        meta: row.meta,
        createdAt: row.created_at,
      })),
    });
  })
);

export default router;
