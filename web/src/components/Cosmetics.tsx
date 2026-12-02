/**
 * Store cosmetics other than avatar frames: the numeric-ID badge, the name card,
 * the chat bubble skin and the room entry animation. Each one is drawn from its
 * `design` key, which the store previews and the real UI both render; an uploaded
 * PNG/GIF (`kind = 'image'`) is drawn from `imageUrl` instead.
 */
import type { CSSProperties } from 'react';
import { assetUrl } from '../lib/api';
import { AdminBubbleDecor, AdminRoyalEntry, AdminRoyalNameCard, adminLabel, isAdminDesign } from './AdminRoyal';
import { RoyalLevelEntry } from './looks/RoyalLevelEntry';
import { VipEntryScene } from './looks/VipEntryScene';

export interface CosmeticInfo {
  id: string;
  design: string | null;
  kind: string;
  imageUrl: string | null;
  rarity: string;
  /** Catalog name — titles and the looks center use it. */
  name?: string;
  videoUrl?: string | null;
  videoPosterUrl?: string | null;
  videoDurationSeconds?: number;
  videoLoop?: boolean;
  videoSound?: boolean;
}

export type CosmeticCategory =
  | 'frame'
  | 'royal_frame'
  | 'id'
  | 'namecard'
  | 'bubble'
  | 'profile_entry'
  | 'entry'
  | 'title'
  | 'name_style'
  | 'profile_bg'
  | 'card_bg'
  | 'entry_effect'
  | 'gift_effect'
  | 'visual_effect'
  | 'badge'
  | 'crown';

const suffix = (design: string | null | undefined) => (design ? `-${design}` : '');

const isImage = (cosmetic: CosmeticInfo) => cosmetic.kind === 'image' && Boolean(cosmetic.imageUrl);

const imageStyle = (cosmetic: CosmeticInfo): CSSProperties | undefined => {
  const url = isImage(cosmetic) ? assetUrl(cosmetic.imageUrl) : undefined;
  return url ? { backgroundImage: `url(${url})` } : undefined;
};

/**
 * The real media of a look: an uploaded video (played, never frozen into a
 * still), an uploaded PNG/WebP, or nothing for vector designs.
 */
export function LookMedia({
  cosmetic,
  className,
  autoPlay = true,
}: {
  cosmetic: CosmeticInfo;
  className?: string;
  autoPlay?: boolean;
}) {
  if (cosmetic.kind === 'video' && cosmetic.videoUrl) {
    return (
      <video
        className={className}
        src={assetUrl(cosmetic.videoUrl)}
        poster={cosmetic.videoPosterUrl ? assetUrl(cosmetic.videoPosterUrl) : undefined}
        autoPlay={autoPlay}
        muted={!cosmetic.videoSound}
        loop={Boolean(cosmetic.videoLoop)}
        playsInline
        preload="metadata"
      />
    );
  }
  if (isImage(cosmetic)) return <img className={className} src={assetUrl(cosmetic.imageUrl!)} alt="" />;
  return null;
}

/** Badge around the numeric account ID, worn on the profile. */
export function IdBadge({ cosmetic, value }: { cosmetic: CosmeticInfo; value: string }) {
  return (
    <span
      className={`idbadge idbadge${suffix(cosmetic.design)}${isImage(cosmetic) ? ' idbadge-image' : ''}`}
      style={imageStyle(cosmetic)}
    >
      <span className="idbadge-hash">#</span>
      <span className="idbadge-value" dir="ltr">
        {value}
      </span>
    </span>
  );
}

/** Card behind the display name with the user's avatar, worn on the profile. */
export function NameCard({
  cosmetic,
  name,
  id,
  avatarUrl,
}: {
  cosmetic: CosmeticInfo;
  name: string;
  id?: string | null;
  avatarUrl?: string | null;
}) {
  if (isAdminDesign(cosmetic.design)) {
    return <AdminRoyalNameCard design={cosmetic.design!} name={name} id={id} />;
  }
  return (
    <div
      className={`namecard namecard${suffix(cosmetic.design)}${isImage(cosmetic) ? ' namecard-image' : ''}`}
      style={imageStyle(cosmetic)}
    >
      {avatarUrl ? <img className="namecard-avatar" src={assetUrl(avatarUrl)} alt="" /> : null}
      <span className="namecard-name">{name}</span>
    </div>
  );
}

/** A chat bubble sample in the chosen skin (also applied to real messages). */
export function BubbleSample({ cosmetic, text }: { cosmetic: CosmeticInfo; text: string }) {
  if (isAdminDesign(cosmetic.design)) {
    return (
      <div className="msg msg-mine bubble-sample">
        <div className="msg-bubble bubble-admin">
          <AdminBubbleDecor label={adminLabel(cosmetic.design)} announce={cosmetic.design === 'admin-announce'} />
          <span className="admin-bubble-text">{text}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="msg msg-mine bubble-sample">
      <div
        className={`msg-bubble bubble${suffix(cosmetic.design)}${isImage(cosmetic) ? ' bubble-image' : ''}`}
        style={imageStyle(cosmetic)}
      >
        {text}
      </div>
    </div>
  );
}

/** Animated banner shown when the user enters a voice room. */
export function EntryBanner({
  cosmetic,
  name,
  label,
  effects = true,
}: {
  cosmetic: CosmeticInfo;
  name: string;
  label?: string | null;
  effects?: boolean;
}) {
  if (isAdminDesign(cosmetic.design)) {
    return (
      <AdminRoyalEntry
        design={cosmetic.design!}
        label={label || adminLabel(cosmetic.design)}
        name={name}
        effects={effects}
      />
    );
  }
  // «الدخوليات الملكية»: one VIP arrival scene per rank/permission, the catalog
  // row supplies its name and the design its stars (vip-1 … vip-5).
  if (cosmetic.design?.startsWith('vip-')) {
    return <VipEntryScene name={cosmetic.name || name} stars={Number(cosmetic.design.slice(4)) || 5} />;
  }
  // «الدخوليات الملكية 1–50»: one arrival scene per royal level, the design
  // number is the level the member reached.
  if (cosmetic.design?.startsWith('royal-')) {
    const level = Number(cosmetic.design.slice(6));
    if (level >= 1 && level <= 50) {
      return <RoyalLevelEntry level={level} name={cosmetic.name || name} label={label} />;
    }
  }
  return (
    <div className={`entry-banner entry-banner${suffix(cosmetic.design)}`}>
      <span className="entry-banner-glow" />
      <span className="entry-banner-text">{name}</span>
      <span className="entry-banner-spark">✦</span>
    </div>
  );
}

/** Store preview for a non-frame cosmetic. */
export function CosmeticPreview({
  cosmetic,
  category,
  sampleName,
  sampleId,
  avatarUrl,
}: {
  cosmetic: CosmeticInfo;
  category: CosmeticCategory;
  sampleName: string;
  sampleId?: string | null;
  avatarUrl?: string | null;
}) {
  if (category === 'id') return <IdBadge cosmetic={cosmetic} value="12345678" />;
  if (category === 'namecard')
    return <NameCard cosmetic={cosmetic} name={sampleName} id={sampleId} avatarUrl={avatarUrl} />;
  if (category === 'bubble') return <BubbleSample cosmetic={cosmetic} text="مرحباً 👋" />;
  if (category === 'entry' || category === 'profile_entry') {
    // A video entry is previewed as the real video, never as a still.
    if (cosmetic.kind === 'video' || isImage(cosmetic)) {
      return (
        <div className="look-preview">
          <LookMedia cosmetic={cosmetic} className="look-preview-media" />
        </div>
      );
    }
    return (
      <div className="entry-preview">
        <EntryBanner cosmetic={cosmetic} name={sampleName} />
      </div>
    );
  }
  if (category === 'title') {
    return <span className="pill rarity-vip">{cosmetic.name || 'لقب'}</span>;
  }
  if (category === 'name_style') {
    return <span className={`name-style-${cosmetic.design || 'glass'}`}>{sampleName || 'الاسم'}</span>;
  }
  if (cosmetic.kind === 'video' || isImage(cosmetic)) {
    return (
      <div className="look-preview">
        <LookMedia cosmetic={cosmetic} className="look-preview-media" />
      </div>
    );
  }
  return null;
}
