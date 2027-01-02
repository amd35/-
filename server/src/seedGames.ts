import { one } from './db';
import { seedJackarooTable } from './jackaroo';
import { seedLudoTable } from './ludo';

/**
 * «حسابات الأعضاء تلعب» — the seeded member accounts really sit at game tables.
 *
 * Every game's own engine drives their turns (the Ludo bot loop plays a seeded
 * seat exactly like a computer seat, and the Jackaroo loop plays an expired turn),
 * so nothing here invents a result: the dice, the rules and the realtime events are
 * the same a real player gets. Tables are always **free** (entry fee 0) because a
 * seeded account never moves gold.
 */

const SEED_LIKE = 'seed.%@yalaphone.app';
const LUDO_TABLES = Number(process.env.SEED_LUDO_TABLES || 3);
const JACKAROO_TABLES = Number(process.env.SEED_JACKAROO_TABLES || 1);
const LOOP_MS = Number(process.env.SEED_GAMES_MS || 45_000);

async function openLudoTables(): Promise<number> {
  const row = await one<{ n: number }>(
    `SELECT count(DISTINCT m.id)::int AS n
       FROM ludo_matches m
       JOIN ludo_players p ON p.match_id = m.id
       JOIN users u ON u.id = p.user_id
      WHERE m.status IN ('waiting', 'playing') AND u.email LIKE $1`,
    [SEED_LIKE]
  );
  let missing = LUDO_TABLES - Number(row?.n ?? 0);
  let opened = 0;
  while (missing > 0) {
    if (!(await seedLudoTable())) break;
    opened += 1;
    missing -= 1;
  }
  return opened;
}

async function openJackarooTables(): Promise<number> {
  const row = await one<{ n: number }>(
    `SELECT count(DISTINCT m.id)::int AS n
       FROM jackaroo_matches m
       JOIN jackaroo_players p ON p.match_id = m.id
       JOIN users u ON u.id = p.user_id
      WHERE m.status IN ('waiting', 'playing') AND u.email LIKE $1`,
    [SEED_LIKE]
  );
  let missing = JACKAROO_TABLES - Number(row?.n ?? 0);
  let opened = 0;
  while (missing > 0) {
    if (!(await seedJackarooTable())) break;
    opened += 1;
    missing -= 1;
  }
  return opened;
}

async function keepTables(): Promise<void> {
  try {
    await openLudoTables();
    await openJackarooTables();
  } catch (error) {
    console.error('[members] seed game tables failed', (error as Error).message);
  }
}

let timer: NodeJS.Timeout | null = null;

/** Starts the loop once. `SEED_ACTIVITY=off` disables it with the rest. */
export function startSeedGamesLoop(): void {
  if (process.env.SEED_ACTIVITY === 'off') return;
  if (timer) return;
  void keepTables();
  timer = setInterval(() => void keepTables(), LOOP_MS);
  timer.unref?.();
  console.log('[members] seeded member game tables started');
}

/** Used by the tests: opens the tables right away. */
export async function seedGameTablesNow(): Promise<{ ludo: number; jackaroo: number }> {
  return { ludo: await openLudoTables(), jackaroo: await openJackarooTables() };
}
