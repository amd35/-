import { useCallback, useEffect, useId, useState } from 'react';
import { api, assetUrl } from '../lib/api';
import { AppShell } from '../components/AppShell';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../lib/ui';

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
  unlocked: boolean;
  unlockedAt: string | null;
  progress: number;
  rewards: ChestReward[];
}

interface Activity {
  total: number;
  chests: Chest[];
  newlyUnlocked: string[];
  nextChestId: string | null;
  remainingToNext: number;
}

const REWARD_ICON: Record<ChestReward['kind'], string> = {
  frame: 'frame',
  entry: 'sparkle',
  badge: 'star',
  title: 'card',
};

/** A 3D-looking treasure chest drawn in SVG, tinted per chest. */
function ChestArt({ color, open }: { color: string; open: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg
      viewBox="0 0 120 112"
      className={`chest-art${open ? ' is-open' : ''}`}
      role="img"
      aria-label={open ? 'صندوق مفتوح' : 'صندوق مقفل'}
    >
      <defs>
        <linearGradient id={`body-${uid}`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor={color} />
          <stop offset="58%" stopColor={color} stopOpacity="0.82" />
          <stop offset="100%" stopColor="#170a04" />
        </linearGradient>
        <linearGradient id={`lid-${uid}`} x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0%" stopColor="#fff4c2" stopOpacity="0.85" />
          <stop offset="34%" stopColor={color} />
          <stop offset="100%" stopColor="#2a1306" />
        </linearGradient>
        <radialGradient id={`shine-${uid}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#fff6cf" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#fff6cf" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="60" cy="103" rx="42" ry="7" fill="#000" opacity="0.45" />
      <circle className="chest-art-halo" cx="60" cy="56" r="46" fill={`url(#shine-${uid})`} />
      <g className="chest-art-lid">
        <path
          d="M20 52 Q20 26 60 26 Q100 26 100 52 Z"
          fill={`url(#lid-${uid})`}
          stroke="#f7d77a"
          strokeWidth="1.6"
        />
        <path d="M44 26 L48 14 L54 21 L60 10 L66 21 L72 14 L76 26 Z" fill="#ffd75e" stroke="#8a5a05" strokeWidth="1" />
        <circle cx="60" cy="19" r="2" fill="#fff8c9" />
      </g>
      <rect x="22" y="52" width="76" height="46" rx="9" fill={`url(#body-${uid})`} stroke="#f7d77a" strokeWidth="1.6" />
      <rect x="54" y="52" width="12" height="46" fill="#ffd75e" opacity="0.9" />
      <rect x="22" y="66" width="76" height="7" fill="#ffd75e" opacity="0.6" />
      <rect x="52" y="60" width="16" height="17" rx="3" fill="#ffd75e" stroke="#8a5a05" strokeWidth="1" />
      <circle cx="60" cy="68" r="3" fill="#3a1d05" />
      <circle cx="34" cy="84" r="3" fill="#9be7ff" opacity="0.9" />
      <circle cx="86" cy="84" r="3" fill="#ff9de2" opacity="0.9" />
      <circle cx="34" cy="60" r="2.2" fill="#9be7ff" opacity="0.75" />
      <circle cx="86" cy="60" r="2.2" fill="#ff9de2" opacity="0.75" />
    </svg>
  );
}

function ChestCard({ chest, index, justOpened }: { chest: Chest; index: number; justOpened: boolean }) {
  const percent = Math.round(chest.progress * 100);
  const frameReward = chest.rewards.find((reward) => reward.kind === 'frame' && reward.frame);
  const remaining = Math.max(0, chest.thresholdDiamonds - Math.round(chest.thresholdDiamonds * chest.progress));
  return (
    <section
      className={`chest-card${chest.unlocked ? ' is-unlocked' : ''}${justOpened ? ' just-opened' : ''}`}
      style={{ '--chest-color': chest.color } as React.CSSProperties}
    >
      <span className="chest-sparkles" aria-hidden="true">
        <i /> <i /> <i /> <i />
      </span>
      {frameReward?.frame ? (
        <div className="chest-frame-preview" title={frameReward.title}>
          <Avatar user={{ displayName: 'إطار', frame: frameReward.frame }} size={46} />
          <span>الإطار</span>
        </div>
      ) : null}
      <div className="chest-card-head">
        <span className="chest-kicker">المستوى {index + 1}</span>
        <h2>{chest.nameAr}</h2>
        <p>{chest.subtitleAr}</p>
      </div>
      <div className="chest-card-body">
        <div className="chest-art-wrap">
          {chest.chestImageUrl ? (
            <img
              className={`chest-art-img${chest.unlocked ? ' is-open' : ''}`}
              src={assetUrl(chest.chestImageUrl)}
              alt={chest.nameAr}
            />
          ) : (
            <ChestArt color={chest.color} open={chest.unlocked} />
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
      <div className="chest-status">
        {chest.unlocked ? (
          <>
            <Icon name="check" size={14} /> تم فتح الصندوق — المكافآت محفوظة في حسابك
          </>
        ) : (
          <>يتبقى {formatCoins(remaining)} ماسة لفتح الصندوق</>
        )}
      </div>
    </section>
  );
}

export default function RechargeActivity() {
  const toast = useToast();
  const [data, setData] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(true);
  const [opened, setOpened] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api<Activity>('/recharge-activity');
      setData(response);
      if (response.newlyUnlocked.length) {
        setOpened(new Set(response.newlyUnlocked));
        toast.push('تم فتح صندوق جديد — المكافآت أضيفت إلى حسابك', 'success');
        window.setTimeout(() => setOpened(new Set()), 2600);
      }
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell title="نشاط الشحن" subtitle="الصناديق الملكية" active="wallet">
      <div className="page chest-page">
        <section className="chest-hero">
          <span className="chest-hero-glow" aria-hidden="true" />
          <span className="chest-hero-sparks" aria-hidden="true">
            <i /> <i /> <i /> <i /> <i />
          </span>
          <div className="chest-hero-gift" aria-hidden="true">
            <Icon name="gift" size={30} />
          </div>
          <h1>نشاط الشحن</h1>
          <p>الشحن أكثر .. واحصل على مكافآت مميزة</p>
          <div className="chest-total">
            <span>مجموع شحنك المؤكد</span>
            <strong dir="ltr">{formatCoins(data?.total ?? 0)}</strong>
            <span className="chest-total-unit">ماسة</span>
          </div>
          {data && data.remainingToNext > 0 ? (
            <p className="chest-next-hint">يتبقى {formatCoins(data.remainingToNext)} ماسة للصندوق القادم</p>
          ) : null}
          <button className="btn btn-ghost btn-sm chest-refresh" onClick={() => void load()} disabled={loading}>
            <Icon name="refresh" size={14} /> تحديث
          </button>
        </section>

        {loading && !data ? (
          <Spinner />
        ) : data && data.chests.length === 0 ? (
          <div className="card center">
            <p className="muted">لم تُضف الإدارة صناديق شحن بعد.</p>
          </div>
        ) : (
          <div className="chest-list">
            {data?.chests.map((chest, index) => (
              <ChestCard
                key={chest.id}
                chest={chest}
                index={index}
                justOpened={opened.has(chest.id)}
              />
            ))}
          </div>
        )}

        <footer className="chest-footer">
          <p>كلما زاد شحنك .. زادت مكافآتك !</p>
          <div className="chest-brand">
            <span className="chest-brand-mark">
              <Icon name="phone" size={15} />
            </span>
            يلا فون
          </div>
          <span className="tiny muted">تُحتسب فقط الشحنات المدفوعة والمؤكدة — لا تُحتسب الطلبات الملغاة أو غير المؤكدة</span>
        </footer>
      </div>
    </AppShell>
  );
}
