import { useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Avatar, formatCoins, useToast } from '../../lib/ui';
import type { StaffMember } from './types';

type Currency = 'diamonds' | 'gold' | 'beans';

/**
 * «إدارة الأرصدة» panel (permission `manage_balances`): adds or removes diamonds,
 * gold or beans for one member. The movement is written to the same ledgers the
 * administration uses, and the member is notified with the amount and the note.
 */
export default function StaffBalancesPanel() {
  const { lang } = useI18n();
  const toast = useToast();
  const ar = lang === 'ar';
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<StaffMember[] | null>(null);
  const [target, setTarget] = useState<StaffMember | null>(null);
  const [currency, setCurrency] = useState<Currency>('diamonds');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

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

  const apply = async () => {
    if (!target) return;
    const value = Math.trunc(Number(amount) || 0);
    if (!value) {
      toast.push(ar ? 'أدخل مبلغاً غير صفري' : 'Enter a non-zero amount', 'error');
      return;
    }
    setBusy(true);
    try {
      const response = await api<{ balance: number }>(`/staff/users/${target.id}/balance`, {
        method: 'POST',
        body: { currency, amount: value, note: note.trim() || undefined },
      });
      toast.push(ar ? 'تم تنفيذ العملية' : 'Done', 'success');
      if (currency === 'diamonds') {
        const balance = response.balance;
        setTarget({ ...target, balance });
        setUsers((list) => (list ?? []).map((row) => (row.id === target.id ? { ...row, balance } : row)));
      }
      setAmount('');
      setNote('');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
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
          <button key={user.id} className="staff-ticket" onClick={() => setTarget(user)}>
            <Avatar user={user} size={40} />
            <div className="staff-ticket-main">
              <div className="staff-ticket-top">
                <span className="staff-ticket-name">{user.displayName}</span>
              </div>
              <div className="staff-ticket-last">
                #{user.username} · {formatCoins(user.balance)}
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

          <div className="staff-filters">
            {(['diamonds', 'gold', 'beans'] as Currency[]).map((key) => (
              <button
                key={key}
                className={`staff-chip ${currency === key ? 'on' : ''}`}
                onClick={() => setCurrency(key)}
              >
                {key === 'diamonds' ? (ar ? 'ماس' : 'Diamonds') : key === 'gold' ? (ar ? 'ذهب' : 'Gold') : ar ? 'فاصوليا' : 'Beans'}
              </button>
            ))}
          </div>

          <label className="staff-field">
            <span>{ar ? 'المبلغ (سالب للخصم)' : 'Amount (negative to deduct)'}</span>
            <input
              className="input"
              inputMode="numeric"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0"
            />
          </label>

          <label className="staff-field">
            <span>{ar ? 'ملاحظة تظهر للعضو' : 'Note shown to the member'}</span>
            <input
              className="input"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          <button className="btn btn-primary btn-block" disabled={busy} onClick={() => void apply()}>
            {busy ? (ar ? 'جارٍ التنفيذ…' : 'Applying…') : ar ? 'تنفيذ' : 'Apply'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
