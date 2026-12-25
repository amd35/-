import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { one, q, tx } from './db';
import { notifyWith } from './notify';
import { findReferrer, grantReferralBonus, REFERRAL_REWARD } from './referrals';
import { moveCoins } from './wallet';
import { HttpError } from './utils';

/**
 * «دعوة الأصدقاء» — every invitation is its own unique link, so a member can send a
 * personal invite to one friend and see exactly which friend joined and what that
 * invitation paid. The payout goes through the same `referrals` ledger as
 * «رابط الحالة» (`referred_id` is unique), so one new account is rewarded once.
 */
export const FRIEND_INVITE_REWARD = REFERRAL_REWARD;

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_RE = /^[A-Z]{4}[0-9]{4}$/;

export interface FriendInviteRow {
  id: string;
  inviter_id: string;
  code: string;
  note: string | null;
  accepted_by: string | null;
  accepted_at: string | null;
  reward: number;
  created_at: string;
}

export interface InviteInvitee {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
}

function serializeInvite(row: FriendInviteRow, invitee: InviteInvitee | null) {
  return {
    id: row.id,
    code: row.code,
    note: row.note,
    status: row.accepted_by ? ('joined' as const) : ('pending' as const),
    reward: row.accepted_by ? Number(row.reward) : 0,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
    invitee,
  };
}

/** Codes share the «رابط الحالة» shape (4 letters + 4 digits) and never collide with one. */
async function uniqueInviteCode(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let letters = '';
    for (let index = 0; index < 4; index += 1) {
      letters += CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)];
    }
    const code = `${letters}${String(crypto.randomInt(10_000)).padStart(4, '0')}`;
    const clash = await one<{ taken: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM friend_invites WHERE code = $1)
           OR EXISTS (SELECT 1 FROM users WHERE referral_code = $1) AS taken`,
      [code]
    );
    if (!clash?.taken) return code;
  }
  throw new HttpError(503, 'تعذّر إنشاء رابط دعوة الآن', 'invite_code_unavailable');
}

/** Creates one personal invitation with its own code and an optional label. */
export async function createFriendInvite(inviterId: string, note?: unknown): Promise<FriendInviteRow> {
  const cleanNote = String(note ?? '').trim().slice(0, 120) || null;
  const code = await uniqueInviteCode();
  const row = await one<FriendInviteRow>(
    'INSERT INTO friend_invites (inviter_id, code, note) VALUES ($1, $2, $3) RETURNING *',
    [inviterId, code, cleanNote]
  );
  if (!row) throw new HttpError(500, 'تعذّر إنشاء رابط الدعوة', 'invite_create_failed');
  return row;
}

/** Looks an invitation up by its shared code (case-insensitive). */
export async function friendInviteByCode(code: unknown): Promise<FriendInviteRow | null> {
  const clean = String(code ?? '').trim().toUpperCase();
  if (!CODE_RE.test(clean)) return null;
  return one<FriendInviteRow>('SELECT * FROM friend_invites WHERE code = $1', [clean]);
}

/**
 * Claims an invitation for a brand-new account and pays the inviter once. The
 * conditional UPDATE makes the invite single-use, and the `referrals` row keeps the
 * whole flow idempotent: a retried signup can never pay the reward twice.
 */
export async function acceptFriendInvite(
  c: PoolClient,
  code: unknown,
  newUserId: string
): Promise<boolean> {
  const clean = String(code ?? '').trim().toUpperCase();
  if (!CODE_RE.test(clean)) return false;

  const claimed = await c.query<FriendInviteRow>(
    `UPDATE friend_invites
        SET accepted_by = $2, accepted_at = now(), reward = $3
      WHERE code = $1 AND accepted_by IS NULL AND inviter_id <> $2
      RETURNING *`,
    [clean, newUserId, FRIEND_INVITE_REWARD]
  );
  if (!claimed.rowCount) return false;
  const invite = claimed.rows[0];

  const recorded = await c.query(
    `INSERT INTO referrals (referrer_id, referred_id, reward)
     VALUES ($1, $2, $3)
     ON CONFLICT (referred_id) DO NOTHING
     RETURNING id`,
    [invite.inviter_id, newUserId, FRIEND_INVITE_REWARD]
  );
  if (!recorded.rowCount) {
    // The account was already rewarded through another link — release the invite.
    await c.query(
      'UPDATE friend_invites SET accepted_by = NULL, accepted_at = NULL, reward = 0 WHERE id = $1',
      [invite.id]
    );
    return false;
  }

  await moveCoins(c, {
    userId: invite.inviter_id,
    amount: FRIEND_INVITE_REWARD,
    type: 'friend_invite',
    refType: 'friend_invite',
    refId: invite.id,
    meta: { inviteId: invite.id, inviteeId: newUserId },
  });
  await notifyWith(
    c,
    invite.inviter_id,
    'friend_invite',
    'قبل صديق دعوتك 🎉',
    `انضم صديقك من رابط دعوتك، وأُضيفت ${FRIEND_INVITE_REWARD.toLocaleString('en-US')} ماسة إلى محفظتك`,
    { inviteId: invite.id, inviteeId: newUserId, amount: FRIEND_INVITE_REWARD }
  );
  return true;
}

/**
 * «الصق كود الدعوة» — a signed-in member types a friend's 8-character code from
 * inside the app, so an invitation never needs a link. The claim is the same
 * single-use one signup uses, so one account is still rewarded once.
 */
export async function acceptInviteByCode(userId: string, code: unknown) {
  const clean = String(code ?? '').trim().replace(/\s+/g, '').toUpperCase();
  const invite = await friendInviteByCode(clean);
  if (!invite) {
    // «كود حالتك» (the account's own share code) works here too, so any code the
    // app shows a member can be pasted — one reward per account either way.
    const referrer = await findReferrer(clean);
    if (!referrer) throw new HttpError(404, 'كود الدعوة غير صحيح', 'invite_not_found');
    if (referrer.id === userId) {
      throw new HttpError(400, 'هذا كودك أنت — أرسله لصديقك', 'own_invite');
    }
    const paid = await tx((c) => grantReferralBonus(c, referrer.id, userId));
    if (!paid) throw new HttpError(409, 'حسابك مرتبط بدعوة سابقة', 'invite_already_claimed');
    return { code: clean, inviterName: referrer.display_name, reward: REFERRAL_REWARD };
  }
  if (invite.inviter_id === userId) {
    throw new HttpError(400, 'هذا كودك أنت — أرسله لصديقك', 'own_invite');
  }
  if (invite.accepted_by) throw new HttpError(409, 'هذا الكود مستخدم من قبل', 'invite_used');

  const claimed = await tx((c) => acceptFriendInvite(c, clean, userId));
  if (!claimed) throw new HttpError(409, 'حسابك مرتبط بدعوة سابقة', 'invite_already_claimed');

  const inviter = await one<{ display_name: string }>(
    'SELECT display_name FROM users WHERE id = $1',
    [invite.inviter_id]
  );
  return { code: clean, inviterName: inviter?.display_name ?? '', reward: FRIEND_INVITE_REWARD };
}

/** Every member keeps a few ready-to-send codes, so the sheet is never empty. */
export async function ensureInviteCodes(userId: string, count = 3): Promise<void> {
  const row = await one<{ n: number }>(
    'SELECT count(*)::int AS n FROM friend_invites WHERE inviter_id = $1',
    [userId]
  );
  const missing = Math.min(Math.max(count, 0), 5) - Number(row?.n ?? 0);
  for (let index = 0; index < missing; index += 1) await createFriendInvite(userId);
}

/** The caller's invitations with who joined each one, plus the totals it paid. */
export async function friendInviteOverview(userId: string) {
  const rows = await q<
    FriendInviteRow & {
      invitee_name: string | null;
      invitee_username: string | null;
      invitee_avatar: string | null;
    }
  >(
    `SELECT fi.*, u.display_name AS invitee_name, u.username AS invitee_username,
            u.avatar_url AS invitee_avatar
       FROM friend_invites fi
       LEFT JOIN users u ON u.id = fi.accepted_by
      WHERE fi.inviter_id = $1
      ORDER BY fi.created_at DESC
      LIMIT 50`,
    [userId]
  );

  const invites = rows.map((row) =>
    serializeInvite(
      row,
      row.accepted_by
        ? {
            id: row.accepted_by,
            displayName: row.invitee_name || row.invitee_username || '',
            username: row.invitee_username || '',
            avatarUrl: row.invitee_avatar,
          }
        : null
    )
  );

  const joined = invites.filter((invite) => invite.status === 'joined').length;
  return {
    invites,
    stats: {
      invites: invites.length,
      joined,
      pending: invites.length - joined,
      earned: invites.reduce((sum, invite) => sum + invite.reward, 0),
      reward: FRIEND_INVITE_REWARD,
    },
  };
}
