import { ActivityLadderPage } from '../../components/activities/ActivityLadderPage';

/** «نشاط الاستهلاك» — a separate route and a separate ranking from recharge. */
export default function ConsumptionActivity() {
  return <ActivityLadderPage kind="consumption" />;
}
