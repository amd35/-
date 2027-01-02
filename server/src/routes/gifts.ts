import { Router } from 'express';
import { one, q, tx } from '../db';
import { reqUser, requireAuth } from '../auth';
import {
  GiftMessageInfo,
  GiftRow,
  assertGiftLevel,
  currentRoyalLevel,
  getProfitWallet,
  listActiveGifts,
  serializeGift,
} from '../gifts';
import { addToBag, bagQuantity, listBag, listGiftPackages, takeFromBag } from '../giftBag';
import { emitToUser } from '../realtime';
import { notify } from '../notify';
import { awardXpSafe, getXpSettings, xpForCoins } from '../progression';
import { getSettings } from '../settings';
import { createWithdrawal, enabledMethods, serializeWithdrawal } from '../payouts';
import { moveCoins, moveGold } from '../wallet';
import { creditGiftRewardSafe } from '../femaleEarnings';
import { onChatGift } from '../love';
import { HttpError, asyncHandler, iraqDateStr, isUuid, nextIraqMidnight } from '../utils';
import { assertCapability } from '../security/service';

const router = Router();

const CURRENCIES = ['IQD', 'USD'] as const;
const GIFT_CURRENCIES = ['diamond', 'gold'] as const;

function methodLabel(method: string): string {
  return (
    {
      manual: 'تحويل يدوي / كاش',
      zaincash: 'ZainCash',
      fastpay: 'FastPay',
      bank: 'حساب مصرفي',
    }[method] ?? method
  );
}

/** Splits a gift price into recipient / room-owner / admin shares (in percent). */
function splitGift(
  gift: GiftRow,
  settings: Awaited<ReturnType<typeof getSettings>>,
  withHost: boolean
) {
  const recipientPercent = Math.min(
    100,
    Math.max(
      0,
      Math.trunc(
        gift.recipient_percent === null
          ? settings.gift_recipient_percent
          : Number(gift.recipient_percent)
      )
    )
  );
  const requestedHost = Math.trunc(
    gift.host_percent === null ? settings.gift_host_percent : Number(gift.host_percent)
  );
  const hostPercent = withHost ? Math.min(100 - recipientPercent, Math.max(0, requestedHost)) : 0;
  return { recipientPercent, hostPercent, adminPercent: 100 - recipientPercent - hostPercent };
}

/** Store catalog + the viewer's balances, shown when the gift sheet opens. */
router.get(
  '/',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getSettings();
    // «هدايا المستويات»: a gift stays hidden until the member reaches its level.
    const royalLevel = await currentRoyalLevel(me);
    const gifts = (await listActiveGifts()).filter(
      (gift) => Number(gift.min_royal_level ?? 1) <= royalLevel
    );
    const [wallet, bag, packages] = await Promise.all([
      one<{ balance: number; gold: number }>(
        'SELECT balance, gold FROM wallets WHERE user_id = $1',
        [me]
      ),
      listBag(me),
      listGiftPackages(),
    ]);
    // «هدايا اليوم»: the daily-limited section and the free daily gift, both
    // renewed at Baghdad midnight (the countdown on the client uses `resetsAt`).
    const dailyGifts = gifts.filter((gift) => gift.is_daily);
    const freeGift =
      gifts.find((gift) => gift.id === settings.daily_free_gift_id) ?? dailyGifts[0] ?? null;
    const freeClaimed = await one(
      'SELECT 1 FROM daily_gift_claims WHERE user_id = $1 AND claim_day = $2',
      [me, iraqDateStr()]
    );
    res.json({
      gifts: gifts.map(serializeGift),
      dailyGifts: dailyGifts.map(serializeGift),
      dailyResetsAt: nextIraqMidnight().toISOString(),
      dailyFreeGift: {
        enabled: settings.gifts_enabled && settings.daily_free_gift_enabled && Boolean(freeGift),
        giftId: freeGift?.id ?? null,
        giftName: freeGift?.name ?? null,
        claimed: Boolean(freeClaimed),
      },
      // «جنطة الهدايا»: gifts the user already owns, plus the bundles on sale.
      bag,
      packages,
      balance: wallet?.balance ?? 0,
      goldBalance: wallet?.gold ?? 0,
      defaultRecipientPercent: settings.gift_recipient_percent,
      defaultHostPercent: settings.gift_host_percent,
      defaultAdminPercent: settings.gift_admin_percent,
      giftsEnabled: settings.gifts_enabled,
      goldGiftsEnabled: settings.gold_gifts_enabled,
      currencies: GIFT_CURRENCIES,
      // «هدايا الحظ»: the client only needs the price and the prize amounts.
      luckyGift: {
        enabled: settings.gifts_enabled && settings.lucky_gift_enabled,
        price: Number(settings.lucky_gift_price),
        prizes: settings.lucky_gift_prizes
          .map((tier) => Number(tier.amount))
          .sort((a, b) => a - b),
      },
    });
  })
);

/**
 * «الهدية المجانية اليومية»: one free gift per user per Baghdad day, straight into
 * the gift bag. The claim row's primary key is the idempotency guard, so a double
 * tap returns the same answer instead of handing out a second gift.
 */
router.post(
  '/daily-free',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getSettings();
    if (!settings.gifts_enabled || !settings.daily_free_gift_enabled) {
      throw new HttpError(403, 'The daily free gift is disabled', 'daily_gift_disabled');
    }
    await assertCapability(me, 'gifts');

    const gifts = await listActiveGifts();
    const gift =
      gifts.find((row) => row.id === settings.daily_free_gift_id) ??
      gifts.find((row) => row.is_daily) ??
      null;
    if (!gift) throw new HttpError(404, 'No daily gift configured', 'daily_gift_missing');

    const claimed = await tx(async (c) => {
      const insert = await c.query(
        `INSERT INTO daily_gift_claims (user_id, claim_day, gift_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, claim_day) DO NOTHING
         RETURNING gift_id`,
        [me, iraqDateStr(), gift.id]
      );
      if (!insert.rowCount) return false;
      await addToBag(c, me, gift.id, 1);
      return true;
    });

    const bag = await listBag(me);
    if (claimed) {
      await notify(
        me,
        'gift_bag',
        'هدية اليوم المجانية 🎁',
        `أضفنا «${gift.name}» إلى جنطة هداياك — أرسلها لأي شخص داخل الغرفة`,
        { giftId: gift.id, giftName: gift.name, source: 'daily_free' }
      );
    }
    res.status(claimed ? 201 : 200).json({
      claimed,
      gift: serializeGift(gift),
      bag,
      resetsAt: nextIraqMidnight().toISOString(),
    });
  })
);

/**
 * «باقات الهدايا»: recharging a package charges its diamond price once and drops
 * every gift line into the buyer's bag. `requestId` makes a retried tap safe.
 */
router.post(
  '/packages/:id/buy',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getSettings();
    if (!settings.gifts_enabled) {
      throw new HttpError(403, 'Gifts are disabled', 'gifts_disabled');
    }
    const packageId = String(req.params.id || '');
    if (!isUuid(packageId)) throw new HttpError(404, 'Package not found', 'package_not_found');
    const requestId = String(req.body?.requestId || '').trim().slice(0, 80);
    if (requestId.length < 8) throw new HttpError(400, 'Missing request id', 'invalid_request');

    const outcome = await tx(async (c) => {
      const pkgResult = await c.query<{ id: string; name: string; price: number }>(
        'SELECT id, name, price FROM gift_packages WHERE id = $1 AND is_active = true',
        [packageId]
      );
      const pkg = pkgResult.rows[0];
      if (!pkg) throw new HttpError(404, 'Package not found', 'package_not_found');

      const lines = await c.query<{ gift_id: string; quantity: number }>(
        'SELECT gift_id, quantity FROM gift_package_items WHERE package_id = $1',
        [packageId]
      );
      if (!lines.rowCount) throw new HttpError(400, 'This package has no gifts', 'package_empty');
      const price = Number(pkg.price);
      const giftCount = lines.rows.reduce((sum, line) => sum + Number(line.quantity), 0);

      // The unique request_id is the idempotency guard, so a double tap is safe.
      const created = await c.query(
        `INSERT INTO gift_package_purchases (request_id, user_id, package_id, coins, gift_count, source)
         VALUES ($1, $2, $3, $4, $5, 'purchase')
         ON CONFLICT (request_id) DO NOTHING
         RETURNING *`,
        [requestId, me, packageId, price, giftCount]
      );
      if (!created.rowCount) {
        const existing = await c.query(
          'SELECT * FROM gift_package_purchases WHERE request_id = $1 AND user_id = $2',
          [requestId, me]
        );
        if (!existing.rowCount) {
          throw new HttpError(409, 'This recharge request was already used', 'duplicate_request');
        }
        return { purchase: existing.rows[0], duplicate: true, packageName: pkg.name };
      }
      const purchase = created.rows[0];

      if (price > 0) {
        const charge = await moveCoins(c, {
          userId: me,
          amount: -price,
          type: 'gift_package',
          refType: 'gift_package',
          refId: purchase.id,
          meta: { packageId, packageName: pkg.name, gifts: giftCount },
        });
        if (!charge.applied) {
          throw new HttpError(409, 'This recharge was already processed', 'duplicate_request');
        }
      }

      for (const line of lines.rows) {
        await addToBag(c, me, line.gift_id, Number(line.quantity));
      }
      return { purchase, duplicate: false, packageName: pkg.name };
    });

    const [bag, wallet] = await Promise.all([
      listBag(me),
      one<{ balance: number; gold: number }>('SELECT balance, gold FROM wallets WHERE user_id = $1', [
        me,
      ]),
    ]);

    if (!outcome.duplicate) {
      emitToUser(me, 'wallet:update', {});
      await notify(
        me,
        'gift_bag',
        'جنطة الهدايا',
        `تمت إضافة هدايا «${outcome.packageName}» إلى جنطتك — أرسلها من متجر الهدايا`,
        {
          packageId,
          packageName: outcome.packageName,
          giftCount: Number(outcome.purchase.gift_count),
        }
      );
    }

    res.status(outcome.duplicate ? 200 : 201).json({
      duplicate: outcome.duplicate,
      purchase: {
        id: outcome.purchase.id,
        packageId,
        coins: Number(outcome.purchase.coins),
        giftCount: Number(outcome.purchase.gift_count),
        createdAt: outcome.purchase.created_at,
      },
      balance: wallet?.balance ?? 0,
      goldBalance: wallet?.gold ?? 0,
      bag,
    });
  })
);

/**
 * Sends a gift inside a private conversation.
 *
 * Everything that touches money happens in one transaction: the sender is charged,
 * the recipient's earnings wallet is credited with the admin-configured share, the
 * chat message is stored and the send row is written. The client's `requestId`
 * makes a retried request return the original send instead of charging again.
 */
router.post(
  '/send',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getSettings();
    if (!settings.gifts_enabled) {
      throw new HttpError(403, 'Gifts are disabled', 'gifts_disabled');
    }
    await assertCapability(me, 'gifts');

    const giftId = String(req.body?.giftId || '');
    const conversationId = String(req.body?.conversationId || '');
    const requestId = String(req.body?.requestId || '').trim().slice(0, 80);
    // Sending an owned gift from «جنطة الهدايا» costs nothing: the package
    // recharge already paid for it, so a copy is taken from the bag instead.
    const fromBag = req.body?.fromBag === true;
    if (!giftId || !conversationId) {
      throw new HttpError(400, 'Gift and conversation are required', 'invalid_gift');
    }
    if (!isUuid(conversationId)) {
      throw new HttpError(404, 'Conversation not found', 'conversation_not_found');
    }
    if (requestId.length < 8) {
      throw new HttpError(400, 'Missing request id', 'invalid_request');
    }

    const outcome = await tx(async (c) => {
      const member = await c.query(
        'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
        [conversationId, me]
      );
      if (!member.rowCount) {
        throw new HttpError(404, 'Conversation not found', 'conversation_not_found');
      }
      const peer = await c.query<{ user_id: string }>(
        'SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2 LIMIT 1',
        [conversationId, me]
      );
      const recipientId = peer.rows[0]?.user_id;
      if (!recipientId) throw new HttpError(404, 'Conversation not found', 'conversation_not_found');

      const blocked = await c.query(
        `SELECT 1 FROM blocked_users
         WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1)`,
        [me, recipientId]
      );
      if (blocked.rowCount) {
        throw new HttpError(403, 'You cannot send gifts to this user', 'blocked');
      }

      const giftResult = await c.query<GiftRow>(
        'SELECT * FROM gifts WHERE id = $1 AND is_active = true',
        [giftId]
      );
      const gift = giftResult.rows[0];
      if (!gift) throw new HttpError(404, 'Gift not found', 'gift_not_found');
      await assertGiftLevel(c, gift, me);
      // The admin prices each gift: diamonds unless he marked this one as gold.
      const currency = gift.currency === 'gold' ? 'gold' : 'diamond';
      if (currency === 'gold' && !settings.gold_gifts_enabled) {
        throw new HttpError(403, 'Gold gifts are disabled', 'gold_gifts_disabled');
      }

      const { recipientPercent, hostPercent, adminPercent } = splitGift(gift, settings, false);
      const price = Number(gift.price);
      const recipientCoins = Math.floor((price * recipientPercent) / 100);
      const hostCoins = 0;
      const adminCoins = price - recipientCoins;

      // Insert first: the unique request_id is the idempotency guard. A concurrent
      // duplicate waits on this index, then gets zero rows and reuses the original.
      const created = await c.query(
        `INSERT INTO gift_sends
           (request_id, gift_id, conversation_id, sender_id, recipient_id, coins,
            recipient_coins, admin_coins, recipient_percent, admin_percent, gift_name,
            currency, host_coins, host_percent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         ON CONFLICT (request_id) DO NOTHING
         RETURNING *`,
        [
          requestId,
          gift.id,
          conversationId,
          me,
          recipientId,
          price,
          recipientCoins,
          adminCoins,
          recipientPercent,
          adminPercent,
          gift.name,
          currency,
          hostCoins,
          hostPercent,
        ]
      );

      if (!created.rowCount) {
        const existing = await c.query(
          'SELECT * FROM gift_sends WHERE request_id = $1 AND sender_id = $2',
          [requestId, me]
        );
        if (!existing.rowCount) {
          throw new HttpError(409, 'This gift request was already used', 'duplicate_request');
        }
        const send = existing.rows[0];
        const message = send.message_id
          ? await c.query(
              `SELECT id, conversation_id, sender_id, body, type, attachment_url, attachment_name,
                      created_at, read_at
               FROM messages WHERE id = $1`,
              [send.message_id]
            )
          : null;
        return { send, gift, message: message?.rows[0] ?? null, duplicate: true };
      }

      const send = created.rows[0];

      if (fromBag) {
        // One copy leaves the bag in the same transaction as the send row.
        await takeFromBag(c, me, gift.id, 1);
      } else {
        // Charge the sender. The ledger's unique (user, type, ref) index plus this
        // transaction means the balance and the gift row can never disagree.
        const charge =
          currency === 'gold'
            ? await moveGold(c, {
                userId: me,
                amount: -price,
                type: 'gift_send',
                refType: 'gift_send',
                refId: send.id,
                meta: { giftId: gift.id, giftName: gift.name, recipientId, conversationId },
              })
            : await moveCoins(c, {
                userId: me,
                amount: -price,
                type: 'gift_send',
                refType: 'gift_send',
                refId: send.id,
                meta: { giftId: gift.id, giftName: gift.name, recipientId, conversationId },
              });
        if (!charge.applied) {
          throw new HttpError(409, 'This gift was already sent', 'duplicate_request');
        }
      }

      // The recipient receives the configured share in the gift's own currency:
      // a diamond gift lands in the recipient's diamond balance so he can spend
      // it, a gold gift credits gold.
      if (recipientCoins > 0) {
        const meta = {
          giftId: gift.id,
          giftName: gift.name,
          senderId: me,
          percent: recipientPercent,
        };
        if (currency === 'gold') {
          await moveGold(c, {
            userId: recipientId,
            amount: recipientCoins,
            type: 'gift_earning',
            refType: 'gift_send',
            refId: send.id,
            meta,
          });
        } else {
          await moveCoins(c, {
            userId: recipientId,
            amount: recipientCoins,
            type: 'gift_earning',
            refType: 'gift_send',
            refId: send.id,
            meta,
          });
        }
      }

      const body = `🎁 ${gift.name}`;
      const messageResult = await c.query(
        `INSERT INTO messages (conversation_id, sender_id, body, type, gift_send_id)
         VALUES ($1, $2, $3, 'gift', $4) RETURNING *`,
        [conversationId, me, body, send.id]
      );
      const message = messageResult.rows[0];
      await c.query('UPDATE gift_sends SET message_id = $2 WHERE id = $1', [send.id, message.id]);
      await c.query('UPDATE conversations SET last_message_at = now() WHERE id = $1', [
        conversationId,
      ]);

      return { send, gift, message, duplicate: false };
    });

    if (!outcome.duplicate) {
      const xpSettings = await getXpSettings();
      await awardXpSafe({
        userId: me,
        kind: 'gift',
        refId: outcome.send.id,
        xp: xpForCoins('gift', Number(outcome.send.coins), xpSettings),
      });
      // ROYAL LOVE — a gift inside the chat counts once per gift send.
      try {
        await onChatGift({ conversationId, senderId: me, giftSendId: outcome.send.id });
      } catch (error) {
        console.error('[love] gift hearts failed', (error as Error).message);
      }
    }

    // أرباح الإناث: a paid diamond gift pays the verified recipient's earnings
    // wallet (every 1,000 gift diamonds = 50), decided by the server.
    if (!outcome.duplicate && String(outcome.send.currency) === 'diamond') {
      await creditGiftRewardSafe({
        recipientId: String(outcome.send.recipient_id),
        giftSendId: outcome.send.id,
        diamonds: Number(outcome.send.coins) || 0,
      });
    }

    const giftInfo: GiftMessageInfo = {
      id: outcome.send.id,
      name: outcome.gift.name,
      nameEn: outcome.gift.name_en || outcome.gift.name,
      slug: outcome.gift.slug,
      design: outcome.gift.design,
      videoUrl: outcome.gift.video_url,
      coverUrl: outcome.gift.cover_url,
      rarity: outcome.gift.rarity,
      price: Number(outcome.send.coins),
      recipientCoins: Number(outcome.send.recipient_coins),
      currency: String(outcome.send.currency || 'diamond'),
    };

    if (outcome.duplicate && outcome.message) {
      res.json({
        duplicate: true,
        message: {
          id: outcome.message.id,
          conversationId: outcome.message.conversation_id,
          senderId: outcome.message.sender_id,
          body: outcome.message.body,
          type: 'gift',
          attachmentUrl: null,
          attachmentName: null,
          createdAt: outcome.message.created_at,
          readAt: outcome.message.read_at,
          mine: true,
          gift: giftInfo,
        },
        balance: null,
        fromBag,
        bagLeft: fromBag ? await bagQuantity(me, outcome.gift.id) : null,
      });
      return;
    }

    const message = outcome.message;
    const payload = {
      id: message.id,
      conversationId,
      senderId: me,
      body: message.body,
      type: 'gift',
      attachmentUrl: null,
      attachmentName: null,
      createdAt: message.created_at,
      readAt: null,
      mine: false,
      gift: giftInfo,
    };

    const senderRow = await one<{ display_name: string; username: string }>(
      'SELECT display_name, username FROM users WHERE id = $1',
      [me]
    );
    const senderName = senderRow?.display_name || senderRow?.username || 'مستخدم';

    emitToUser(me, 'message:new', { ...payload, mine: true });
    emitToUser(outcome.send.recipient_id, 'message:new', payload);
    emitToUser(me, 'wallet:update', {});
    const goldGift = outcome.send.currency === 'gold';
    emitToUser(outcome.send.recipient_id, 'wallet:update', {});
    await notify(
      outcome.send.recipient_id,
      'gift_received',
      `🎁 استلمت ${outcome.gift.name}`,
      `${senderName} أرسل لك ${outcome.gift.name} — أضيف ${outcome.send.recipient_coins} ${
        goldGift ? 'ذهب' : 'ماس'
      } إلى رصيدك`,
      {
        giftSendId: outcome.send.id,
        giftName: outcome.gift.name,
        giftDesign: outcome.gift.design,
        giftVideoUrl: outcome.gift.video_url,
        senderId: me,
        senderName,
        coins: Number(outcome.send.coins),
        recipientCoins: Number(outcome.send.recipient_coins),
        conversationId,
      }
    );

    const senderWallet = await one<{ balance: number; gold: number }>(
      'SELECT balance, gold FROM wallets WHERE user_id = $1',
      [me]
    );
    res.status(201).json({
      duplicate: false,
      message: { ...payload, mine: true },
      currency: String(outcome.send.currency || 'diamond'),
      balance:
        outcome.send.currency === 'gold'
          ? Number(senderWallet?.gold || 0)
          : Number(senderWallet?.balance || 0),
      recipientCoins: Number(outcome.send.recipient_coins),
      adminCoins: Number(outcome.send.admin_coins),
      fromBag,
      bagLeft: fromBag ? await bagQuantity(me, outcome.gift.id) : null,
    });
  })
);

/** Earnings wallet: totals, received gifts, ledger and withdrawal requests. */
router.get(
  '/earnings',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const settings = await getSettings();
    const wallet = await getProfitWallet(me);

    const received = await q(
      `SELECT gs.id, gs.coins, gs.recipient_coins, gs.recipient_percent, gs.gift_name,
              gs.currency, gs.created_at, u.display_name AS sender_name, u.username AS sender_username,
              u.avatar_url AS sender_avatar, g.design, g.video_url, g.cover_url, g.rarity
       FROM gift_sends gs
       JOIN users u ON u.id = gs.sender_id
       JOIN gifts g ON g.id = gs.gift_id
       WHERE gs.recipient_id = $1
       ORDER BY gs.created_at DESC LIMIT 50`,
      [me]
    );

    const transactions = await q(
      `SELECT id, type, amount, balance_before, balance_after, ref_type, ref_id, meta, created_at
       FROM profit_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [me]
    );

    const withdrawals = await q(
      `SELECT * FROM withdrawal_requests
       WHERE user_id = $1 AND source = 'profit'
       ORDER BY created_at DESC LIMIT 30`,
      [me]
    );

    res.json({
      wallet: {
        totalEarned: wallet.total_earned,
        available: wallet.available,
        pending: wallet.pending,
        withdrawn: wallet.withdrawn,
      },
      received: received.map((row) => ({
        id: row.id,
        giftName: row.gift_name,
        price: Number(row.coins),
        coins: Number(row.recipient_coins),
        percent: Number(row.recipient_percent),
        currency: String(row.currency || 'diamond'),
        design: row.design,
        videoUrl: row.video_url,
        coverUrl: row.cover_url,
        rarity: row.rarity,
        sender: {
          name: row.sender_name,
          username: row.sender_username,
          avatarUrl: row.sender_avatar,
        },
        createdAt: row.created_at,
      })),
      transactions: transactions.map((row) => ({
        id: row.id,
        type: row.type,
        amount: row.amount,
        balanceBefore: Number(row.balance_before || 0),
        balanceAfter: row.balance_after,
        refType: row.ref_type,
        refId: row.ref_id,
        meta: row.meta,
        createdAt: row.created_at,
      })),
      withdrawals: withdrawals.map((row) => ({
        ...serializeWithdrawal(row),
        methodLabel: methodLabel(String(row.payment_method)),
      })),
      minWithdrawalBeans: settings.min_withdrawal_beans,
      maxWithdrawalBeans: settings.max_withdrawal_beans,
      beansPerUsd: settings.beans_per_usd,
      beanToIqdRate: settings.bean_to_iqd_rate,
      withdrawalFeePercent: settings.withdrawal_fee_percent,
      minWithdrawalCoins: settings.min_withdrawal_beans,
      coinToIqdRate: settings.bean_to_iqd_rate,
      coinToUsdRate: settings.beans_per_usd > 0 ? 1 / settings.beans_per_usd : 0,
      methods: enabledMethods(settings).map((method) => ({
        id: method.id,
        label: method.label,
        labelEn: method.labelEn,
        note: method.note,
      })),
      currencies: CURRENCIES,
    });
  })
);

/** Requests a payout from the earnings (BEANS) wallet. Beans move available → pending. */
router.post(
  '/withdrawals',
  requireAuth(),
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const result = await tx((c) =>
      createWithdrawal(c, {
        userId: me,
        beans: Number(req.body?.beans ?? req.body?.coins ?? 0),
        currency: String(req.body?.currency || 'IQD'),
        method: String(req.body?.method || 'manual'),
        details: String(req.body?.details || ''),
      })
    );

    emitToUser(me, 'profit:update', {});
    await notify(
      me,
      'withdrawal_requested',
      'طلب سحب الأرباح',
      `طلبك بمبلغ ${result.withdrawal.coins} فاصوليا (${result.quote.net} ${result.quote.currency}) قيد المراجعة`,
      {
        beans: Number(result.withdrawal.coins),
        currency: result.quote.currency,
        net: result.quote.net,
        withdrawalId: result.withdrawal.id,
      }
    );
    res.status(201).json({
      withdrawal: serializeWithdrawal(result.withdrawal),
      quote: result.quote,
    });
  })
);

export default router;
