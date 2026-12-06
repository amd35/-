import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { MiniHeart } from '../components/love/LoveHeart';
import { LoveFrameAvatar } from '../components/love/RoyalLoveFrame';
import { RoyalLoveCard } from '../components/profile/RoyalLoveCard';
import type { LoveInboxPayload } from '../lib/love';

/** «❤️ قسم العلاقات» — proposals, the active relationship, history and frames. */
export default function Love() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { onCoalesced } = useRealtime();
  const [data, setData] = useState<LoveInboxPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<LoveInboxPayload>('/love'));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => onCoalesced('love:update', () => void load(), 900), [onCoalesced, load]);

  const act = async (run: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      await run();
      await load();
      toast.push(message, 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="ارتباطي الملكي ❤️" subtitle="الحب المزدوج والارتباط الملكي" active="chats">
      {loading && !data ? (
        <Spinner label="جاري التحميل" />
      ) : !data ? (
        <div className="tiny muted">تعذّر تحميل قسم الارتباط.</div>
      ) : (
        <div className="stack">
          <div className="rl-admin-grid">
            <div className="rl-admin-stat">
              <b>{formatCoins(data.stats.active)}</b>
              <span>ارتباط نشط</span>
            </div>
            <div className="rl-admin-stat">
              <b>{formatCoins(data.stats.total)}</b>
              <span>إجمالي الارتباطات</span>
            </div>
            <div className="rl-admin-stat">
              <b>{formatCoins(data.incoming.length)}</b>
              <span>طلبات واردة</span>
            </div>
          </div>

          {data.current ? (
            <RoyalLoveCard
              love={{ ...data.current, isMine: true, memories: [] }}
              me={me?.user ?? null}
              onEnded={() => void load()}
            />
          ) : (
            <section className="card stack">
              <div className="row-title">
                <MiniHeart size={20} /> لا يوجد ارتباط نشط
              </div>
              <div className="tiny muted">
                افتح محادثة مع من تحب، اجمعوا 100 قلب في «الحب المزدوج»، ثم أرسل طلب الارتباط الملكي.
              </div>
            </section>
          )}

          <section className="card stack">
            <div className="rl-section-title">
              <span>طلبات الارتباط الواردة</span>
              <span className="rl-tag muted">{data.incoming.length}</span>
            </div>
            {data.incoming.length === 0 ? (
              <div className="tiny muted">لا توجد طلبات واردة حالياً.</div>
            ) : (
              data.incoming.map((request) => (
                <div key={request.id} className="rl-row">
                  <Avatar
                    user={{
                      displayName: request.user?.displayName,
                      avatarUrl: request.user?.avatarUrl,
                    }}
                    size={42}
                  />
                  <div className="grow">
                    <b className="tiny">{request.user?.displayName ?? 'عضو'}</b>
                    <div className="tiny muted">
                      طلب ارتباط بقيمة {formatCoins(request.price)} ماسة محجوزة
                    </div>
                  </div>
                  <div className="stack" style={{ gap: 4 }}>
                    <button
                      className="btn btn-primary btn-xs"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => api(`/love/requests/${request.id}/accept`, { method: 'POST' }),
                          'تم الارتباط الملكي ❤️'
                        )
                      }
                    >
                      موافقة
                    </button>
                    <button
                      className="btn btn-ghost btn-xs"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => api(`/love/requests/${request.id}/reject`, { method: 'POST' }),
                          'تم رفض الطلب'
                        )
                      }
                    >
                      رفض
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="card stack">
            <div className="rl-section-title">
              <span>طلباتي المرسلة</span>
            </div>
            {data.outgoing.length === 0 ? (
              <div className="tiny muted">لم ترسل أي طلب ارتباط.</div>
            ) : (
              data.outgoing.map((request) => (
                <div key={request.id} className="rl-row">
                  <Avatar
                    user={{
                      displayName: request.user?.displayName,
                      avatarUrl: request.user?.avatarUrl,
                    }}
                    size={42}
                  />
                  <div className="grow">
                    <b className="tiny">{request.user?.displayName ?? 'عضو'}</b>
                    <div className="tiny muted">
                      {request.status === 'pending' ? 'بانتظار الموافقة' : 'مقبول'} ·{' '}
                      {formatCoins(request.price)} ماسة
                    </div>
                  </div>
                  {request.status === 'pending' ? (
                    <button
                      className="btn btn-ghost btn-xs"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => api(`/love/requests/${request.id}/cancel`, { method: 'POST' }),
                          'تم إلغاء الطلب وإعادة المبلغ'
                        )
                      }
                    >
                      إلغاء
                    </button>
                  ) : (
                    <span className="rl-tag">مرتبط</span>
                  )}
                </div>
              ))
            )}
          </section>

          {data.frames.length ? (
            <section className="card stack">
              <div className="rl-section-title">
                <span>إطارات الارتباط الملكية</span>
              </div>
              <div className="rl-frame-grid">
                {data.frames.map((frame) => {
                  const active = data.current?.frame?.id === frame.id;
                  return (
                    <button
                      key={frame.id}
                      className={`rl-frame-tile ${active ? 'on' : ''}`}
                      disabled={busy || active}
                      onClick={() =>
                        void act(
                          () => api(`/love/frames/${frame.id}/equip`, { method: 'POST' }),
                          'تم تفعيل الإطار للطرفين'
                        )
                      }
                    >
                      {frame.kind === 'image' && frame.imageUrl ? (
                        <img src={frame.imageUrl} alt="" loading="lazy" decoding="async" />
                      ) : frame.kind === 'video' && frame.videoUrl ? (
                        <video src={frame.videoUrl} muted loop autoPlay playsInline />
                      ) : (
                        <div className="rl-preview">
                          <MiniHeart size={22} />
                        </div>
                      )}
                      {frame.name}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="card stack">
            <div className="rl-section-title">
              <span>سجل الارتباطات السابقة</span>
            </div>
            {data.history.length === 0 ? (
              <div className="tiny muted">لا يوجد سجل سابق.</div>
            ) : (
              data.history.map((row) => (
                <div key={row.id} className="rl-row">
                  <LoveFrameAvatar user={row.partner} size={38} />
                  <div className="grow">
                    <b className="tiny">{row.partner.displayName}</b>
                    <div className="tiny muted">
                      {new Date(row.startedAt).toLocaleDateString('ar-IQ')}
                      {row.endedAt
                        ? ` — ${new Date(row.endedAt).toLocaleDateString('ar-IQ')}`
                        : ''}
                    </div>
                    {row.reason ? <div className="tiny muted">{row.reason}</div> : null}
                  </div>
                  <span className="rl-tag muted">{row.hearts} ❤️</span>
                </div>
              ))
            )}
          </section>

          <button className="btn btn-outline btn-block" onClick={() => navigate('/chats')}>
            <Icon name="chat" size={15} /> العودة إلى المحادثات لجمع القلوب
          </button>
        </div>
      )}
    </AppShell>
  );
}
