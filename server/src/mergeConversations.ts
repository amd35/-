import { tx } from './db';

export interface ConversationMergeResult {
  /** Pairs that had more than one thread. */
  duplicatePairs: number;
  /** Extra threads folded into their pair's oldest thread. */
  mergedThreads: number;
  /** Messages moved into the surviving thread. */
  movedMessages: number;
  /** Threads nobody can open any more (partner account deleted) that were dropped. */
  removedOrphans: number;
}

/**
 * Cleans up threads created before `ensureDirectConversation` serialised the pair
 * with an advisory lock, plus the threads a deleted account left behind.
 *
 * Two members with more than one direct thread keep the oldest one: every message,
 * gift receipt, room invitation and support ticket is moved onto it before the
 * extra threads are deleted, so no history is lost and the chat list shows one chat
 * per person. Direct threads with fewer than two members are dropped only when the
 * remaining member is the bot or the support desk (their partner is gone) — a real
 * member's history with a deleted account is left untouched.
 *
 * Safe to run on every boot: it is idempotent and does nothing on a clean database.
 */
export async function mergeDuplicateDirectConversations(): Promise<ConversationMergeResult> {
  return tx(async (client) => {
    // Keep thread creation out of the way while the pairs are rewritten.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('direct-conversations'))");

    const groups = await client.query<{ ids: string[] }>(
      `WITH direct AS (
         SELECT c.id, c.created_at,
                (SELECT array_agg(m.user_id::text ORDER BY m.user_id::text)
                   FROM conversation_members m WHERE m.conversation_id = c.id) AS members
           FROM conversations c
          WHERE c.type = 'direct'
       )
       SELECT array_agg(id ORDER BY created_at, id) AS ids
         FROM direct
        WHERE array_length(members, 1) = 2
        GROUP BY members
       HAVING count(*) > 1`
    );

    let mergedThreads = 0;
    let movedMessages = 0;
    for (const group of groups.rows) {
      const [keeper, ...extra] = group.ids;
      const moved = await client.query(
        'UPDATE messages SET conversation_id = $1 WHERE conversation_id = ANY($2::uuid[])',
        [keeper, extra]
      );
      movedMessages += moved.rowCount ?? 0;
      await client.query(
        'UPDATE gift_sends SET conversation_id = $1 WHERE conversation_id = ANY($2::uuid[])',
        [keeper, extra]
      );
      await client.query(
        'UPDATE room_invites SET conversation_id = $1 WHERE conversation_id = ANY($2::uuid[])',
        [keeper, extra]
      );
      await client.query(
        'UPDATE support_tickets SET conversation_id = $1 WHERE conversation_id = ANY($2::uuid[])',
        [keeper, extra]
      );
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id)
         SELECT $1, user_id FROM conversation_members WHERE conversation_id = ANY($2::uuid[])
         ON CONFLICT DO NOTHING`,
        [keeper, extra]
      );
      await client.query(
        `UPDATE conversations
            SET last_message_at = GREATEST(
                  last_message_at,
                  COALESCE((SELECT max(created_at) FROM messages WHERE conversation_id = $1), last_message_at)
                )
          WHERE id = $1`,
        [keeper]
      );
      await client.query('DELETE FROM conversations WHERE id = ANY($1::uuid[])', [extra]);
      mergedThreads += extra.length;
    }

    const orphans = await client.query(
      `DELETE FROM conversations c
        WHERE c.type = 'direct'
          AND (SELECT count(*) FROM conversation_members m WHERE m.conversation_id = c.id) < 2
          AND NOT EXISTS (
            SELECT 1 FROM conversation_members m
              JOIN users u ON u.id = m.user_id
             WHERE m.conversation_id = c.id AND NOT (u.is_bot OR u.is_support)
          )
        RETURNING c.id`
    );

    return {
      duplicatePairs: groups.rows.length,
      mergedThreads,
      movedMessages,
      removedOrphans: orphans.rowCount ?? 0,
    };
  });
}
