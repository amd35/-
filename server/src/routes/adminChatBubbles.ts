import { Router } from 'express';
import { requireAdmin } from '../auth';
import {
  BUBBLE_SKINS,
  readChatBubbles,
  resetChatBubbles,
  updateChatBubbles,
} from '../chatBubbles';
import { asyncHandler } from '../utils';

const router = Router();
router.use(requireAdmin());

/** «فقاعات الدردشة»: the seven looks, their colours and the VIP threshold. */
router.get(
  '/chat-bubbles',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const settings = await readChatBubbles();
    res.json({ styles: BUBBLE_SKINS, ...settings });
  })
);

router.put(
  '/chat-bubbles',
  asyncHandler(async (req, res) => {
    res.json(await updateChatBubbles(req.body));
  })
);

router.delete(
  '/chat-bubbles',
  asyncHandler(async (_req, res) => {
    res.json(await resetChatBubbles());
  })
);

export default router;
