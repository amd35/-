import { one, q } from './db';
import { activeRankFor, isOfficialAdmin, RANK_PERMISSION_LABELS } from './ranks';

/**
 * Administrative permissions that can be granted to a single account from the
 * admin panel (independently of a rank). The catalog drives both the grant form
 * and the profile tiles: a tile that requires a permission is only returned to
 * a member who really holds it.
 *
 * Nothing here changes money, VIP rules or balances — it only decides which
 * administrative sections a member may open. Every route re-checks it server-side.
 */
export const PROFILE_PERMISSION_CATALOG: { key: string; label: string; section: string }[] = [
  { key: 'manage_rooms', label: 'إدارة الغرف', section: 'rooms' },
  { key: 'manage_mic_layout', label: 'تحرير ترتيب المايكات', section: 'rooms' },
  { key: 'manage_users', label: 'إدارة المستخدمين', section: 'users' },
  { key: 'manage_staff', label: 'إدارة المشرفين', section: 'staff' },
  { key: 'manage_agents', label: 'إدارة الوكالات', section: 'agents' },
  { key: 'manage_gifts', label: 'إدارة الهدايا', section: 'gifts' },
  { key: 'manage_store', label: 'إدارة المتجر', section: 'store' },
  { key: 'manage_cards', label: 'إدارة الكروت والإطارات', section: 'cards' },
  { key: 'manage_vip', label: 'إدارة VIP', section: 'vip' },
  { key: 'manage_events', label: 'إدارة الفعاليات', section: 'events' },
  { key: 'manage_recharge', label: 'إدارة الشحن', section: 'recharge' },
  { key: 'manage_music', label: 'إدارة الموسيقى', section: 'music' },
  { key: 'manage_games', label: 'إدارة الألعاب', section: 'games' },
  { key: 'manage_calls', label: 'إدارة المكالمات', section: 'calls' },
  { key: 'manage_chat', label: 'إدارة الدردشة', section: 'chat' },
  { key: 'manage_security', label: 'الحماية والاعتراضات', section: 'security' },
  { key: 'view_reports', label: 'الإحصائيات والتقارير', section: 'reports' },
  // Rank permissions that already existed keep their Arabic labels.
  { key: 'manage_ranks', label: RANK_PERMISSION_LABELS.manage_ranks, section: 'ranks' },
  { key: 'manage_boxes', label: RANK_PERMISSION_LABELS.manage_boxes, section: 'boxes' },
  { key: 'manage_balances', label: RANK_PERMISSION_LABELS.manage_balances, section: 'balances' },
  { key: 'system_settings', label: RANK_PERMISSION_LABELS.system_settings, section: 'settings' },
  { key: 'support_tickets', label: RANK_PERMISSION_LABELS.support_tickets, section: 'support' },
  { key: 'view_users', label: RANK_PERMISSION_LABELS.view_users, section: 'users' },
  { key: 'view_recharge_orders', label: RANK_PERMISSION_LABELS.view_recharge_orders, section: 'orders' },
  { key: 'agent_panel', label: RANK_PERMISSION_LABELS.agent_panel, section: 'agent' },
];

export const PERMISSION_KEYS = PROFILE_PERMISSION_CATALOG.map((item) => item.key);

export function isValidPermission(key: string): boolean {
  return key === '*' || PERMISSION_KEYS.includes(key);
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
  return [...set];
}

export async function hasPermission(userId: string, key: string): Promise<boolean> {
  const permissions = await effectivePermissions(userId);
  return permissions.includes('*') || permissions.includes(key);
}
