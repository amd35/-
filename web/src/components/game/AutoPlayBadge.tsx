import type { SmartAutoPlayState } from '../../lib/smartAutoPlay';

/**
 * «اللعب الآلي الذكي» indicator: a tiny pill over the top of the game screen.
 *
 * While the bot plays the member's turns it says «🤖 اللعب الآلي نشط»; for a couple
 * of seconds after the member touches the table again it says «تم استعادة التحكم»
 * and then it disappears. It never takes a tap (`pointer-events: none`), so the
 * board underneath stays fully playable.
 */
export function AutoPlayBadge({ auto, restored }: SmartAutoPlayState) {
  if (!auto && !restored) return null;
  return (
    <div className={`sap-badge ${auto ? 'is-auto' : 'is-restored'}`} dir="rtl" role="status" aria-live="polite">
      <span key={auto ? 'auto' : 'restored'} className="sap-pill">
        {auto ? '🤖 اللعب الآلي نشط' : 'تم استعادة التحكم'}
      </span>
    </div>
  );
}
