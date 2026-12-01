/** Board coordinates (0..15) map onto the SVG viewBox that starts at -0.42. */
const SPAN = 15.84;
const ORIGIN = -0.42;

export interface LudoFxEvent {
  id: number;
  kind: 'capture' | 'home' | 'entry';
  /** Board units, as returned by the server's board geometry. */
  x: number;
  y: number;
  color: string;
}

const SPARK_COUNT: Record<LudoFxEvent['kind'], number> = { capture: 12, home: 10, entry: 14 };

/**
 * Capture explosions, home-entry light bursts and the burst a piece makes when
 * it leaves its base and steps onto the path, drawn on top of the board.
 * Pure CSS particles: a ring that expands and sparks that fly outwards, removed
 * from the list by the parent once the animation is over.
 */
export function LudoFxLayer({ events }: { events: LudoFxEvent[] }) {
  if (!events.length) return null;
  return (
    <div className="ludo-fx-layer" aria-hidden="true">
      {events.map((event) => {
        const left = ((event.x - ORIGIN) / SPAN) * 100;
        const top = ((event.y - ORIGIN) / SPAN) * 100;
        const count = SPARK_COUNT[event.kind];
        const reach = event.kind === 'home' ? 34 : event.kind === 'entry' ? 22 : 26;
        return (
          <span
            key={event.id}
            className={`ludo-fx ludo-fx-${event.kind}`}
            style={{ left: `${left}%`, top: `${top}%`, ['--fx' as string]: event.color }}
          >
            <i className="ludo-fx-ring" />
            <i className="ludo-fx-ring late" />
            {Array.from({ length: count }, (_, index) => {
              const angle = ((Math.PI * 2) / count) * index + (event.kind === 'home' ? 0 : 0.35);
              const distance = reach * (index % 3 === 0 ? 1 : index % 2 === 0 ? 0.82 : 0.68);
              return (
                <i
                  key={index}
                  className="ludo-fx-spark"
                  style={{
                    ['--dx' as string]: `${Math.cos(angle) * distance}px`,
                    ['--dy' as string]: `${Math.sin(angle) * distance}px`,
                    ['--delay' as string]: `${(index % 4) * 0.02}s`,
                  }}
                />
              );
            })}
          </span>
        );
      })}
    </div>
  );
}
