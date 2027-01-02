import { useState } from 'react';
import SupportCenter from './SupportCenter';
import { SupportArrow, SupportHeadset } from './SupportArt';

/**
 * «شريط الدعم» — pinned at the top of every authentication screen. It is never
 * hidden: a member who cannot get in must always see a way to the support desk.
 * Tapping it opens the independent support window (`SupportCenter`).
 */
export default function SupportBar({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        dir="ltr"
        className={`sc-bar ${compact ? 'is-compact' : ''}`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <span className="sc-bar-icon" aria-hidden="true">
          <SupportHeadset size={26} />
        </span>
        <span className="sc-bar-text">
          <span className="sc-bar-top">Having trouble logging in?</span>
          <span className="sc-bar-main">Contact Support</span>
        </span>
        <span className="sc-bar-arrow" aria-hidden="true">
          <SupportArrow />
        </span>
      </button>
      <SupportCenter open={open} onClose={() => setOpen(false)} />
    </>
  );
}
