import { Router } from 'express';
import { requireAdmin } from '../auth';
import { asyncHandler } from '../utils';
import { adminDeleteFamily, adminFamilies, adminFamilyDetail, adminUpdateFamily } from '../families';

const router = Router();
router.use(requireAdmin());

/** Every family, with search over the family name and its leader. */
router.get(
  '/families',
  asyncHandler(async (req, res) => {
    res.json({ families: await adminFamilies(String(req.query.q || '')) });
  })
);

/** One family with its members and requests. */
router.get(
  '/families/:id',
  asyncHandler(async (req, res) => {
    res.json(await adminFamilyDetail(req.params.id));
  })
);

/** Rename, re-point, suspend or adjust the family's activity points. */
router.patch(
  '/families/:id',
  asyncHandler(async (req, res) => {
    res.json(
      await adminUpdateFamily(req.params.id, {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        description:
          req.body?.description !== undefined ? String(req.body.description) : undefined,
        avatarUrl: req.body?.avatarUrl !== undefined ? (req.body.avatarUrl ? String(req.body.avatarUrl) : null) : undefined,
        status:
          req.body?.status !== undefined
            ? (String(req.body.status) as 'active' | 'suspended')
            : undefined,
        points: req.body?.points !== undefined ? Number(req.body.points) : undefined,
      })
    );
  })
);

/** Delete a family that violates the rules. */
router.delete(
  '/families/:id',
  asyncHandler(async (req, res) => {
    res.json(await adminDeleteFamily(req.params.id));
  })
);

export default router;
