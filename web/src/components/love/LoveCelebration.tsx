import { createPortal } from 'react-dom';
import { LoveHeart } from './LoveHeart';

const FLOATERS = Array.from({ length: 18 }, (_, index) => ({
  left: `${(index * 5.4 + 4) % 96}%`,
  delay: `${(index % 9) * 0.5}s`,
  size: `${14 + (index % 4) * 6}px`,
}));

/**
 * The full-screen moment both partners get at 100 hearts. Rendered in a portal so
 * the app shell's backdrop-filter can never clip it.
 */
export function LoveCelebration({
  open,
  onClose,
  onPropose,
  canPropose,
  partnerName,
}: {
  open: boolean;
  onClose: () => void;
  onPropose?: () => void;
  canPropose?: boolean;
  partnerName?: string;
}) {
  if (!open) return null;
  return createPortal(
    <div className="rl-celebrate" role="dialog" aria-modal="true">
      {FLOATERS.map((floater, index) => (
        <span
          key={index}
          className="rl-float"
          style={{ left: floater.left, animationDelay: floater.delay, fontSize: floater.size }}
          aria-hidden
        >
          ❤️
        </span>
      ))}
      <div className="rl-celebrate-inner">
        <LoveHeart size={168} color="#ffd75e" />
        <h2>اكتمل الحب المزدوج ❤️</h2>
        <p className="tiny" style={{ color: 'rgba(255,255,255,.72)' }}>
          وصلتم إلى 100 قلب{partnerName ? ` أنت و${partnerName}` : ''} — صار بإمكانكم إرسال طلب
          الارتباط الملكي.
        </p>
        <div className="stack" style={{ marginTop: 16 }}>
          {canPropose && onPropose ? (
            <button className="btn btn-primary btn-block" onClick={onPropose}>
              ❤️ طلب الارتباط الملكي
            </button>
          ) : null}
          <button className="btn btn-ghost btn-block" onClick={onClose}>
            لاحقاً
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
