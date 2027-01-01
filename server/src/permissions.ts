import { one, q } from './db';
import { activeRankFor, isOfficialAdmin } from './ranks';
import {
  ADMIN_PATH_PERMISSIONS,
  GRANTABLE_KEYS,
  GRANTABLE_PERMISSIONS,
  MEMBER_PERMISSIONS,
  PERMISSION_CATALOG,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  PERMISSION_PRESETS,
  presetByKey,
  type PermissionDef,
} from './permissionCatalog';

export {
  MEMBER_PERMISSIONS,
  PERMISSION_CATALOG,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  PERMISSION_PRESETS,
  presetByKey,
};
export type { PermissionDef };

/**
 * Administrative permissions that can be granted to a single account from the
 * admin panel (independently of a rank). The catalog drives the grant form, the
 * profile tiles, the admin hub and the staff panel: a section that requires a
 * permission is only returned to a member who really holds it.
 *
 * Nothing here changes money, VIP rules or balances — it only decides which
 * administrative sections a member may open. Every route re-checks it server-side.
 */
export const PROFILE_PERMISSION_CATALOG: PermissionDef[] = GRANTABLE_PERMISSIONS;

export const PERMISSION_KEYS = PROFILE_PERMISSION_CATALOG.map((item) => item.key);

/** Arabic label of any key, including `*`. */
export function permissionLabel(key: string): string {
  return PERMISSION_LABELS[key] ?? key;
}

export function isValidPermission(key: string): boolean {
  return key === '*' || GRANTABLE_KEYS.includes(key);
}

/** A general-tier permission is active for every member and never granted. */
export function isMemberPermission(key: string): boolean {
  return MEMBER_PERMISSIONS.some((item) => item.key === key);
}

/**
 * A permission plus everything it covers: holding `manage_gifts` also covers
 * `manage_gift_codes`, `manage_gift_packages`… so an older broad grant never
 * loses a screen when the catalog is split into finer permissions.
 */
const PARENT_OF = new Map<string, string | undefined>(
  PERMISSION_CATALOG.map((item) => [item.key, item.parent])
);

export function expandPermissions(held: string[]): string[] {
  const set = new Set<string>(held.filter(Boolean));
  if (set.has('*')) return ['*'];
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of PERMISSION_CATALOG) {
      if (set.has(item.key)) continue;
      const parent = PARENT_OF.get(item.key);
      if (parent && set.has(parent)) {
        set.add(item.key);
        changed = true;
      }
    }
  }
  return [...set];
}

/** True when one of the held keys is the required one (directly or through a parent). */
export function satisfies(held: string[], required: string): boolean {
  if (!required) return true;
  if (held.includes('*') || held.includes(required)) return true;
  return expandPermissions(held).includes(required);
}

/** Permissions granted to this account directly (no rank involved). */
export async function directPermissions(userId: string): Promise<string[]> {
  const rows = await q<{ permission: string }>(
    'SELECT permission FROM user_permissions WHERE user_id = $1 ORDER BY permission',
    [userId]
  );
  return rows.map((row) => row.permission);
}

/** Everything the account may do: official admin `*`, its rank, then its grants. */
export async function effectivePermissions(userId: string): Promise<string[]> {
  const user = await one<{ is_admin: boolean }>('SELECT is_admin FROM users WHERE id = $1', [userId]);
  const rank = await activeRankFor(userId);
  if (user?.is_admin || isOfficialAdmin(rank)) return ['*'];
  const set = new Set<string>(Array.isArray(rank?.permissions) ? rank.permissions : []);
  for (const key of await directPermissions(userId)) set.add(key);
  return expandPermissions([...set]);
}

export async function hasPermission(userId: string, key: string): Promise<boolean> {
  const permissions = await effectivePermissions(userId);
  return permissions.includes('*') || permissions.includes(key);
}

/**
 * Which permissions may open an admin API path. Longest prefix wins; an
 * unlisted path is reserved for the official administration (`*`), so a new
 * admin route is never accidentally opened by a granted member.
 */
export function permissionsForAdminPath(path: string): string[] | null {
  const clean = path.split('?')[0];
  let best: { prefix: string; permissions: string[] } | null = null;
  for (const entry of ADMIN_PATH_PERMISSIONS) {
    const matches = clean === entry.prefix || clean.startsWith(`${entry.prefix}/`);
    if (!matches) continue;
    if (!best || entry.prefix.length > best.prefix.length) best = entry;
  }
  return best ? best.permissions : null;
}

/** One of the listed permissions is enough. */
export function satisfiesAny(held: string[], required: string[]): boolean {
  if (!required.length) return true;
  const expanded = held.includes('*') ? ['*'] : expandPermissions(held);
  return required.some((key) => expanded.includes(key));
}
