import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { ActivityRankCard, type RankMember } from '../components/activities/ActivityRankCard';
import '../activities-rank.css';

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

type SectionKey = 'recharge' | 'leaderboards' | 'consumption';

interface ActivitySection {
  key: SectionKey;
  title: string;
  subtitle: string;
  imageUrl: string | null;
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
  sections: ActivitySection[];
  /** Top three of each activity — kept apart, never mixed. */
  topRecharge: LeaderRow[];
  topConsumption: LeaderRow[];
}

type Period = 'day' | 'week' | 'month' | 'all';

interface SupporterRow {
  rank: number;
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  diamonds: number;
}

interface RoomRow {
  rank: number;
  id: string;
  name: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  members: number;
  diamonds: number;
}

interface Boards {
  supporters: SupporterRow[];
  rooms: RoomRow[];
}

const PERIODS: { key: Period; label: string }[] = [
  { key: 'day', label: 'يومي' },
  { key: 'week', label: 'أسبوعي' },
  { key: 'month', label: 'شهري' },
  { key: 'all', label: 'إجمالي' },
];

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
  const [tab, setTab] = useState<SectionKey>(() => {
    const requested = params.get('tab');
    return requested === 'consumption' || requested === 'leaderboards' ? requested : 'recharge';
  });
  const [period, setPeriod] = useState<Period>('day');
  const [boards, setBoards] = useState<Boards | null>(null);
  const [boardsBusy, setBoardsBusy] = useState(false);
  const [busyChest, setBusyChest] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(await api<ActivitiesResponse>('/activities'));
  }, []);

  useEffect(() => {
    void load().catch((error) => toast.push((error as Error).message, 'error'));
  }, [load, toast]);

  // «التصنيفات والترتيب» is read live from the same boards the rankings page uses.
  // The ranking card shows its top three, so the board loads with the page too.
  useEffect(() => {
    let alive = true;
    setBoardsBusy(true);
    Promise.all([
      api<{ supporters: SupporterRow[] }>(`/leaderboards/supporters?period=${period}`),
      api<{ rooms: RoomRow[] }>(`/leaderboards/rooms?period=${period}`),
    ])
      .then(([supporters, rooms]) => {
        if (!alive) return;
        setBoards({ supporters: supporters.supporters.slice(0, 10), rooms: rooms.rooms.slice(0, 10) });
      })
      .catch((error) => toast.push((error as Error).message, 'error'))
      .finally(() => {
        if (alive) setBoardsBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [period, toast]);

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
      <AppShell title="النشاطات" active="profile">
        <Spinner label="جارٍ التحميل…" />
      </AppShell>
    );
  }

  const sections = new Map((data.sections ?? []).map((section) => [section.key, section]));
  const section: ActivitySection = sections.get(tab) ?? {
    key: tab,
    title: tab === 'leaderboards' ? 'التصنيفات والترتيب' : tab === 'recharge' ? 'نشاط الشحن' : 'نشاط دعم الاستهلاك',
    subtitle: '',
    imageUrl: null,
  };
  const activity = tab === 'consumption' ? data.consumption : data.recharge;
  const nextChest = activity.chests.find((chest) => !chest.claimed) ?? null;

  return (
    <AppShell
      title="النشاطات"
      active="profile"
      right={
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowRight" size={19} />
        </button>
      }
    >
      <div className="page page-tight activities-page">
        {(() => {
          const toMembers = (rows?: LeaderRow[]): RankMember[] =>
            (rows ?? []).map((row) => ({
              id: row.userId,
              displayName: row.displayName,
              username: row.username,
              avatarUrl: row.avatarUrl,
              value: row.total,
            }));
          const supporters = (boards?.supporters ?? []).slice(0, 3).map((row) => ({
            id: row.id,
            displayName: row.displayName,
            username: row.username,
            avatarUrl: row.avatarUrl,
            value: row.diamonds,
          }));
          const cards: Array<{
            key: SectionKey;
            accent: 'gold' | 'rose' | 'violet';
            icon: string;
            unit: string;
            members: RankMember[];
            fallbackTitle: string;
          }> = [
            {
              key: 'recharge',
              accent: 'gold',
              icon: 'card',
              unit: data.recharge.unit,
              members: toMembers(data.topRecharge),
              fallbackTitle: 'نشاط الشحن',
            },
            {
              key: 'consumption',
              accent: 'rose',
              icon: 'gift',
              unit: data.consumption.unit,
              members: toMembers(data.topConsumption),
              fallbackTitle: 'نشاط الاستهلاك',
            },
            {
              key: 'leaderboards',
              accent: 'violet',
              icon: 'chart',
              unit: 'ماسة داعمة',
              members: supporters,
              fallbackTitle: 'التصنيفات والترتيب',
            },
          ];
          return cards.map((card) => {
            const info = sections.get(card.key);
            return (
              <ActivityRankCard
                key={card.key}
                title={info?.title || card.fallbackTitle}
                subtitle={info?.subtitle || ''}
                imageUrl={info?.imageUrl ?? null}
                unit={card.unit}
                members={card.members}
                icon={card.icon}
                accent={card.accent}
                onOpen={(userId) => navigate(`/u/${userId}`)}
              >
                {card.key === 'leaderboards' ? (
                  <div className="act-periods" role="group" aria-label="الفترة">
                    {PERIODS.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        className={`act-period ${period === item.key ? 'active' : ''}`}
                        onClick={() => setPeriod(item.key)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </ActivityRankCard>
            );
          });
        })()}

        <div className="act-tabs act-tabs-3" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'recharge'}
            className={`act-tab ${tab === 'recharge' ? 'active' : ''}`}
            onClick={() => setTab('recharge')}
          >
            <Icon name="card" size={14} />
            نشاط الشحن
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'leaderboards'}
            className={`act-tab ${tab === 'leaderboards' ? 'active' : ''}`}
            onClick={() => setTab('leaderboards')}
          >
            <Icon name="chart" size={14} />
            التصنيفات والترتيب
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'consumption'}
            className={`act-tab ${tab === 'consumption' ? 'active' : ''}`}
            onClick={() => setTab('consumption')}
          >
            <Icon name="gift" size={14} />
            دعم الاستهلاك
          </button>
        </div>

        <section className={`act-hero${section.imageUrl ? ' with-image' : ''}`}>
          {section.imageUrl ? (
            <img className="act-hero-img" src={assetUrl(section.imageUrl)} alt="" />
          ) : null}
          <div className="act-hero-content">
            {section.imageUrl ? null : (
              <span className="act-hero-crown" aria-hidden="true">
                {tab === 'leaderboards' ? '🏆' : '👑'}
              </span>
            )}
            <h2>{section.title}</h2>
            <p className="tiny">{section.subtitle}</p>

            {tab === 'leaderboards' ? (
            <>
              <div className="act-total">
                <span className="tiny muted">إجمالي الماس الداعم</span>
                <b>{formatCoins((boards?.supporters ?? []).reduce((sum, row) => sum + row.diamonds, 0))}</b>
              </div>
            </>
          ) : (
            <>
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
            </>
          )}
          </div>
        </section>

        {tab === 'leaderboards' ? (
          boardsBusy && !boards ? (
            <Spinner label="جارٍ تحميل الترتيب…" />
          ) : (
            <>
              <section className="card">
                <h2 style={{ fontSize: 15, marginBottom: 8 }}>أفضل الداعمين</h2>
                <div className="act-leaders">
                  {(boards?.supporters ?? []).map((leader) => (
                    <div
                      key={leader.id}
                      className={`act-leader${leader.rank <= 3 ? ` top-${leader.rank}` : ''}`}
                      onClick={() => navigate(`/u/${leader.id}`)}
                    >
                      <span className="act-leader-rank">{leader.rank}</span>
                      <Avatar user={{ displayName: leader.displayName, avatarUrl: leader.avatarUrl }} size={30} />
                      <span className="act-leader-name">{leader.displayName}</span>
                      <b>{formatCoins(leader.diamonds)}</b>
                    </div>
                  ))}
                </div>
                {!boards?.supporters.length ? <span className="tiny muted">لا يوجد ترتيب بعد</span> : null}
              </section>

              <section className="card">
                <h2 style={{ fontSize: 15, marginBottom: 8 }}>أقوى الغرف</h2>
                <div className="act-leaders">
                  {(boards?.rooms ?? []).map((room) => (
                    <div
                      key={room.id}
                      className={`act-leader${room.rank <= 3 ? ` top-${room.rank}` : ''}`}
                      onClick={() => navigate(`/rooms/${room.id}`)}
                    >
                      <span className="act-leader-rank">{room.rank}</span>
                      {room.avatarUrl || room.coverUrl ? (
                        <img
                          className="act-board-thumb"
                          src={assetUrl(room.avatarUrl || room.coverUrl || '')}
                          alt=""
                        />
                      ) : (
                        <span className="act-board-thumb act-board-thumb-empty" aria-hidden="true">
                          <Icon name="mic" size={14} />
                        </span>
                      )}
                      <span className="act-leader-name">
                        {room.name} <span className="tiny muted">• {room.members} عضو</span>
                      </span>
                      <b>{formatCoins(room.diamonds)}</b>
                    </div>
                  ))}
                </div>
                {!boards?.rooms.length ? <span className="tiny muted">لا توجد غرف بعد</span> : null}
              </section>
            </>
          )
        ) : (
          <>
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
          </>
        )}
      </div>
    </AppShell>
  );
}
