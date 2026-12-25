import { one } from './db';
import { HttpError } from './utils';

/**
 * «صورة شخصية متحركة» — an animated profile picture (GIF) is a royal privilege:
 * it opens at this royal level and stays available for every level above it.
 */
export const ANIMATED_AVATAR_LEVEL = 4;

/** An animated avatar arrives as an uploaded GIF (`/uploads/<id>.gif`). */
export function isAnimatedAvatar(url: unknown): boolean {
  const clean = String(url ?? '').trim().split('?')[0].toLowerCase();
  return clean.endsWith('.gif');
}

/** Refuses an animated avatar for a member below the royal level that unlocks it. */
export async function assertAnimatedAvatarAllowed(userId: string, url: unknown): Promise<void> {
  if (!isAnimatedAvatar(url)) return;
  const row = await one<{ level: number }>('SELECT level FROM user_royal_state WHERE user_id = $1', [
    userId,
  ]);
  const level = Number(row?.level ?? 1);
  if (level < ANIMATED_AVATAR_LEVEL) {
    throw new HttpError(
      403,
      `الصورة المتحركة تُفتح من المستوى الملكي ${ANIMATED_AVATAR_LEVEL}`,
      'animated_avatar_locked',
      { requiredLevel: ANIMATED_AVATAR_LEVEL, level }
    );
  }
}
