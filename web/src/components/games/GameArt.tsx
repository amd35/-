/**
 * «فن بطاقات الألعاب» — the illustrations on the games home cards.
 *
 * Every card picture is drawn as live vector (gradients, gloss and shadow) instead
 * of a bitmap, so the cards stay sharp on every Android screen size and nothing is
 * frozen into a static screenshot.
 */

const GOLD = 'ghGold';
const GOLD_SOFT = 'ghGoldSoft';
const BOARD = 'ghBoard';

function GoldDefs() {
  return (
    <>
      <linearGradient id={GOLD} x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0%" stopColor="#fffbe0" />
        <stop offset="38%" stopColor="#ffd94f" />
        <stop offset="72%" stopColor="#f0a415" />
        <stop offset="100%" stopColor="#a4650a" />
      </linearGradient>
      <linearGradient id={GOLD_SOFT} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffe98a" />
        <stop offset="100%" stopColor="#c98a12" />
      </linearGradient>
      <linearGradient id={BOARD} x1="0" y1="0" x2="0.6" y2="1">
        <stop offset="0%" stopColor="#12803c" />
        <stop offset="100%" stopColor="#0a5127" />
      </linearGradient>
    </>
  );
}

/** A tilted ludo board used as the base of two cards. */
function Board({ y = 62 }: { y?: number }) {
  const cell = 9;
  return (
    <g transform={`rotate(-7 100 ${y + 30})`}>
      <rect x="24" y={y} width="152" height="66" rx="11" fill={`url(#${BOARD})`} stroke="#06401d" strokeWidth="3" />
      <rect x="30" y={y + 6} width="40" height="40" rx="6" fill="#e8402f" opacity="0.9" />
      <rect x="130" y={y + 6} width="40" height="40" rx="6" fill="#f5c531" opacity="0.9" />
      <rect x="130" y={y + 26} width="40" height="34" rx="6" fill="#2f7be8" opacity="0.9" />
      <rect x="30" y={y + 26} width="40" height="34" rx="6" fill="#3fbf5f" opacity="0.9" />
      {Array.from({ length: 5 }).map((_, row) =>
        Array.from({ length: 5 }).map((__, col) => (
          <rect
            key={`${row}-${col}`}
            x={76 + col * cell}
            y={y + 12 + row * cell}
            width={cell - 1.4}
            height={cell - 1.4}
            rx="2"
            fill={row % 2 === col % 2 ? '#ffffff' : '#e9f7ee'}
            opacity="0.92"
          />
        ))
      )}
      <circle cx="88" cy={y + 30} r="3.4" fill="#e8402f" />
      <circle cx="112" cy={y + 46} r="3.4" fill="#f5c531" />
      <circle cx="96" cy={y + 50} r="3.4" fill="#2f7be8" />
    </g>
  );
}

/** مسابقات — a gold trophy full of gems on the board. */
export function ArtTournament() {
  return (
    <svg viewBox="0 0 200 130" className="gh-art" aria-hidden="true">
      <defs>
        <GoldDefs />
        <linearGradient id="ghCupBody" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff3b0" />
          <stop offset="42%" stopColor="#ffc93c" />
          <stop offset="100%" stopColor="#a2610a" />
        </linearGradient>
      </defs>
      <Board y={64} />
      <g>
        <ellipse cx="100" cy="98" rx="34" ry="7" fill="#000" opacity="0.25" />
        <path d="M74 46h52l-4 30a22 22 0 0 1-44 0z" fill="url(#ghCupBody)" stroke="#8a4f06" strokeWidth="2" />
        <ellipse cx="100" cy="46" rx="26" ry="7.5" fill={`url(#${GOLD})`} stroke="#8a4f06" strokeWidth="2" />
        <ellipse cx="100" cy="46" rx="20" ry="5" fill="#7a3f04" />
        <circle cx="91" cy="44" r="4" fill="#5ee08a" />
        <circle cx="101" cy="42" r="4.4" fill="#7fc4ff" />
        <circle cx="110" cy="45" r="3.6" fill="#ff6b6b" />
        <path d="M74 50c-10 2-14 12-6 18 3 2 7 2 9 0" fill="none" stroke={`url(#${GOLD_SOFT})`} strokeWidth="5" strokeLinecap="round" />
        <path d="M126 50c10 2 14 12 6 18-3 2-7 2-9 0" fill="none" stroke={`url(#${GOLD_SOFT})`} strokeWidth="5" strokeLinecap="round" />
        <path d="M96 76h8l3 12h-14z" fill={`url(#${GOLD_SOFT})`} />
        <rect x="84" y="86" width="32" height="8" rx="3" fill={`url(#${GOLD})`} stroke="#8a4f06" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

/** «2 وجه لاعبين» — the big green die with a coin and a diamond. */
export function ArtTwoPlayers() {
  return (
    <svg viewBox="0 0 200 130" className="gh-art" aria-hidden="true">
      <defs>
        <GoldDefs />
        <linearGradient id="ghDieTop" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#8ef5a6" />
          <stop offset="45%" stopColor="#2ec45c" />
          <stop offset="100%" stopColor="#0f7a34" />
        </linearGradient>
        <linearGradient id="ghDiamond" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d8f4ff" />
          <stop offset="45%" stopColor="#57b6f5" />
          <stop offset="100%" stopColor="#1a5fb4" />
        </linearGradient>
      </defs>
      <Board y={70} />
      <g transform="rotate(-12 100 60)">
        <rect x="62" y="22" width="66" height="66" rx="14" fill="#0d6c2f" stroke="#08421c" strokeWidth="3" />
        <rect x="66" y="24" width="58" height="58" rx="12" fill="url(#ghDieTop)" />
        <rect x="70" y="27" width="50" height="20" rx="9" fill="#ffffff" opacity="0.22" />
        <circle cx="84" cy="40" r="5.4" fill="#fff" />
        <circle cx="108" cy="40" r="5.4" fill="#fff" />
        <circle cx="96" cy="55" r="5.4" fill="#fff" />
        <circle cx="84" cy="70" r="5.4" fill="#fff" />
        <circle cx="108" cy="70" r="5.4" fill="#fff" />
      </g>
      <g>
        <ellipse cx="52" cy="94" rx="19" ry="7" fill="#000" opacity="0.25" />
        <circle cx="52" cy="86" r="17" fill={`url(#${GOLD})`} stroke="#8a4f06" strokeWidth="2" />
        <circle cx="52" cy="86" r="10" fill="#ffdf70" opacity="0.85" />
        <text x="52" y="91" textAnchor="middle" fontSize="13" fontWeight="900" fill="#8a4f06">
          $
        </text>
      </g>
      <g transform="translate(140 92) rotate(14)">
        <path d="M0 -16 16 -2 0 18 -16 -2z" fill="url(#ghDiamond)" stroke="#12457f" strokeWidth="2" />
        <path d="M0 -16 6 -2 0 18 -6 -2z" fill="#ffffff" opacity="0.45" />
      </g>
    </svg>
  );
}

/** غرفة VIP — a gold crown on the red cushion. */
export function ArtVip() {
  return (
    <svg viewBox="0 0 200 130" className="gh-art" aria-hidden="true">
      <defs>
        <GoldDefs />
        <linearGradient id="ghCushion" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ff8a7a" />
          <stop offset="45%" stopColor="#e8402f" />
          <stop offset="100%" stopColor="#9c1f14" />
        </linearGradient>
        <linearGradient id="ghCrownBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff6c4" />
          <stop offset="50%" stopColor="#ffd23f" />
          <stop offset="100%" stopColor="#b0720a" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="108" rx="62" ry="12" fill="#000" opacity="0.22" />
      <path d="M40 62c0-10 12-16 60-16s60 6 60 16v30c0 12-26 18-60 18s-60-6-60-18z" fill="url(#ghCushion)" stroke="#7d150c" strokeWidth="3" />
      <path d="M48 70c0 16 22 24 52 24s52-8 52-24" fill="none" stroke="#ffd9cf" strokeWidth="2.5" opacity="0.55" />
      <g transform="translate(0 -2)">
        <path d="M62 66 70 40l18 14 12-22 12 22 18-14 8 26z" fill="url(#ghCrownBody)" stroke="#8a4f06" strokeWidth="2.6" strokeLinejoin="round" />
        <rect x="62" y="64" width="76" height="13" rx="5" fill={`url(#${GOLD})`} stroke="#8a4f06" strokeWidth="2.4" />
        <circle cx="70" cy="38" r="5" fill="#8ef5a6" stroke="#0d6c2f" strokeWidth="1.6" />
        <circle cx="100" cy="28" r="5" fill="#ff6b6b" stroke="#9c1f14" strokeWidth="1.6" />
        <circle cx="130" cy="38" r="5" fill="#7fc4ff" stroke="#12457f" strokeWidth="1.6" />
        <text x="100" y="75" textAnchor="middle" fontSize="11" fontWeight="900" fill="#6a3c04" letterSpacing="1">
          VIP
        </text>
      </g>
      <g transform="translate(38 96) rotate(-14)">
        <path d="M0 -9 9 -1 0 10 -9 -1z" fill="#8fd8ff" stroke="#12457f" strokeWidth="1.6" />
      </g>
      <g transform="translate(163 96) rotate(12)">
        <path d="M0 -8 8 -1 0 9 -8 -1z" fill="#8fd8ff" stroke="#12457f" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

/** طاولة خاصة بدون إنترنت — a phone holding the board with a pawn and a die. */
export function ArtOfflineTable() {
  return (
    <svg viewBox="0 0 200 130" className="gh-art" aria-hidden="true">
      <defs>
        <GoldDefs />
        <linearGradient id="ghPhone" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7fd8ff" />
          <stop offset="100%" stopColor="#1b6fd0" />
        </linearGradient>
        <linearGradient id="ghPawn" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff2a8" />
          <stop offset="55%" stopColor="#ffd23f" />
          <stop offset="100%" stopColor="#a4650a" />
        </linearGradient>
      </defs>
      <g transform="rotate(-10 100 70)">
        <rect x="62" y="18" width="78" height="98" rx="13" fill="url(#ghPhone)" stroke="#0d3f7d" strokeWidth="3" />
        <rect x="68" y="26" width="66" height="80" rx="8" fill="#eaf8ff" />
        <rect x="72" y="30" width="26" height="26" rx="4" fill="#e8402f" opacity="0.85" />
        <rect x="104" y="30" width="26" height="26" rx="4" fill="#f5c531" opacity="0.85" />
        <rect x="72" y="76" width="26" height="26" rx="4" fill="#3fbf5f" opacity="0.85" />
        <rect x="104" y="76" width="26" height="26" rx="4" fill="#2f7be8" opacity="0.85" />
        <path d="M98 30h8v72h-8z" fill="#ffffff" opacity="0.75" />
        <path d="M72 60h58v8H72z" fill="#ffffff" opacity="0.75" />
        <rect x="86" y="100" width="30" height="4" rx="2" fill="#0d3f7d" opacity="0.5" />
      </g>
      <g transform="translate(44 88)">
        <ellipse cx="0" cy="18" rx="15" ry="5" fill="#000" opacity="0.25" />
        <path d="M-11 16c-2-8 3-11 5-14a7 7 0 0 1 12 0c2 3 7 6 5 14z" fill="url(#ghPawn)" stroke="#8a4f06" strokeWidth="2" />
        <circle cx="0" cy="-8" r="8" fill="url(#ghPawn)" stroke="#8a4f06" strokeWidth="2" />
        <circle cx="-2.5" cy="-10.5" r="2.4" fill="#fffbe0" opacity="0.9" />
      </g>
      <g transform="translate(152 44) rotate(16)">
        <rect x="-15" y="-15" width="30" height="30" rx="7" fill="#ffffff" stroke="#0d3f7d" strokeWidth="2.4" />
        <circle cx="-5" cy="-5" r="2.6" fill="#1b6fd0" />
        <circle cx="5" cy="5" r="2.6" fill="#1b6fd0" />
        <circle cx="5" cy="-5" r="2.6" fill="#1b6fd0" />
      </g>
      <g transform="translate(160 96)">
        <circle cx="0" cy="0" r="13" fill={`url(#${GOLD})`} stroke="#8a4f06" strokeWidth="2" />
        <circle cx="0" cy="0" r="7" fill="#ffdf70" opacity="0.85" />
      </g>
    </svg>
  );
}

/** تشكيل فريق — four pawns facing off around a gold VS badge. */
export function ArtTeamUp() {
  const pawn = (x: number, y: number, top: string, bottom: string, key: string) => (
    <g key={key} transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="20" rx="14" ry="4.5" fill="#000" opacity="0.22" />
      <path d="M-10 18c-2-8 3-11 5-14a6.5 6.5 0 0 1 10 0c2 3 7 6 5 14z" fill={bottom} />
      <circle cx="0" cy="-6" r="7.5" fill={top} />
      <circle cx="-2.4" cy="-8.4" r="2.2" fill="#ffffff" opacity="0.75" />
    </g>
  );
  return (
    <svg viewBox="0 0 200 130" className="gh-art" aria-hidden="true">
      <defs>
        <GoldDefs />
        <linearGradient id="ghVs" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff6c4" />
          <stop offset="55%" stopColor="#ffcf3f" />
          <stop offset="100%" stopColor="#a4650a" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="104" rx="66" ry="12" fill="#000" opacity="0.18" />
      {pawn(52, 60, '#ff9d92', '#d32f21', 'red')}
      {pawn(148, 60, '#9ee0a8', '#1e9c46', 'green')}
      {pawn(80, 78, '#ffe98a', '#d99b0d', 'yellow')}
      {pawn(122, 78, '#9ed4ff', '#1f6fd0', 'blue')}
      <g transform="translate(100 58)">
        <path
          d="M0 -34 9 -18 27 -22 20 -4 36 4 18 10 20 30 2 18 -10 34 -14 14 -32 18 -22 0 -34 -12 -14 -14z"
          fill="url(#ghVs)"
          stroke="#8a4f06"
          strokeWidth="2"
          opacity="0.95"
        />
        <text x="0" y="6" textAnchor="middle" fontSize="17" fontWeight="900" fill="#7a3f04" fontStyle="italic">
          VS
        </text>
      </g>
    </svg>
  );
}
