import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, formatCoins, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { RoyalLevelBadge } from '../components/profile/RoyalLevelBadge';
import { RoyalVault, type RoyalVaultData } from '../components/royal/RoyalVault';
import { CosmeticPreview } from '../components/Cosmetics';
import { PalaceEmperorCard, RoyalPalaceSheet } from '../components/royal/RoyalPalaceSheet';

interface RoyalLevelInfo {
  level: number;
  nameAr: string;
  titleAr: string | null;
  color: string;
  requiredDiamonds: number;
  idDigits: number;
}

interface RoyalPrivilege {
  key: string;
  nameAr: string;
  kind: string;
  icon: string;
  level: number;
  description: string;
  unlocked: boolean;
}

interface RoyalReward {
  id: string;
  level: number;
  kind: string;
  name: string;
  amount: number;
  frameSlug: string | null;
  giftSlug: string | null;
}

interface RoyalClaim {
  id: string;
  level: number;
  kind: string;
  name: string;
  amount: number;
  grantedBy: string;
  createdAt: string;
}

interface RoyalState {
  enabled: boolean;
  level: number;
  pinned: boolean;
  royalId: string | null;
  royalIdFinal: boolean;
  current: RoyalLevelInfo | null;
  next: RoyalLevelInfo | null;
  levels: RoyalLevelInfo[];
  levelGifts: {
    id: string;
    name: string;
    coverUrl: string | null;
    design: string | null;
    price: number;
    minRoyalLevel: number;
  }[];
  totals: { recharge: number; consumption: number; total: number };
  calcMode: 'combined' | 'separate';
  progress: number;
  remaining: number;
  nextNeeds: { recharge: number; consumption: number; total: number } | null;
  privileges: RoyalPrivilege[];
  history: { id: string; level: number; previousLevel: number | null; source: string; createdAt: string }[];
  pendingRequest: { id: string; royalId: string; createdAt: string } | null;
  currentRewards: RoyalReward[];
  nextRewards: RoyalReward[];
  levelRewards: { level: number; rewards: RoyalReward[] }[];
  levelEntries: {
    id: string;
    level: number;
    name: string;
    design: string | null;
    rarity: string;
    owned: boolean;
    equipped: boolean;
  }[];
  claims: RoyalClaim[];
  vault: RoyalVaultData;
  idHistory: {
    id: string;
    royalId: string;
    level: number | null;
    status: string;
    createdAt: string;
    replacedAt: string | null;
  }[];
  reachedAt: string | null;
  cycleStart: string;
  cycleEnd: string;
  cycleDays: number;
}

interface HallRow {
  rank: number;
  userId: string;
  level: number;
  royalId: string | null;
  displayName: string;
  avatarUrl: string | null;
  titleAr: string | null;
  color: string | null;
  levelName: string | null;
  reachedAt: string | null;
  rewardsCount: number;
}

interface PalaceRow {
  userId: string;
  royalId: string | null;
  displayName: string;
  avatarUrl: string | null;
  titleAr: string | null;
  reachedAt: string | null;
  rewardsCount: number;
}

const SOURCE_LABELS: Record<string, string> = {
  auto: 'ترقية تلقائية',
  monthly_decay: 'انخفاض الدورة الشهرية',
  admin: 'تعديل إداري',
};

const PRIV_ICONS: Record<string, string> = {
  badge: 'star',
  frame: 'frame',
  color: 'sparkle',
  card: 'card',
  background: 'image',
  entry: 'game',
  sound: 'volume',
  bubble: 'chat',
  sticker: 'heart',
  gift: 'gift',
  box: 'package',
  crown: 'star',
  effect: 'sparkle',
  list: 'chart',
  supporters: 'chart',
};

const REWARD_KINDS: Record<string, { label: string; icon: string }> = {
  diamonds: { label: 'ماسات', icon: 'wallet' },
  gold: { label: 'ذهب', icon: 'star' },
  gift: { label: 'هدية', icon: 'gift' },
  frame: { label: 'إطار', icon: 'frame' },
  card: { label: 'بطاقة', icon: 'card' },
  bubble: { label: 'فقاعة', icon: 'chat' },
  entry: { label: 'دخولية', icon: 'play' },
  title: { label: 'لقب', icon: 'star' },
  badge: { label: 'شارة', icon: 'star' },
  crown: { label: 'تاج', icon: 'star' },
  background: { label: 'خلفية', icon: 'image' },
  effect: { label: 'تأثير', icon: 'sparkle' },
  sticker: { label: 'ملصق', icon: 'heart' },
  sound: { label: 'صوت', icon: 'volume' },
  color: { label: 'لون اسم', icon: 'sparkle' },
  box: { label: 'صندوق', icon: 'package' },
  privilege: { label: 'امتياز', icon: 'star' },
};

const ID_STATUS: Record<string, string> = {
  active: 'سارية',
  final: 'نهائية',
  replaced: 'مؤرشفة',
  revoked: 'ملغاة',
};

function RewardChips({ rewards, compact = false }: { rewards: RoyalReward[]; compact?: boolean }) {
  if (!rewards.length) return null;
  return (
    <span className={`royal-reward-chips${compact ? ' is-compact' : ''}`}>
      {rewards.map((reward) => {
        const meta = REWARD_KINDS[reward.kind] ?? { label: reward.kind, icon: 'star' };
        return (
          <span key={reward.id} className={`royal-reward-chip royal-reward-${reward.kind}`}>
            <Icon name={meta.icon} size={11} />
            <span>{reward.name}</span>
            {reward.amount > 0 ? <b>{formatCoins(reward.amount)}</b> : null}
          </span>
        );
      })}
    </span>
  );
}

export default function Royal() {
  const navigate = useNavigate();
  const toast = useToast();
  const { me, refresh } = useAuth();
  const [state, setState] = useState<RoyalState | null>(null);
  const [hall, setHall] = useState<{ top: HallRow[]; palace: PalaceRow[] } | null>(null);
  const [royalIdInput, setRoyalIdInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [palaceUser, setPalaceUser] = useState<string | null>(null);
  const [entryPreview, setEntryPreview] = useState<RoyalState['levelEntries'][number] | null>(null);

  const load = useCallback(async () => {
    const [nextState, nextHall] = await Promise.all([
      api<RoyalState>('/royal'),
      api<{ top: HallRow[]; palace: PalaceRow[] }>('/royal/hall'),
    ]);
    setState(nextState);
    setHall(nextHall);
  }, []);

  useEffect(() => {
    void load().catch((error) => toast.push((error as Error).message, 'error'));
  }, [load, toast]);

  const sendRequest = async () => {
    if (!/^[0-9]{4}$/.test(royalIdInput.trim())) {
      toast.push('أدخل رقماً من 4 أرقام', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/royal/id-request', {
        method: 'POST',
        body: { royalId: royalIdInput.trim() },
      });
      toast.push('تم إرسال طلب الهوية إلى الادمن العام', 'success');
      setRoyalIdInput('');
      await Promise.all([load(), refresh()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const reloadVault = async () => {
    await Promise.all([load(), refresh()]);
  };

  if (!state) {
    return (
      <AppShell title="التميّز الملكي" active="profile">
        <Spinner label="جارٍ التحميل…" />
      </AppShell>
    );
  }

  const color = state.current?.color ?? '#ffd75e';
  const unlocked = state.privileges.filter((item) => item.unlocked);
  const locked = state.privileges.filter((item) => !item.unlocked);
  const rewardMap = new Map(state.levelRewards.map((row) => [row.level, row.rewards]));
  const vaultTotal = state.vault.items.length + state.vault.cosmetics.length;

  return (
    <AppShell
      title="التميّز الملكي"
      active="profile"
      right={
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowRight" size={19} />
        </button>
      }
    >
      <div className="page page-tight royal-page">
        <section className="royal-hero" style={{ ['--royal' as string]: color }}>
          <span className="royal-crown" aria-hidden="true">👑</span>
          <div className="royal-medal-badge">
            <RoyalLevelBadge level={state.level} color={color} size={104} />
            <span className="royal-medal-total">المستوى {state.level} من 50</span>
          </div>
          <h2>{state.current?.nameAr ?? `المستوى ${state.level}`}</h2>
          {state.current?.titleAr ? <span className="royal-title">{state.current.titleAr}</span> : null}
          {state.royalId ? (
            <span className="royal-id">
              <Icon name="card" size={14} /> الهوية الملكية: <b dir="ltr">{state.royalId}</b>
              {state.royalIdFinal ? ' • نهائية' : ''}
            </span>
          ) : null}
          {state.pinned ? <span className="royal-pinned">مستوى مثبّت إدارياً</span> : null}
          <span className="tiny muted">
            {state.reachedAt
              ? `وصلت لهذا المستوى في ${new Date(state.reachedAt).toLocaleDateString('ar-IQ')}`
              : 'مستواك الحالي مسجّل في النظام'}
            {' • '}دورة تنتهي في {new Date(`${state.cycleEnd}T00:00:00Z`).toLocaleDateString('ar-IQ')}
          </span>

          <div className="royal-progress">
            <div className="royal-progress-track">
              <div
                className="royal-progress-fill"
                style={{ width: `${Math.round(state.progress * 100)}%` }}
              />
            </div>
            {state.next ? (
              state.calcMode === 'separate' &&
              state.nextNeeds &&
              (state.nextNeeds.recharge > 0 || state.nextNeeds.consumption > 0) ? (
                <span className="tiny">
                  المستوى التالي: {state.next.nameAr} • يتبقى{' '}
                  {formatCoins(state.nextNeeds.recharge)} شحناً و{' '}
                  {formatCoins(state.nextNeeds.consumption)} استهلاكاً
                </span>
              ) : (
                <span className="tiny">
                  المستوى التالي: {state.next.nameAr} • يتبقى {formatCoins(state.remaining)} ماسة
                </span>
              )
            ) : (
              <span className="tiny">وصلت لأعلى مستوى ملكي 🎉</span>
            )}
          </div>
        </section>

        <div className="royal-stats">
          <div className="royal-stat">
            <span className="tiny muted">إجمالي الشحن المؤكد</span>
            <b>{formatCoins(state.totals.recharge)}</b>
          </div>
          <div className="royal-stat">
            <span className="tiny muted">إجمالي الاستهلاك المؤكد</span>
            <b>{formatCoins(state.totals.consumption)}</b>
          </div>
          <div className="royal-stat">
            <span className="tiny muted">الإجمالي المؤهل</span>
            <b>{formatCoins(state.totals.total)}</b>
          </div>
        </div>

        <div className="royal-actions">
          <button type="button" className="btn btn-primary" onClick={() => setVaultOpen(true)}>
            <Icon name="package" size={16} /> خزانة الامتيازات ({vaultTotal})
          </button>
          {state.level >= 50 && me ? (
            <button type="button" className="btn btn-ghost" onClick={() => setPalaceUser(me.user.id)}>
              <Icon name="star" size={16} /> قصري الملكي
            </button>
          ) : null}
        </div>

        <section className="card royal-reward-card">
          <div className="section-head">
            <div>
              <h2 style={{ fontSize: 15 }}>مكافأة مستواك الحالي</h2>
              <span className="tiny muted">تُضاف تلقائياً إلى محفظتك وخزانتك</span>
            </div>
            <span className="pill">المستوى {state.level}</span>
          </div>
          {state.currentRewards.length ? (
            <RewardChips rewards={state.currentRewards} />
          ) : (
            <span className="tiny muted">لا مكافآت مسجّلة لهذا المستوى بعد</span>
          )}
          {state.next ? (
            <div className="royal-next-reward">
              <span className="tiny muted">المكافأة القادمة — المستوى {state.next.level}</span>
              {state.nextRewards.length ? (
                <RewardChips rewards={state.nextRewards} compact />
              ) : (
                <span className="tiny muted">—</span>
              )}
            </div>
          ) : null}
        </section>

        {state.level >= 50 ? (
          <section className="card royal-request">
            <div className="section-head">
              <div>
                <h2 style={{ fontSize: 15 }}>هوية الإمبراطور</h2>
                <span className="tiny muted">
                  {state.royalIdFinal
                    ? 'هويتك الملكية نهائية وثابتة — لا يمكن تغييرها'
                    : 'اختر رقماً من 4 أرقام ويراجعه الادمن العام'}
                </span>
              </div>
            </div>
            {state.royalIdFinal ? (
              <div className="royal-pending">
                <Icon name="checkCheck" size={16} /> الهوية النهائية: <b dir="ltr">{state.royalId}</b>
              </div>
            ) : state.pendingRequest ? (
              <div className="royal-pending">
                <Icon name="clock" size={16} /> طلبك <b dir="ltr">{state.pendingRequest.royalId}</b> قيد
                المراجعة
              </div>
            ) : (
              <div className="inline" style={{ gap: 8 }}>
                <input
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="0000"
                  value={royalIdInput}
                  onChange={(event) => setRoyalIdInput(event.target.value.replace(/[^0-9]/g, ''))}
                />
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void sendRequest()}>
                  إرسال الطلب
                </button>
              </div>
            )}
          </section>
        ) : null}

        <section className="stack">
          <div className="section-head">
            <h2>الامتيازات الملكية</h2>
            <span className="tiny muted">
              {unlocked.length} / {state.privileges.length}
            </span>
          </div>
          <div className="royal-priv-grid">
            {[...unlocked, ...locked].map((item) => (
              <div
                key={item.key}
                className={`royal-priv${item.unlocked ? ' unlocked' : ''}`}
                title={item.description}
              >
                <span className="royal-priv-icon">
                  <Icon name={PRIV_ICONS[item.kind] ?? 'star'} size={17} />
                </span>
                <b>{item.nameAr}</b>
                <span className="tiny muted">
                  {item.unlocked ? 'مفتوح' : `يفتح في المستوى ${item.level}`}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>كل المستويات</h2>
            <span className="tiny muted">
              {state.level} / {state.levels.length}
            </span>
          </div>
          <div className="royal-level-list">
            {state.levels.map((row) => {
              const owned = state.level >= row.level;
              const rowPrivs = state.privileges.filter((item) => item.level === row.level);
              const rowGifts = state.levelGifts.filter((gift) => gift.minRoyalLevel === row.level);
              const rowRewards = rewardMap.get(row.level) ?? [];
              const rowEntry = state.levelEntries.find((item) => item.level === row.level);
              return (
                <div
                  key={row.level}
                  className={`royal-level-row${owned ? ' is-owned' : ''}${
                    row.level === state.level ? ' is-current' : ''
                  }`}
                  style={{ ['--royal' as string]: row.color }}
                >
                  <RoyalLevelBadge level={row.level} color={row.color} size={46} locked={!owned} />
                  <div className="royal-level-main">
                    <b>{row.nameAr}</b>
                    {row.titleAr && row.titleAr !== row.nameAr ? (
                      <span className="tiny muted">{row.titleAr}</span>
                    ) : null}
                    <RewardChips rewards={rowRewards} compact />
                    {rowPrivs.length || rowGifts.length || rowEntry ? (
                      <span className="royal-level-chips">
                        {rowEntry ? (
                          <button
                            type="button"
                            className={`royal-level-entry${rowEntry.equipped ? ' is-on' : ''}`}
                            onClick={() => setEntryPreview(rowEntry)}
                          >
                            <Icon name="play" size={11} /> دخولية المستوى
                          </button>
                        ) : null}
                        {rowPrivs.map((item) => (
                          <span key={item.key} className="royal-level-chip">
                            <Icon name={PRIV_ICONS[item.kind] ?? 'star'} size={11} /> {item.nameAr}
                          </span>
                        ))}
                        {rowGifts.map((gift) => (
                          <span key={gift.id} className="royal-level-gift">
                            {gift.coverUrl ? (
                              <img src={assetUrl(gift.coverUrl)} alt="" loading="lazy" decoding="async" />
                            ) : (
                              <Icon name="gift" size={11} />
                            )}
                            {gift.name}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </div>
                  <div className="royal-level-side">
                    <span className="tiny">{formatCoins(row.requiredDiamonds)} 💎</span>
                    {row.idDigits ? (
                      <span className="tiny muted">هوية {row.idDigits} أرقام</span>
                    ) : null}
                    <span className={`royal-level-state${owned ? ' is-owned' : ''}`}>
                      {row.level === state.level ? 'مستواك' : owned ? 'مفتوح' : 'مغلق'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>سجل المكافآت</h2>
            <span className="tiny muted">{state.claims.length} مكافأة مستلمة</span>
          </div>
          <div className="royal-history">
            {state.claims.slice(0, 20).map((claim) => {
              const meta = REWARD_KINDS[claim.kind] ?? { label: claim.kind, icon: 'star' };
              return (
                <div key={claim.id} className="royal-history-row">
                  <span className="royal-history-level">
                    <Icon name={meta.icon} size={14} />
                  </span>
                  <span className="royal-history-main">
                    <b>{claim.name}</b>
                    <span className="tiny muted">
                      المستوى {claim.level}
                      {claim.amount ? ` • ${formatCoins(claim.amount)}` : ''} •{' '}
                      {new Date(claim.createdAt).toLocaleDateString('ar-IQ')}
                    </span>
                  </span>
                  <span className="pill tiny">{claim.grantedBy === 'admin' ? 'إدارية' : 'تلقائية'}</span>
                </div>
              );
            })}
            {state.claims.length === 0 ? (
              <span className="tiny muted center">لا مكافآت بعد — مكافأة المستوى 1 تصلك عند أول فتح</span>
            ) : null}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>سجل الهويات الملكية</h2>
            <span className="tiny muted">أرشيف لا يُحذف</span>
          </div>
          <div className="royal-history">
            {state.idHistory.map((row) => (
              <div key={row.id} className="royal-history-row">
                <span className="royal-history-level royal-history-id" dir="ltr">
                  {row.royalId}
                </span>
                <span className="royal-history-main">
                  <b>{ID_STATUS[row.status] ?? row.status}</b>
                  <span className="tiny muted">
                    المستوى {row.level ?? '—'} •{' '}
                    {new Date(row.createdAt).toLocaleDateString('ar-IQ')}
                  </span>
                </span>
              </div>
            ))}
            {state.idHistory.length === 0 ? (
              <span className="tiny muted center">لم تُصدر لك هوية ملكية بعد</span>
            ) : null}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>لوحة الشرف</h2>
            <span className="tiny muted">أعلى 50</span>
          </div>
          <div className="royal-hall">
            {(hall?.top ?? []).map((row) => (
              <button
                key={row.userId}
                type="button"
                className="royal-hall-row"
                onClick={() => navigate(`/u/${row.userId}`)}
              >
                <span className="royal-hall-rank">{row.rank}</span>
                <Avatar user={{ displayName: row.displayName, avatarUrl: row.avatarUrl }} size={34} />
                <span className="royal-hall-main">
                  <b style={{ color: row.color ?? undefined }}>{row.displayName}</b>
                  <span className="tiny muted">
                    {row.titleAr ?? row.levelName ?? ''} {row.royalId ? `• ID ${row.royalId}` : ''}
                    {` • ${row.rewardsCount} مكافأة`}
                  </span>
                </span>
                <RoyalLevelBadge level={row.level} color={row.color} size={30} />
              </button>
            ))}
            {hall && hall.top.length === 0 ? (
              <span className="tiny muted center">لا يوجد أصحاب مستويات بعد</span>
            ) : null}
          </div>
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>القصر الملكي</h2>
            <span className="tiny muted">أصحاب المستوى 50</span>
          </div>
          {hall && hall.palace.length ? (
            <div className="royal-palace">
              {hall.palace.map((row) => (
                <PalaceEmperorCard
                  key={row.userId}
                  name={row.displayName}
                  avatarUrl={row.avatarUrl}
                  royalId={row.royalId}
                  title={row.titleAr}
                  onClick={() => setPalaceUser(row.userId)}
                />
              ))}
            </div>
          ) : (
            <span className="tiny muted center">القصر بانتظار أول إمبراطور 👑</span>
          )}
        </section>

        <section className="stack">
          <div className="section-head">
            <h2>سجل الترقيات</h2>
            <span className="tiny muted">دورة {state.cycleDays} يوم</span>
          </div>
          <div className="royal-history">
            {state.history.map((row) => (
              <div key={row.id} className="royal-history-row">
                <span className="royal-history-level">{row.level}</span>
                <span className="royal-history-main">
                  <b>{SOURCE_LABELS[row.source] ?? row.source}</b>
                  <span className="tiny muted">
                    {row.previousLevel ? `من المستوى ${row.previousLevel} • ` : ''}
                    {new Date(row.createdAt).toLocaleDateString('ar-IQ')}
                  </span>
                </span>
              </div>
            ))}
            {state.history.length === 0 ? (
              <span className="tiny muted center">لا ترقيات بعد — اشحن واستهلك للترقية</span>
            ) : null}
          </div>
        </section>
      </div>

      <RoyalVault
        open={vaultOpen}
        onClose={() => setVaultOpen(false)}
        vault={state.vault}
        onReload={reloadVault}
      />
      <RoyalPalaceSheet
        open={Boolean(palaceUser)}
        onClose={() => setPalaceUser(null)}
        userId={palaceUser}
      />
      <Sheet
        open={Boolean(entryPreview)}
        onClose={() => setEntryPreview(null)}
        title={entryPreview?.name}
        center
      >
        {entryPreview ? (
          <div className="stack center-col" style={{ gap: 12 }}>
            <CosmeticPreview
              cosmetic={{
                id: entryPreview.id,
                design: entryPreview.design,
                kind: 'design',
                imageUrl: null,
                rarity: entryPreview.rarity,
                name: entryPreview.name,
              }}
              category="entry"
              sampleName={me?.user.displayName ?? 'أنت'}
            />
            <span className="tiny muted">تظهر بملء الشاشة عند دخولك الغرفة</span>
            {entryPreview.owned ? (
              <span className="pill pill-green">تملكها — المستوى {entryPreview.level}</span>
            ) : (
              <span className="pill rarity-vip">تُفتح في المستوى الملكي {entryPreview.level}</span>
            )}
          </div>
        ) : null}
      </Sheet>
    </AppShell>
  );
}
