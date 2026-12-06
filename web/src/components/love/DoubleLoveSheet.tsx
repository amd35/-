import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useRealtime } from '../../lib/realtime';
import { formatCoins, Icon, Sheet, Spinner, useToast } from '../../lib/ui';
import { LOVE_STAGES, type LovePairPayload } from '../../lib/love';
import { LoveHeart, MiniHeart } from './LoveHeart';
import { LoveFrameAvatar } from './RoyalLoveFrame';
import { LoveCelebration } from './LoveCelebration';

export interface LovePeer {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

/**
 * «DOUBLE LOVE ❤️» — the couple's own screen inside a conversation. Everything it
 * shows comes from `/api/love/pair/:userId`; every action is a server call, and a
 * `love:update` socket event refreshes it for both partners at the same moment.
 */
export function DoubleLoveSheet({
  open,
  onClose,
  peer,
}: {
  open: boolean;
  onClose: () => void;
  peer: LovePeer | null;
}) {
  const { me } = useAuth();
  const { onCoalesced } = useRealtime();
  const toast = useToast();
  const [data, setData] = useState<LovePairPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showHow, setShowHow] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [answer, setAnswer] = useState('');
  const [celebrating, setCelebrating] = useState(false);
  const lastHearts = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!peer) return;
    try {
      const payload = await api<LovePairPayload>(`/love/pair/${peer.id}`);
      setData(payload);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  }, [peer?.id, toast]);

  useEffect(() => {
    if (!open || !peer) return;
    setLoading(true);
    void load().finally(() => setLoading(false));
    setAnswer('');
    setConfirming(false);
    setShowHow(false);
  }, [open, peer?.id, load]);

  // Both partners get the same update the moment the server moves the hearts.
  useEffect(() => {
    if (!open) return;
    return onCoalesced('love:update', () => void load(), 700);
  }, [open, onCoalesced, load]);

  useEffect(() => {
    if (!data) return;
    const previous = lastHearts.current;
    lastHearts.current = data.hearts;
    if (previous !== null && previous < 100 && data.hearts >= 100) setCelebrating(true);
  }, [data?.hearts]);

  const act = async (run: () => Promise<unknown>, message?: string) => {
    setBusy(true);
    try {
      await run();
      await load();
      if (message) toast.push(message, 'success');
      return true;
    } catch (error) {
      toast.push((error as Error).message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const propose = async () => {
    if (!peer) return;
    const done = await act(
      () => api('/love/requests', { method: 'POST', body: { userId: peer.id } }),
      'أُرسل طلب الارتباط، بانتظار موافقة الطرف الآخر'
    );
    if (done) setConfirming(false);
  };

  const hearts = data?.hearts ?? 0;
  const relationshipWithPeer =
    data && data.relationship && data.relationship.partner.id === peer?.id ? data.relationship : null;

  return (
    <>
      <Sheet open={open} onClose={onClose} title="DOUBLE LOVE ❤️">
        {loading && !data ? (
          <Spinner label="جاري تحميل الحب المزدوج" />
        ) : !data || !peer ? (
          <div className="tiny muted">تعذّر تحميل بيانات الحب المزدوج.</div>
        ) : (
          <div className="stack">
            <div className="rl-card">
              <div className="rl-pair">
                <LoveFrameAvatar user={me?.user ?? null} frame={relationshipWithPeer?.frame ?? null} size={44} />
                <MiniHeart size={30} />
                <LoveFrameAvatar user={peer} frame={relationshipWithPeer?.frame ?? null} size={44} />
              </div>
              <div className="center-col" style={{ gap: 2, marginTop: 8 }}>
                <span className="rl-badge">❤️ ROYAL LOVE</span>
                <div className="rl-count">
                  <b>{hearts}</b> <span className="tiny muted">/ {data.targetHearts}</span>
                </div>
                <span className="tiny" style={{ color: data.level.color, fontWeight: 800 }}>
                  {data.level.nameAr}
                </span>
              </div>
              <div className="center-col">
                <LoveHeart
                  size={128}
                  color={data.level.color}
                  onClick={() => setShowHow((value) => !value)}
                />
              </div>
              <div className="rl-meter">
                <i style={{ width: `${Math.min(100, (hearts / data.targetHearts) * 100)}%` }} />
              </div>
              <div className="inline" style={{ justifyContent: 'space-between', marginTop: 8 }}>
                <span className="tiny muted">قلوب اليوم</span>
                <span className="tiny" style={{ fontWeight: 800 }}>
                  {data.daily.hearts} / {data.daily.cap}
                </span>
              </div>
            </div>

            {showHow ? (
              <div className="card stack">
                <div className="rl-section-title">
                  <span>كيف نجمع القلوب؟</span>
                  <span className="tiny muted">الحد اليومي {data.daily.cap} قلب</span>
                </div>
                <div className="rl-row">
                  <Icon name="chat" size={16} />
                  <div className="grow">
                    <b className="tiny">رسالة متبادلة حقيقية</b>
                    <div className="tiny muted">رسالة منك وردّ من الطرف الآخر — بلا رسائل فارغة أو مكررة.</div>
                  </div>
                  <span className="rl-tag">+{data.rewards.message}</span>
                </div>
                <div className="rl-row">
                  <Icon name="gift" size={16} />
                  <div className="grow">
                    <b className="tiny">هدية داخل الدردشة</b>
                    <div className="tiny muted">كل هدية تُحتسب مرة واحدة فقط.</div>
                  </div>
                  <span className="rl-tag">+{data.rewards.gift}</span>
                </div>
                <div className="rl-row">
                  <Icon name="star" size={16} />
                  <div className="grow">
                    <b className="tiny">تحدي اليوم المشترك</b>
                    <div className="tiny muted">يكتمل بتفاعل الطرفين، ويُستلم مرة واحدة يومياً.</div>
                  </div>
                  <span className="rl-tag">+{data.rewards.challenge}</span>
                </div>
                <div className="rl-row">
                  <Icon name="check" size={16} />
                  <div className="grow">
                    <b className="tiny">دخول الطرفين وتفاعلهما</b>
                    <div className="tiny muted">مرة واحدة كل يوم عندما يتحدث الطرفان.</div>
                  </div>
                  <span className="rl-tag">+{data.rewards.daily}</span>
                </div>
                <div className="tiny muted">
                  لا يُحتسب فتح المحادثة، ولا يستطيع طرف واحد رفع المستوى وحده.
                </div>
              </div>
            ) : null}

            <div className="rl-stages">
              {LOVE_STAGES.map((stage) => (
                <span
                  key={stage.key}
                  className={`rl-stage ${stage.key === data.level.key ? 'on' : hearts > stage.to ? 'done' : ''}`}
                >
                  <i />
                  {stage.nameAr}
                </span>
              ))}
            </div>

            {relationshipWithPeer ? (
              <div className="card stack">
                <div className="inline" style={{ justifyContent: 'space-between' }}>
                  <span className="rl-badge">❤️ ROYAL LOVE</span>
                  <span className="rl-tag">{relationshipWithPeer.days} يوم</span>
                </div>
                <div className="tiny">
                  أنت و{peer.displayName} مرتبطان ملكياً منذ{' '}
                  {new Date(relationshipWithPeer.startedAt).toLocaleDateString('ar-IQ')}
                </div>
                {relationshipWithPeer.frame ? (
                  <div className="tiny muted">الإطار الفعّال: {relationshipWithPeer.frame.name}</div>
                ) : null}
                <button className="btn btn-ghost btn-sm" onClick={onClose}>
                  <Icon name="heart" size={14} /> إدارة الارتباط من قسم «ارتباطي الملكي»
                </button>
              </div>
            ) : data.incoming ? (
              <div className="card stack">
                <div className="rl-section-title">
                  <span>طلب ارتباط ملكي وارد</span>
                  <span className="rl-tag">{formatCoins(data.incoming.price)} ماسة</span>
                </div>
                <div className="tiny muted">
                  بالضغط على موافقة يتم تثبيت المبلغ المحجوز من رصيد الطرف الآخر وربط الحسابين.
                </div>
                <div className="inline" style={{ gap: 8 }}>
                  <button
                    className="btn btn-primary btn-sm grow"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => api(`/love/requests/${data.incoming!.id}/accept`, { method: 'POST' }),
                        'تم الارتباط الملكي ❤️'
                      )
                    }
                  >
                    موافقة
                  </button>
                  <button
                    className="btn btn-ghost btn-sm grow"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => api(`/love/requests/${data.incoming!.id}/reject`, { method: 'POST' }),
                        'تم رفض الطلب وإعادة المبلغ'
                      )
                    }
                  >
                    رفض
                  </button>
                </div>
              </div>
            ) : data.outgoing ? (
              <div className="card stack">
                <div className="rl-section-title">
                  <span>طلبك قيد الانتظار</span>
                  <span className="rl-tag">{formatCoins(data.outgoing.price)} ماسة محجوزة</span>
                </div>
                <div className="tiny muted">بانتظار موافقة {peer.displayName}. الإلغاء يعيد المبلغ كاملاً.</div>
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => api(`/love/requests/${data.outgoing!.id}/cancel`, { method: 'POST' }),
                      'تم إلغاء الطلب وإعادة المبلغ'
                    )
                  }
                >
                  إلغاء الطلب
                </button>
              </div>
            ) : confirming ? (
              <div className="card stack">
                <div className="rl-section-title">
                  <span>تأكيد طلب الارتباط الملكي</span>
                  <span className="rl-tag pink">{formatCoins(data.price)} ماسة</span>
                </div>
                <div className="tiny muted">
                  يُحجز المبلغ من رصيدك الآن، ويُعاد كاملاً إذا رُفض الطلب أو ألغيته، ولا يُخصم نهائياً
                  إلا بعد موافقة الطرف الآخر.
                </div>
                <div className="tiny">
                  رصيدك: {formatCoins(data.myBalance)} ماسة
                </div>
                <div className="inline" style={{ gap: 8 }}>
                  <button className="btn btn-primary btn-sm grow" disabled={busy} onClick={() => void propose()}>
                    تأكيد وإرسال الطلب
                  </button>
                  <button className="btn btn-ghost btn-sm grow" onClick={() => setConfirming(false)}>
                    رجوع
                  </button>
                </div>
              </div>
            ) : (
              <div className="card stack">
                <button
                  className={`btn btn-block ${data.canPropose.ok ? 'btn-primary' : 'btn-ghost'}`}
                  disabled={!data.canPropose.ok}
                  onClick={() => setConfirming(true)}
                >
                  <Icon name="heart" size={16} /> طلب الارتباط الملكي —{' '}
                  {formatCoins(data.price)} ماسة
                </button>
                <div className="tiny muted">
                  {data.canPropose.ok
                    ? 'يظهر هذا الطلب عند اكتمال 100 قلب فقط، ولا يتم الارتباط دون موافقة صريحة من الطرفين.'
                    : data.canPropose.reason}
                </div>
              </div>
            )}

            {data.challenge ? (
              <div className="card stack">
                <div className="rl-section-title">
                  <span>LOVE DAILY CHALLENGE</span>
                  <span className="rl-tag">
                    {data.challenge.progress} / {data.challenge.challenge.target}
                  </span>
                </div>
                <div className="row-title">
                  <Icon name="star" size={15} />
                  <span>{data.challenge.challenge.title}</span>
                </div>
                <div className="tiny muted">{data.challenge.challenge.description}</div>
                <div className="rl-meter">
                  <i
                    style={{
                      width: `${Math.min(
                        100,
                        (data.challenge.progress / Math.max(1, data.challenge.challenge.target)) * 100
                      )}%`,
                    }}
                  />
                </div>

                {data.challenge.challenge.kind === 'question' ? (
                  <div className="stack">
                    <div className="tiny" style={{ color: '#ffd75e', fontWeight: 800 }}>
                      سؤال اليوم: {data.challenge.question}
                    </div>
                    {data.challenge.myAnswer ? (
                      <div className="tiny muted">إجابتك: {data.challenge.myAnswer}</div>
                    ) : (
                      <div className="inline" style={{ gap: 6 }}>
                        <input
                          className="input grow"
                          value={answer}
                          onChange={(event) => setAnswer(event.target.value)}
                          placeholder="اكتب إجابتك…"
                          maxLength={300}
                        />
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={busy || answer.trim().length < 2}
                          onClick={() =>
                            void act(
                              () =>
                                api(`/love/pair/${peer.id}/answer`, {
                                  method: 'POST',
                                  body: { answer: answer.trim() },
                                }),
                              'تم إرسال إجابتك'
                            )
                          }
                        >
                          إرسال
                        </button>
                      </div>
                    )}
                    {data.challenge.partnerAnswer ? (
                      <div className="tiny muted">إجابة الشريك: {data.challenge.partnerAnswer}</div>
                    ) : null}
                  </div>
                ) : null}

                {data.challenge.claimed ? (
                  <div className="tiny" style={{ color: '#7dffb2', fontWeight: 800 }}>
                    تم استلام مكافأة اليوم (+{data.challenge.heartsGranted} قلب)
                  </div>
                ) : (
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={busy || !data.challenge.completed}
                    onClick={() =>
                      void act(
                        () => api(`/love/pair/${peer.id}/claim`, { method: 'POST' }),
                        'تم استلام مكافأة التحدي'
                      )
                    }
                  >
                    {data.challenge.completed
                      ? `استلام +${data.challenge.challenge.hearts} قلوب`
                      : 'أكملوا التحدي لاستلام القلوب'}
                  </button>
                )}
              </div>
            ) : null}
          </div>
        )}
      </Sheet>

      <LoveCelebration
        open={celebrating}
        onClose={() => setCelebrating(false)}
        canPropose={Boolean(data?.canPropose.ok)}
        partnerName={peer?.displayName}
        onPropose={() => {
          setCelebrating(false);
          setConfirming(true);
        }}
      />
    </>
  );
}
