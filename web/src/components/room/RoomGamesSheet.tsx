import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, Sheet } from '../../lib/ui';
import { GAME_ART, type GameSetting } from './RoomBettingGames';

/**
 * «الألعاب» inside the room: the billiards table, Ludo, every betting game as its
 * own card, and the games hub. Each card opens inside the room (or the game's own
 * screen), and the room stays open behind it — nobody loses their seat.
 */
export function RoomGamesSheet({
  open,
  onClose,
  roomId,
  onBilliards,
  onLudo,
  onBetting,
  onBetGames,
  onGames,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  onBilliards: () => void;
  onLudo: () => void;
  onBetting: (game: string) => void;
  onBetGames: () => void;
  onGames: () => void;
}) {
  const [bettingGames, setBettingGames] = useState<GameSetting[]>([]);

  useEffect(() => {
    if (!open || !roomId) return;
    let alive = true;
    api<{ games: GameSetting[] }>(`/room-games/${roomId}`)
      .then((response) => {
        if (alive) setBettingGames(response.games.filter((game) => game.isActive));
      })
      .catch(() => {
        if (alive) setBettingGames([]);
      });
    return () => {
      alive = false;
    };
  }, [open, roomId]);

  const pick = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <Sheet open={open} onClose={onClose} title="ألعاب الغرفة">
      <div className="room-games-grid">
        <button type="button" className="room-game-tile betting" onClick={pick(onBetGames)}>
          <span className="room-game-art" aria-hidden="true">
            🎰
          </span>
          <b>ألعاب الرهان</b>
          <small>مكينة · روليت · صاروخ — ذهب</small>
        </button>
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
      </div>

      {bettingGames.length ? (
        <>
          <div className="section-head" style={{ marginTop: 14 }}>
            <h3 style={{ fontSize: 13 }}>ألعاب الرهن</h3>
            <span className="tiny muted">رهان بالماس — النتيجة من الخادم</span>
          </div>
          <div className="room-games-grid">
            {bettingGames.map((game) => (
              <button
                key={game.key}
                type="button"
                className="room-game-tile betting"
                onClick={pick(() => onBetting(game.key))}
              >
                <span className="room-game-art" aria-hidden="true">
                  {GAME_ART[game.key]?.art ?? '🎮'}
                </span>
                <b>{game.nameAr}</b>
                <small>{game.subtitleAr}</small>
              </button>
            ))}
          </div>
        </>
      ) : null}

      <div className="room-games-grid" style={{ marginTop: 10 }}>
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
