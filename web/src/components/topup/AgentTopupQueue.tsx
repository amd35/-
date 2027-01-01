import { useCallback, useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { visibleInterval } from '../../lib/timers';
import { Avatar, EmptyState, Icon, Spinner, formatCoinsCompact, useToast } from '../../lib/ui';
import '../../topup.css';

/**
 * «طلبات المستخدمين» في لوحة الوكيل — the ICE TOPUP queue.
 *
 * Two real steps, both server-side:
 *  - «تأكيد استلام المبلغ» → `POST /topup/agent/requests/:id/confirm` (no money moves),
 *  - «تنفيذ الشحن» → `POST /topup/agent/requests/:id/ship`, which takes the diamonds out
 *    of the agency's own stock and credits the member's wallet in one transaction.
 * The stock balance is shown here so an agency never starts a shipment it cannot cover;
 * the server refuses with `402 insufficient_stock` anyway.
 */
interface TopupRow {
  id: string;
  diamonds: number;
  amountIqd: number;
  status: 'pending' | 'reviewing' | 'confirmed' | 'approved' | 'rejected' | 'cancelled' | 'suspended';
  createdAt: string;
  agentNote: string | null;
  userNote: string | null;
  contact: string | null;
  proofUrl: string | null;
  invoiceNo: string | null;
  user: { id: string; username: string | null; displayName: string | null; avatarUrl: string | null };
}

interface Panel {
  status: string;
  commissionPercent: number;
  stock: { diamonds: number; purchased: number; shipped: number };
  queue: TopupRow[];
  recent: TopupRow[];
  profile: { verified: boolean; available: boolean };
  stats: {
    total: number;
    approved: number;
    pending: number;
    reviewing: number;
    confirmed: number;
    rejected: number;
    diamonds: number;
    iqd: number;
  };
}

interface LookupUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  banned: boolean;
  balance: number;
}

const STATUS_LABEL: Record<TopupRow['status'], string> = {
  pending: 'بانتظار الإثبات',
  reviewing: 'بانتظار المراجعة',
  confirmed: 'تم تأكيد الدفع',
  approved: 'تم الشحن',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
  suspended: 'موقوف',
};

export function AgentTopupQueue() {
  const toast = useToast();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<LookupUser | null>(null);
  const [searching, setSearching] = useState(false);

  const load = useCallback(async () => {
    try {
      setPanel(await api<Panel>('/topup/agent', { fresh: true }));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    return visibleInterval(() => void load(), 12000);
  }, [load]);

  const act = async (row: TopupRow, action: 'confirm' | 'ship' | 'reject') => {
    if (busy) return;
    setBusy(row.id);
    try {
      const result = await api<{ balanceAfter?: number; stockAfter?: number }>(
        `/topup/agent/requests/${row.id}/${action}`,
        { method: 'POST', body: { agentNote: (notes[row.id] || '').trim() || undefined } }
      );
      toast.push(
        action === 'ship'
          ? `تم شحن ${row.diamonds.toLocaleString('en-US')} جوهرة — مخزونك ${formatCoinsCompact(
              result.stockAfter ?? 0
            )}`
          : action === 'confirm'
            ? 'تم تأكيد استلام المبلغ — نفّذ الشحن الآن'
            : 'تم رفض الطلب',
        action === 'reject' ? 'info' : 'success'
      );
      setNotes((current) => ({ ...current, [row.id]: '' }));
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const search = async () => {
    if (!query.trim() || searching) return;
    setSearching(true);
    try {
      const result = await api<{ user: LookupUser }>(
        `/topup/agent/lookup?q=${encodeURIComponent(query.trim())}`,
        { fresh: true }
      );
      setFound(result.user);
    } catch (error) {
      setFound(null);
      toast.push((error as Error).message, 'error');
    } finally {
      setSearching(false);
    }
  };

  if (loading || !panel) return <Spinner label="جارٍ تحميل طلبات ICE TOPUP…" />;

  return (
    <div className="stack">
      <div className="tp-admin-grid">
        <div className="tp-admin-stat">
          <b>{formatCoinsCompact(panel.stock.diamonds)}</b>
          <span>رصيد المخزون</span>
        </div>
        <div className="tp-admin-stat">
          <b>{panel.stats.pending + panel.stats.reviewing}</b>
          <span>طلبات جديدة</span>
        </div>
        <div className="tp-admin-stat">
          <b>{panel.stats.confirmed}</b>
          <span>بانتظار التنفيذ</span>
        </div>
        <div className="tp-admin-stat">
          <b>{panel.stats.approved}</b>
          <span>عمليات منفّذة</span>
        </div>
        <div className="tp-admin-stat">
          <b>{formatCoinsCompact(panel.stats.diamonds)}</b>
          <span>جواهر مشحونة</span>
        </div>
        <div className="tp-admin-stat">
          <b>{panel.stats.iqd.toLocaleString('en-US')}</b>
          <span>د.ع محصّلة</span>
        </div>
      </div>

      <section className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>البحث عن عضو بالـ ID</h3>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input
            className="input grow"
            placeholder="رقم حساب العضو"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            inputMode="numeric"
          />
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void search()} disabled={searching}>
            <Icon name="search" size={14} /> بحث
          </button>
        </div>
        {found ? (
          <div className="tp-row" style={{ marginTop: 10 }}>
            <Avatar user={{ displayName: found.displayName, avatarUrl: found.avatarUrl }} size={38} />
            <span className="tp-row-body">
              <b>{found.displayName}</b>
              <span>
                ID {found.username} · رصيده {formatCoinsCompact(found.balance)} جوهرة
                {found.banned ? ' · محظور' : ''}
              </span>
            </span>
          </div>
        ) : null}
      </section>

      <section className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>طلبات المستخدمين ({panel.queue.length})</h3>
        {panel.queue.length === 0 ? (
          <EmptyState icon="sparkle" title="لا طلبات جديدة" hint="كل طلبات الشحن مُنجزة." />
        ) : (
          <div className="tp-queue">
            {panel.queue.map((row) => {
              const short = panel.stock.diamonds < row.diamonds;
              return (
                <article key={row.id} className="tp-qcard">
                  <header className="tp-qhead">
                    <Avatar user={{ displayName: row.user.displayName, avatarUrl: row.user.avatarUrl }} size={38} />
                    <span className="tp-qhead-body">
                      <b>{row.user.displayName || 'عضو'}</b>
                      <span>
                        ID {row.user.username} · {new Date(row.createdAt).toLocaleString('ar-IQ')}
                      </span>
                    </span>
                    <span className={`tp-pill ${row.status}`}>{STATUS_LABEL[row.status]}</span>
                  </header>

                  <div className="tp-qgrid">
                    <div>
                      <b>{row.diamonds.toLocaleString('en-US')}</b>
                      <span>جوهرة</span>
                    </div>
                    <div>
                      <b>{row.amountIqd.toLocaleString('en-US')}</b>
                      <span>د.ع</span>
                    </div>
                    <div>
                      <b>{row.proofUrl ? 'موجود' : 'ناقص'}</b>
                      <span>إثبات الدفع</span>
                    </div>
                  </div>

                  {row.userNote ? (
                    <p className="tiny muted" style={{ margin: '0 0 8px' }}>
                      ملاحظة العضو: {row.userNote}
                    </p>
                  ) : null}
                  {row.contact ? (
                    <p className="tiny muted" style={{ margin: '0 0 8px' }}>
                      تواصل: {row.contact}
                    </p>
                  ) : null}

                  {row.proofUrl ? (
                    <a href={assetUrl(row.proofUrl)} target="_blank" rel="noreferrer">
                      <img className="tp-proof-shot" src={assetUrl(row.proofUrl)} alt="إثبات الدفع" loading="lazy" />
                    </a>
                  ) : null}

                  {short && row.status === 'confirmed' ? (
                    <p className="tiny" style={{ color: 'var(--red)', margin: '0 0 8px' }}>
                      مخزونك لا يكفي ({formatCoinsCompact(panel.stock.diamonds)}) — اشترِ رصيداً من الإدارة.
                    </p>
                  ) : null}

                  <input
                    className="input"
                    placeholder="ملاحظة على الطلب (تظهر للعضو)"
                    value={notes[row.id] ?? ''}
                    maxLength={300}
                    onChange={(event) =>
                      setNotes((current) => ({ ...current, [row.id]: event.target.value }))
                    }
                    style={{ marginBottom: 8 }}
                  />
                  <div className="tp-actions">
                    {row.status === 'confirmed' ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void act(row, 'ship')}
                        disabled={busy === row.id}
                      >
                        <Icon name="sparkle" size={15} /> تنفيذ الشحن
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void act(row, 'confirm')}
                        disabled={busy === row.id}
                      >
                        <Icon name="check" size={15} /> تأكيد استلام المبلغ
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void act(row, 'reject')}
                      disabled={busy === row.id}
                    >
                      <Icon name="x" size={15} /> رفض
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>سجل الشحنات</h3>
        {panel.recent.length === 0 ? (
          <EmptyState icon="clock" title="لا سجل بعد" hint="ستظهر هنا كل عملية شحن تُنفّذها." />
        ) : (
          <div className="tp-history">
            {panel.recent.map((row) => (
              <div key={row.id} className="tp-row">
                <span className="tp-row-icon">
                  <Icon name="sparkle" size={16} />
                </span>
                <span className="tp-row-body">
                  <b>{row.diamonds.toLocaleString('en-US')} 💎</b>
                  <span>
                    {row.user.displayName || 'عضو'} · ID {row.user.username} ·{' '}
                    {new Date(row.createdAt).toLocaleDateString('ar-IQ')}
                    {row.invoiceNo ? ` · ${row.invoiceNo}` : ''}
                  </span>
                </span>
                <span className={`tp-pill ${row.status}`}>{STATUS_LABEL[row.status]}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
