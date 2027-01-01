/**
 * أيقونات شاشة الدخول — the glossy glyphs of the reference design: the Yalla Phone
 * bubble, Facebook, the phone device, and the Email / X tiles under the buttons.
 * Pure SVG so they stay sharp at any phone width.
 */

export function YallaBubbleGlyph() {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <path
        d="M16 3C8.8 3 3 8.8 3 16c0 2.4.6 4.6 1.8 6.6L3 29l6.6-1.7A12.9 12.9 0 0 0 16 29c7.2 0 13-5.8 13-13S23.2 3 16 3Z"
        fill="currentColor"
      />
      <path
        d="M12.4 9.4c-.4 0-.9.2-1.2.5-.7.7-1.3 1.6-1.3 2.8 0 1.8 1.2 3.6 2.3 4.9 1.6 1.9 3.9 3.7 6.4 4.4 1.4.4 2.7.2 3.5-.5.5-.4.9-1.1 1-1.8 0-.2 0-.4-.2-.5l-2.7-1.4c-.2-.1-.4 0-.6.1l-.9 1.1c-.1.2-.3.2-.5.1a12 12 0 0 1-3.3-2.4c-.7-.8-1.3-1.7-1.6-2.4 0-.2 0-.3.1-.4l.7-.6c.2-.2.2-.4.2-.6l-.7-2.6c-.1-.3-.3-.4-.6-.4h-.9Z"
        fill="#ffffff"
      />
    </svg>
  );
}

export function FacebookGlyph() {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <path
        d="M20.6 4h-3.2c-3.7 0-5.9 2.2-5.9 6v2.8H8.3c-.3 0-.5.2-.5.5v3.4c0 .3.2.5.5.5h3.2v9.3c0 .3.2.5.5.5h3.6c.3 0 .5-.2.5-.5v-9.3h3.3c.3 0 .5-.2.5-.5v-3.4c0-.3-.2-.5-.5-.5h-3.3v-2.4c0-1.1.3-1.7 1.8-1.7h2.2c.3 0 .5-.2.5-.5V4.5c0-.3-.2-.5-.5-.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function PhoneGlyph() {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <rect x="9" y="4" width="14" height="24" rx="3.4" fill="currentColor" />
      <rect x="11" y="7" width="10" height="15.5" rx="1.4" fill="#ffffff" opacity="0.9" />
      <circle cx="16" cy="24.6" r="1.5" fill="#ffffff" />
    </svg>
  );
}

export function MailTileGlyph() {
  return (
    <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="11" fill="#ff8a1f" stroke="#b34a00" strokeWidth="3" />
      <rect x="8" y="13" width="32" height="22" rx="4" fill="#ffffff" />
      <path d="M9.5 15.5 24 26.5l14.5-11" fill="none" stroke="#ff8a1f" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

export function XTileGlyph() {
  return (
    <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
      <rect x="2" y="2" width="44" height="44" rx="11" fill="#101010" stroke="#4a4a4a" strokeWidth="3" />
      <path d="M14 12h6.6l6.2 8.6L34.4 12H37l-8.9 10.6L37.6 36H31l-6.6-9.1L16.4 36H14l9.2-11L14 12Z" fill="#ffffff" />
    </svg>
  );
}

export function CheckGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="m4.5 12.5 5 5L19.5 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CloseGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M6 6l12 12M18 6L6 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function UserGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <circle cx="12" cy="8.2" r="4" fill="currentColor" />
      <path d="M4.4 20.5c.6-3.9 3.8-6 7.6-6s7 2.1 7.6 6Z" fill="currentColor" />
    </svg>
  );
}

export function MobileGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <rect x="6.6" y="2.4" width="10.8" height="19.2" rx="2.6" fill="currentColor" />
      <rect x="8.4" y="5" width="7.2" height="12" rx="1" fill="#ffffff" opacity="0.9" />
      <circle cx="12" cy="19" r="1.1" fill="#ffffff" />
    </svg>
  );
}

export function EnvelopeGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <rect x="2.4" y="5" width="19.2" height="14" rx="2.6" fill="currentColor" />
      <path d="M4 7.2 12 13l8-5.8" fill="none" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function LockGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
      <rect x="4" y="10" width="16" height="11" rx="3" fill="currentColor" />
      <path d="M7.6 10V8a4.4 4.4 0 0 1 8.8 0v2" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="12" cy="15.4" r="1.6" fill="#ffffff" />
    </svg>
  );
}
