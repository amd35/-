import { useNavigate } from 'react-router-dom';
import { formatCoinsCompact, Icon } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import type { HubGameCard } from '../../lib/gamesHub';

/**
 * «بطاقة لعبة» — the hub's card: the game's own artwork, its Arabic name (wrapped,
 * never clipped) with the English one under it, one line of description, the live
 * number of seated members, the entry fee the server really charges, a Hot marker
 * and the enter disc.
 *
 * A card opens only the screen it declares (`to`); a game with no engine yet says
 * «قريباً» and a game the administration switched off says «متوقفة مؤقتاً» — never a
 * button that goes nowhere.
 */
export function GameCard({ game }: { game: HubGameCard }) {
  const navigate = useNavigate();
  const soon = game.status !== 'ready' || !game.to;
  const off = !game.enabled;
  const ready = !soon && !off;

  return (
    <article className={`gh-card${ready ? '' : ' is-off'}${game.hot && ready ? ' is-hot' : ''}`}>
      <button
        type="button"
        className="gh-card-main"
        disabled={!ready}
        onClick={() => {
          if (ready && game.to) navigate(game.to);
        }}
        aria-label={ready ? `${game.nameAr} — ${game.nameEn}` : `${game.nameAr} — ${soon ? 'قريباً' : 'متوقفة'}`}
      >
        <span className="gh-card-art">
          <img src={game.cover} alt="" loading="lazy" decoding="async" />
          <span className="gh-card-shade" aria-hidden="true" />
          {game.hot && ready ? <span className="gh-card-hot">Hot 🔥</span> : null}
          {!ready ? <span className="gh-card-lock">{soon ? 'قريباً' : 'متوقفة'}</span> : null}
        </span>

        <span className="gh-card-body">
          <span className="gh-card-name">{game.nameAr}</span>
          <span className="gh-card-en" dir="ltr">
            {game.nameEn}
          </span>
          <span className="gh-card-desc">{game.desc}</span>

          <span className="gh-card-meta">
            {game.status === 'ready' ? (
              <span className="gh-card-live">
                <i aria-hidden="true" />
                {game.players > 0 ? `${formatCoinsCompact(game.players)} لاعب` : 'لا لاعبين الآن'}
                {game.rooms > 0 ? ` · ${game.rooms} غرفة` : ''}
              </span>
            ) : (
              <span className="gh-card-live is-soon">قيد التطوير</span>
            )}
            {game.entryFee > 0 ? (
              <span className="gh-card-fee">
                <CurrencyIcon code="GOLD" size={12} />
                {formatCoinsCompact(game.entryFee)}
              </span>
            ) : (
              <span className="gh-card-fee is-free">مجاناً</span>
            )}
          </span>
        </span>

        <span className={`gh-card-cta${ready ? '' : ' is-off'}`} aria-hidden="true">
          <Icon name={ready ? 'play' : 'lock'} size={13} />
        </span>
      </button>
    </article>
  );
}
