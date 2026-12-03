/**
 * Invites of the games stay inside the app.
 *
 * `navigator.share()` hands the invite to Android's system share/intent chooser —
 * the «فتح باستخدام» / «مشاركة باستخدام» window that lists Chrome, the browsers
 * and the other apps — and that window takes the member out of the table. The invite
 * is copied to the clipboard and shown inside the app instead, so a room, its dice
 * and its pieces never open another application.
 */

/**
 * Public address of the app. The Android shell is served from `https://localhost`,
 * so a native build must set `VITE_APP_URL` to the web host that opens the app;
 * browsers keep their own origin.
 */
const APP_URL = String(import.meta.env.VITE_APP_URL || '').replace(/\/+$/, '');

/** The shareable link of one app route (`/ludo` → `https://host/ludo`). */
export function appLink(path: string): string {
  return `${APP_URL || window.location.origin}${path}`;
}

/** Copies an invite to the clipboard; false when the clipboard is unavailable. */
export async function copyInvite(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
