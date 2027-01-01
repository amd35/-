import { bubbleKeyFor, useChatBubbles, type BubbleKey } from '../../lib/chatBubbles';
import { Avatar, formatClock, Icon } from '../../lib/ui';
import { ADMIN_BADGE_BY_RANK } from '../AdminRoyal';
import { LevelBadge, VipBadge } from '../ProgressionBadges';
import { RoyalBadge } from '../RoyalBadge';
import { RankBadge } from '../RankBadge';
import type { RoomMessageData } from './types';

/**
 * «فقاعة الدردشة» — one real message of the room chat, drawn as a luxury bubble.
 *
 * Everything is a DOM element: the member's picture, their name, level and VIP
 * badge, the text and the time. The look comes from the admin's palette
 * (`lib/chatBubbles.tsx` → `--cb-<key>-*`), and the bubble a member wears is
 * stable — VIP/royal level → the VIP bubble, an official rank → black and gold,
 * everyone else → their own colour from their account id.
 */
export function RoomChatBubble({
  message,
  mine,
  canModerate,
  onDelete,
  onOpenUser,
  variant,
}: {
  message: RoomMessageData;
  mine: boolean;
  canModerate: boolean;
  onDelete: (messageId: string) => void;
  onOpenUser?: (userId: string) => void;
  /** Forces one look — used by the admin panel's live preview. */
  variant?: BubbleKey;
}) {
  const { vipMinLevel } = useChatBubbles();
  const key = variant ?? bubbleKeyFor(message, vipMinLevel);
  const isAdmin = Boolean(message.rank && ADMIN_BADGE_BY_RANK[message.rank.key]);
  const level = Number(message.level ?? 0);

  return (
    <div
      className={`cb-row cb-${key}${mine ? ' is-mine' : ''}${isAdmin ? ' is-admin' : ''}${
        message.isAnnouncement ? ' is-announce' : ''
      }`}
    >
      <Avatar
        user={{ displayName: message.displayName, avatarUrl: message.avatarUrl }}
        size={32}
        onOpen={onOpenUser ? () => onOpenUser(message.userId) : undefined}
      />
      <div className="cb-bubble">
        <span className="cb-sheen" aria-hidden="true" />
        <div className="cb-head">
          {message.rank ? <RankBadge rank={message.rank} size={12} /> : null}
          <b className="cb-name">{message.displayName}</b>
          {level > 0 ? <LevelBadge level={level} size={15} /> : null}
          {message.vip ? <VipBadge vip={message.vip} size={14} /> : null}
          <RoyalBadge tier={message.royalTier} size={12} />
          {message.isAnnouncement ? <span className="admin-announce-tag">إعلان إداري</span> : null}
          <time className="cb-time">{formatClock(message.createdAt)}</time>
        </div>
        <p className="cb-text">
          {message.gift ? <Icon name="gift" size={12} /> : null}
          <span>{message.body}</span>
        </p>
        <span className="cb-hearts" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
      {canModerate ? (
        <button
          type="button"
          className="room-chat-del"
          onClick={() => onDelete(message.id)}
          aria-label="حذف الرسالة"
        >
          <Icon name="trash" size={13} />
        </button>
      ) : null}
    </div>
  );
}
