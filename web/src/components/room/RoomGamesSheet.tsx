import { Icon, Sheet } from '../../lib/ui';

/**
 * «الألعاب» inside the room: the billiards table, Ludo, the room's betting games
 * and the games hub. Every tile opens inside the room (or the game's own screen),
 * and the room stays open behind it — nobody loses their seat.
 */
export function RoomGamesSheet({
  open,
  onClose,
  onBilliards,
  onLudo,
  onBetting,
  onGames,
}: {
  open: boolean;
  onClose: () => void;
  onBilliards: () => void;
  onLudo: () => void;
  onBetting: () => void;
  onGames: () => void;
}) {
  const pick = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <Sheet open={open} onClose={onClose} title="ألعاب الغرفة">
      <div className="room-games-grid">
        <button type="button" className="room-game-tile billiards" onClick={pick(onBilliards)}>
          <span className="room-game-art" aria-hidden="true">
            🎱
          </span>
          <b>غرفة البليارد</b>
          <small>1 ضد 1 — فيزياء حقيقية</small>
        </button>
        <button type="button" className="room-game-tile ludo" onClick={pick(onLudo)}>
          <span className="room-game-art" aria-hidden="true">
            🎲
          </span>
          <b>لودو يلا فون</b>
          <small>2 – 4 لاعبين</small>
        </button>
        <button type="button" className="room-game-tile betting" onClick={pick(onBetting)}>
          <span className="room-game-art" aria-hidden="true">
            🏆
          </span>
          <b>ألعاب الرهن</b>
          <small>رهان بالماس</small>
        </button>
        <button type="button" className="room-game-tile more" onClick={pick(onGames)}>
          <span className="room-game-art" aria-hidden="true">
            <Icon name="game" size={26} />
          </span>
          <b>كل الألعاب</b>
          <small>قسم الألعاب الكامل</small>
        </button>
      </div>
    </Sheet>
  );
}
