/**
 * Royal profile screen — laid out in the reference order:
 * top bar (settings + Yalla Phone wordmark + position) → avatar with the VIP
 * frame → the four account counters (visitors, fans, following, friends) →
 * Diamond & Gold cards → VIP card with its real progress → «الوظائف شائعة
 * الاستخدام» grid → the detailed counters and the profile actions.
 *
 * Every figure comes from the signed-in account (`/auth/me` + `/users/:id`) and
 * the tiles come from `GET /api/profile/functions`. Nothing here writes a
 * balance: the Diamond and Gold cards only display `me.wallet`.
 */
import { useState } from 'react';
import type { Me } from '../../lib/auth';
import { assetUrl } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, formatCoins, formatCoinsCompact, Icon, useToast } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import { LookMedia, NameCard } from '../Cosmetics';
import { rankName } from '../RankBadge';
import { LevelBadge, formatXp } from '../ProgressionBadges';
import { GenderBadge } from '../GenderPicker';
import { PrimaryBadgeChip } from '../badges/PrimaryBadgeChip';
import { countryFlag, countryName } from '../../lib/countries';
import { useRoyalTiers } from '../../lib/royalTiers';
import { RoyalCrown } from '../RoyalCrown';
import { RoyalBadge } from '../RoyalBadge';
import { RoyalCrownSheet } from '../RoyalCrownSheet';
import { ProfileFunctions, type ProfileFunction } from './ProfileFunctions';
import { RoyalPointsCard } from './RoyalPointsCard';
import {
  CrownSvg,
  EditSvg,
  GiftSvg,
  TrophySvg,
  WalletSvg,
  WingsSvg,
} from './RoyalArt';

export interface ProfileStats {
  counts: { friends: number; followers: number; following: number; rooms?: number; visitors?: number };
  earnings: { total: number; calls: number } | null;
  gifts?: { count: number; coins: number; sent?: number };
  invites?: { joins: number; earned: number } | null;
}

export type ConnectionKind = 'followers' | 'following' | 'friends';

/** A profile shortcut rendered below the function grid. */
export interface ProfileSectionLink {
  key: string;
  label: string;
  icon: string;
  tone: string;
  onClick: () => void;
}

export function ProfileHero({
  me,
  stats,
  sections = [],
  functions = [],
  onSettings,
  onCustomize,
  onEdit,
  onWallet,
  onGold,
  onGifts,
  onAchievements,
  onRooms,
  onConnections,
  onInvites,
}: {
  me: Me;
  stats: ProfileStats | null;
  sections?: ProfileSectionLink[];
  functions?: ProfileFunction[];
  onSettings: () => void;
  onCustomize: () => void;
  onEdit: () => void;
  onWallet: () => void;
  onGold: () => void;
  onGifts: () => void;
  onAchievements: () => void;
  onRooms: () => void;
  onConnections: (kind: ConnectionKind) => void;
  onInvites: () => void;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  /* تاج الرويال: المستوى الحقيقي من الخادم، والضغط عليه يفتح خانه التاج. */
  const royal = useRoyalTiers();
  const [crownOpen, setCrownOpen] = useState(false);
  /* Wings, halo and aura belong to the royal administration identity only and
     are switched on per position from the admin panel («المؤثرات»). */
  const showEffects = Boolean(me.adminLook?.effectsEnabled);
  /* Looks the member equipped from «مظاهري» (profile background, crown, royal
     ring, badge, name colour and title). Every one is owned + unexpired on the
     server; here we only draw it. */
  const look = me.cosmetics ?? {};
  const profileBg = look.profile_bg;
  const crownLook = look.crown;
  const ringLook = look.royal_frame;
  const badgeLook = look.badge;
  const nameStyle = look.name_style;
  const cardBg = look.card_bg;
  const visualFx = look.visual_effect;
  const wornTitle = look.title?.name || me.user.title || null;

  const level = me.level?.level ?? 1;
  const xp = me.level?.xp ?? 0;
  const position = me.adminLook?.label || (me.rank ? rankName(me.rank, lang) : '');
  const title =
    position ||
    (me.vip ? (lang === 'ar' ? me.vip.titleAr : me.vip.titleEn || me.vip.titleAr) : '') ||
    t('royalMember');
  const joined = me.user.createdAt
    ? new Date(me.user.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-IQ' : 'en-GB', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : '';

  const copyId = async () => {
    const value = me.user.username;
    try {
      await navigator.clipboard.writeText(value);
      toast.push(t('copied'), 'success');
    } catch {
      const field = document.createElement('textarea');
      field.value = value;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      document.execCommand('copy');
      field.remove();
      toast.push(t('copied'), 'success');
    }
  };

  /* VIP progress is the real subscription window: days left of the tier's own
     duration. The tier and the expiry come from the server; nothing is faked. */
  const vip = me.vip;
  const vipTotalDays = vip?.durationDays && vip.durationDays > 0 ? vip.durationDays : 30;
  const vipDaysLeft = vip?.expiresAt
    ? Math.max(0, Math.ceil((new Date(vip.expiresAt).getTime() - Date.now()) / 86_400_000))
    : null;
  const vipPercent = vip
    ? vipDaysLeft === null
      ? 100
      : Math.max(2, Math.min(100, Math.round((vipDaysLeft / vipTotalDays) * 100)))
    : 0;
  const vipExpiry = vip?.expiresAt
    ? new Date(vip.expiresAt).toLocaleDateString(lang === 'ar' ? 'ar-IQ' : 'en-GB', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
    : '';

  const topStats: { key: string; label: string; value: number; icon: string; onClick: () => void }[] = [
    {
      key: 'visitors',
      label: lang === 'ar' ? 'تاريخ الزوار' : 'Visitors',
      value: stats?.counts.visitors ?? 0,
      icon: 'eye',
      onClick: () => onConnections('followers'),
    },
    {
      key: 'followers',
      label: lang === 'ar' ? 'معجب' : 'Fans',
      value: stats?.counts.followers ?? 0,
      icon: 'users',
      onClick: () => onConnections('followers'),
    },
    {
      key: 'following',
      label: lang === 'ar' ? 'تابع' : 'Following',
      value: stats?.counts.following ?? 0,
      icon: 'user',
      onClick: () => onConnections('following'),
    },
    {
      key: 'friends',
      label: t('friendsCount'),
      value: stats?.counts.friends ?? 0,
      icon: 'heart',
      onClick: () => onConnections('friends'),
    },
  ];

  const counters: {
    key: string;
    label: string;
    value: number;
    icon: string;
    tone: string;
    compact?: boolean;
    onClick: () => void;
  }[] = [
    {
      key: 'sent',
      label: t('giftsSent'),
      value: stats?.gifts?.sent ?? 0,
      icon: 'gift',
      tone: 'rose',
      onClick: onGifts,
    },
    {
      key: 'received',
      label: t('receivedGifts'),
      value: stats?.gifts?.count ?? 0,
      icon: 'gift',
      tone: 'gold',
      onClick: onGifts,
    },
    {
      key: 'rooms',
      label: t('roomsCount'),
      value: stats?.counts.rooms ?? 0,
      icon: 'home',
      tone: 'violet',
      onClick: onRooms,
    },
    {
      key: 'earnings',
      label: t('earnings'),
      value: stats?.earnings?.total ?? 0,
      icon: 'wallet',
      tone: 'gold',
      compact: true,
      onClick: onWallet,
    },
    {
      key: 'calls',
      label: t('calls'),
      value: stats?.earnings?.calls ?? 0,
      icon: 'phone',
      tone: 'blue',
      onClick: onWallet,
    },
    {
      key: 'invites',
      label: t('invites'),
      value: stats?.invites?.joins ?? 0,
      icon: 'users',
      tone: 'pink',
      onClick: onInvites,
    },
  ];

  return (
    <section className={`rp-shell rpv2${me.adminLook ? ' is-admin' : ''}`}>
      {profileBg ? (
        <span className="rp-look-bg" aria-hidden="true">
          <LookMedia cosmetic={profileBg} />
        </span>
      ) : null}
      {visualFx ? (
        <span className="rp-look-fx" aria-hidden="true">
          <LookMedia cosmetic={visualFx} />
        </span>
      ) : null}
      {showEffects ? <span className="admin-profile-aura" aria-hidden="true" /> : null}
      <span className="rpv2-rays" aria-hidden="true" />

      {/* 1 — settings · Yalla Phone wordmark · position */}
      <div className="rpv2-top">
        <button className="rpv2-gear" type="button" onClick={onSettings} aria-label={t('settings')}>
          <Icon name="settings" size={18} />
        </button>
        <div className="rpv2-brand">
          <CrownSvg className="rpv2-brand-crown" />
          <b className="rpv2-brand-name">يلا فون</b>
          <span className="rpv2-brand-sub">دردشة و اتصالات</span>
        </div>
        <div className="rpv2-me">
          <i className="rpv2-dot" aria-hidden="true" />
          <b>{position || me.user.displayName}</b>
        </div>
      </div>

      {/* 2 — avatar with its VIP frame, and the account identity beside it */}
      <div className="rpv2-id">
        <button
          type="button"
          className="rpv2-avatar"
          onClick={onCustomize}
          aria-label={t('customizeProfile')}
        >
          {showEffects ? <span className="rpv2-avatar-glow" aria-hidden="true" /> : null}
          {showEffects ? (
            <>
              <WingsSvg className="rpv2-avatar-wing is-start" />
              <WingsSvg className="rpv2-avatar-wing is-end" flip />
            </>
          ) : null}
          <span className="rpv2-avatar-ring">
            <Avatar user={{ ...me.user, online: true }} size={92} />
            {ringLook ? <LookMedia cosmetic={ringLook} className="rp-look-ring" /> : null}
            {crownLook ? <LookMedia cosmetic={crownLook} className="rp-look-crown" /> : null}
            {vip?.frameImageUrl ? (
              <img className="vip-avatar-frame" src={assetUrl(vip.frameImageUrl)} alt="" />
            ) : null}
            {/* تاج الرويال الأصلي أسفل الصورة — شفاف بلا أي غلاف، والضغط عليه يفتح خانه التاج */}
            <RoyalCrown className="is-profile" onClick={() => setCrownOpen(true)} />
          </span>
        </button>

        <div className="rpv2-id-info">
          <span className="rpv2-id-line">
            <b className={`rpv2-name${nameStyle?.design ? ` name-style-${nameStyle.design}` : ''}`}>
              {me.user.displayName}
            </b>
            {/* شارة ROYAL بجانب الاسم — بنفس فكرة شارة VIP */}
            <RoyalBadge tier={royal?.tier} size={24} />
            <GenderBadge gender={me.user.gender} size={13} />
            <PrimaryBadgeChip userId={me.user.id} size={19} />
            {me.user.verified ? (
              <span className="rpv2-verified" title={t('verified')} aria-label={t('verified')}>
                <Icon name="check" size={11} />
              </span>
            ) : null}
            {me.user.identityVerified ? (
              <span
                className="rpv2-verified is-gold"
                title="حساب موثّق — توثيق الهوية معتمد"
                aria-label="حساب موثّق"
              >
                <Icon name="crown" size={11} />
              </span>
            ) : null}
          </span>
          <button type="button" className="rpv2-idcode" onClick={() => void copyId()}>
            <span>{t('id')}</span>
            <b dir="ltr">{me.user.username}</b>
            <Icon name="copy" size={12} />
          </button>
          <div className="rpv2-tags">
            <span className="rpv2-tag is-level">
              <LevelBadge level={level} size={18} color={me.level?.badgeColor ?? '#8abbd3'} />
              Lv. {level}
            </span>
            <span className={`rpv2-tag is-vip${vip ? '' : ' is-empty'}`}>
              <CrownSvg className="rpv2-tag-crown" />
              {vip ? `VIP ${vip.tier}` : t('noVip')}
            </span>
            {position ? <span className="rpv2-tag is-rank">{position}</span> : null}
          </div>
          {wornTitle ? <span className="rpv2-title-tag">{wornTitle}</span> : null}
        </div>
      </div>

      {/* 3 — the four counters of the reference */}
      <div className="rpv2-stats">
        {topStats.map((item) => (
          <button key={item.key} type="button" className="rpv2-stat" onClick={item.onClick}>
            <span className="rpv2-stat-icon">
              <Icon name={item.icon} size={14} />
            </span>
            <b>{formatCoins(item.value)}</b>
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* 4 — Diamond & Gold: display only, the wallet itself is untouched */}
      <div className="rpv2-wallets">
        <button className="rpv2-wallet is-diamond" type="button" onClick={onWallet}>
          <span className="rpv2-wallet-art">
            <CurrencyIcon code="DIAMOND" size={26} />
          </span>
          <span className="rpv2-wallet-body">
            <b>{formatCoins(me.wallet.balance)}</b>
            <span>{lang === 'ar' ? 'الماس' : 'Diamond'}</span>
          </span>
          <span className="rpv2-wallet-plus" aria-hidden="true">
            <Icon name="plus" size={12} />
          </span>
        </button>
        <button className="rpv2-wallet is-gold" type="button" onClick={onGold}>
          <span className="rpv2-wallet-art">
            <CurrencyIcon code="GOLD" size={26} />
          </span>
          <span className="rpv2-wallet-body">
            <b>{formatCoins(me.wallet.gold ?? 0)}</b>
            <span>{lang === 'ar' ? 'الذهب' : 'Gold'}</span>
          </span>
          <span className="rpv2-wallet-plus" aria-hidden="true">
            <Icon name="plus" size={12} />
          </span>
        </button>
      </div>

      {/* 5 — VIP card with the real progress of the subscription window */}
      <div className={`rpv2-vip${vip ? '' : ' is-empty'}`}>
        <div className="rpv2-vip-head">
          <div className="rpv2-vip-title">
            <b>{vip ? `VIP${vip.tier}` : 'VIP'}</b>
            <span>
              {vip
                ? lang === 'ar'
                  ? vip.titleAr
                  : vip.titleEn || vip.titleAr
                : lang === 'ar'
                  ? 'لم تشترك بعد'
                  : 'Not subscribed yet'}
            </span>
          </div>
          <span className="rpv2-vip-crown">
            <CrownSvg />
          </span>
        </div>
        <div className="rpv2-vip-bar">
          <span className="rpv2-vip-bar-fill" style={{ width: `${vipPercent}%` }}>
            <i aria-hidden="true" />
          </span>
          <span className="rpv2-vip-bar-next">
            {vip ? (vip.tier >= 5 ? (lang === 'ar' ? 'أعلى رتبة' : 'Top tier') : `VIP${vip.tier + 1}`) : ''}
          </span>
        </div>
        <div className="rpv2-vip-foot">
          <span>
            {vip ? (lang === 'ar' ? `الحفاظ على VIP${vip.tier}` : `Maintain VIP${vip.tier}`) : t('noVip')}
            {vip && vipDaysLeft !== null ? ` • ${vipDaysLeft} ${lang === 'ar' ? 'يوم' : 'days'}` : ''}
          </span>
          {vip ? (
            <span className="rpv2-vip-expiry">
              <Icon name="clock" size={11} />{' '}
              {vipExpiry
                ? `${lang === 'ar' ? 'صالح حتى' : 'Valid until'}: ${vipExpiry}`
                : lang === 'ar'
                  ? 'عضوية دائمة'
                  : 'Lifetime'}
            </span>
          ) : (
            <button type="button" className="rpv2-vip-cta" onClick={onAchievements}>
              {lang === 'ar' ? 'اشترك الآن' : 'Subscribe'}
            </button>
          )}
        </div>
      </div>

      {/* 6 — «الوظائف شائعة الاستخدام»: server-filtered by the real permissions */}
      <h2 className="rpv2-section-title">{lang === 'ar' ? 'الوظائف شائعة الاستخدام' : 'Frequently used'}</h2>
      <ProfileFunctions items={functions} onGifts={onGifts} />

      {/* 7 — the account's own shortcuts (calls, looks, safety…) */}
      {sections.length ? (
        <div className="rpv2-chips">
          {sections.map((item) => (
            <button key={item.key} type="button" className="rpv2-chip" onClick={item.onClick}>
              <span className={`rpv2-chip-icon is-${item.tone}`}>
                <Icon name={item.icon} size={13} />
              </span>
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* 8 — identity card: position, bio, country, join date, equipped looks */}
      <section className="rp-card rpv2-card">
        {cardBg ? (
          <span className="rp-card-bg" aria-hidden="true">
            <LookMedia cosmetic={cardBg} />
          </span>
        ) : null}
        {showEffects ? (
          <>
            <WingsSvg className="rp-card-wing is-start" />
            <WingsSvg className="rp-card-wing is-end" flip />
          </>
        ) : null}
        {me.cosmetics?.namecard ? (
          <NameCard
            cosmetic={me.cosmetics.namecard}
            name={me.user.displayName}
            id={me.user.username}
            avatarUrl={me.user.avatarUrl}
          />
        ) : (
          <h3 className="rp-card-title">{title}</h3>
        )}
        <p className="rp-card-bio">{me.user.bio || t('noBio')}</p>
        <div className="rpv2-card-meta">
          {me.user.country ? (
            <span className="rp-card-meta">
              {countryFlag(me.user.country)} {countryName(me.user.country, lang)}
            </span>
          ) : null}
          {joined ? (
            <span className="rp-card-meta">
              <Icon name="clock" size={12} /> {t('joined')}: {joined}
            </span>
          ) : null}
          <span className="rp-card-meta">
            <Icon name="star" size={12} /> {formatXp(xp)} XP
          </span>
          {badgeLook ? (
            <span className="rp-look-badge">
              {badgeLook.imageUrl || badgeLook.videoUrl ? (
                <LookMedia cosmetic={badgeLook} autoPlay={false} />
              ) : (
                <Icon name="sparkle" size={10} />
              )}
              VIP
            </span>
          ) : null}
          {me.agent?.status === 'active' ? (
            <span className="agent-badge">
              <Icon name="shield" size={11} />
              {lang === 'ar' ? 'وكيل شحن رسمي' : 'Official agent'}
            </span>
          ) : null}
        </div>
      </section>

      {/* 9 — the detailed counters */}
      <div className="rpv2-section-head">
        <h2 className="rpv2-section-title">{lang === 'ar' ? 'إحصائيات الحساب' : 'Account stats'}</h2>
      </div>
      <div className="rp-stats">
        {counters.map((item) => (
          <button key={item.key} className="rp-stat" type="button" onClick={item.onClick}>
            <span className={`rp-stat-icon is-${item.tone}`}>
              <Icon name={item.icon} size={15} />
            </span>
            <b>{item.compact ? formatCoinsCompact(item.value) : formatCoins(item.value)}</b>
            <span className="rp-stat-label">{item.label}</span>
          </button>
        ))}
      </div>

      {/* 9b — «رويال»: نقاط الشحن التي تجمعها ورويال الذي فتحته */}
      <RoyalPointsCard />

      {/* 10 — the four profile actions */}
      <div className="rp-actions">
        <button className="rp-action" type="button" onClick={onAchievements}>
          <span className="rp-action-art">
            <TrophySvg />
          </span>
          <span>{t('achievements')}</span>
        </button>
        <button className="rp-action" type="button" onClick={onGifts}>
          <span className="rp-action-art">
            <GiftSvg />
          </span>
          <span>{t('gifts')}</span>
        </button>
        <button className="rp-action" type="button" onClick={onWallet}>
          <span className="rp-action-art">
            <WalletSvg />
          </span>
          <span>{t('wallet')}</span>
        </button>
        <button className="rp-action is-primary" type="button" onClick={onEdit}>
          <span className="rp-action-art">
            <EditSvg />
          </span>
          <span>{t('editProfile')}</span>
        </button>
      </div>

      <RoyalCrownSheet
        tier={crownOpen ? royal?.tier ?? null : null}
        onClose={() => setCrownOpen(false)}
      />
    </section>
  );
}
