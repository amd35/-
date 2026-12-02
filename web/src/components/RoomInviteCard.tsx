import { useNavigate } from 'react-router-dom';
import { assetUrl } from '../lib/api';
import { Icon } from '../lib/ui';

/** The invitation card a shared room leaves inside the private conversation. */
export interface RoomInviteInfo {
  id: string;
  roomId: string;
  roomName: string;
  roomCode: string;
  roomCoverUrl: string | null;
  roomAvatarUrl: string | null;
  roomActive: boolean;
  owner: { id: string | null; displayName: string; avatarUrl: string | null };
  status: 'sent' | 'joined';
  joinedAt: string | null;
  mine: boolean;
  full: boolean;
  banned: boolean;
}

export function RoomInviteCard({ invite }: { invite: RoomInviteInfo }) {
  const navigate = useNavigate();
  const picture = invite.roomAvatarUrl || invite.roomCoverUrl;
  const joined = invite.status === 'joined';
  const blockedReason = !invite.roomActive
    ? 'الغرفة مغلقة حالياً'
    : invite.banned
      ? 'أنت محظور من هذه الغرفة'
      : invite.full
        ? 'الغرفة ممتلئة حالياً'
        : '';

  return (
    <div className={`msg-invite${joined ? ' is-joined' : ''}`}>
      <span className="msg-invite-art">
        {picture ? (
          <img src={assetUrl(picture)} alt={invite.roomName} loading="lazy" decoding="async" />
        ) : (
          <Icon name="mic" size={22} />
        )}
      </span>
      <span className="msg-invite-body">
        <span className="msg-invite-kicker">دعوة إلى غرفة</span>
        <b className="msg-invite-name">{invite.roomName}</b>
        <span className="msg-invite-owner">
          {invite.owner.avatarUrl ? (
            <img src={assetUrl(invite.owner.avatarUrl)} alt="" loading="lazy" decoding="async" />
          ) : (
            <span className="msg-invite-owner-dot" />
          )}
          {invite.owner.displayName || 'صاحب الغرفة'}
        </span>
        <span className="msg-invite-id">ID: {invite.roomCode}</span>
        <span className="msg-invite-actions">
          <span className={`msg-invite-status${joined ? ' is-joined' : ''}`}>
            {joined ? 'دخل الغرفة ✓' : invite.mine ? 'بانتظار الدخول' : 'لم يدخل بعد'}
          </span>
          <button
            type="button"
            className="msg-invite-enter"
            disabled={Boolean(blockedReason)}
            onClick={() => navigate(`/rooms/${invite.roomId}`)}
          >
            <Icon name="arrowLeft" size={14} />
            دخول الغرفة
          </button>
        </span>
        {blockedReason ? <span className="msg-invite-note">{blockedReason}</span> : null}
      </span>
    </div>
  );
}
