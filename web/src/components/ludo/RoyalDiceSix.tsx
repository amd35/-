import { useEffect, useRef } from 'react';
import { assetUrl } from '../../lib/api';
import { playDiceLand } from '../../lib/ludoSound';
import { playRoyalDiceSound, type RoyalDiceConfig } from '../../lib/royalDice';
import { RoyalDiceDragon } from './RoyalDiceDragon';

/**
 * «احتفال الرقم 6» — the royal celebration the administration uploads.
 *
 * Shown only when the server's own throw is a 6 (1–5 keep the normal tumble), for
 * the admin's «مدة الاحتفال», then it removes itself and the die is back to normal.
 * The layer is `pointer-events: none` and never dims the screen, so the board stays
 * readable and playable while it plays; the video is muted on purpose — the royal
 * sound is the admin's own uploaded file (a video with its own audio would double it).
 */
export function RoyalDiceSix({
  event,
  config,
  onDone,
}: {
  /** A new id per real 6, so a re-render or a re-read can never replay it. */
  event: number | null;
  config: RoyalDiceConfig;
  onDone: () => void;
}) {
  const done = useRef(onDone);
  done.current = onDone;

  const celebrateMs = Math.max(800, config.celebrateMs);
  const videoUrl = assetUrl(config.design?.videoUrl);
  const soundUrl = config.design?.sixSoundUrl ?? null;

  useEffect(() => {
    if (event === null) return undefined;
    if (config.soundEnabled) {
      const played = playRoyalDiceSound(soundUrl, config.volume);
      if (!played) playDiceLand(6);
    }
    const timer = window.setTimeout(() => done.current(), celebrateMs);
    return () => window.clearTimeout(timer);
    // A new `event` is a new celebration; the sound settings are read once per play.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, celebrateMs]);

  if (event === null) return null;

  return (
    <div className="rds6-layer" aria-hidden="true">
      <span className="rds6-rays" />
      <div className="rds6-stage">
        {videoUrl ? (
          <video
            key={event}
            className="rds6-video"
            src={videoUrl}
            autoPlay
            muted
            playsInline
            preload="auto"
            onEnded={() => done.current()}
          />
        ) : config.dragonOnSix ? (
          <span className="rds6-dragon-wrap">
            <RoyalDiceDragon />
            <span className="rds6-ring" />
          </span>
        ) : (
          <span className="rds6-burst">
            <i className="rds6-gem" />
            <i className="rds6-gem small" />
            <i className="rds6-ring" />
            <i className="rds6-ring late" />
          </span>
        )}
        <span className="rds6-number">6</span>
      </div>
      <span className="rds6-sparks">
        {Array.from({ length: 18 }, (_, index) => {
          const angle = (Math.PI * 2 * index) / 18;
          return (
            <i
              key={index}
              style={{
                ['--rds-x' as string]: `${Math.cos(angle) * (68 + (index % 5) * 14)}px`,
                ['--rds-y' as string]: `${Math.sin(angle) * (44 + (index % 4) * 12)}px`,
                ['--rds-delay' as string]: `${(index % 6) * 90}ms`,
              }}
            />
          );
        })}
      </span>
    </div>
  );
}
