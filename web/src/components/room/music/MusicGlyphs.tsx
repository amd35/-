import type { CSSProperties } from 'react';

/**
 * Small inline artwork of «قسم الموسيقى». Drawn as SVG so the folder and the notes stay
 * sharp on every Android screen size (the icon set has no folder/music glyph).
 */

export function FolderGlyph({ size = 30, style }: { size?: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" style={style} aria-hidden="true">
      <path
        d="M3.4 8.6c0-1.6 1.3-2.9 2.9-2.9h6.2c.7 0 1.4.3 1.9.8l1.7 1.9h9.6c1.6 0 2.9 1.3 2.9 2.9v12.1c0 1.6-1.3 2.9-2.9 2.9H6.3a2.9 2.9 0 0 1-2.9-2.9V8.6z"
        fill="#4caf50"
      />
      <path d="M3.4 12.6h25.2v2.1H3.4z" fill="#2f8f43" opacity="0.55" />
      <path d="M6.3 9.4h19.4l-1.1 1.4H6.3z" fill="#8ce39c" opacity="0.7" />
      <path
        d="M3.4 15.2c0-1.1.9-2 2-2h21.2c1.1 0 2 .9 2 2v8.4c0 1.1-.9 2-2 2H5.4c-1.1 0-2-.9-2-2v-8.4z"
        fill="#3fa34d"
      />
      <path d="M5.6 16.4h20.8l-1.6 7.6H7.2z" fill="#6fdc8c" opacity="0.45" />
    </svg>
  );
}

export function MusicNoteGlyph({ size = 18, style }: { size?: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} aria-hidden="true">
      <path
        d="M15.5 3.6v10.2a3.1 3.1 0 1 1-1.9-2.9V6.7l-4.8 1.1v7.4a3.1 3.1 0 1 1-1.9-2.9V6.1l8.6-2.5z"
        fill="currentColor"
      />
    </svg>
  );
}

export function DownloadGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 4v10m0 0 4-4m-4 4-4-4M5 18h14"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
