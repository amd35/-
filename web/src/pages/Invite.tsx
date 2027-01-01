import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Avatar, EmptyState, Icon, Spinner, useToast } from '../lib/ui';
import { CurrencyIcon } from '../components/CurrencyIcon';
import '../invite.css';

interface InviteRow {
  id: string;
  code: string;
  status: 'pending' | 'joined';
  reward: number;
  createdAt: string;
  invitee: { displayName: string; username: string; avatarUrl: string | null } | null;
}

interface InvitePayload {
  code: string;
  name: string;
  avatarUrl: string | null;
  signupCoins: number;
  firstRechargeCoins: number;
  rechargePercent: number;
  rechargeCap: number;
  stats: { invites: number; joined: number; pending: number; earned: number; rank: number; rechargeBonuses: number };
  invites: InviteRow[];
  bonuses: Array<{ kind: string; coins: number; createdAt: string; inviteeName: string | null }>;
  leaderboard: Array<{ rank: number; id: string; name: string; avatarUrl: string | null; joins: number; earned: number }>;
}

/**
 * «دعوة الأصدقاء» — the gold/purple reference screen.
 *
 * The code, who joined, the coins each invitation paid and the extra reward of a
 * friend's first recharge all come from the real invitation tables; copying only
 * puts the existing share link on the clipboard.
 */
export default function Invite() {
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const [data, setData] = useState<InvitePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'progress' | 'ranking'>('progress');

  const load = useCallback(async () => {
    try {
      setData(await api<InvitePayload>('/rewards/invite'));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const link = data ? `${window.location.origin}/?ref=${encodeURIComponent(data.code)}` : '';

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.push(message, 'success');
    } catch {
      toast.push('انسخ الكود يدوياً: ' + text, 'error');
    }
  };

  if (loading) {
    return (
      <div className="inv inv-loading">
        <Spinner label={t('loading')} />
      </div>
    );
  }

  return (
    <div className="inv">
      <header className="inv-head">
        <button type="button" className="inv-head-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowRight" size={18} />
        </button>
        <span className="inv-head-pill">قواعد الحدث</span>
        <span className="inv-head-spacer" />
      </header>

      <div className="inv-hero">
        <span className="inv-hero-glow" aria-hidden="true" />
        <h1>دعوة الأصدقاء للتسجيل</h1>
        <p>احصل على أرباح ضخمة</p>
        <div className="inv-hero-line">
          <span>🎁</span>
          <em>ادعُ صديقاً واحصل على مكافأة فورية عند تسجيله</em>
        </div>

        <div className="inv-chest" aria-hidden="true">
          <span className="inv-chest-gem" />
          <span className="inv-chest-lid" />
          <span className="inv-chest-body" />
          <span className="inv-chest-coins" />
          <span className="inv-spark inv-spark-1" />
          <span className="inv-spark inv-spark-2" />
          <span className="inv-spark inv-spark-3" />
        </div>

        <div className="inv-owner">
          <Avatar user={{ displayName: data?.name ?? '', avatarUrl: data?.avatarUrl ?? null }} size={34} />
          <span>صاحب الدعوة الخاص بي:</span>
          <b>{data?.name}</b>
        </div>
      </div>

      <section className="inv-code-card">
        <div className="inv-code-row">
          <span>رمز الدعوة الخاص بي</span>
          <b dir="ltr">{data?.code}</b>
          <button type="button" onClick={() => void copy(data?.code ?? '', 'تم نسخ رمز الدعوة')}>
            نسخ
          </button>
        </div>
        <div className="inv-code-note">
          <CurrencyIcon code="DIAMOND" size={12} /> كل عضو جديد يسجّل من رمزك يضيف مكافأة إلى محفظتك
        </div>
      </section>

      <section className="inv-tiers">
        <div className="inv-tier">
          <span className="inv-tier-art inv-tier-coins" aria-hidden="true">💵</span>
          <b>{(data?.signupCoins ?? 0).toLocaleString('en-US')} ماسة</b>
          <em>لكل مستخدم جديد يسجّل من دعوتك</em>
        </div>
        <div className="inv-tier">
          <span className="inv-tier-art inv-tier-money" aria-hidden="true">💵</span>
          <b>{(data?.firstRechargeCoins ?? 0).toLocaleString('en-US')} ماسة</b>
          <em>بعد أول عملية شحن يقوم بها صديقك</em>
        </div>
        <div className="inv-tier">
          <span className="inv-tier-art inv-tier-gold" aria-hidden="true">🪙</span>
          <b>{data?.rechargePercent ?? 0}%</b>
          <em>حتى {(data?.rechargeCap ?? 0).toLocaleString('en-US')} ماسة من أول مبلغ شحن</em>
        </div>
      </section>

      <div className="inv-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'progress'}
          className={`inv-tab ${tab === 'progress' ? 'active' : ''}`}
          onClick={() => setTab('progress')}
        >
          تقدم الدعوة والمكافآت
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ranking'}
          className={`inv-tab ${tab === 'ranking' ? 'active' : ''}`}
          onClick={() => setTab('ranking')}
        >
          جدول الترتيب
        </button>
      </div>

      {tab === 'progress' ? (
        <div className="inv-panel">
          <div className="inv-stats">
            <div>
              <b>{data?.stats.joined ?? 0}</b>
              <span>دعوات ناجحة</span>
            </div>
            <div>
              <b>{data?.stats.pending ?? 0}</b>
              <span>بانتظار التسجيل</span>
            </div>
            <div>
              <b>{(data?.stats.earned ?? 0).toLocaleString('en-US')}</b>
              <span>مكافآت الدعوات</span>
            </div>
            <div>
              <b>{data?.stats.rank ? `#${data.stats.rank}` : '—'}</b>
              <span>ترتيبي</span>
            </div>
          </div>

          <h2 className="inv-sub">آخر الدعوات</h2>
          {data?.invites.length ? (
            <div className="inv-list">
              {data.invites.slice(0, 12).map((invite) => (
                <div key={invite.id} className="inv-row">
                  <span className={`inv-dot ${invite.status === 'joined' ? 'is-on' : ''}`} />
                  <div>
                    <b>{invite.invitee?.displayName ?? 'بانتظار صديقك'}</b>
                    <em dir="ltr">{invite.code}</em>
                  </div>
                  <span className="inv-row-state">
                    {invite.status === 'joined' ? `+${invite.reward.toLocaleString('en-US')}` : 'لم يسجّل بعد'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="gift" title="لم تُرسل دعوة بعد" hint="انسخ رمزك وشاركه مع أصدقائك" />
          )}

          {data?.bonuses.length ? (
            <>
              <h2 className="inv-sub">مكافآت الشحن</h2>
              <div className="inv-list">
                {data.bonuses.map((bonus, index) => (
                  <div key={`${bonus.createdAt}-${index}`} className="inv-row">
                    <span className="inv-dot is-on" />
                    <div>
                      <b>{bonus.inviteeName ?? 'صديق'}</b>
                      <em>{bonus.kind === 'first_recharge' ? 'أول عملية شحن' : 'نسبة من الشحن'}</em>
                    </div>
                    <span className="inv-row-state">+{bonus.coins.toLocaleString('en-US')}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <div className="inv-panel">
          {data?.leaderboard.length ? (
            <div className="inv-list">
              {data.leaderboard.map((row) => (
                <div key={row.id} className="inv-row inv-rank-row">
                  <span className={`inv-rank ${row.rank <= 3 ? `is-top${row.rank}` : ''}`}>{row.rank}</span>
                  <Avatar user={{ displayName: row.name, avatarUrl: row.avatarUrl }} size={32} />
                  <div>
                    <b>{row.name}</b>
                    <em>{row.joins} دعوة</em>
                  </div>
                  <span className="inv-row-state">{row.earned.toLocaleString('en-US')}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="trophy" title="الترتيب فارغ" hint="كن أول من يدعو أصدقاءه" />
          )}
        </div>
      )}

      <button
        type="button"
        className="inv-cta"
        onClick={() => void copy(link, 'تم نسخ رابط الدعوة — شاركه مع أصدقائك')}
      >
        ادعو الآن
      </button>
    </div>
  );
}
