import { API_BASE } from './api';

/**
 * «رابط الحالة» — the member's personal share link (`?ref=<account ID>`).
 * The code is kept in localStorage until the visitor creates an account, so the
 * redirect to /welcome never loses it.
 */
const REF_KEY = 'yalal.ref';

export function captureStatusRef(): void {
  try {
    const ref = new URLSearchParams(window.location.search).get('ref') ?? '';
    if (/^[0-9]{1,12}$/.test(ref)) localStorage.setItem(REF_KEY, ref);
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

/** The shareable link of one account (the public origin in the Android shell). */
export function statusLink(code: string): string {
  const base = API_BASE || window.location.origin;
  return `${base}/?ref=${encodeURIComponent(code)}`;
}
