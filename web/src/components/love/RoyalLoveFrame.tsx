import { assetUrl } from '../../lib/api';
import { Avatar } from '../../lib/ui';
import type { LoveFrameInfo } from '../../lib/love';

/**
 * The relationship frame is real: an image/video uploaded by the admin is painted
 * as the ring around the avatar, a design frame draws the gold/pink royal ring.
 */
export function LoveFrameAvatar({
  user,
  frame,
  size = 46,
}: {
  user: { displayName?: string | null; avatarUrl?: string | null; online?: boolean } | null;
  frame?: LoveFrameInfo | null;
  size?: number;
}) {
  return (
    <div className="rl-avatar" data-design={frame?.design ?? 'royal'}>
      {frame?.kind === 'video' && frame.videoUrl ? (
        <video
          className="rl-frame-media"
          src={assetUrl(frame.videoUrl)}
          autoPlay
          muted
          loop
          playsInline
        />
      ) : null}
      {frame?.kind === 'image' && frame.imageUrl ? (
        <img className="rl-frame-media" src={assetUrl(frame.imageUrl)} alt="" />
      ) : null}
      <span className="rl-avatar-inner">
        <Avatar user={user} size={size} />
      </span>
    </div>
  );
}
