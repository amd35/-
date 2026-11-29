import { adminSpendChests, adminSpendProgress, spendChestById } from '../spendChests';
import { createChestAdminRouter } from './chestAdminRouter';

/** Admin controls for «نشاط دعم الاستهلاك» (independent from the recharge activity). */
export default createChestAdminRouter({
  path: 'spend-chests',
  table: 'spend_chests',
  slugPrefix: 'spend',
  listChests: adminSpendChests,
  listProgress: adminSpendProgress,
  chestById: spendChestById,
});
