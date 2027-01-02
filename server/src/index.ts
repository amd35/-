import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { pool, migrate, waitForDatabase } from './db';
import { attachRealtime, closeRealtime } from './realtime';
import { registerSocketHandlers } from './wsHandlers';
import { recoverStaleCalls, startBillingLoop } from './calls';
import { mergeDuplicateDirectConversations } from './mergeConversations';
import { startRoomLevelLoop, syncAllRoomMics } from './roomLevels';
import { ensureBotUser } from './bot';
import { ensureCrowdBots } from './bigGift';
import { ensureFlagGifts } from './flagGifts';
import { UPLOAD_DIR } from './routes/uploads';
import { HttpError } from './utils';
import authRoutes from './routes/auth';
import authLoginRoutes from './routes/authLogin';
import userRoutes from './routes/users';
import callRoutes from './routes/calls';
import randomCallRoutes from './routes/randomCalls';
import { startRandomCallSweeper } from './randomCalls';
import chatRoutes from './routes/chat';
import walletRoutes from './routes/wallet';
import notificationRoutes from './routes/notifications';
import pushRoutes from './routes/push';
import adminPushRoutes from './routes/adminPush';
import { startPushScheduler } from './push';
import uploadRoutes from './routes/uploads';
import frameRoutes from './routes/frames';
import giftRoutes from './routes/gifts';
import paymentRoutes from './routes/payments';
import roomRoutes from './routes/rooms';
import roomProRoutes from './routes/roomPro';
import adminRoomRoutes from './routes/adminRooms';
import adminRoomCupRoutes from './routes/adminRoomCup';
import adminMusicRoutes from './routes/adminMusic';
import adminRoutes from './routes/admin';
import { startCupLoop } from './roomCup';
import rankRoutes from './routes/ranks';
import levelRoutes from './routes/levels';
import adminProgressionRoutes from './routes/adminProgression';
import adminLookRoutes from './routes/adminLook';
import backgroundRoutes from './routes/backgrounds';
import adminBackgroundRoutes from './routes/adminBackgrounds';
import themeRoutes from './routes/theme';
import adminThemeRoutes from './routes/adminTheme';
import chatBubbleRoutes from './routes/chatBubbles';
import adminChatBubbleRoutes from './routes/adminChatBubbles';
import adRoutes from './routes/ads';
import adminAdRoutes from './routes/adminAds';
import roomAdRoutes from './routes/roomAds';
import adminSupportRoutes from './routes/adminSupport';
import supportRoutes from './routes/support';
import staffRoutes from './routes/staff';
import profileRoutes from './routes/profile';
import adminPermissionRoutes from './routes/adminPermissions';
import agentRoutes from './routes/agents';
import adminAgentRoutes from './routes/adminAgents';
import topupRoutes from './routes/topup';
import adminTopupRoutes from './routes/adminTopup';
import securityRoutes from './routes/security';
import adminSecurityRoutes from './routes/adminSecurity';
import gameRoutes from './routes/game';
import adminGameRoutes from './routes/adminGame';
import loginRewardRoutes from './routes/loginRewards';
import activityRoutes from './routes/activities';
import adminActivityRoutes from './routes/adminActivities';
import adminSessionRoutes from './routes/adminSessions';
import leaderboardRoutes from './routes/leaderboards';
import homeRoutes from './routes/home';
import adminHomeRoutes from './routes/adminHome';
import roomGameRoutes from './routes/roomGames';
import familyRoutes from './routes/families';
import adminFamilyRoutes from './routes/adminFamilies';
import royalRoutes from './routes/royal';
import adminRoyalRoutes from './routes/adminRoyal';
import loveRoutes from './routes/love';
import adminLoveRoutes from './routes/adminLove';
import femaleEarningsRoutes from './routes/femaleEarnings';
import adminFemaleEarningsRoutes from './routes/adminFemaleEarnings';
import { purgeExpiredVerificationVideos } from './femaleEarnings';
import referralRoutes from './routes/referrals';
import friendInviteRoutes from './routes/friendInvites';
import rewardCenterRoutes from './routes/rewardCenter';
import adminRewardRoutes from './routes/adminRewards';
import youtubeRoutes from './routes/youtube';
import aiGirlRoutes from './routes/aiGirls';
import adminAiPersonaRoutes from './routes/adminAiPersonas';
import adminCompanionRoutes from './routes/adminCompanions';
import { startCompanionScheduler } from './companions/scheduler';
import { ensureAiPersonas } from './aiPersonas';
import { startRoyalCycleLoop } from './royalLevels';
import { registerGameSocket, startGameLoop } from './game';
import ludoRoutes from './routes/ludo';
import jackarooRoutes from './routes/jackaroo';
import gameProgressRoutes from './routes/gameProgress';
import gamesRoutes from './routes/games';
import autoPlayRoutes from './routes/autoPlay';
import { startSmartAutoLoop } from './smartAuto';
import adminLudoRoutes from './routes/adminLudo';
import adminGamesHubRoutes from './routes/adminGamesHub';
import royalDiceRoutes from './routes/royalDice';
import adminRoyalDiceRoutes from './routes/adminRoyalDice';
import betGameRoutes from './routes/betGames';
import adminBetGameRoutes from './routes/adminBetGames';
import { ensureBetGameSettings, settleStaleRockets } from './bettingGames';
import { ensureLudoBots, ensureLudoCosmetics, startLudoBotLoop, startLudoLoop } from './ludo';
import { ensureJackarooBots, startJackarooLoop } from './jackaroo';
import { startRoomGameLoop } from './roomGames';
import interactiveRoutes from './routes/interactive';
import adminInteractiveRoutes from './routes/adminInteractive';
import { ensureGames as ensureInteractiveGames, ensureInteractiveSeed } from './interactive';
import { startLudoMatchmakingLoop } from './ludoMatchmaking';
import { ensureSeedMembers } from './seedUsers';
import { startMemberActivityLoop } from './memberActivity';
import { startSeedGamesLoop } from './seedGames';
import { ensureOwnerAccount } from './ownerAdmin';
import badgeRoutes from './routes/badges';
import staffCenterRoutes from './routes/staffCenter';
import adminStaffRoutes from './routes/adminStaff';
import adminBadgesRoutes from './routes/adminBadges';
import { ensureStaffSystem } from './staffSystem';

const PORT = Number(process.env.PORT || 4000);
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');

app.use(express.json({ limit: '2mb' }));

// The Android shell serves the UI from https://localhost (Capacitor), so API calls
// are cross-origin there. Browsers keep using the same-origin Vite/nginx proxy and
// send no Origin header, so this allowlist only affects native builds.
const CORS_ORIGINS = String(
  process.env.CORS_ORIGINS || 'https://localhost,capacitor://localhost,http://localhost,http://10.0.2.2'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && CORS_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, db: true, uptime: Math.round(process.uptime()) });
  } catch (error) {
    res.status(503).json({ ok: false, db: false, error: (error as Error).message });
  }
});

app.use('/api/auth', authRoutes);
// «شاشة تسجيل الدخول»: email lookup, guest upgrade, support contact and the
// fingerprint (WebAuthn) ceremonies — same prefix, no route collision.
app.use('/api/auth', authLoginRoutes);
app.use('/api/users', userRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/random-calls', randomCallRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/admin/push', adminPushRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/frames', frameRoutes);
app.use('/api/gifts', giftRoutes);
app.use('/api/payments', paymentRoutes);
// «YALLA PREMIUM ROOM» — mounted first so `/discovery` and the new sub-paths
// are matched before the generic `/:id` of the main room router.
app.use('/api/rooms', roomProRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/ranks', rankRoutes);
app.use('/api/levels', levelRoutes);
app.use('/api/admin/rooms', adminRoomRoutes);
app.use('/api/admin/room-cup', adminRoomCupRoutes);
app.use('/api/admin/music', adminMusicRoutes);
// «ICE TOPUP»: mounted on its own prefix before the main admin router, so its
// requireAdmin() never intercepts /api/admin/login.
app.use('/api/admin/topup', adminTopupRoutes);
// الأوسمة والموظفون: mounted on their own prefixes **before** the main admin
// router, exactly like /api/admin/push and /api/admin/topup, so `requireAdmin()`
// never intercepts another admin path.
app.use('/api/badges', badgeRoutes);
app.use('/api/staff-center', staffCenterRoutes);
app.use('/api/admin/staff', adminStaffRoutes);
app.use('/api/admin/badges', adminBadgesRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin', adminHomeRoutes);
app.use('/api/admin', adminProgressionRoutes);
app.use('/api/admin', adminLookRoutes);
app.use('/api/home', homeRoutes);
app.use('/api/backgrounds', backgroundRoutes);
app.use('/api/admin', adminBackgroundRoutes);
app.use('/api/theme', themeRoutes);
app.use('/api/admin', adminThemeRoutes);
// «فقاعات الدردشة»: the room chat's bubble palette (public read, admin write).
app.use('/api/chat-bubbles', chatBubbleRoutes);
app.use('/api/admin', adminChatBubbleRoutes);
app.use('/api/ads', adRoutes);
app.use('/api/room-ads', roomAdRoutes);
app.use('/api/admin', adminAdRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/admin', adminSupportRoutes);
app.use('/api', agentRoutes);
app.use('/api/topup', topupRoutes);
app.use('/api/admin', adminAgentRoutes);
app.use('/api/login-rewards', loginRewardRoutes);
app.use('/api/activities', activityRoutes);
app.use('/api/admin', adminActivityRoutes);
app.use('/api/admin', adminSessionRoutes);
app.use('/api/game', gameRoutes);
app.use('/api/ludo', ludoRoutes);
app.use('/api/jackaroo', jackarooRoutes);
app.use('/api/game-progress', gameProgressRoutes);
app.use('/api/games', gamesRoutes);
app.use('/api/auto-play', autoPlayRoutes);
app.use('/api/admin/game', adminGameRoutes);
app.use('/api/admin/ludo', adminLudoRoutes);
app.use('/api/admin/games-hub', adminGamesHubRoutes);
app.use('/api/royal-dice', royalDiceRoutes);
app.use('/api/admin/royal-dice', adminRoyalDiceRoutes);
app.use('/api/bet-games', betGameRoutes);
app.use('/api/admin/bet-games', adminBetGameRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/admin', adminSecurityRoutes);
app.use('/api/leaderboards', leaderboardRoutes);
app.use('/api/room-games', roomGameRoutes);
app.use('/api/families', familyRoutes);
app.use('/api/admin', adminFamilyRoutes);
app.use('/api/royal', royalRoutes);
app.use('/api/referrals', referralRoutes);
app.use('/api/friend-invites', friendInviteRoutes);
app.use('/api/rewards', rewardCenterRoutes);
app.use('/api/admin/rewards', adminRewardRoutes);
app.use('/api/youtube', youtubeRoutes);
app.use('/api/ai-girls', aiGirlRoutes);
app.use('/api/admin', adminAiPersonaRoutes);
app.use('/api/admin', adminCompanionRoutes);
app.use('/api/admin', adminRoyalRoutes);
app.use('/api/love', loveRoutes);
app.use('/api/admin', adminLoveRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/admin', adminPermissionRoutes);
app.use('/api/interactive', interactiveRoutes);
app.use('/api/admin/interactive', adminInteractiveRoutes);
app.use('/api/female-earnings', femaleEarningsRoutes);
app.use('/api/admin/female-earnings', adminFemaleEarningsRoutes);

// Verification clips live under the uploads volume but must never be reachable
// through the public `/uploads` path: only the owner and an administrator can
// stream them through the female-earnings routes.
app.use('/uploads/private', (_req, res) => {
  res.status(404).json({ error: 'Not found', code: 'not_found' });
});
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: true }));
// Gift artwork shipped inside the web app (web/public/gifts) — same paths work in the Android shell.
app.use(
  '/gifts',
  express.static(path.join(process.cwd(), '..', 'web', 'public', 'gifts'), { maxAge: '7d', fallthrough: true })
);
// Level badge artwork shipped inside the web app (web/public/levels) — same paths work in the Android shell.
app.use(
  '/levels',
  express.static(path.join(process.cwd(), '..', 'web', 'public', 'levels'), { maxAge: '7d', fallthrough: true })
);

app.use((req, res) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}`, code: 'not_found' });
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, code: error.code, details: error.details });
    return;
  }
  if (error instanceof multer.MulterError) {
    res.status(400).json({ error: `Upload failed: ${error.message}`, code: error.code });
    return;
  }
  if (error instanceof SyntaxError && 'body' in (error as object)) {
    res.status(400).json({ error: 'Malformed request body', code: 'invalid_json' });
    return;
  }
  const message = (error as Error)?.message || 'Unexpected error';
  if (message.includes('not allowed')) {
    res.status(400).json({ error: message, code: 'unsupported_file' });
    return;
  }
  console.error('[api] unhandled error', error);
  res.status(500).json({ error: 'Something went wrong', code: 'internal_error' });
});

const server = http.createServer(app);
attachRealtime(server);
registerSocketHandlers();
registerGameSocket();

async function bootstrap(): Promise<void> {
  await waitForDatabase();
  await migrate();
  const merge = await mergeDuplicateDirectConversations().catch((error) => {
    console.error('[chat] conversation merge failed', (error as Error).message);
    return null;
  });
  if (merge && (merge.mergedThreads > 0 || merge.removedOrphans > 0)) {
    console.log('[chat] merged duplicate conversations', merge);
  }
  await ensureBotUser().catch((error) => console.error('[bot] seed failed', (error as Error).message));
  await ensureCrowdBots().catch((error) =>
    console.error('[gifts] crowd bot seed failed', (error as Error).message)
  );
  await ensureFlagGifts().catch((error) =>
    console.error('[gifts] flag seed failed', (error as Error).message)
  );
  await ensureInteractiveGames().catch((error) =>
    console.error('[interactive] games seed failed', (error as Error).message)
  );
  await ensureInteractiveSeed().catch((error) =>
    console.error('[interactive] seed failed', (error as Error).message)
  );
  await ensureAiPersonas().catch((error) =>
    console.error('[ai] persona seed failed', (error as Error).message)
  );
  await ensureOwnerAccount().catch((error) =>
    console.error('[owner] account seed failed', (error as Error).message)
  );
  // الأوسمة والموظفون: 30 منصباً · 360 صلاحية · 1060 وساماً (ON CONFLICT DO NOTHING).
  await ensureStaffSystem().catch((error) =>
    console.error('[staff] catalog seed failed', (error as Error).message)
  );
  // Seeded member accounts: top the community up in the background, then let them talk.
  void ensureSeedMembers().catch((error) =>
    console.error('[seed] member top-up failed', (error as Error).message)
  );
  // Verification videos follow the retention policy: anything past its window is
  // deleted on boot, the review row itself stays.
  await purgeExpiredVerificationVideos().catch((error) =>
    console.error('[female-earnings] verification retention purge failed', (error as Error).message)
  );
  await ensureLudoCosmetics().catch((error) =>
    console.error('[ludo] cosmetic seed failed', (error as Error).message)
  );
  await ensureLudoBots().catch((error) =>
    console.error('[ludo] bot seed failed', (error as Error).message)
  );
  await ensureJackarooBots().catch((error) =>
    console.error('[jackaroo] bot seed failed', (error as Error).message)
  );
  await ensureBetGameSettings().catch((error) =>
    console.error('[bet-games] settings seed failed', (error as Error).message)
  );
  // A rocket left open by a restart is closed (and its crash revealed) at boot.
  await settleStaleRockets().catch((error) =>
    console.error('[bet-games] stale rocket settle failed', (error as Error).message)
  );
  await recoverStaleCalls();
  await syncAllRoomMics();
  startBillingLoop();
  startCupLoop();
  startRoomLevelLoop();
  startGameLoop();
  startLudoLoop();
  startLudoBotLoop();
  startLudoMatchmakingLoop();
  startJackarooLoop();
  startSmartAutoLoop();
  startRoomGameLoop();
  startRandomCallSweeper();
  startRoyalCycleLoop();
  startCompanionScheduler();
  startPushScheduler();
  startMemberActivityLoop();
  startSeedGamesLoop();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[api] listening on 0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((error) => {
  console.error('[api] failed to start', error);
  process.exit(1);
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    console.log(`[api] ${signal} received, shutting down`);
    closeRealtime();
    server.close(() => pool.end().then(() => process.exit(0)));
    // Drop idle keep-alive sockets so `close` fires immediately instead of
    // leaving the port refusing connections during a dev-server restart.
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
