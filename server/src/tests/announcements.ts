/**
 * End-to-end verification of the announcement centre (مركز إعلانات يلا فون).
 *
 *   docker compose exec -T api npx tsx src/tests/announcements.ts
 *
 * It registers an admin-flagged account and a member, publishes announcements
 * through the admin API, drives the member side (list, view, reaction, comment,
 * reply through support), then deletes every record it created. Announcements are
 * targeted at the two test accounts only, so no real account is ever notified.
 */
import { q } from '../db';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000/api';

let checks = 0;
let failures = 0;

function ok(condition: boolean, label: string, extra?: unknown): void {
  checks += 1;
  if (condition) {
    console.log(`  \u2713 ${label}`);
  } else {
    failures += 1;
    console.error(`  \u2717 ${label}`, extra === undefined ? '' : JSON.stringify(extra));
  }
}

function section(title: string): void {
  console.log(`\n== ${title}`);
}

interface ApiResult<T = any> {
  status: number;
  data: T;
}

async function call<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method: options.method || (options.body ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : {} };
}

interface Session {
  token: string;
  id: string;
  email: string;
  password: string;
}

const stamp = Date.now().toString(36);

async function register(label: string): Promise<Session> {
  const email = `ann.${label}.${stamp}@connectplus.test`;
  const password = 'Passw0rd!2026';
  const response = await call('/auth/register', {
    method: 'POST',
    body: {
      email,
      password,
      displayName: `Ann ${label}`,
      username: `an${label}${stamp}`.slice(0, 20),
    },
  });
  if (response.status !== 201) {
    throw new Error(`register ${label} failed: ${response.status} ${JSON.stringify(response.data)}`);
  }
  return { token: response.data.token, id: response.data.user.id, email, password };
}

async function main(): Promise<void> {
  const author = await register('a');
  const member = await register('b');
  // The admin API accepts an app account flagged `is_admin` with its own token.
  await q('UPDATE users SET is_admin = true WHERE id = $1', [author.id]);

  const created: string[] = [];
  const base = { title: `إعلان تجريبي ${stamp}`, body: 'نص الإعلان التجريبي للاختبار.' };

  try {
    section('Admin: announcement management');
    const pushStatus = await call('/admin/announcements/push-status', { token: author.token });
    ok(
      pushStatus.status === 200 && pushStatus.data.configured === false,
      'push reports unconfigured without FCM keys'
    );

    const forbidden = await call('/admin/announcements', { token: member.token });
    ok(forbidden.status === 403, 'regular member cannot open the admin tab');

    const published = await call('/admin/announcements', {
      method: 'POST',
      token: author.token,
      body: {
        ...base,
        category: 'official',
        audience: 'selected',
        userIds: [author.id, member.id],
        action: 'publish',
      },
    });
    const allId = String(published.data.id || '');
    if (allId) created.push(allId);
    ok(
      published.status === 201 && published.data.status === 'published',
      'admin publishes an announcement',
      published.data
    );
    ok(Number(published.data.recipients) === 2, 'recipient rows materialised for every target');

    const draft = await call('/admin/announcements', {
      method: 'POST',
      token: author.token,
      body: { title: `مسودة ${stamp}`, body: 'مسودة غير منشورة', action: 'draft' },
    });
    const draftId = String(draft.data.id || '');
    if (draftId) created.push(draftId);
    ok(draft.status === 201 && draft.data.status === 'draft', 'draft stays unpublished', draft.data);

    section('Member: list, unread, view, read-all');
    const list = await call('/announcements', { token: member.token });
    const items: Array<{ id: string; read: boolean }> = Array.isArray(list.data.announcements)
      ? list.data.announcements
      : [];
    ok(
      list.status === 200 && items.some((item) => item.id === allId),
      'member sees the published announcement'
    );
    ok(!items.some((item) => item.id === draftId), 'member does not see the draft');

    const me = await call('/auth/me', { token: member.token });
    ok(Number(me.data.unreadAnnouncements) >= 1, 'unread counter exposed on /auth/me', {
      unread: me.data.unreadAnnouncements,
    });

    const viewed = await call(`/announcements/${allId}/view`, { method: 'POST', token: member.token });
    ok(viewed.status === 200 && Number(viewed.data.unread) === 0, 'viewing marks it read', viewed.data);

    const readAll = await call('/announcements/read-all', { method: 'POST', token: member.token });
    ok(readAll.status === 200 && readAll.data.unread === 0, 'read-all clears the badge');

    section('Member: reactions, comments, reply');
    const reacted = await call(`/announcements/${allId}/reaction`, {
      method: 'POST',
      token: member.token,
      body: { emoji: '👍' },
    });
    ok(
      reacted.status === 200 &&
        reacted.data.myReaction === '👍' &&
        Number(reacted.data.reactions?.['👍']) === 1,
      'reaction counted',
      reacted.data
    );
    const cleared = await call(`/announcements/${allId}/reaction`, {
      method: 'POST',
      token: member.token,
      body: { emoji: '👍' },
    });
    ok(cleared.status === 200 && cleared.data.myReaction === null, 'tapping the same emoji clears it');

    const commented = await call(`/announcements/${allId}/comments`, {
      method: 'POST',
      token: member.token,
      body: { body: 'تعليق اختباري' },
    });
    ok(
      commented.status === 201 && commented.data.comment?.body === 'تعليق اختباري',
      'comment stored',
      commented.data
    );
    const comments = await call(`/announcements/${allId}/comments`, { token: member.token });
    ok(comments.data.comments?.length === 1, 'comment listed');

    const reply = await call(`/announcements/${allId}/reply`, {
      method: 'POST',
      token: member.token,
      body: { message: 'استفسار عن الإعلان' },
    });
    ok(
      reply.status === 201 && Boolean(reply.data.conversationId),
      'reply opens the official support conversation',
      reply.data
    );

    section('Admin: publish the draft, targeted audience, stats');
    const late = await call(`/admin/announcements/${draftId}/publish`, {
      method: 'POST',
      token: author.token,
    });
    ok(late.status === 200 && Number(late.data.recipients) >= 1, 'draft published later', late.data);

    const targeted = await call('/admin/announcements', {
      method: 'POST',
      token: author.token,
      body: {
        title: `إعلان موجه ${stamp}`,
        body: 'لهذا العضو فقط',
        audience: 'selected',
        userIds: [member.id],
        action: 'publish',
      },
    });
    const targetedId = String(targeted.data.id || '');
    if (targetedId) created.push(targetedId);
    ok(Number(targeted.data.recipients) === 1, 'targeted announcement reaches one member', targeted.data);

    const detail = await call(`/admin/announcements/${allId}`, { token: author.token });
    ok(
      detail.status === 200 &&
        Number(detail.data.announcement?.stats?.recipients) === 2 &&
        Number(detail.data.announcement?.stats?.comments) === 1,
      'admin sees delivery and comment stats',
      detail.data.announcement?.stats
    );
  } finally {
    section('Cleanup');
    for (const id of created) {
      await call(`/admin/announcements/${id}`, { method: 'DELETE', token: author.token }).catch(
        () => undefined
      );
    }
    await q('DELETE FROM announcements WHERE title LIKE $1', [`%${stamp}%`]).catch(() => undefined);
    const deletedA = await call('/auth/me', {
      method: 'DELETE',
      token: author.token,
      body: { password: author.password },
    });
    const deletedB = await call('/auth/me', {
      method: 'DELETE',
      token: member.token,
      body: { password: member.password },
    });
    ok(deletedA.status === 200 && deletedB.status === 200, 'test accounts deleted');
  }

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error('\nAnnouncements run crashed:', error);
  process.exit(1);
});
