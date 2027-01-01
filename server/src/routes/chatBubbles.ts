import { Router } from 'express';
import { BUBBLE_SKINS, readChatBubbles } from '../chatBubbles';
import { asyncHandler } from '../utils';

const router = Router();

/**
 * The live bubble palette for every client. The admin panel writes it through
 * /api/admin/chat-bubbles; members can only read.
 */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const settings = await readChatBubbles();
    res.json({ styles: BUBBLE_SKINS, ...settings });
  })
);

export default router;
