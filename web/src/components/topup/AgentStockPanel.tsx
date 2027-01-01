import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { EmptyState, Icon, Spinner, formatCoinsCompact, useToast } from '../../lib/ui';
import '../../topup.css';

/**
 * «شراء جواهر من الإدارة» — the agency buys its own stock.
 *
 * The agency types any amount inside the admin's limits, sees the price the
 * administration set, sends the purchase with its payment proof, and waits: **no
 * diamond reaches its stock until the administration approves that purchase**. The
 * invoices and the stock ledger (balance before / after every movement) are read from
 * the server, never computed here.
 */
interface Purchase {
  id: string;
  diamonds: number;
  amountIqd: number;
  pricePer1000Iqd: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  method: string | null;
  proofUrl: string | null;
  agentNote: string | null;
  adminNote: string | null;
  invoiceNo: string | null;
  createdAt: string;
}

interface StockPanel {
  stock: { diamonds: number; purchased: number; shipped: number };
  purchases: Purchase[];
  ledger: Array<{
    id: string;
    kind: string;
    diamonds: number;
    before: number;
    after: number;
    note: string | null;
    createdAt: string;
  }>;
  pricePer1000Iqd: number;
  minDiamonds: number;
  maxDiamonds: number;
}

const METHODS = ['زين كاش', 'آسيا حوالة', 'ماستر كارد', 'تحويل بنكي'];
const STATUS_LABEL: Record<Purchase['status'], string> = {
  pending: 'بانتظار موافقة الإدارة',
  approved: 'مقبول — أُضيف للمخزون',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
};

export function AgentStockPanel() {
  const toast = useToast();
  const [panel, setPanel] = useState<StockPanel | null>(null);
  const [loading, setLoading] = useState(true);
  const [diamonds, setDiamonds] = useState(10_000);
  const [method, setMethod] = useState(METHODS[0]);
  const [note, setNote] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPanel(await api<StockPanel>('/topup/agent/stock', { fresh: true }));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const price = useMemo(() => {
    if (!panel) return 0;
    return Math.max(1, Math.round((diamonds * panel.pricePer1000Iqd) / 1000));
  }, [diamonds, panel]);

  const pending = panel?.purchases.find((row) => row.status === 'pending') ?? null;

  const submit = async () => {
    if (!panel || busy) return;
    if (diamonds < panel.minDiamonds || diamonds > panel.maxDiamonds) {
      toast.push(`الكمية بين ${panel.minDiamonds} و${panel.maxDiamonds}`, 'error');
      return;
    }
    setBusy(true);
    try {
      const created = await api<{ purchase: { id: string } }>('/topup/agent/purchases', {
        method: 'POST',
        body: { diamonds, method, note: note.trim() || undefined },
      });
      if (proof) {
        const form = new FormData();
        form.append('file', proof);
        await api(`/topup/agent/purchases/${created.purchase.id}/proof`, { method: 'POST', form });
      }
      setProof(null);
      setNote('');
      toast.push('أُرسل طلب الشراء إلى الإدارة', 'success');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const sendProof = async (purchase: Purchase) => {
    if (!proof || busy) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', proof);
      await api(`/topup/agent/purchases/${purchase.id}/proof`, { method: 'POST', form });
      setProof(null);
      toast.push('وصل إثبات الدفع إلى الإدارة', 'success');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading || !panel) return <Spinner label="جارٍ تحميل المخزون…" />;

  return (
    <div className="stack">
      <div className="tp-stock-hero">
        <span className="tp-hero-mark">
          <Icon name="sparkle" size={20} />
        </span>
        <div>
          <b>{formatCoinsCompact(panel.stock.diamonds)} 💎</b>
          <span>رصيد مخزونك الحالي</span>
        </div>
        <div style={{ marginInlineStart: 'auto', textAlign: 'end' }}>
          <b style={{ fontSize: 14 }}>{formatCoinsCompact(panel.stock.purchased)}</b>
          <span>إجمالي المشترى</span>
          <br />
          <b style={{ fontSize: 14 }}>{formatCoinsCompact(panel.stock.shipped)}</b>
          <span>إجمالي المشحون</span>
        </div>
      </div>

      <section className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>شراء جواهر من الإدارة</h3>
        <p className="tiny muted" style={{ marginTop: 0 }}>
          السعر المحدد من الإدارة: {panel.pricePer1000Iqd.toLocaleString('en-US')} د.ع لكل 1000 جوهرة.
        </p>
        <div className="tp-amount">
          <button type="button" className="tp-step" onClick={() => setDiamonds(Math.max(panel.minDiamonds, diamonds - 1000))}>
            −
          </button>
          <label className="tp-amount-field">
            <input
              type="number"
              inputMode="numeric"
              value={diamonds}
              min={panel.minDiamonds}
              max={panel.maxDiamonds}
              onChange={(event) =>
                setDiamonds(
                  Math.min(panel.maxDiamonds, Math.max(panel.minDiamonds, Number(event.target.value) || 0))
                )
              }
            />
            <Icon name="sparkle" size={16} />
          </label>
          <button type="button" className="tp-step" onClick={() => setDiamonds(Math.min(panel.maxDiamonds, diamonds + 1000))}>
            +
          </button>
        </div>
        <div className="tp-price">
          <span>المبلغ الإجمالي</span>
          <b>{price.toLocaleString('en-US')} د.ع</b>
        </div>
        <div className="tp-dir-chips" style={{ marginTop: 10 }}>
          {METHODS.map((item) => (
            <button
              key={item}
              type="button"
              className={`tp-chip ${method === item ? 'on' : ''}`}
              onClick={() => setMethod(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <label className="tp-drop" style={{ marginTop: 10 }}>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => setProof(event.target.files?.[0] ?? null)}
          />
          <span className="tp-drop-preview" style={{ display: 'grid', placeItems: 'center' }}>
            <Icon name="image" size={20} />
          </span>
          <span className="tp-drop-body">
            <b>{proof ? proof.name.slice(0, 28) : 'إرفاق إثبات الدفع'}</b>
            <span>صورة الحوالة — تُراجعها الإدارة قبل إضافة الرصيد</span>
          </span>
        </label>
        <input
          className="input"
          placeholder="ملاحظة للإدارة — اختياري"
          value={note}
          maxLength={300}
          onChange={(event) => setNote(event.target.value)}
          style={{ marginTop: 10 }}
        />
        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: 10 }}
          onClick={() => void submit()}
          disabled={busy || Boolean(pending)}
        >
          <Icon name="send" size={15} /> {pending ? 'لديك طلب قيد المراجعة' : 'إرسال طلب الشراء'}
        </button>
      </section>

      {pending ? (
        <section className="card">
          <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>طلب الشراء الحالي</h3>
          <div className="tp-qgrid">
            <div>
              <b>{pending.diamonds.toLocaleString('en-US')}</b>
              <span>جوهرة</span>
            </div>
            <div>
              <b>{pending.amountIqd.toLocaleString('en-US')}</b>
              <span>د.ع</span>
            </div>
            <div>
              <b>{pending.proofUrl ? 'موجود' : 'ناقص'}</b>
              <span>الإثبات</span>
            </div>
          </div>
          {pending.proofUrl ? (
            <img className="tp-proof-shot" src={assetUrl(pending.proofUrl)} alt="إثبات الدفع" loading="lazy" />
          ) : (
            <>
              <label className="tp-drop">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => setProof(event.target.files?.[0] ?? null)}
                />
                <span className="tp-drop-preview" style={{ display: 'grid', placeItems: 'center' }}>
                  <Icon name="image" size={20} />
                </span>
                <span className="tp-drop-body">
                  <b>{proof ? 'جاهز للإرسال' : 'أرسل إثبات الدفع'}</b>
                  <span>بدون إثبات لا تُراجع الإدارة الطلب</span>
                </span>
              </label>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void sendProof(pending)}
                disabled={!proof || busy}
              >
                <Icon name="send" size={15} /> إرسال الإثبات
              </button>
            </>
          )}
        </section>
      ) : null}

      <section className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>فواتير المشتريات</h3>
        {panel.purchases.length === 0 ? (
          <EmptyState icon="card" title="لا مشتريات بعد" hint="أول طلب شراء سيظهر هنا مع فاتورته." />
        ) : (
          panel.purchases.map((row) => (
            <div key={row.id} className="tp-purchase">
              <span className="tp-row-icon">
                <Icon name="card" size={15} />
              </span>
              <span className="tp-purchase-body">
                <b>{row.diamonds.toLocaleString('en-US')} 💎</b>
                <span>
                  {row.amountIqd.toLocaleString('en-US')} د.ع ·{' '}
                  {row.invoiceNo ? row.invoiceNo : new Date(row.createdAt).toLocaleDateString('ar-IQ')}
                </span>
                {row.adminNote ? <span> · {row.adminNote}</span> : null}
              </span>
              <span className={`tp-pill ${row.status === 'approved' ? 'approved' : row.status === 'rejected' ? 'rejected' : 'pending'}`}>
                {STATUS_LABEL[row.status]}
              </span>
            </div>
          ))
        )}
      </section>

      <section className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>سجل المخزون</h3>
        {panel.ledger.length === 0 ? (
          <EmptyState icon="clock" title="لا حركة بعد" hint="كل شراء أو شحن يُسجّل هنا برصيد قبله وبعده." />
        ) : (
          panel.ledger.map((row) => (
            <div key={row.id} className="tp-ledger-row">
              <span>{row.kind === 'purchase' ? 'شراء من الإدارة' : row.kind === 'ship' ? 'شحن لعضو' : row.kind}</span>
              <b className={row.diamonds >= 0 ? 'plus' : 'minus'}>
                {row.diamonds >= 0 ? '+' : ''}
                {row.diamonds.toLocaleString('en-US')}
              </b>
              <span className="tiny muted">
                {row.before.toLocaleString('en-US')} → {row.after.toLocaleString('en-US')}
              </span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
