/**
 * Where a recharge / diamond / gold tap goes.
 * Girls open their own earnings page (wallet + withdrawal), everyone else opens
 * the official recharge agents — recharge is handled by the agents, not in-app.
 */
export function moneyEntryPath(gender: string | null | undefined): string {
  return gender === 'female' ? '/earnings' : '/agents';
}
