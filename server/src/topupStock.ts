import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notify, notifyWith } from './notify';
import { HttpError } from './utils';
import { requireAgent } from './agents';

/**
 * مخزون الوكيل — the diamonds an agency actually owns.
 *
 * The agency buys from the administration (`ice_stock_purchases`): it asks for any
 * amount, uploads the payment proof, and **nothing reaches its stock until the
 * administration approves that purchase**. Shipping a member's top-up then moves
 * diamonds out of this stock into the member's wallet, in one transaction, and both
 * sides write an append-only ledger row with the balance before and after.
 *
 * There are no commissions or profit shares anywhere in this file: the agency buys
 * at the admin's price and sells at the admin's price.
 */

export type PurchaseStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface StockRow {
  agent_id: string;
  diamonds: number | string;
  total_purchased: number | string;
  total_shipped: number | string;
  updated_at: string;
}

export function invoiceNo(prefix: string, id: string): string {
  return `${prefix}-${id.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
}

export async function stockOf(
  agentId: string
): Promise<{ diamonds: number; purchased: number; shipped: number }> {
  const row = await one<StockRow>('SELECT * FROM ice_stock WHERE agent_id = $1', [agentId]);
  return {
    diamonds: Number(row?.diamonds ?? 0),
    purchased: Number(row?.total_purchased ?? 0),
    shipped: Number(row?.total_shipped ?? 0),
  };
}

async function lockStock(c: PoolClient, agentId: string): Promise<number> {
  await c.query('INSERT INTO ice_stock (agent_id) VALUES ($1) ON CONFLICT (agent_id) DO NOTHING', [
    agentId,
  ]);
  const { rows } = await c.query<{ diamonds: string | number }>(
    'SELECT diamonds FROM ice_stock WHERE agent_id = $1 FOR UPDATE',
    [agentId]
  );
  return Number(rows[0]?.diamonds ?? 0);
}

async function writeLedger(
  c: PoolClient,
  params: {
    agentId: string;
    kind: string;
    diamonds: number;
    before: number;
    after: number;
    refType?: string | null;
    refId?: string | null;
    note?: string | null;
  }
): Promise<boolean> {
  const result = await c.query(
    `INSERT INTO ice_stock_ledger
       (agent_id, kind, diamonds, balance_before, balance_after, ref_type, ref_id, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (agent_id, kind, ref_id) DO NOTHING`,
    [
      params.agentId,
      params.kind,
      params.diamonds,
      params.before,
      params.after,
      params.refType ?? null,
      params.refId ?? null,
      params.note ?? null,
    ]
  );
  return Boolean(result.rowCount);
}

/**
 * Takes diamonds out of the agency stock for one member top-up. Runs inside the
 * caller's transaction; a second attempt with the same request id writes no ledger
 * row and is refused, so a retry can never ship twice.
 */
export async function deductStockForTopup(
  c: PoolClient,
  params: { agentId: string; requestId: string; diamonds: number }
): Promise<{ before: number; after: number }> {
  const before = await lockStock(c, params.agentId);
  if (before < params.diamonds) {
    throw new HttpError(402, 'رصيد مخزونك غير كافٍ لهذا الشحن', 'insufficient_stock', {
      stock: before,
      required: params.diamonds,
    });
  }
  const after = before - params.diamonds;
  const written = await writeLedger(c, {
    agentId: params.agentId,
    kind: 'ship',
    diamonds: -params.diamonds,
    before,
    after,
    refType: 'topup_request',
    refId: params.requestId,
    note: 'شحن طلب عضو',
  });
  if (!written) throw new HttpError(409, 'تم شحن هذا الطلب مسبقاً', 'already_shipped');
  await c.query(
    `UPDATE ice_stock
        SET diamonds = $2, total_shipped = total_shipped + $3, updated_at = now()
      WHERE agent_id = $1`,
    [params.agentId, after, params.diamonds]
  );
  return { before, after };
}

/* --------------------------------------------------------------- purchases --- */

interface PurchaseRow {
  id: string;
  agent_id: string;
  diamonds: number | string;
  amount_iqd: number | string;
  price_per_1000_iqd: number | string;
  status: PurchaseStatus;
  method: string | null;
  proof_url: string | null;
  agent_note: string | null;
  admin_note: string | null;
  invoice_no: string | null;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  agent_username?: string;
  agent_name?: string;
  agent_avatar?: string | null;
}

const PURCHASE_SELECT = `
  SELECT p.*, u.username AS agent_username, u.display_name AS agent_name, u.avatar_url AS agent_avatar
    FROM ice_stock_purchases p JOIN users u ON u.id = p.agent_id`;

export function serializePurchase(row: PurchaseRow) {
  return {
    id: row.id,
    diamonds: Number(row.diamonds),
    amountIqd: Number(row.amount_iqd),
    pricePer1000Iqd: Number(row.price_per_1000_iqd),
    status: row.status,
    method: row.method,
    proofUrl: row.proof_url,
    agentNote: row.agent_note,
    adminNote: row.admin_note,
    invoiceNo: row.invoice_no,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    agent: {
      id: row.agent_id,
      username: row.agent_username ?? null,
      displayName: row.agent_name ?? null,
      avatarUrl: row.agent_avatar ?? null,
    },
  };
}

export async function createPurchase(params: {
  agentId: string;
  diamonds: number;
  amountIqd: number;
  pricePer1000Iqd: number;
  method?: string | null;
  proofUrl?: string | null;
  note?: string | null;
}) {
  await requireAgent(params.agentId);
  return tx(async (c) => {
    const open = await c.query(
      `SELECT id FROM ice_stock_purchases WHERE agent_id = $1 AND status = 'pending' LIMIT 1`,
      [params.agentId]
    );
    if (open.rowCount) {
      throw new HttpError(409, 'عندك طلب شراء قيد المراجعة', 'purchase_pending', {
        purchaseId: open.rows[0].id,
      });
    }
    const { rows } = await c.query<{ id: string; created_at: string }>(
      `INSERT INTO ice_stock_purchases
         (agent_id, diamonds, amount_iqd, price_per_1000_iqd, method, proof_url, agent_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
      [
        params.agentId,
        params.diamonds,
        params.amountIqd,
        params.pricePer1000Iqd,
        params.method ?? null,
        params.proofUrl ?? null,
        params.note ?? null,
      ]
    );
    await notifyWith(
      c,
      params.agentId,
      'stock_purchase',
      'أُرسل طلب شراء جواهر',
      `طلب شراء ${params.diamonds.toLocaleString('en-US')} جوهرة — ${params.amountIqd.toLocaleString(
        'en-US'
      )} د.ع بانتظار موافقة الإدارة.`,
      { purchaseId: rows[0].id }
    );
    return { id: rows[0].id, createdAt: rows[0].created_at, status: 'pending' as PurchaseStatus };
  });
}

export async function attachPurchaseProof(params: {
  agentId: string;
  purchaseId: string;
  url: string;
}) {
  const updated = await one<{ id: string }>(
    `UPDATE ice_stock_purchases SET proof_url = $3
      WHERE id = $1 AND agent_id = $2 AND status = 'pending'
      RETURNING id`,
    [params.purchaseId, params.agentId, params.url]
  );
  if (!updated) throw new HttpError(409, 'لا يمكن إرفاق إثبات لهذا الطلب', 'purchase_closed');
  return { ok: true };
}

export async function approvePurchase(params: {
  purchaseId: string;
  actor: string;
  note?: string | null;
}) {
  return tx(async (c) => {
    const { rows } = await c.query<PurchaseRow>(
      'SELECT * FROM ice_stock_purchases WHERE id = $1 FOR UPDATE',
      [params.purchaseId]
    );
    const purchase = rows[0];
    if (!purchase) throw new HttpError(404, 'طلب الشراء غير موجود', 'purchase_missing');
    if (purchase.status !== 'pending') {
      throw new HttpError(409, 'هذا الطلب مُعالج', 'purchase_handled');
    }
    const diamonds = Number(purchase.diamonds);
    const before = await lockStock(c, purchase.agent_id);
    const after = before + diamonds;
    const written = await writeLedger(c, {
      agentId: purchase.agent_id,
      kind: 'purchase',
      diamonds,
      before,
      after,
      refType: 'stock_purchase',
      refId: purchase.id,
      note: params.note ?? null,
    });
    if (!written) throw new HttpError(409, 'تمت إضافة هذا الشراء مسبقاً', 'purchase_applied');
    await c.query(
      `UPDATE ice_stock
          SET diamonds = $2, total_purchased = total_purchased + $3, updated_at = now()
        WHERE agent_id = $1`,
      [purchase.agent_id, after, diamonds]
    );
    const number = invoiceNo('ICE-BUY', purchase.id);
    await c.query(
      `UPDATE ice_stock_purchases
          SET status = 'approved', admin_note = $2, invoice_no = $3,
              resolved_at = now(), resolved_by = $4
        WHERE id = $1`,
      [purchase.id, params.note ?? null, number, params.actor]
    );
    await notifyWith(
      c,
      purchase.agent_id,
      'stock_approved',
      'تمت إضافة رصيد لمخزونك ❄️',
      `أُضيفت ${diamonds.toLocaleString('en-US')} جوهرة إلى مخزونك — رصيدك الآن ${after.toLocaleString(
        'en-US'
      )}.`,
      { purchaseId: purchase.id, diamonds, balanceAfter: after, invoiceNo: number }
    );
    return { status: 'approved' as PurchaseStatus, invoiceNo: number, balanceAfter: after };
  });
}

export async function rejectPurchase(params: {
  purchaseId: string;
  actor: string;
  note?: string | null;
}) {
  return tx(async (c) => {
    const { rows } = await c.query<PurchaseRow>(
      'SELECT * FROM ice_stock_purchases WHERE id = $1 FOR UPDATE',
      [params.purchaseId]
    );
    const purchase = rows[0];
    if (!purchase) throw new HttpError(404, 'طلب الشراء غير موجود', 'purchase_missing');
    if (purchase.status !== 'pending') {
      throw new HttpError(409, 'هذا الطلب مُعالج', 'purchase_handled');
    }
    await c.query(
      `UPDATE ice_stock_purchases
          SET status = 'rejected', admin_note = $2, resolved_at = now(), resolved_by = $3
        WHERE id = $1`,
      [purchase.id, params.note ?? null, params.actor]
    );
    await notifyWith(
      c,
      purchase.agent_id,
      'stock_rejected',
      'لم يُقبل طلب شراء الجواهر',
      params.note || 'راجع الإدارة أو أرسل طلباً جديداً بإثبات أوضح.',
      { purchaseId: purchase.id }
    );
    return { status: 'rejected' as PurchaseStatus };
  });
}

export async function agentStockPanel(agentId: string) {
  await requireAgent(agentId);
  const stock = await stockOf(agentId);
  const purchases = await q<PurchaseRow>(
    `${PURCHASE_SELECT} WHERE p.agent_id = $1 ORDER BY p.created_at DESC LIMIT 40`,
    [agentId]
  );
  const ledger = await q<{
    id: string;
    kind: string;
    diamonds: number | string;
    balance_before: number | string;
    balance_after: number | string;
    note: string | null;
    created_at: string;
  }>(
    `SELECT id, kind, diamonds, balance_before, balance_after, note, created_at
       FROM ice_stock_ledger WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 60`,
    [agentId]
  );
  return {
    stock,
    purchases: purchases.map(serializePurchase),
    ledger: ledger.map((row) => ({
      id: row.id,
      kind: row.kind,
      diamonds: Number(row.diamonds),
      before: Number(row.balance_before),
      after: Number(row.balance_after),
      note: row.note,
      createdAt: row.created_at,
    })),
  };
}

export async function allPurchases(limit = 80) {
  const rows = await q<PurchaseRow>(
    `${PURCHASE_SELECT} ORDER BY p.created_at DESC LIMIT $1`,
    [Math.min(300, Math.max(1, limit))]
  );
  return rows.map(serializePurchase);
}

export async function notifyLowStock(agentId: string, remaining: number): Promise<void> {
  if (remaining > 0) return;
  await notify(
    agentId,
    'stock_empty',
    'مخزونك انتهى',
    'نفدت جواهر مخزونك — اشترِ رصيداً من الإدارة لتتمكن من الشحن.',
    { remaining }
  );
}
