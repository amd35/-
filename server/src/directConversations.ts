import type { PoolClient } from 'pg';
import { tx } from './db';

/**
 * One direct conversation per pair of members.
 *
 * The find-then-insert used to run without any lock, so two members opening the
 * chat at the same moment — or the chat list asking for the support / companion
 * thread on two parallel loads — could each create a thread, and the member saw
 * the same chat twice. The pair is serialised with a transaction-scoped advisory
 * lock, so the second caller always sees the row the first one wrote.
 */
export async function ensureDirectConversationTx(
  client: PoolClient,
  userA: string,
  userB: string
): Promise<{ id: string; created: boolean }> {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    [userA, userB].sort().join(':'),
  ]);

  const found = await client.query<{ id: string }>(
    `SELECT c.id FROM conversations c
     JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = $1
     JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = $2
     WHERE c.type = 'direct' LIMIT 1`,
    [userA, userB]
  );
  if (found.rows.length > 0) return { id: found.rows[0].id, created: false };

  const inserted = await client.query<{ id: string }>(
    `INSERT INTO conversations (type) VALUES ('direct') RETURNING id`
  );
  const id = inserted.rows[0].id;
  await client.query(
    'INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)',
    [id, userA, userB]
  );
  return { id, created: true };
}

/** Same guarantee when the caller has no transaction open yet. */
export function ensureDirectConversation(
  userA: string,
  userB: string
): Promise<{ id: string; created: boolean }> {
  return tx((client) => ensureDirectConversationTx(client, userA, userB));
}
