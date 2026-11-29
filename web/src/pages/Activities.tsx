import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';

interface ActivityReward {
  id: string;
  kind: 'frame' | 'badge' | 'title' | 'effect';
  name: string;
  imageUrl: string | null;
  frameId?: string | null;
}

interface ActivityChest {
  id: string;
  slug: string;
  name: string;
  nameEn: string;
  subtitle: string;
  threshold: number;
  imageUrl: string | null;
  accent: string;
  progress: number;
  percent: number;
  claimed: boolean;
  claimable: boolean;
  remaining: number;
  rewards: ActivityReward[];
}

interface ActivityState {
  key: 'recharge' | 'consumption';
  title: string;
  subtitle: string;
  unit: string;
  progress: number;
  claimedCount: number;
  chests: ActivityChest[];
  myRewards: { id: string; kind: string; name: string; imageUrl: string | null }[];
}

interface LeaderRow {
  rank: number;
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  total: number;
}

interface ActivitiesResponse {
  recharge: ActivityState;
  consumption: ActivityState;
  leaders: LeaderRow[];
}

const REWARD_ICONS: Record<string, string> = {
  frame: 'frame',
  badge: 'shield',
  title: 'star',
  effect: 'sparkle',
};

/** The 3D chest: artwork uploaded by the admin, or the built-in gold chest. */
function ChestArt({ chest }: { chest: ActivityChest }) {
  return (
    <div className="act-chest-art" style={{ ['--accent' as string]: chest.accent }}>
      <span className="act-chest-glow" aria-hidden="true" />
      {chest.imageUrl ? (
        <img className="act-chest-img" src={assetUrl(chest.imageUrl)} alt={chest.name} />
      ) : (
        <span className="act-chest-3d" aria-hidden="true">
          <span className="act-chest-lid" />
          <span className="act-chest-body" />
          <span className="act-chest-lock" />
          <span className="act-chest-gems" />
        </span>
      )}
      <span className="act-spark s1" aria-hidden="true" />
      <span className="act-spark s2" aria-hidden="true" />
      <span className="act-spark s3" aria-hidden="true" />
    </div>
  );
}

export default function Activities() {
  const navigate = useNavigate();
  const toast = useToast();
  const { refresh } = useAuth();
  const [data, setData] = useState<ActivitiesResponse | null>(null);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'recharge' | 'consumption'>(
    params.get('tab') === 'consumption' ? 'consumption' : 'recharge'
  );
  const [busyChest, setBusyChest] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(await api<ActivitiesResponse>('/activities'));
  }, []);

  useEffect(() => {
    void load().catch((error) => toast.push((error as Error).message, 'error'));
  }, [load, toast]);

  const claim = async (chest: ActivityChest) => {
    setBusyChest(chest.id);
    try {
      const result = await api<{ granted: ActivityReward[]; state: ActivityState }>(
        `/activities/chests/${chest.id}/claim`,
        { method: 'POST' }
      );
      setData((current) =>
        current ? { ...current, [result.state.key]: result.state } : current
      );
      toast.push(
        result.granted.length
          ? `تم فتح ${chest.name} • ${result.granted.map((reward) => reward.name).join(' • ')}`
          : `تم فتح ${chest.name}`,
        'success'
      );
      await refresh();
      void load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusyChest(null);
    }
  };

  if (!data) {
    return (
      <AppShell title="نشاط الشحن" active="profile">
        <Spinner label="جارٍ التحميل…" />
      </AppShell>
    );
  }

  const activity = tab === 'recharge' ? data.recharge : data.consumption;
  const nextChest = activity.chests.find((chest) => !chest.claimed) ?? null;

  return (
    <AppShell
      title="نشاط الشحن"
      active="profile"
      right={
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowRight" size={19} />
        </button>
      }
    >
      <div className="page page-tight activities-page">
        <div className="act-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'recharge'}
            className={`act-tab ${tab === 'recharge' ? 'active' : ''}`}
            onClick={() => setTab('recharge')}
          >
            <Icon name="card" size={15} />
            نشاط الشحن
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'consumption'}
            className={`act-tab ${tab === 'consumption' ? 'active' : ''}`}
            onClick={() => setTab('consumption')}
          >
            <Icon name="gift" size={15} />
            دعم الاستهلاك
          </button>
        </div>

        <section className="act-hero">
          <span className="act-hero-crown" aria-hidden="true">👑</span>
          <h2>{activity.title}</h2>
          <p className="tiny">{activity.subtitle}</p>
          <div className="act-total">
            <span className="tiny muted">إجمالي {activity.unit}</span>
            <b>{formatCoins(activity.progress)}</b>
          </div>
          {nextChest ? (
            <div className="act-next">
              <span className="tiny muted">
                الصندوق القادم: {nextChest.name} • يتبقى {formatCoins(nextChest.remaining)} ماسة
              </span>
              <div className="xp-track">
                <div className="xp-fill" style={{ width: `${Math.round(nextChest.percent * 100)}%` }} />
              </div>
            </div>
          ) : (
            <span className="act-complete">أكملت كل صناديق هذا النشاط 🎉</span>
          )}
        </section>

        <section className="act-chests">
          {activity.chests.map((chest) => (
            <article
              key={chest.id}
              className={`act-chest-card${chest.claimed ? ' claimed' : ''}${chest.claimable ? ' claimable' : ''}`}
              style={{ ['--accent' as string]: chest.accent }}
            >
              <ChestArt chest={chest} />
              <div className="act-chest-info">
                <h3>{chest.name}</h3>
                <span className="tiny muted">{chest.subtitle || `${formatCoins(chest.threshold)} ماسة`}</span>
                <div className="act-bar">
                  <div className="act-bar-fill" style={{ width: `${Math.round(chest.percent * 100)}%` }} />
                </div>
                <span className="act-bar-meta tiny muted">
                  {Math.round(chest.percent * 100)}% • {formatCoins(chest.progress)} / {formatCoins(chest.threshold)}
                </span>
                <div className="act-rewards">
                  {chest.rewards.map((reward) => (
                    <span key={reward.id} className={`act-reward kind-${reward.kind}`} title={reward.name}>
                      {reward.imageUrl ? (
                        <img src={assetUrl(reward.imageUrl)} alt="" />
                      ) : (
                        <Icon name={REWARD_ICONS[reward.kind] ?? 'gift'} size={13} />
                      )}
                      {reward.name}
                    </span>
                  ))}
                </div>
              </div>
              <div className="act-chest-action">
                {chest.claimed ? (
                  <span className="act-claim done">
                    <Icon name="check" size={14} /> تم الاستلام
                  </span>
                ) : chest.claimable ? (
                  <button
                    type="button"
                    className="btn btn-gold btn-sm act-claim-btn"
                    disabled={busyChest === chest.id}
                    onClick={() => void claim(chest)}
                  >
                    {busyChest === chest.id ? '…' : 'استلام المكافأة'}
                  </button>
                ) : (
                  <span className="act-locked">
                    <Icon name="lock" size={12} />
                    {formatCoins(chest.remaining)} ماسة
                  </span>
                )}
              </div>
            </article>
          ))}
        </section>

        {activity.myRewards.length ? (
          <section className="card">
            <h2 style={{ fontSize: 15, marginBottom: 8 }}>مكافآتي</h2>
            <div className="act-my-rewards">
              {activity.myRewards.map((reward) => (
                <span key={reward.id} className={`act-reward kind-${reward.kind}`}>
                  {reward.imageUrl ? (
                    <img src={assetUrl(reward.imageUrl)} alt="" />
                  ) : (
                    <Icon name={REWARD_ICONS[reward.kind] ?? 'gift'} size={13} />
                  )}
                  {reward.name}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {tab === 'consumption' && data.leaders.length ? (
          <section className="card">
            <h2 style={{ fontSize: 15, marginBottom: 8 }}>أكثر الداعمين</h2>
            <div className="act-leaders">
              {data.leaders.map((leader) => (
                <div
                  key={leader.userId}
                  className={`act-leader${leader.rank <= 3 ? ` top-${leader.rank}` : ''}`}
                  onClick={() => navigate(`/u/${leader.userId}`)}
                >
                  <span className="act-leader-rank">{leader.rank}</span>
                  <Avatar user={{ displayName: leader.displayName, avatarUrl: leader.avatarUrl }} size={30} />
                  <span className="act-leader-name">{leader.displayName}</span>
                  <b>{formatCoins(leader.total)}</b>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
