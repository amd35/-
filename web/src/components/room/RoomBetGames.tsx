import { createPortal } from 'react-dom';
import { BetGamesSurface } from '../betgames/BetGamesSurface';

/**
 * «ألعاب الرهان» inside the room: the same gold betting stage, opened over the
 * stage as a portal so the room (seats, voice, chat) stays mounted behind it.
 */
export function RoomBetGames({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;

  return createPortal(
    <div className="bg-layer" role="dialog" aria-modal="true" aria-label="ألعاب الرهان">
      <BetGamesSurface onExit={onClose} />
    </div>,
    document.body
  );
}
