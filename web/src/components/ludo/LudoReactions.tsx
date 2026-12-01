/**
 * Table reactions for TON LUDO GOLD: an emoji thrown by a player (egg, tomato,
 * slipper, rose, cake, coffee …) flies up the screen with a spinning arc and a
 * light burst, and reaches every other player of the same match through the
 * socket (`ludo:reaction`).
 */
export interface LudoReaction {
  id: number;
  emoji: string;
  /** Who threw it — shown in the little pill above the emoji. */
  name: string;
  mine?: boolean;
}

export const LUDO_REACTIONS = [
  { emoji: '🥚', label: 'بيضة' },
  { emoji: '🍅', label: 'طماطة' },
  { emoji: '🩴', label: 'نعال' },
  { emoji: '🌹', label: 'وردة' },
  { emoji: '🎂', label: 'كيكة' },
  { emoji: '☕', label: 'قهوة' },
  { emoji: '🍌', label: 'موزة' },
  { emoji: '🍉', label: 'بطيخ' },
  { emoji: '💦', label: 'مية' },
  { emoji: '❤️', label: 'قلب' },
  { emoji: '🔥', label: 'نار' },
  { emoji: '👑', label: 'تاج' },
  { emoji: '💎', label: 'ألماسة' },
  { emoji: '😂', label: 'ضحكة' },
  { emoji: '👏', label: 'تصفيق' },
  { emoji: '💩', label: 'طرشة' },
];

/** Things that burst into a splash when they land. */
const SPLASH = new Set(['🥚', '🍅', '💦', '🍌', '🍉', '💩']);

/** One thrown emoji flying up the table. */
export function LudoReactionLayer({ items }: { items: LudoReaction[] }) {
  if (!items.length) return null;
  return (
    <div className="lm-react-layer" aria-hidden="true">
      {items.map((item) => {
        // Deterministic per throw: the same emoji never takes the same arc twice.
        const dx = ((item.id * 37) % 61) - 30;
        const tilt = ((item.id * 29) % 51) - 25;
        return (
          <span
            key={item.id}
            className={`lm-react ${item.mine ? 'mine' : ''} ${SPLASH.has(item.emoji) ? 'splash' : ''}`}
            style={{ ['--dx' as string]: `${dx}%`, ['--tilt' as string]: `${tilt}deg` }}
          >
            <b className="lm-react-name">{item.name}</b>
            <span className="lm-react-emoji">{item.emoji}</span>
            <i className="lm-react-burst" />
            <i className="lm-react-burst late" />
          </span>
        );
      })}
    </div>
  );
}
