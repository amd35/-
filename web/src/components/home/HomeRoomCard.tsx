import { useNavigate } from 'react-router-dom';
import { assetUrl } from '../../lib/api';
import { Avatar, Icon } from '../../lib/ui';
import { countryCodeOf } from './HomeFlags';
import type { HomeRoom } from './types';

/**
 * «بطاقة الغرفة»: a big gold-framed card with the room's real picture, its
 * owner, the live number of connected members and its level. Tapping it opens
 * that room — the same `/rooms/:id` the rest of the app uses.
 */
export function HomeRoomCard({ room }: { room: HomeRoom }) {
  const navigate = useNavigate();
  const art = assetUrl(room.avatarUrl ?? room.coverUrl);
  const code = countryCodeOf(room.country);
  const onMic = room.occupied > 0;

  return (
    <button type="button" className="hp-room" onClick={() => navigate(`/rooms/${room.id}`)}>
      <span className="hp-room-art">
        {art ? <img src={art} alt="" loading="lazy" decoding="async" /> : null}
        <span className={`hp-room-live ${onMic ? 'is-live' : ''}`}>
          <i aria-hidden="true" />
          {onMic ? `${room.occupied} على المايك` : 'هادئة'}
        </span>
        <span className="hp-room-level">LV {room.level}</span>
      </span>
      <span className="hp-room-body">
        <span className="hp-room-name">{room.name}</span>
        <span className="hp-room-meta">
          <span className="hp-room-owner">
            <Avatar
              user={{ displayName: room.ownerName || room.name, avatarUrl: room.ownerAvatarUrl }}
              size={20}
            />
            <span>{room.ownerName || 'غرفة رسمية'}</span>
          </span>
          <span className="hp-room-tags">
            <span className="hp-tag">
              {code ? <span className={`fi fi-${code.toLowerCase()}`} aria-hidden="true" /> : null}
              {room.country || 'العراق'}
            </span>
            <span className="hp-tag">
              <Icon name="users" size={11} />
              {room.present} متصل
            </span>
          </span>
        </span>
      </span>
    </button>
  );
}
