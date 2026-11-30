import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, useToast } from '../../lib/ui';
import type { StaffMember, StaffOverview } from './types';

/**
 * «إدارة الرتب» panel (permission `manage_ranks`): grant or revoke a rank for one
 * member. The server re-checks the permission and refuses to grant a rank at or
 * above the actor's own authority, so this screen is only the control surface.
 */
export default function StaffRanksPanel() {
  const { lang } = useI18n();
  const toast = useToast();
  const ar = lang === 'ar';
  const [data, setData] = useState<StaffOverview | null>(null);
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<StaffMember[] | null>(null);
  const [target, setTarget] = useState<StaffMember | null>(null);
  const [rankKey, setRankKey] = useState('');
  const [days, setDays] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<StaffOverview>('/ranks/manage/overview'));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const search = async () => {
    const value = query.trim();
    if (!value) return;
    try {
      const response = await api<{ users: StaffMember[] }>(
        `/staff/users?q=${encodeURIComponent(value)}`
      );
      setUsers(response.users);
      setTarget(null);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const run = async (path: string, body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body });
      toast.push(done, 'success');
      setTarget(null);
      setRankKey('');
      setDays('');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const grant = () => {
    if (!target || !rankKey) return;
    const durationDays = days.trim() ? Number(days) : undefined;
    void run(
      '/ranks/manage/grant',
      { userId: target.id, rankKey, durationDays },
      ar ? 'تم منح الرتبة' : 'Rank granted'
    );
  };

  const revoke = () => {
    if (!target) return;
    void run('/ranks/manage/revoke', { userId: target.id }, ar ? 'تم سحب الرتبة' : 'Rank revoked');
  };

  return (
    <>
      <section className="staff-card">
        <div className="staff-search">
          <input
            className="input"
            placeholder={ar ? 'ابحث عن عضو بالاسم أو رقم ID' : 'Search a member by name or ID'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void search();
            }}
          />
          <button className="btn btn-primary btn-sm" onClick={() => void search()}>
            {ar ? 'بحث' : 'Search'}
          </button>
        </div>

        {users && users.length === 0 ? (
          <div className="tiny muted center staff-empty">{ar ? 'لا توجد نتائج' : 'No results'}</div>
        ) : null}

        <div className="staff-list">
          {(users ?? []).map((user) => (
            <button
              key={user.id}
              className="staff-ticket"
              onClick={() => {
                setTarget(user);
                setRankKey('');
                setDays('');
              }}
            >
              <Avatar user={user} size={40} />
              <div className="staff-ticket-main">
                <div className="staff-ticket-top">
                  <span className="staff-ticket-name">{user.displayName}</span>
                </div>
                <div className="staff-ticket-last">
                  #{user.username}
                  {user.rank ? ` · ${user.rank.nameAr}` : ''}
                </div>
              </div>
            </button>
          ))}
        </div>

        {target ? (
          <div className="staff-form">
            <div className="tiny muted">
              {ar ? 'العضو المحدد' : 'Selected member'}: {target.displayName} · #{target.username}
            </div>
            <label className="staff-field">
              <span>{ar ? 'الرتبة' : 'Rank'}</span>
              <select
                className="input"
                value={rankKey}
                onChange={(event) => setRankKey(event.target.value)}
              >
                <option value="">{ar ? 'اختر رتبة…' : 'Choose a rank…'}</option>
                {(data?.ranks ?? [])
                  .filter((rank) => rank.isActive)
                  .map((rank) => (
                    <option key={rank.key} value={rank.key}>
                      {ar ? rank.nameAr : rank.nameEn || rank.nameAr}
                    </option>
                  ))}
              </select>
            </label>
            <label className="staff-field">
              <span>{ar ? 'المدة بالأيام (اتركه فارغاً لمدة الرتبة)' : 'Days (blank = rank duration)'}</span>
              <input
                className="input"
                inputMode="numeric"
                value={days}
                onChange={(event) => setDays(event.target.value)}
              />
            </label>
            <div className="staff-form-row">
              <button
                className="btn btn-primary btn-sm"
                disabled={busy || !rankKey}
                onClick={grant}
              >
                {ar ? 'منح الرتبة' : 'Grant rank'}
              </button>
              <button
                className="btn btn-ghost btn-sm"
                disabled={busy || !target.rank}
                onClick={revoke}
              >
                {ar ? 'سحب الرتبة' : 'Revoke rank'}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="staff-card">
        <div className="section-head">
          <h2>{ar ? 'الرتب' : 'Ranks'}</h2>
          <span className="tiny muted">{data?.ranks.length ?? 0}</span>
        </div>
        <div className="staff-list">
          {(data?.ranks ?? []).map((rank) => (
            <div key={rank.key} className="staff-room">
              <span className="staff-rank-dot" style={{ background: rank.color }} aria-hidden="true" />
              <div className="staff-room-main">
                <div className="staff-ticket-top">
                  <span className="staff-ticket-name">{ar ? rank.nameAr : rank.nameEn || rank.nameAr}</span>
                  {!rank.isActive ? (
                    <span className="staff-pill danger">{ar ? 'موقوفة' : 'Paused'}</span>
                  ) : null}
                </div>
                <div className="staff-ticket-last">
                  {rank.holders ?? 0} {ar ? 'حامل' : 'holders'} · {rank.permissions.length}{' '}
                  {ar ? 'صلاحية' : 'permissions'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
