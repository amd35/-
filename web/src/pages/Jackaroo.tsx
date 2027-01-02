import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useRealtime } from '../lib/realtime';
import { visibleInterval } from '../lib/timers';
import { Avatar, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { JackarooBoard } from '../components/jackaroo/JackarooBoard';
import { GameProgressPanel } from '../components/game/GameProgressPanel';
import type { JackarooLobby } from '../lib/jackarooTypes';

const RULES: { title: string; body: string }[] = [
  { title: 'الفريقان', body: 'أربعة لاعبين على طاولة واحدة: الأزرق مع الأخضر، والأصفر مع الأحمر. الفريق الذي يوصل قطعه الثماني إلى البيت يفوز.' },
  { title: 'الخروج من المنطقة', body: 'الآس والملك يُخرجان قطعة من منطقتك إلى أول خانة في مسارك.' },
  { title: 'حركة القطع', body: 'كل ورقة تحرّك قطعة بعدد خطواتها: 2 إلى 10 بعددها، الولد 11، الملكة 12، الملك 13، الآس 1.' },
  { title: 'إرجاع الخصم', body: 'إذا نزلت على قطعة خصم تُرجعها إلى منطقتها من جديد. لا تُرجع قطع شريكك، وقطعة على خانة بدايتها آمنة.' },
  { title: 'البيت', body: 'الخانة الأخيرة تحتاج رقماً مضبوطاً تماماً، والزيادة غير مسموحة.' },
];

/** JACKAROO lobby — real four-player tables, private rooms and a practice table. */
export default function Jackaroo() {
  const navigate = useNavigate();
  const { on } = useRealtime();
  const toast = useToast();

  const [data, setData] = useState<JackarooLobby | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api<JackarooLobby>('/jackaroo'));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => on('jackaroo:update', () => void load()), [on, load]);

  // The lobby event only reaches the players of a table, so a member waiting in the
  // lobby polls the list — otherwise a room opened by someone else never appears.
  useEffect(() => visibleInterval(() => void load(), 5000), [load]);

  const start = async (mode: 'bot' | 'public' | 'private') => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api<{ matchId: string }>(
        mode === 'bot' ? '/jackaroo/bot' : '/jackaroo/rooms',
        mode === 'bot' ? { method: 'POST' } : { method: 'POST', body: { mode } }
      );
      navigate(`/jackaroo/${result.matchId}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const joinByCode = async () => {
    if (busy || code.replace(/\D/g, '').length !== 6) {
      toast.push('أدخل رمز الغرفة المكوّن من 6 أرقام', 'error');
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ matchId: string }>('/jackaroo/rooms/join', {
        method: 'POST',
        body: { code },
      });
      setJoinOpen(false);
      navigate(`/jackaroo/${result.matchId}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async (matchId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/jackaroo/rooms/${matchId}/join`, { method: 'POST' });
      navigate(`/jackaroo/${matchId}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
      void load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="جاكارو" subtitle="JACKAROO · أربعة لاعبين" active="games" bare>
      <div className="jkr-lobby">
        <header className="jkr-lobby-head">
          <button type="button" className="jkr-icon-btn" onClick={() => navigate('/games')} aria-label="رجوع">
            <Icon name="arrowRight" size={18} />
          </button>
          <div className="jkr-lobby-title">
            <b>جاكارو</b>
            <span>JACKAROO · أربعة لاعبين وأوراق حقيقية</span>
          </div>
          <span className="jkr-pill">
            <Icon name="eye" size={14} />
            <b>{data?.live ?? 0}</b>
            <span>يلعبون</span>
          </span>
        </header>

        {loading || !data ? (
          <div className="jkr-loading">
            <Spinner />
          </div>
        ) : (
          <>
            <div className="jkr-hero">
              {data.board ? <JackarooBoard board={data.board} state={null} players={[]} myColor={null} /> : null}
            </div>

            <div className="jkr-stats">
              <span>
                <b>{data.stats.played}</b>
                <i>مباريات</i>
              </span>
              <span>
                <b>{data.stats.wins}</b>
                <i>انتصارات</i>
              </span>
              <span>
                <b>{data.rooms.length}</b>
                <i>غرف مفتوحة</i>
              </span>
            </div>

            <GameProgressPanel game="jackaroo" />

            <div className="jkr-actions">
              {data.active ? (
                <button type="button" className="jkr-primary" onClick={() => navigate(`/jackaroo/${data.active!.id}`)}>
                  متابعة طاولتي ({data.active.status === 'waiting' ? 'بانتظار اللاعبين' : 'جارية'})
                </button>
              ) : (
                <>
                  <button type="button" className="jkr-primary" onClick={() => void start('bot')} disabled={busy}>
                    العب الآن — 3 لاعبين آليين
                  </button>
                  <button type="button" className="jkr-ghost" onClick={() => void start('public')} disabled={busy}>
                    فتح غرفة عامة
                  </button>
                  <button type="button" className="jkr-ghost" onClick={() => void start('private')} disabled={busy}>
                    غرفة خاصة برمز
                  </button>
                  <button type="button" className="jkr-ghost" onClick={() => setJoinOpen(true)} disabled={busy}>
                    انضم برمز غرفة
                  </button>
                </>
              )}
              <button type="button" className="jkr-ghost" onClick={() => setRulesOpen(true)}>
                قواعد اللعبة
              </button>
            </div>

            <section className="jkr-rooms">
              <h3>غرف مفتوحة</h3>
              {data.rooms.length ? (
                data.rooms.map((room) => (
                  <button key={room.id} type="button" className="jkr-room" onClick={() => void joinRoom(room.id)}>
                    <Avatar user={{ displayName: room.hostName ?? 'لاعب', avatarUrl: room.hostAvatar }} size={38} />
                    <span>
                      <b>{room.hostName ?? 'لاعب'}</b>
                      <i>
                        {room.players}/4 لاعبين{room.code ? ` · رمز ${room.code}` : ''}
                      </i>
                    </span>
                    <em>دخول</em>
                  </button>
                ))
              ) : (
                <p className="jkr-empty">لا توجد غرف مفتوحة الآن — افتح غرفة وادعُ أصدقاءك.</p>
              )}
            </section>
          </>
        )}

        <Sheet open={joinOpen} onClose={() => setJoinOpen(false)} title="الانضمام برمز">
          <div className="jkr-join">
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              placeholder="123456"
              aria-label="رمز الغرفة"
            />
            <button type="button" className="jkr-primary" onClick={() => void joinByCode()} disabled={busy}>
              دخول الغرفة
            </button>
          </div>
        </Sheet>

        <Sheet open={rulesOpen} onClose={() => setRulesOpen(false)} title="قواعد جاكارو">
          <div className="jkr-rules">
            {RULES.map((rule) => (
              <div key={rule.title} className="jkr-rule">
                <b>{rule.title}</b>
                <p>{rule.body}</p>
              </div>
            ))}
          </div>
        </Sheet>
      </div>
    </AppShell>
  );
}
