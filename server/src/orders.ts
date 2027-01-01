import { tx } from './db';
import { awardXpSafe, getXpSettings, xpForCoins } from './progression';
import { grantInviteRechargeBonus } from './rewardCenter';
import { syncRoyalPoints } from './royalPoints';
import { HttpError } from './utils';
import { moveCoins } from './wallet';

export interface PaymentOrderRow {
  id: string;
  user_id: string;
  package_id: string | null;
  coins: number;
  amount: number;
  currency: string;
  provider: string;
  status: string;
  provider_ref: string | null;
  note: string | null;
  created_at: string;
  paid_at: string | null;
}

/**
 * The only place coins are ever granted for a payment. Runs in one transaction and is
 * idempotent: a repeated webhook or a double admin click can never credit twice.
 */
export async function confirmOrder(
  orderId: string,
  providerRef: string | null,
  source: string
): Promise<{ order: PaymentOrderRow; credited: boolean; balanceAfter: number | null }> {
  const result = await tx(async (c) => {
    const { rows } = await c.query<PaymentOrderRow>(
      'SELECT * FROM payment_orders WHERE id = $1 FOR UPDATE',
      [orderId]
    );
    const order = rows[0];
    if (!order) throw new HttpError(404, 'Order not found', 'order_not_found');
    if (order.status === 'paid') {
      return { order, credited: false, balanceAfter: null };
    }
    if (order.status !== 'pending') {
      throw new HttpError(409, 'This order can no longer be confirmed', 'order_not_pending');
    }

    const updated = await c.query<PaymentOrderRow>(
      `UPDATE payment_orders
       SET status = 'paid', paid_at = now(),
           provider_ref = COALESCE($2, provider_ref),
           note = COALESCE(note, $3)
       WHERE id = $1 RETURNING *`,
      [orderId, providerRef, source]
    );
    const moved = await moveCoins(c, {
      userId: order.user_id,
      amount: order.coins,
      type: 'recharge',
      refType: 'payment_order',
      refId: order.id,
      meta: { provider: order.provider, amount: order.amount, currency: order.currency, source },
    });
    return { order: updated.rows[0], credited: moved.applied, balanceAfter: moved.balanceAfter };
  });

  // XP is awarded after the coins are committed, in its own transaction: inside
  // the same one it would lock the user row after the wallet and risk a deadlock.
  if (result.credited) {
    const xpSettings = await getXpSettings();
    await awardXpSafe({
      userId: result.order.user_id,
      kind: 'recharge',
      refId: result.order.id,
      xp: xpForCoins('recharge', Number(result.order.coins), xpSettings),
    });
  }
  // «دعوة الأصدقاء»: the inviter earns the extra reward once, on the friend's first
  // confirmed recharge. It runs after the credit is committed and never blocks it.
  if (result.credited) {
    await grantInviteRechargeBonus(result.order.user_id, Number(result.order.coins)).catch(() => {});
  }
  // «نقاط الرويال»: the paid recharge is what opens a ROYAL tier — the sync pays
  // the crossed tier once and announces «مبروك رويال n» right away.
  if (result.credited) {
    await syncRoyalPoints(result.order.user_id).catch(() => undefined);
  }
  return result;
}
