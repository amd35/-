import { useCallback, useEffect, useState } from 'react';
import { api, assetUrl } from '../lib/api';
import { AppShell } from '../components/AppShell';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../lib/ui';
import { ChestArt } from '../components/ChestArt';

interface RewardFrame {
  id: string;
  design: string | null;
  kind: string;
  imageUrl: string | null;
  rarity: string;
}

interface ChestReward {
  kind: 'frame' | 'entry' | 'badge' | 'title';
  title: string;
  imageUrl: string | null;
  frame: RewardFrame | null;
}

interface Chest {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  thresholdDiamonds: number;
  chestImageUrl: string | null;
  color: string;
  reached: boolean;
  claimed: boolean;
  claimedAt: string | null;
  progress: number;
  rewards: ChestReward[];
}

interface Leader {
  rank: number;
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  total: number;
  isMe: boolean;
}

interface Activity {
  total: number;
  chests: Chest[];
  nextChestId: string | null;
  remainingToNext: number;
  leaders: Leader[];
  myRank: number | null;
}

const REWARD_ICON: Record<ChestReward['kind'], string> = {
  frame: 'frame',
  entry: 'sparkle',
  badge: 'star',
  title: 'card',
};

const MEDALS = ['🥇', '🥈', '🥉'];

function ChestCard({
  chest,
  index,
  total,
  onClaim,
  claiming,
  justClaimed,
}: {
  chest: Chest;
  index: number;
  total: number;
  onClaim: (id: string) => void;
  claiming: boolean;
  justClaimed: boolean;
}) {
  const percent = Math.round(chest.progress * 100);
  const remaining = Math.max(0, chest.thresholdDiamonds - total);
  return (
    <section
      className={`chest-card${chest.claimed ? ' is-unlocked' : ''}${justClaimed ? ' just-opened' : ''}`}
      style={{ '--chest-color': chest.color } as React.CSSProperties}
    >
      <span className="chest-sparkles" aria-hidden="true">
        <i /> <i /> <i /> <i />
      </span>
      <div className="chest-card-head">
        <span className="chest-kicker">المستوى {index + 1}</span>
        <h2>{chest.nameAr}</h2>
        <p>{chest.subtitleAr}</p>
      </div>
      <div className="chest-card-body">
        <div className="chest-art-wrap">
          {chest.chestImageUrl ? (
            <img
              className={`chest-art-img${chest.claimed ? ' is-open' : ''}`}
              src={assetUrl(chest.chestImageUrl)}
              alt={chest.nameAr}
            />
          ) : (
            <ChestArt color={chest.color} open={chest.claimed} />
          )}
        </div>
        <ul className="chest-rewards">
          {chest.rewards.map((reward, rewardIndex) => (
            <li key={`${reward.kind}-${rewardIndex}`}>
              <span className="chest-reward-icon">
                <Icon name={REWARD_ICON[reward.kind]} size={13} />
              </span>
              {reward.imageUrl && reward.kind === 'badge' ? (
                <img className="chest-reward-img" src={assetUrl(reward.imageUrl)} alt="" />
              ) : null}
              <span>{reward.title}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="chest-progress">
        <span className="chest-progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <div className="chest-progress-meta">
        <span dir="ltr">
          {formatCoins(Math.round(chest.thresholdDiamonds * chest.progress))} /{' '}
          {formatCoins(chest.thresholdDiamonds)}
        </span>
        <span>{percent}%</span>
      </div>
      {chest.claimed || !chest.reached ? (
        <div className="chest-status">
          {chest.claimed ? (
            <>
              <Icon name="check" size={14} /> تم استلام المكافأة — محفوظة في حسابك
            </>
          ) : (
            <>يتبقى {formatCoins(remaining)} ماسة لفتح الصندوق</>
          )}
        </div>
      ) : (
        <button
          type="button"
          className="spend-claim-btn"
          style={{ marginTop: 9 }}
          onClick={() => onClaim(chest.id)}
          disabled={claiming}
        >
          <Icon name="gift" size={15} /> {claiming ? 'جارٍ الاستلام…' : 'استلام المكافأة'}
        </button>
      )}
    </section>
  );
}

export default function SpendActivity() {
  const toast = useToast();
  const [data, setData] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [justClaimed, setJustClaimed] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<Activity>('/spend-activity'));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async (chestId: string) => {
    setClaiming(true);
    try {
      const response = await api<{ activity: Activity }>(`/spend-activity/${chestId}/claim`, {
        method: 'POST',
      });
      setData(response.activity);
      setJustClaimed(chestId);
      toast.push('تم استلام مكافأة الصندوق 🎉 — الإطار واللقب في حسابك', 'success');
      window.setTimeout(() => setJustClaimed(null), 2600);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setClaiming(false);
    }
  };

  const total = data?.total ?? 0;
  const nextChest = data?.chests.find((chest) => !chest.claimed) ?? null;

  return (
    <AppShell title="دعم الاستهلاك" subtitle="الصناديق الملكية" active="wallet">
      <div className="page spend-page">
        <section className="spend-hero">
          <span className="spend-hero-glow" aria-hidden="true" />
          <span className="spend-hero-sparks" aria-hidden="true">
            <i /> <i /> <i /> <i /> <i />
          </span>
          <div className="spend-hero-mark" aria-hidden="true">
            <Icon name="gift" size={30} />
          </div>
          <h1>نشاط دعم الاستهلاك</h1>
          <p>استهلك أكثر .. واحصل على مكافآت أروع 💜</p>
          <div className="spend-total">
            <span>ماساتك المستهلكة</span>
            <strong dir="ltr">{formatCoins(total)}</strong>
            <span className="spend-total-unit">ماسة</span>
          </div>
          {nextChest ? (
            <>
              <div className="spend-progress">
                <span
                  className="spend-progress-fill"
                  style={{ width: `${Math.round(nextChest.progress * 100)}%` }}
                />
              </div>
              <p className="spend-hint">
                {data && data.remainingToNext > 0
                  ? `يتبقى ${formatCoins(data.remainingToNext)} ماسة لصندوق «${nextChest.nameAr}»`
                  : `صندوق «${nextChest.nameAr}» جاهز للاستلام — اضغط لاستلام مكافأتك`}
              </p>
            </>
          ) : data ? (
            <p className="spend-hint">أكملت جميع الصناديق — أنت من أكبر الداعمين 🏆</p>
          ) : null}
          <button className="btn btn-ghost btn-sm spend-refresh" onClick={() => void load()} disabled={loading}>
            <Icon name="refresh" size={14} /> تحديث
          </button>
        </section>

        {loading && !data ? (
          <Spinner />
        ) : data && data.chests.length === 0 ? (
          <div className="card center">
            <p className="muted">لم تُضف الإدارة صناديق دعم بعد.</p>
          </div>
        ) : (
          <div className="chest-list">
            {data?.chests.map((chest, index) => (
              <ChestCard
                key={chest.id}
                chest={chest}
                index={index}
                total={total}
                onClaim={claim}
                claiming={claiming}
                justClaimed={justClaimed === chest.id}
              />
            ))}
          </div>
        )}

        <section className="spend-board">
          <div className="spend-board-head">
            <span className="spend-board-mark">
              <Icon name="star" size={17} />
            </span>
            <div>
              <h2>أكثر الداعمين</h2>
              <p>أكثر من استهلك ماسات في الغرف الصوتية</p>
            </div>
          </div>
          {!data || data.leaders.length === 0 ? (
            <p className="spend-board-empty">لا يوجد داعمون بعد — كن الأول!</p>
          ) : (
            <ol className="spend-board-list">
              {data.leaders.map((leader) => (
                <li key={leader.id} className={leader.isMe ? 'is-me' : ''}>
                  <span className="spend-rank">
                    {MEDALS[leader.rank - 1] ?? leader.rank}
                  </span>
                  <Avatar user={{ displayName: leader.displayName, avatarUrl: leader.avatarUrl }} size={32} />
                  <span className="spend-board-name">
                    {leader.displayName}
                    {leader.isMe ? <em> أنت</em> : null}
                  </span>
                  <b dir="ltr">{formatCoins(leader.total)}</b>
                </li>
              ))}
            </ol>
          )}
          {data && data.myRank && data.myRank > 20 ? (
            <p className="spend-board-mine">ترتيبك الحالي: {data.myRank}</p>
          ) : null}
        </section>

        <footer className="chest-footer">
          <p>كل ماسة تنفقها .. تقربك من القمة 💜</p>
          <div className="chest-brand">
            <span className="chest-brand-mark">
              <Icon name="phone" size={15} />
            </span>
            يلا فون
          </div>
          <span className="tiny muted">
            تُحتسب الهدايا المرسلة والمدفوعة داخل الغرف الصوتية فقط — لا تُحتسب الهدايا المستلمة أو المحوّلات
          </span>
        </footer>
      </div>
    </AppShell>
  );
}
