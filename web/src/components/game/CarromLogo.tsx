/** «كيرم / Carrom» wordmark: gold crown over the red plate and its ribbon. */
export function CarromLogo() {
  return (
    <div className="cr-logo" dir="rtl" aria-label="كيرم CARROM">
      <svg className="cr-logo-crown" viewBox="0 0 120 66" aria-hidden="true">
        <defs>
          <linearGradient id="crCrownGold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff5cd" />
            <stop offset="0.42" stopColor="#ffd45f" />
            <stop offset="1" stopColor="#b0741a" />
          </linearGradient>
        </defs>
        <path
          d="M8 50 15 15l22 17L60 5l23 27 22-17 7 35z"
          fill="url(#crCrownGold)"
          stroke="#7a4a10"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <rect x="6" y="47" width="108" height="11" rx="5.5" fill="url(#crCrownGold)" stroke="#7a4a10" strokeWidth="3" />
        <circle cx="15" cy="13" r="6" fill="#ff6b6b" stroke="#7a4a10" strokeWidth="2" />
        <circle cx="60" cy="3.5" r="6.5" fill="#7be6ff" stroke="#7a4a10" strokeWidth="2" />
        <circle cx="105" cy="13" r="6" fill="#ff6b6b" stroke="#7a4a10" strokeWidth="2" />
      </svg>
      <span className="cr-logo-plate">كيرم</span>
      <span className="cr-logo-ribbon">Carrom</span>
    </div>
  );
}
