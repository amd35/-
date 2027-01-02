/**
 * «الموسيقى تكمل معك» — which saved room is allowed to keep playing outside its stage.
 *
 * Leaving with «احتفاظ» (or the header heart) stores the room id here; a plain «خروج»
 * clears it, so leaving completely also stops the music. The choice is per device and
 * per session (`sessionStorage`), so reopening the app never starts music on its own.
 */
export const SAVED_MUSIC_KEY = 'yalal.saved-room-music';

export function readSavedMusicRoom(): string | null {
  try {
    return sessionStorage.getItem(SAVED_MUSIC_KEY);
  } catch {
    return null;
  }
}

export function writeSavedMusicRoom(roomId: string | null): void {
  try {
    if (roomId) sessionStorage.setItem(SAVED_MUSIC_KEY, roomId);
    else sessionStorage.removeItem(SAVED_MUSIC_KEY);
  } catch {
    /* storage is optional: the app works without it */
  }
}
