import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Avatar, EmptyState, formatCoins, formatCoinsCompact, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import type { FrameInfo } from '../components/AvatarFrame';
import { CosmeticPreview, LookMedia, type CosmeticCategory, type CosmeticInfo } from '../components/Cosmetics';

interface FrameItem {
  id: string;
  slug: string;
  name: string;
  nameEn: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
  price: number;
  currency: 'diamond' | 'gold';
  rarity: string;
  durationDays: number;
  isRare: boolean;
  category: CosmeticCategory;
  /** 0 = anyone, 1..5 = needs an active VIP of that tier. */
  minVip: number;
  owned: boolean;
  expiresAt: string | null;
  equipped: boolean;
  description: string;
  tier: string;
  /** Royal level that unlocks an exclusive entry. */
  royalLevel?: number | null;
  mediaType: 'design' | 'image' | 'video';
  videoUrl: string | null;
  videoPosterUrl: string | null;
  videoDurationSeconds: number;
  videoLoop: boolean;
  videoSound: boolean;
}

type Tab = 'all' | 'owned' | 'locked' | 'rare';
type CategoryKey = 'all' | CosmeticCategory | 'premium' | 'premium_frames';

interface PremiumIdItem {
  id: string;
  code: string;
  price: number;
  mine: boolean;
}

/** Every section of «مركز المظاهر والدخوليات». */
const CATEGORIES: { key: CategoryKey; ar: string; en: string }[] = [
  { key: 'all', ar: 'الكل', en: 'All' },
  { key: 'profile_entry', ar: 'دخوليات الملف', en: 'Profile entries' },
  { key: 'entry', ar: 'دخوليات الغرف', en: 'Room entries' },
  { key: 'namecard', ar: 'البطاقات', en: 'Cards' },
  { key: 'bubble', ar: 'الفقاعات', en: 'Bubbles' },
  { key: 'frame', ar: 'الإطارات', en: 'Frames' },
  { key: 'premium_frames', ar: 'الإطارات الفاخرة', en: 'Premium frames' },
  { key: 'royal_frame', ar: 'إطارات الأيدي والملكية', en: 'Royal frames' },
  { key: 'profile_bg', ar: 'خلفيات الملف', en: 'Profile backgrounds' },
  { key: 'card_bg', ar: 'خلفيات البطاقات', en: 'Card backgrounds' },
  { key: 'title', ar: 'الألقاب', en: 'Titles' },
  { key: 'name_style', ar: 'ألوان الأسماء', en: 'Name styles' },
  { key: 'id', ar: 'المعرّفات', en: 'ID badges' },
  { key: 'entry_effect', ar: 'تأثيرات الدخول', en: 'Entry effects' },
  { key: 'gift_effect', ar: 'تأثيرات الهدايا', en: 'Gift effects' },
  { key: 'visual_effect', ar: 'مؤثرات بصرية', en: 'Visual effects' },
  { key: 'badge', ar: 'الشارات', en: 'Badges' },
  { key: 'crown', ar: 'التيجان', en: 'Crowns' },
  { key: 'premium', ar: 'المعرّفات المميزة', en: 'Premium IDs' },
];

function frameInfoOf(frame: FrameItem): CosmeticInfo {
  return {
    id: frame.id,
    design: frame.design,
    kind: frame.kind,
    imageUrl: frame.imageUrl,
    rarity: frame.rarity,
    name: frame.name,
    videoUrl: frame.videoUrl,
    videoPosterUrl: frame.videoPosterUrl,
    videoDurationSeconds: frame.videoDurationSeconds,
    videoLoop: frame.videoLoop,
    videoSound: frame.videoSound,
  };
}

export default function Frames() {
  const { t, lang } = useI18n();
  const { me, refresh } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [frames, setFrames] = useState<FrameItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('all');
  const [category, setCategory] = useState<CategoryKey>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tryFrame, setTryFrame] = useState<FrameItem | null>(null);
  const [premiumIds, setPremiumIds] = useState<PremiumIdItem[]>([]);

  const load = useCallback(async () => {
    try {
      const [response, premium] = await Promise.all([
        api<{ frames: FrameItem[] }>('/frames'),
        api<{ ids: PremiumIdItem[] }>('/frames/premium-ids'),
      ]);
      setFrames(response.frames);
      setPremiumIds(premium.ids);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const rarityLabel = (rarity: string) => t(`rarity${rarity.charAt(0).toUpperCase()}${rarity.slice(1)}`);
  const myVipTier = me?.vip?.tier ?? 0;
  const vipBlocked = (frame: FrameItem) => frame.minVip > 0 && myVipTier < frame.minVip;

  const buy = async (frame: FrameItem) => {
    setBusyId(frame.id);
    try {
      await api(`/frames/${frame.id}/buy`, { method: 'POST' });
      toast.push(t('frameBought'), 'success');
      await Promise.all([load(), refresh()]);
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast.push(
        code === 'already_owned'
          ? t('frameAlreadyOwned')
          : code === 'vip_required'
            ? t('vipRequiredHint')
            : (error as Error).message,
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const equip = async (frame: FrameItem) => {
    setBusyId(frame.id);
    try {
      await api(`/frames/${frame.id}/equip`, { method: 'POST' });
      toast.push(t('frameEquipped'), 'success');
      await Promise.all([load(), refresh()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const unequip = async (frame: FrameItem) => {
    setBusyId('unequip');
    try {
      await api('/frames/unequip', { method: 'POST', body: { category: frame.category } });
      toast.push(t('frameRemoved'), 'success');
      await Promise.all([load(), refresh()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const buyPremiumId = async (item: PremiumIdItem) => {
    setBusyId(item.id);
    try {
      const response = await api<{ code: string }>(`/frames/premium-ids/${item.id}/buy`, { method: 'POST' });
      toast.push(`${t('premiumIdBought')} — #${response.code}`, 'success');
      await Promise.all([load(), refresh()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  /** Owned and locked looks are always shown as two clear sections. */
  const groups = useMemo(() => {
    if (category === 'premium') return [] as { key: string; label: string; items: FrameItem[] }[];
    // «الإطارات الفاخرة»: the animated premium frames, grouped by rarity.
    if (category === 'premium_frames') {
      const premium = frames.filter((frame) => (frame.design ?? '').startsWith('premium-'));
      const order = ['vip', 'legendary', 'epic', 'rare', 'common'];
      const labels: Record<string, string> = {
        vip: lang === 'ar' ? 'ملكية VIP' : 'VIP',
        legendary: lang === 'ar' ? 'أسطورية' : 'Legendary',
        epic: lang === 'ar' ? 'ملحمية' : 'Epic',
        rare: lang === 'ar' ? 'نادرة' : 'Rare',
        common: lang === 'ar' ? 'عادية' : 'Common',
      };
      return order
        .map((rarity) => ({
          key: `premium-${rarity}`,
          label: labels[rarity],
          items: premium.filter((frame) => frame.rarity === rarity),
        }))
        .filter((group) => group.items.length > 0);
    }
    const inCategory = (frame: FrameItem) =>
      category === 'all' || (frame.category ?? 'frame') === category;
    const rare = (frame: FrameItem) =>
      frame.isRare || frame.rarity === 'vip' || frame.rarity === 'legendary';
    const base = frames.filter(inCategory);
    if (tab === 'owned') {
      return [{ key: 'owned', label: lang === 'ar' ? 'مظاهري التي أملكها' : 'Owned', items: base.filter((f) => f.owned) }];
    }
    if (tab === 'locked') {
      return [{ key: 'locked', label: lang === 'ar' ? 'مظاهر مقفلة' : 'Locked', items: base.filter((f) => !f.owned) }];
    }
    if (tab === 'rare') {
      return [{ key: 'rare', label: lang === 'ar' ? 'مظاهر نادرة' : 'Rare', items: base.filter(rare) }];
    }
    return [
      { key: 'owned', label: lang === 'ar' ? 'المظاهر التي تملكها' : 'Your looks', items: base.filter((f) => f.owned) },
      { key: 'locked', label: lang === 'ar' ? 'المظاهر المقفلة' : 'Locked looks', items: base.filter((f) => !f.owned) },
    ];
  }, [frames, tab, category, lang]);
  const hasAny = groups.some((group) => group.items.length > 0);

  const sample = (frame: FrameInfo | null) => ({
    displayName: me?.user.displayName ?? '',
    avatarUrl: me?.user.avatarUrl ?? null,
    frame,
  });

  return (
    <AppShell
      title={lang === 'ar' ? 'مظاهري' : 'My looks'}
      subtitle={lang === 'ar' ? 'مركز المظاهر والدخوليات VIP' : 'Looks & VIP entries center'}
      active="profile"
      right={
        <div className="inline">
          <span className="pill pill-green">
            <Icon name="coins" size={12} /> {formatCoinsCompact(me?.wallet.balance ?? 0)}
          </span>
          <span className="pill rarity-legendary">
            <Icon name="crown" size={12} /> {formatCoinsCompact(me?.wallet.gold ?? 0)}
          </span>
          <button className="icon-btn" onClick={() => navigate(-1)} aria-label="back">
            <Icon name="arrowRight" size={19} />
          </button>
        </div>
      }
    >
      <div className="page page-tight">
        <div className="hscroll store-cats">
          {CATEGORIES.map((item) => (
            <button
              key={item.key}
              className={`chip ${category === item.key ? 'chip-on' : ''}`}
              onClick={() => setCategory(item.key)}
            >
              {lang === 'ar' ? item.ar : item.en}
            </button>
          ))}
        </div>

        <div className="tabs">
          {(['all', 'owned', 'locked', 'rare'] as Tab[]).map((item) => (
            <button key={item} className={`tab ${tab === item ? 'active' : ''}`} onClick={() => setTab(item)}>
              {item === 'all'
                ? t('all')
                : item === 'owned'
                  ? lang === 'ar'
                    ? 'أملكها'
                    : 'Owned'
                  : item === 'locked'
                    ? lang === 'ar'
                      ? 'مقفلة'
                      : 'Locked'
                    : t('rareFrames')}
            </button>
          ))}
        </div>

        {loading ? (
          <Spinner label={t('loading')} />
        ) : category === 'premium' ? (
          premiumIds.length === 0 ? (
            <EmptyState icon="sparkle" title={t('premiumIdEmpty')} />
          ) : (
            <div className="frames-grid">
              {premiumIds.map((item) => (
                <div key={item.id} className={`premium-id-card ${item.mine ? 'on' : ''}`}>
                  <span className="premium-id-code">#{item.code}</span>
                  <span className="frame-price">
                    {item.price > 0 ? (
                      <>
                        <Icon name="coins" size={13} /> {formatCoins(item.price)}
                      </>
                    ) : (
                      <span className="pill pill-green" style={{ fontSize: 10 }}>
                        {t('freeFrame')}
                      </span>
                    )}
                  </span>
                  {item.mine ? (
                    <span className="pill pill-green" style={{ fontSize: 10 }}>
                      {t('premiumIdOwned')}
                    </span>
                  ) : (
                    <button
                      className="btn btn-primary btn-xs grow"
                      disabled={busyId === item.id}
                      onClick={() => void buyPremiumId(item)}
                    >
                      {item.price > 0 ? t('buy') : t('getFree')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )
        ) : !hasAny ? (
          <EmptyState icon="sparkle" title={tab === 'owned' ? t('noOwnedFrames') : t('noFrames')} />
        ) : (
          groups
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <div key={group.key} className="stack" style={{ gap: 8 }}>
                <div className="section-head">{group.label}</div>
                <div className="frames-grid">
            {group.items.map((frame) => (
              <div key={frame.id} className={`frame-card ${frame.equipped ? 'on' : ''}`}>
                <div className="frame-preview">
                  {frame.category === 'frame' ? (
                    <Avatar user={sample(frameInfoOf(frame))} size={82} />
                  ) : (
                    <CosmeticPreview
                      cosmetic={frameInfoOf(frame)}
                      category={frame.category}
                      sampleName={me?.user.displayName ?? ''}
                      avatarUrl={me?.user.avatarUrl ?? null}
                    />
                  )}
                </div>
                <div className="frame-name">{lang === 'ar' ? frame.name : frame.nameEn || frame.name}</div>
                <div className="inline" style={{ gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                  <span className={`pill rarity-${frame.rarity}`} style={{ fontSize: 10 }}>
                    {rarityLabel(frame.rarity)}
                  </span>
                  {frame.minVip > 0 ? (
                    <span className={`pill ${vipBlocked(frame) ? 'pill-red' : 'rarity-vip'}`} style={{ fontSize: 10 }}>
                      <Icon name={vipBlocked(frame) ? 'lock' : 'sparkle'} size={10} /> VIP {frame.minVip}
                    </span>
                  ) : null}
                  <span className="tiny muted">
                    {frame.durationDays > 0 ? `${frame.durationDays} ${t('days')}` : t('permanent')}
                  </span>
                </div>
                <div className="frame-price">
                  {frame.price > 0 ? (
                    <>
                      <Icon name={frame.currency === 'gold' ? 'crown' : 'coins'} size={13} />{' '}
                      {formatCoins(frame.price)}{' '}
                      <span className="tiny muted">{frame.currency === 'gold' ? 'ذهب' : 'ألماس'}</span>
                    </>
                  ) : frame.tier === 'exclusive' ? (
                    <span className="pill rarity-vip" style={{ fontSize: 10 }}>
                      حصري
                    </span>
                  ) : (
                    <span className="pill pill-green" style={{ fontSize: 10 }}>
                      {t('freeFrame')}
                    </span>
                  )}
                </div>
                <div className="frame-actions">
                  {frame.equipped ? (
                    <button className="btn btn-outline btn-xs grow" disabled={busyId === 'unequip'} onClick={() => void unequip(frame)}>
                      {t('unequip')}
                    </button>
                  ) : frame.owned ? (
                    <button className="btn btn-primary btn-xs grow" disabled={busyId === frame.id} onClick={() => void equip(frame)}>
                      {t('equip')}
                    </button>
                  ) : frame.tier === 'exclusive' ? (
                    <button className="btn btn-outline btn-xs grow" disabled>
                      {frame.royalLevel ? `يفتح في المستوى الملكي ${frame.royalLevel}` : 'يُمنح من الإدارة'}
                    </button>
                  ) : (
                    <button
                      className="btn btn-primary btn-xs grow"
                      disabled={busyId === frame.id || vipBlocked(frame)}
                      onClick={() => void buy(frame)}
                    >
                      {vipBlocked(frame)
                        ? `${t('vipRequired')} ${frame.minVip}`
                        : frame.price > 0
                          ? t('buy')
                          : t('getFree')}
                    </button>
                  )}
                  <button className="btn btn-ghost btn-xs" onClick={() => setTryFrame(frame)}>
                    {t('tryFrame')}
                  </button>
                </div>
                {frame.equipped ? (
                  <span className="frame-equipped-badge">
                    <Icon name="check" size={11} /> {t('equipped')}
                  </span>
                ) : null}
              </div>
            ))}
                </div>
              </div>
            ))
        )}
      </div>

      <Sheet open={Boolean(tryFrame)} onClose={() => setTryFrame(null)} title={tryFrame?.name} center>
        {tryFrame ? (
          <div className="stack center-col" style={{ gap: 14 }}>
            {tryFrame.videoUrl || tryFrame.imageUrl ? (
              <div className="look-preview" style={{ width: '100%' }}>
                <LookMedia cosmetic={frameInfoOf(tryFrame)} className="look-preview-media" />
              </div>
            ) : null}
            {tryFrame.category === 'frame' ? (
              <Avatar user={sample(frameInfoOf(tryFrame))} size={132} />
            ) : (
              <CosmeticPreview
                cosmetic={frameInfoOf(tryFrame)}
                category={tryFrame.category}
                sampleName={me?.user.displayName ?? ''}
                avatarUrl={me?.user.avatarUrl ?? null}
              />
            )}
            {tryFrame.description ? <span className="tiny muted">{tryFrame.description}</span> : null}
            {tryFrame.category === 'entry' || tryFrame.category === 'profile_entry' ? (
              <span className="tiny muted">
                {lang === 'ar' ? 'تظهر بملء الشاشة عند الدخول' : 'Plays full screen on entry'}
              </span>
            ) : null}
            <span className="tiny muted">{t('tryFrameHint')}</span>
            {tryFrame.equipped ? (
              <span className="pill pill-green">{t('equipped')}</span>
            ) : tryFrame.owned ? (
              <button className="btn btn-primary btn-block" onClick={() => void equip(tryFrame).then(() => setTryFrame(null))}>
                {t('equip')}
              </button>
            ) : tryFrame.tier === 'exclusive' ? (
              <span className="pill rarity-vip">
                <Icon name="lock" size={11} />{' '}
                {tryFrame.royalLevel
                  ? `يفتح في المستوى الملكي ${tryFrame.royalLevel}`
                  : 'يُمنح من الإدارة'}
              </span>
            ) : (
              <>
                {tryFrame.minVip > 0 ? (
                  <span className={`pill ${vipBlocked(tryFrame) ? 'pill-red' : 'rarity-vip'}`}>
                    <Icon name={vipBlocked(tryFrame) ? 'lock' : 'sparkle'} size={11} /> {t('vipRequired')}{' '}
                    {tryFrame.minVip}
                  </span>
                ) : null}
                <button
                  className="btn btn-primary btn-block"
                  disabled={vipBlocked(tryFrame)}
                  onClick={() => void buy(tryFrame).then(() => setTryFrame(null))}
                >
                  {tryFrame.price > 0
                    ? `${t('buy')} • ${formatCoins(tryFrame.price)} ${tryFrame.currency === 'gold' ? 'ذهب' : t('coins')}`
                    : t('getFree')}
                </button>
              </>
            )}
          </div>
        ) : null}
      </Sheet>
    </AppShell>
  );
}
