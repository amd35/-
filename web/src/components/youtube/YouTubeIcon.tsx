/** The YouTube mark: a red rounded screen with the white play triangle. */
export function YouTubeIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="yt-mark">
      <defs>
        <linearGradient id="yt-mark-red" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ff5566" />
          <stop offset="100%" stopColor="#b3121f" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="4.4" width="21" height="15.2" rx="4.7" fill="url(#yt-mark-red)" />
      <path d="M10 9.2 15.7 12 10 14.8Z" fill="#fff" />
    </svg>
  );
}
