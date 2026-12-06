import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useToast } from '../../lib/ui';
import type { StaffBoxRow, StaffOverview } from './types';

interface Draft {
  id: string;
  rankKey: string;
  rankName: string;
  name: string;
  coins: string;
  active: boolean;
  extras: StaffBoxRow['extras'];
}

/**
 * «إدارة البوكسات اليومية» panel (permission `manage_boxes`): the reward every
 * holder of a rank can claim once per Baghdad day. The coins column is the same
 * number the rank card shows, because the server keeps both in sync.
 */
export default function StaffBoxesPanel() {
  const { lang } = useI18n();
  const toast = useToast();
  const ar = lang === 'ar';
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState('');
  const [stats, setStats] = useState({ claimsToday: 0, coinsToday: 0 });

  const load = useCallback(async () => {
    try {
      const overview = await api<StaffOverview>('/ranks/manage/overview');
      const names = new Map(overview.ranks.map((rank) => [rank.key, ar ? rank.nameAr : rank.nameEn || rank.nameAr]));
      setDrafts(
        overview.boxes.map((box) => ({
          id: box.id,
          rankKey: box.rankKey,
          rankName: names.get(box.rankKey) ?? box.rankKey,
          name: box.name,
          coins: String(box.coins),
          active: box.isActive,
          extras: box.extras ?? [],
        }))
      );
      setStats({ claimsToday: overview.claimsToday, coinsToday: overview.coinsToday });
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  }, [ar, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = (rankKey: string, changes: Partial<Draft>) =>
    setDrafts((list) => list.map((row) => (row.rankKey === rankKey ? { ...row, ...changes } : row)));

  const save = async (draft: Draft) => {
    setBusy(draft.rankKey);
    try {
      await api('/ranks/manage/boxes', {
        method: 'POST',
        body: {
          rankKey: draft.rankKey,
          name: draft.name,
          coins: Math.max(0, Math.round(Number(draft.coins) || 0)),
          extras: draft.extras,
          isActive: draft.active,
        },
      });
      toast.push(ar ? 'تم حفظ البوكس' : 'Box saved', 'success');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const remove = async (draft: Draft) => {
    setBusy(draft.rankKey);
    try {
      await api(`/ranks/manage/boxes/${draft.id}`, { method: 'DELETE' });
      toast.push(ar ? 'تم حذف البوكس' : 'Box deleted', 'success');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="staff-card">
      <div className="tiny muted">
        {ar
          ? `اليوم: ${stats.claimsToday} استلام · ${stats.coinsToday} ماس`
          : `Today: ${stats.claimsToday} claims · ${stats.coinsToday} coins`}
      </div>

      {drafts.length === 0 ? (
        <div className="tiny muted center staff-empty">{ar ? 'لا توجد بوكسات' : 'No boxes yet'}</div>
      ) : null}

      <div className="staff-list">
        {drafts.map((draft) => (
          <div key={draft.rankKey} className="staff-box-row">
            <div className="staff-ticket-top">
              <span className="staff-ticket-name">{draft.rankName}</span>
              <button
                className={`staff-chip ${draft.active ? 'on' : ''}`}
                onClick={() => patch(draft.rankKey, { active: !draft.active })}
              >
                {draft.active ? (ar ? 'مفعّل' : 'On') : ar ? 'موقوف' : 'Off'}
              </button>
            </div>
            <label className="staff-field">
              <span>{ar ? 'اسم البوكس' : 'Box name'}</span>
              <input
                className="input"
                value={draft.name}
                onChange={(event) => patch(draft.rankKey, { name: event.target.value })}
              />
            </label>
            <label className="staff-field">
              <span>{ar ? 'الماس' : 'Diamonds'}</span>
              <input
                className="input"
                inputMode="numeric"
                value={draft.coins}
                onChange={(event) => patch(draft.rankKey, { coins: event.target.value })}
              />
            </label>
            <div className="staff-form-row">
              <button
                className="btn btn-primary btn-sm"
                disabled={busy === draft.rankKey}
                onClick={() => void save(draft)}
              >
                {ar ? 'حفظ' : 'Save'}
              </button>
              <button
                className="btn btn-ghost btn-sm"
                disabled={busy === draft.rankKey}
                onClick={() => void remove(draft)}
              >
                {ar ? 'حذف' : 'Delete'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
