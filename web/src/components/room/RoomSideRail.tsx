/**
 * «قائمة الغرفة الجانبية» — the three reference buttons stacked on the stage's
 * side: اليوم الذهبي (the daily store), الرخصة PASS (the room's identity and
 * level) and الموسيقى (the saved music library). Every button opens a real,
 * existing sheet — nothing here is decoration.
 */
export function RoomSideRail({
  onDaily,
  onPass,
  onMusic,
}: {
  onDaily: () => void;
  onPass: () => void;
  onMusic: () => void;
}) {
  return (
    <nav className="room-rail" aria-label="أدوات الغرفة">
      <button type="button" className="rr-item" onClick={onDaily} aria-label="اليوم الذهبي">
        <span className="rr-art rr-emblem">
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <defs>
              <linearGradient id="rrGold" x1="0" y1="0" x2="0.4" y2="1">
                <stop offset="0%" stopColor="#fff3b0" />
                <stop offset="45%" stopColor="#f5c33b" />
                <stop offset="100%" stopColor="#b8760d" />
              </linearGradient>
              <linearGradient id="rrGreen" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#6ee07a" />
                <stop offset="100%" stopColor="#1c8a3a" />
              </linearGradient>
            </defs>
            <path
              d="M32 4c9 0 17 5 20 12l-6 5c-2-5-7-9-14-9s-12 4-14 9l-6-5C15 9 23 4 32 4Z"
              fill="url(#rrGreen)"
            />
            <path
              d="M13 17c-4 6-6 13-5 20 1 10 9 19 20 22l4-9C23 47 18 40 17 33c-1-6 1-11 3-14l-7-2Z"
              fill="url(#rrGold)"
            />
            <path
              d="M51 17c4 6 6 13 5 20-1 10-9 19-20 22l-4-9c9-3 14-10 15-17 1-6-1-11-3-14l7-2Z"
              fill="url(#rrGold)"
            />
            <circle cx="32" cy="33" r="14" fill="#2b1607" opacity="0.55" />
            <circle cx="32" cy="33" r="12.5" fill="url(#rrGold)" />
            <path d="M25 39l-1.6-11 5 3.4 3.6-6.4 3.6 6.4 5-3.4L39 39z" fill="#3a2205" opacity="0.85" />
            <rect x="25" y="40.5" width="14" height="2.6" rx="1.2" fill="#3a2205" opacity="0.85" />
            <path d="M32 8l3 5h-6l3-5Z" fill="#ffe98a" />
          </svg>
        </span>
        <span className="rr-label">اليوم الذهبي</span>
      </button>

      <button type="button" className="rr-item" onClick={onPass} aria-label="الرخصة">
        <span className="rr-art rr-pass">PASS</span>
        <span className="rr-label">الرخصة</span>
      </button>

      <button type="button" className="rr-item" onClick={onMusic} aria-label="الموسيقى">
        <span className="rr-art rr-disc">
          <span className="rr-disc-hole" />
        </span>
        <span className="rr-label">الموسيقى</span>
      </button>
    </nav>
  );
}
