/**
 * «رابط الحالة» — the member's personal share link (`?ref=<short code>`).
 * The code is 4 letters + 4 digits (`users.referral_code`) and is kept in
 * localStorage until the visitor creates an account, so the redirect to
 * /welcome never loses it.
 */
const REF_KEY = 'yalal.ref';

/**
 * Public web address of the app. The Android shell is served from
 * `https://localhost`, so a native build must set `VITE_APP_URL` to the web
 * host that actually opens the app; browsers keep their own origin.
 */
const APP_URL = String(import.meta.env.VITE_APP_URL || '').replace(/\/+$/, '');

/** A short code (4 letters + 4 digits, case-insensitive) or a legacy numeric account ID. */
const REF_PATTERN = /^(?:[A-Za-z]{4}[0-9]{4}|[0-9]{1,12})$/;

export function captureStatusRef(): void {
  try {
    const ref = (new URLSearchParams(window.location.search).get('ref') ?? '').trim();
    if (REF_PATTERN.test(ref)) localStorage.setItem(REF_KEY, ref.toUpperCase());
  } catch {
    /* storage unavailable — the visit simply is not credited */
  }
}

export function getStatusRef(): string | null {
  try {
    return localStorage.getItem(REF_KEY);
  } catch {
    return null;
  }
}

export function clearStatusRef(): void {
  try {
    localStorage.removeItem(REF_KEY);
  } catch {
    /* ignore */
  }
}

/** The shareable link of one account (the public web origin in the Android shell). */
export function statusLink(code: string): string {
  const base = APP_URL || window.location.origin;
  return `${base}/?ref=${encodeURIComponent(code)}`;
}
