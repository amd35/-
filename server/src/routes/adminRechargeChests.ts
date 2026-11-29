import { adminChests, adminRechargeProgress, chestById } from '../rechargeChests';
import { createChestAdminRouter } from './chestAdminRouter';

/** Admin controls for «نشاط الشحن والصناديق الملكية». */
export default createChestAdminRouter({
  path: 'recharge-chests',
  table: 'recharge_chests',
  slugPrefix: 'chest',
  listChests: adminChests,
  listProgress: adminRechargeProgress,
  chestById,
});
