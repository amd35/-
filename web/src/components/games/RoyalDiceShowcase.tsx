import { useNavigate } from 'react-router-dom';
import { assetUrl } from '../../lib/api';
import { Icon } from '../../lib/ui';
import { useRoyalDice } from '../../lib/royalDice';
import { RoyalDiceDragon } from '../ludo/RoyalDiceDragon';

/**
 * «النرد الملكي» — the published die, shown inside the games section.
 *
 * It reads the same payload the table reads (`GET /api/royal-dice`), so the faces,
 * the size and the celebration are exactly what the administration published. The
 * card never rolls: the number is the game server's own throw, and the dragon is a
 * celebration of a real 6 — a look can never change a result.
 */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function RoyalDiceShowcase() {
  const navigate = useNavigate();
  const dice = useRoyalDice();
  const faces = dice.design?.faces ?? [];
  const image = assetUrl(dice.design?.image);
  const hasVideo = Boolean(dice.design?.videoUrl);
  const dragon = dice.dragonOnSix && !hasVideo;

  return (
    <section className="gh-block" aria-label="النرد الملكي">
      <div className="gh-block-head">
        <span className="gh-block-title">
          <span className="gh-sec-icon" aria-hidden="true">
            <Icon name="game" size={15} />
          </span>
          النرد الملكي
        </span>
        <span className="gh-block-tag">
          {dice.design?.name || 'التصميم الملكي'}
        </span>
      </div>

      <div className="gh-glass gh-dice">
        <div className="gh-dice-faces">
          {image ? (
            <span className="gh-die is-art">
              <img src={image} alt="" loading="lazy" decoding="async" />
            </span>
          ) : (
            Array.from({ length: 6 }, (_, index) => {
              const face = assetUrl(faces[index]);
              return (
                <span key={index} className={`gh-die${face ? ' is-art' : ''}`}>
                  {face ? (
                    <img src={face} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <span className="gh-die-pips">
                      {Array.from({ length: 9 }, (_, cell) => (
                        <i key={cell} className={PIPS[index + 1].includes(cell) ? 'on' : ''} />
                      ))}
                    </span>
                  )}
                </span>
              );
            })
          )}
        </div>

        <div className="gh-dice-copy">
          <b>
            <span className="gh-dice-six">6</span>
            {dragon ? 'تنين ذهبي متوهج' : hasVideo ? 'احتفال بالفيديو' : 'احتفال ملكي'}
            {dragon ? (
              <span className="gh-dice-dragon" aria-hidden="true">
                <RoyalDiceDragon size={46} />
              </span>
            ) : null}
          </b>
          <p>
            يظهر التنين فقط عند ظهور الرقم ٦ على طاولة حقيقية — والرقم يأتي من الخادم،
            فالمؤثرات لا تغيّر أي نتيجة.
          </p>
          <button type="button" className="gh-btn is-gold" onClick={() => navigate('/ludo')}>
            <Icon name="play" size={15} />
            جرّبه على طاولة اللودو
          </button>
        </div>

      </div>
    </section>
  );
}
