import { useEffect, useRef, useState } from 'react';
import { assetUrl } from '../../lib/api';
import type { LudoArt } from '../../lib/ludoTypes';

/** Rotation that brings a face of the cube towards the viewer. */
const FACE_ROTATION: Record<number, string> = {
  1: 'rotateX(0deg) rotateY(0deg)',
  2: 'rotateX(-90deg) rotateY(0deg)',
  3: 'rotateX(0deg) rotateY(-90deg)',
  4: 'rotateX(0deg) rotateY(90deg)',
  5: 'rotateX(90deg) rotateY(0deg)',
  6: 'rotateX(0deg) rotateY(180deg)',
};

/** Cube faces: opposite faces always sum to 7, exactly like a real die. */
const FACES: { value: number; placement: string }[] = [
  { value: 1, placement: 'translateZ(var(--dice-half))' },
  { value: 6, placement: 'rotateY(180deg) translateZ(var(--dice-half))' },
  { value: 3, placement: 'rotateY(90deg) translateZ(var(--dice-half))' },
  { value: 4, placement: 'rotateY(-90deg) translateZ(var(--dice-half))' },
  { value: 2, placement: 'rotateX(90deg) translateZ(var(--dice-half))' },
  { value: 5, placement: 'rotateX(-90deg) translateZ(var(--dice-half))' },
];

/** Grid position (row, column) of every pip on a 3×3 face. */
const PIPS: Record<number, [number, number][]> = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [1, 3], [3, 1], [3, 3]],
  5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]],
  6: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]],
};

/** The die must keep tumbling at least this long, even on a fast response. */
const MIN_TUMBLE_MS = 620;

/** Nine cells of a face, the thrown number's pips lit. */
function pipsFor(value: number) {
  return Array.from({ length: 9 }, (_, index) => {
    const row = Math.floor(index / 3) + 1;
    const column = (index % 3) + 1;
    const pip = (PIPS[value] ?? PIPS[1]).some(([r, c]) => r === row && c === column);
    return <span key={index} className={`ludo-dice3d-pip ${pip ? 'on' : ''}`} />;
  });
}

interface Props {
  /** Dice value the server rolled — the face always settles on exactly this number. */
  value: number | null;
  rolling?: boolean;
  art?: LudoArt;
  /** Equipped dice-throw effect (ring + sparks under the cube while it tumbles). */
  rollArt?: LudoArt;
  /** Colour of the player throwing, used for the ambient glow. */
  seatColor?: string;
  size?: number;
  ready?: boolean;
  disabled?: boolean;
  mini?: boolean;
  onClick?: () => void;
  /**
   * ROYAL DICE: one artwork per face, index 0 = the face showing 1 (an empty slot
   * keeps the drawn face). Purely visual — the number always comes from `value`.
   */
  faceImages?: string[];
  /** Tumble duration in ms (the admin's «سرعة الدوران»). */
  spinMs?: number;
  /** The admin's «حركة 3D» switch off: the same die drawn flat. */
  flat?: boolean;
}

export function LudoDice3D({
  value,
  rolling = false,
  art = {},
  rollArt,
  seatColor,
  size = 58,
  ready = false,
  disabled = false,
  mini = false,
  onClick,
  faceImages,
  spinMs,
  flat = false,
}: Props) {
  const [shown, setShown] = useState<number>(value ?? 1);
  const [tumbling, setTumbling] = useState(false);
  const [landing, setLanding] = useState(false);
  const rollStart = useRef(0);
  const timer = useRef<number | null>(null);
  const tumbleMs = Math.max(200, Math.min(2000, Math.round(spinMs ?? MIN_TUMBLE_MS)));

  useEffect(() => {
    if (rolling) {
      rollStart.current = performance.now();
      setTumbling(true);
      setLanding(false);
      return undefined;
    }
    if (value === null) {
      setTumbling(false);
      return undefined;
    }
    const elapsed = rollStart.current ? performance.now() - rollStart.current : tumbleMs;
    const wait = Math.max(0, tumbleMs - elapsed);
    timer.current = window.setTimeout(() => {
      setShown(value);
      setTumbling(false);
      setLanding(true);
      window.setTimeout(() => setLanding(false), 340);
    }, wait);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [rolling, value, tumbleMs]);

  const style = {
    '--dice-size': `${size}px`,
    '--dice-half': `${size / 2}px`,
    '--dice-light': art.light ?? '#e5f0f5',
    '--dice-dark': art.dark ?? '#54849c',
    '--dice-glow': art.glow ?? '#88badd',
    '--dice-seat': seatColor ?? '#88badd',
    '--dice-spin': `${tumbleMs}ms`,
    // An admin-uploaded dice face is painted on every side; the pips still read on top.
    ...(art.image ? { ['--dice-art' as string]: `url(${assetUrl(art.image) ?? art.image})` } : {}),
  } as React.CSSProperties;

  const faceArt = (faceValue: number): string | undefined => {
    const url = faceImages?.[faceValue - 1];
    if (!url) return undefined;
    return `url(${assetUrl(url) ?? url})`;
  };
  const artClass = art.image || faceImages?.some(Boolean) ? ' has-face-art' : '';

  const cube = (
    <span
      className={`ludo-dice3d-cube ${tumbling ? 'tumbling' : ''} ${landing ? 'landing' : ''}`}
      style={{ transform: FACE_ROTATION[shown] ?? FACE_ROTATION[1] }}
    >
      {FACES.map((face) => {
        const image = faceArt(face.value);
        return (
          <span
            key={face.value}
            className="ludo-dice3d-face"
            style={{ transform: face.placement, backgroundImage: image }}
          >
            {pipsFor(face.value)}
          </span>
        );
      })}
    </span>
  );

  /** «حركة 3D» off: the same face, the same number, no cube rotation. */
  const flatFace = (
    <span
      className={`ludo-dice3d-flat ${tumbling ? 'tumbling' : ''} ${landing ? 'landing' : ''}`}
      style={{ backgroundImage: faceArt(shown) }}
    >
      {pipsFor(shown)}
    </span>
  );

  const skinClass = `style-${art.style ?? 'classic'}`;
  const body = flat ? flatFace : cube;

  if (mini) {
    return (
      <span className={`ludo-dice3d mini ${skinClass}${artClass}${flat ? ' is-flat' : ''}`} style={style} aria-hidden="true">
        {body}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={`ludo-dice3d ${skinClass} ${ready ? 'ready' : ''}${artClass}${flat ? ' is-flat' : ''}`}
      style={style}
      onClick={onClick}
      disabled={disabled}
      aria-label="رمي النرد"
    >
      {body}
      {tumbling ? (
        <span
          className={`ludo-dice3d-roll style-${rollArt?.style ?? 'classic'}`}
          style={{ ['--roll-glow' as string]: rollArt?.glow ?? '#88badd' }}
          aria-hidden="true"
        >
          <i className="ludo-dice3d-roll-ring" />
          <i className="ludo-dice3d-roll-ring late" />
          {Array.from({ length: 8 }, (_, index) => (
            <i
              key={index}
              className="ludo-dice3d-roll-spark"
              style={{
                ['--sx' as string]: `${Math.cos((Math.PI * 2 * index) / 8) * 26}px`,
                ['--sy' as string]: `${Math.sin((Math.PI * 2 * index) / 8) * 18}px`,
              }}
            />
          ))}
        </span>
      ) : null}
      <span className="ludo-dice3d-shadow" aria-hidden="true" />
    </button>
  );
}
