import { Router } from 'express';
import { q } from '../db';
import { reqUser, requireAuth } from '../auth';
import { effectivePermissions } from '../permissions';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAuth());

interface FunctionRow {
  key: string;
  name_ar: string;
  name_en: string;
  icon: string;
  url: string;
  permission: string | null;
  kind: string;
  sort_order: number;
}

/**
 * «الوظائف شائعة الاستخدام» — the tiles of the royal profile.
 *
 * The list is data (`profile_functions`), so the admin can add, rename, reorder,
 * hide or delete a tile without a code change. A tile that carries a permission
 * is returned only when the caller really holds it (rank permission or a direct
 * grant), which is why granting/revoking shows or hides its icon automatically.
 * Nothing here reads or writes a wallet.
 */
router.get(
  '/functions',
  asyncHandler(async (req, res) => {
    const me = reqUser(req).id;
    const [rows, permissions] = await Promise.all([
      q<FunctionRow>(
        `SELECT key, name_ar, name_en, icon, url, permission, kind, sort_order
         FROM profile_functions
         WHERE is_active
         ORDER BY sort_order, key`
      ),
      effectivePermissions(me),
    ]);
    const allowed = (permission: string | null) =>
      !permission || permissions.includes('*') || permissions.includes(permission);
    res.json({
      functions: rows
        .filter((row) => allowed(row.permission))
        .map((row) => ({
          key: row.key,
          nameAr: row.name_ar,
          nameEn: row.name_en,
          icon: row.icon,
          url: row.url,
          permission: row.permission,
          kind: row.kind,
        })),
      permissions,
    });
  })
);

export default router;
