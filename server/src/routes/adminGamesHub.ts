import { Router, type Request } from 'express';
import { requireAdmin } from '../auth';
import { one } from '../db';
import { achievementCatalog, missionCatalog } from '../gameProgress';
import { cancelWaitingRoom, liveGameCounts, openHubRooms } from '../gamesHub';
import {
  CARD_ROUTES,
  GAMES_HUB_DEFAULTS,
  getGamesHubConfig,
  resetGamesHubConfig,
  saveGamesHubConfig,
  SHIPPED_COVERS,
} from '../gamesHubSettings';
import { getLudoSettings, updateLudoSettings } from '../ludo';
import { imageUpload } from './uploads';
import { HttpError, asyncHandler, isUuid } from '../utils';

/**
 * «إدارة قسم الألعاب» — the administration board of the games hub.
 *
 * It publishes **what the hub shows** (cards, sections, reward overrides) and the
 * two real entry fees the games charge. It can never change a rule, a result or a
 * payout: the fee is written through the games' own settings functions, and a
 * mission's reward is read by `gameProgress.ts`, so the claim pays the published
 * number through the same ledger as before.
 *
 * Mounted at `/api/admin/games-hub`; `ADMIN_PATH_PERMISSIONS` maps that prefix to
 * `manage_games`, so only the general admin or a granted member opens it.
 */
const router = Router();

router.use(requireAdmin());

function actorOf(req: Request): string | null {
  const admin = (req as Request & { admin?: { display_name?: string; username?: string } }).admin;
  return admin?.display_name || admin?.username || null;
}

/** The panel's whole view: the published board, its defaults and the real fees. */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [config, ludo, carrom, counts, rooms] = await Promise.all([
      getGamesHubConfig(true),
      getLudoSettings(),
      one<{ entry_fee: number; min_entry: number; max_entry: number }>(
        'SELECT entry_fee, min_entry, max_entry FROM game_settings WHERE id = true'
      ),
      liveGameCounts(),
      openHubRooms('00000000-0000-0000-0000-000000000000'),
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({
      config,
      defaults: { ...GAMES_HUB_DEFAULTS, version: 1, publishedAt: null },
      covers: SHIPPED_COVERS,
      routes: CARD_ROUTES,
      fees: {
        ludo: { entryFee: ludo.entryFee, minEntry: ludo.minEntry, maxEntry: ludo.maxEntry },
        carrom: {
          entryFee: Number(carrom?.entry_fee ?? 0),
          minEntry: Number(carrom?.min_entry ?? 0),
          maxEntry: Number(carrom?.max_entry ?? 0),
        },
        jackaroo: { entryFee: 0, minEntry: 0, maxEntry: 0 },
      },
      counts,
      rooms,
      missions: missionCatalog(),
      achievements: achievementCatalog(),
    });
  })
);

/** Saves and publishes in one write; every open hub refreshes on the realtime event. */
router.put(
  '/',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const config = await saveGamesHubConfig(body, actorOf(req));

    // The entry fees are the games' own settings — never a hub-only number.
    const fees = (body.fees ?? {}) as Record<string, unknown>;
    const ludoFee = Math.trunc(Number(fees.ludo));
    if (Number.isFinite(ludoFee) && ludoFee >= 0) {
      const current = await getLudoSettings();
      await updateLudoSettings({
        entryFee: Math.max(current.minEntry, Math.min(current.maxEntry, ludoFee)),
      });
    }
    const carromFee = Math.trunc(Number(fees.carrom));
    if (Number.isFinite(carromFee) && carromFee >= 0) {
      await one(
        `UPDATE game_settings
            SET entry_fee = GREATEST(min_entry, LEAST(max_entry, $1)), updated_at = now()
          WHERE id = true
          RETURNING id`,
        [carromFee]
      );
    }

    res.json({ config, fees: await currentFees() });
  })
);

async function currentFees() {
  const [ludo, carrom] = await Promise.all([
    getLudoSettings(),
    one<{ entry_fee: number; min_entry: number; max_entry: number }>(
      'SELECT entry_fee, min_entry, max_entry FROM game_settings WHERE id = true'
    ),
  ]);
  return {
    ludo: { entryFee: ludo.entryFee, minEntry: ludo.minEntry, maxEntry: ludo.maxEntry },
    carrom: {
      entryFee: Number(carrom?.entry_fee ?? 0),
      minEntry: Number(carrom?.min_entry ?? 0),
      maxEntry: Number(carrom?.max_entry ?? 0),
    },
  };
}

/** Back to the shipped board (the games, the fees and every member's data stay). */
router.post(
  '/reset',
  asyncHandler(async (req, res) => {
    res.json({ config: await resetGamesHubConfig(actorOf(req)) });
  })
);

/** One cover artwork for a card (the shipped ones are offered beside it). */
router.post(
  '/upload',
  imageUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'لم يصل أي ملف', 'missing_file');
    res.status(201).json({ url: `/uploads/${req.file.filename}` });
  })
);

/** Cancels a table that has not started — nothing is charged before a table starts. */
router.post(
  '/rooms/cancel',
  asyncHandler(async (req, res) => {
    const game = String(req.body?.game ?? '').trim();
    const matchId = String(req.body?.matchId ?? '').trim();
    if (!['ludo', 'jackaroo'].includes(game)) {
      throw new HttpError(400, 'اللعبة غير معروفة', 'unknown_game');
    }
    if (!isUuid(matchId)) throw new HttpError(404, 'الطاولة غير موجودة', 'match_not_found');
    const result = await cancelWaitingRoom(game, matchId);
    if (!result.cancelled) throw new HttpError(409, 'الطاولة ليست في الانتظار', 'match_not_waiting');
    res.json({ ok: true });
  })
);

export default router;
