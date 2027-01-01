import { useNavigate } from 'react-router-dom';
import { Icon } from '../../lib/ui';
import type { GameCount, HubGame } from './hubGames';

/**
 * «بطاقة لعبة» — the reference card: the game's own photograph, its name, the live
 * number of seated players when the server reports one, and the play disc. A game with
 * no engine yet is not a button at all: it carries «قريباً» and a locked disc.
 */
export function GameCard({ game, count }: { game: HubGame; count?: GameCount }) {
  const navigate = useNavigate();
  const ready = Boolean(game.to);

  const meta = !ready
    ? 'قريباً — قيد التطوير'
    : count && count.players > 0
      ? `${count.players} لاعب متصل · ${count.rooms} غرفة`
      : 'لا لاعبين الآن — افتح أول طاولة';

  return (
    <button
      type="button"
      className={`gh-card${ready ? '' : ' is-locked'}`}
      onClick={() => {
        if (game.to) navigate(game.to);
      }}
      disabled={!ready}
      aria-label={ready ? `${game.name} — ${game.ar}` : `${game.name} — قريباً`}
    >
      <img className="gh-card-img" src={game.cover} alt="" loading="lazy" decoding="async" />
      <span className="gh-card-shade" aria-hidden="true" />
      {ready && count && count.players > 0 ? (
        <span className="gh-card-meta">
          <span className="gh-card-live" aria-hidden="true" />
          {meta}
        </span>
      ) : (
        <span className="gh-card-meta">{meta}</span>
      )}
      <span className="gh-card-name">{game.name}</span>
      {ready ? null : <span className="gh-card-status">قريباً</span>}
      <span className={`gh-card-play${ready ? '' : ' is-locked'}`} aria-hidden="true">
        <Icon name={ready ? 'play' : 'lock'} size={13} />
      </span>
    </button>
  );
}
