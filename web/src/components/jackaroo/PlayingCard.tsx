import type { JackarooCard } from '../../lib/jackarooTypes';
import { SUIT_GLYPH, SUIT_RED } from '../../lib/jackarooTypes';

const COURT = new Set(['J', 'Q', 'K', 'A']);

interface Props {
  card: JackarooCard;
  selected?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
  size?: 'sm' | 'md';
  onClick?: () => void;
}

/** A real playing card face: corner index, pip or court figure, red or black suit. */
export function PlayingCard({ card, selected, disabled, dimmed, size = 'md', onClick }: Props) {
  const red = SUIT_RED[card.suit];
  const glyph = SUIT_GLYPH[card.suit];
  const court = COURT.has(card.rank);
  return (
    <button
      type="button"
      className={`jkr-card ${red ? 'is-red' : 'is-black'} ${selected ? 'is-selected' : ''} ${
        dimmed ? 'is-dimmed' : ''
      } jkr-card-${size}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={`${card.rank} ${glyph}`}
      aria-pressed={selected || undefined}
    >
      <span className="jkr-corner tl">
        <b>{card.rank}</b>
        <i>{glyph}</i>
      </span>
      <span className="jkr-face">
        {court ? (
          <span className="jkr-court">
            <span className="jkr-court-crown" aria-hidden="true">
              ♛
            </span>
            <span className="jkr-court-letter">{card.rank}</span>
            <span className="jkr-court-suit">{glyph}</span>
          </span>
        ) : (
          <span className="jkr-pips" aria-hidden="true">
            {Array.from({ length: Math.min(Number(card.rank), 10) }, (_, index) => (
              <span key={index}>{glyph}</span>
            ))}
          </span>
        )}
      </span>
      <span className="jkr-corner br">
        <b>{card.rank}</b>
        <i>{glyph}</i>
      </span>
    </button>
  );
}

/** The back of a card, used for the deck and for the opponents' hands. */
export function CardBack({ count, size = 'sm' }: { count?: number; size?: 'sm' | 'md' }) {
  return (
    <span className={`jkr-card-back jkr-card-back-${size}`} aria-label="أوراق مقلوبة">
      <span className="jkr-card-back-inner" aria-hidden="true" />
      {typeof count === 'number' ? <b>{count}</b> : null}
    </span>
  );
}
