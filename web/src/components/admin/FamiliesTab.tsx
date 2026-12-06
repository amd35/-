import { useMemo, useRef, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { Icon, Sheet, formatCoins, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Table, adminError, useAdminData } from './shared';

interface AdminFamily {
  id: string;
  name: string;
  description: string;
  logoUrl: string | null;
  leaderName: string;
  members: number;
  points: number;
  level: number;
  isActive: boolean;
  suspendedReason: string | null;
}

interface AdminRequest {
  id: string;
  family_id: string;
  family_name: string;
  user_id: string;
  display_name: string | null;
  username: string | null;
  message: string;
  created_at: string;
}

interface AdminGame {
  key: string;
  nameAr: string;
  subtitleAr: string;
  minBet: number;
  maxBet: number;
  multiplier: number;
  isActive: boolean;
}

interface AdminBet {
  id: string;
  game: string;
  bet: number;
  pick: string;
  outcome: string;
  payout: number;
  roomName: string;
  userName: string;
  createdAt: string;
}

interface AdminTransaction {
  id: string;
  userName: string;
  type: string;
  amount: number;
  balanceAfter: number;
  createdAt: string;
}

const TX_LABEL: Record<string, string> = {
  room_game_bet: 'رهان لعبة',
  room_game_win: 'فوز لعبة',
  gift_send: 'إرسال هدية',
  lucky_gift: 'هدية حظ',
  room_ad_gift: 'متجر الغرفة',
};

/**
 * «العائلات وألعاب الرهن» — one central screen for the administration:
 * every family, pending requests, the betting limits and multipliers, and the
 * diamond ledger behind them.
 */
export default function FamiliesTab() {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<AdminFamily | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editLogo, setEditLogo] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [txFilter, setTxFilter] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const families = useAdminData<{ families: AdminFamily[] }>('/admin/families');
  const requests = useAdminData<{ requests: AdminRequest[] }>('/admin/families/requests');
  const games = useAdminData<{ games: AdminGame[]; bets: AdminBet[] }>('/admin/room-games');
  const transactions = useAdminData<{ transactions: AdminTransaction[] }>(
    `/admin/diamond-transactions${txFilter ? `?type=${txFilter}` : ''}`
  );

  const shownFamilies = useMemo(() => {
    const search = query.trim();
    const list = families.data?.families ?? [];
    return search ? list.filter((family) => family.name.includes(search)) : list;
  }, [families.data, query]);

  const draftGames = useMemo(() => {
    const map: Record<string, { minBet: string; maxBet: string; multiplier: string; isActive: boolean }> = {};
    for (const game of games.data?.games ?? []) {
      map[game.key] = {
        minBet: String(game.minBet),
        maxBet: String(game.maxBet),
        multiplier: String(game.multiplier),
        isActive: game.isActive,
      };
    }
    return map;
  }, [games.data]);
  const [gameDrafts, setGameDrafts] = useState<Record<string, { minBet: string; maxBet: string; multiplier: string; isActive: boolean }> | null>(null);
  const drafts = gameDrafts ?? draftGames;

  const openEdit = (family: AdminFamily) => {
    setEditing(family);
    setEditName(family.name);
    setEditDescription(family.description ?? '');
    setEditLogo(family.logoUrl ?? '');
    setEditActive(family.isActive);
  };

  const saveFamily = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await api(`/admin/families/${editing.id}`, {
        admin: true,
        method: 'PATCH',
        body: {
          name: editName.trim(),
          description: editDescription,
          logoUrl: editLogo || null,
          isActive: editActive,
        },
      });
      toast.push('تم حفظ العائلة', 'success');
      setEditing(null);
      void families.reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeFamily = async (family: AdminFamily) => {
    if (!window.confirm(`حذف عائلة «${family.name}» نهائياً؟`)) return;
    try {
      await api(`/admin/families/${family.id}`, { admin: true, method: 'DELETE' });
      toast.push('تم حذف العائلة', 'success');
      void families.reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ url: string }>('/uploads', { method: 'POST', form });
      setEditLogo(uploaded.url);
    } catch (error) {
      toast.push(adminError(error), 'error');
    } finally {
      setUploading(false);
    }
  };

  const saveGame = async (game: AdminGame) => {
    const draft = drafts[game.key];
    if (!draft) return;
    try {
      await api(`/admin/room-games/${game.key}`, {
        admin: true,
        method: 'PATCH',
        body: {
          minBet: Number(draft.minBet),
          maxBet: Number(draft.maxBet),
          multiplier: Number(draft.multiplier),
          isActive: draft.isActive,
        },
      });
      toast.push('تم تحديث اللعبة', 'success');
      void games.reload();
    } catch (error) {
      toast.push(adminError(error), 'error');
    }
  };

  return (
    <div className="stack">
      <AdminCard
        title="العائلات"
        subtitle="كل العائلات مع أرقامها الحقيقية — أوقف أو عدّل أو احذف المخالف"
        actions={
          <div className="inline" style={{ gap: 6 }}>
            <input
              className="input"
              style={{ width: 190 }}
              placeholder="ابحث باسم العائلة"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void families.reload();
              }}
            />
            <button className="btn btn-ghost btn-sm" onClick={() => void families.reload()}>
              <Icon name="search" size={14} /> بحث
            </button>
          </div>
        }
      >
        {!families.data ? (
          <Empty text="جارٍ التحميل" />
        ) : shownFamilies.length === 0 ? (
          <Empty text="لا توجد عائلات" />
        ) : (
          <Table head={['العائلة', 'القائد', 'الأعضاء', 'النقاط', 'المستوى', 'الحالة', 'إجراءات']}>
            {shownFamilies.map((family) => (
              <tr key={family.id}>
                <td>
                  <b>{family.name}</b>
                </td>
                <td>{family.leaderName || '—'}</td>
                <td>{family.members}</td>
                <td>{formatCoins(family.points)}</td>
                <td>{family.level}</td>
                <td>{family.isActive ? 'نشطة' : 'موقوفة'}</td>
                <td>
                  <div className="inline" style={{ gap: 4 }}>
                    <button className="btn btn-ghost btn-xs" onClick={() => openEdit(family)}>
                      تعديل
                    </button>
                    <button className="btn btn-danger btn-xs" onClick={() => void removeFamily(family)}>
                      حذف
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <AdminCard title="طلبات الانضمام المعلّقة" subtitle="مراجعة مركزية لكل طلبات العائلات">
        {!requests.data ? (
          <Empty text="جارٍ التحميل" />
        ) : requests.data.requests.length === 0 ? (
          <Empty text="لا طلبات معلّقة" />
        ) : (
          <Table head={['العائلة', 'المستخدم', 'الرسالة', 'التاريخ']}>
            {requests.data.requests.map((request) => (
              <tr key={request.id}>
                <td>{request.family_name}</td>
                <td>{request.display_name || request.username || '—'}</td>
                <td>{request.message || '—'}</td>
                <td className="tiny muted">{new Date(request.created_at).toLocaleString('ar-IQ')}</td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <AdminCard title="ألعاب الرهن" subtitle="حدود الرهان ومضاعفات الجوائز — النتيجة دائماً من الخادم">
        {!games.data ? (
          <Empty text="جارٍ التحميل" />
        ) : (
          <>
            <div className="admin-games-grid">
              {games.data.games.map((game) => {
                const draft = drafts[game.key];
                if (!draft) return null;
                return (
                  <div key={game.key} className="admin-game-card">
                    <div className="section-head">
                      <div>
                        <b>{game.nameAr}</b>
                        <div className="tiny muted">{game.subtitleAr}</div>
                      </div>
                      <label className="inline tiny">
                        <input
                          type="checkbox"
                          checked={draft.isActive}
                          onChange={(event) =>
                            setGameDrafts({ ...drafts, [game.key]: { ...draft, isActive: event.target.checked } })
                          }
                        />
                        مفعّلة
                      </label>
                    </div>
                    <div className="admin-game-fields">
                      <Field label="أقل رهان">
                        <input
                          className="input"
                          type="number"
                          value={draft.minBet}
                          onChange={(event) =>
                            setGameDrafts({ ...drafts, [game.key]: { ...draft, minBet: event.target.value } })
                          }
                        />
                      </Field>
                      <Field label="أعلى رهان">
                        <input
                          className="input"
                          type="number"
                          value={draft.maxBet}
                          onChange={(event) =>
                            setGameDrafts({ ...drafts, [game.key]: { ...draft, maxBet: event.target.value } })
                          }
                        />
                      </Field>
                      <Field label="أعلى مضاعف">
                        <input
                          className="input"
                          type="number"
                          value={draft.multiplier}
                          onChange={(event) =>
                            setGameDrafts({ ...drafts, [game.key]: { ...draft, multiplier: event.target.value } })
                          }
                        />
                      </Field>
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={() => void saveGame(game)}>
                      حفظ
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="section-head" style={{ marginTop: 10 }}>
              <h3 style={{ fontSize: 14 }}>آخر المشاركات</h3>
            </div>
            <Table head={['اللعبة', 'اللاعب', 'الغرفة', 'الرهان', 'الاختيار', 'النتيجة', 'الربح']}>
              {games.data.bets.map((bet) => (
                <tr key={bet.id}>
                  <td>{bet.game}</td>
                  <td>{bet.userName}</td>
                  <td>{bet.roomName || '—'}</td>
                  <td>{formatCoins(bet.bet)}</td>
                  <td>{bet.pick}</td>
                  <td>{bet.outcome === 'win' ? 'فوز' : bet.outcome === 'lose' ? 'خسارة' : 'معلّق'}</td>
                  <td>{bet.payout ? formatCoins(bet.payout) : '—'}</td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </AdminCard>

      <AdminCard
        title="سجل معاملات الماس"
        subtitle="الرهانات والجوائز والهدايا — للتدقيق"
        actions={
          <select
            className="input"
            style={{ width: 170 }}
            value={txFilter}
            onChange={(event) => {
              setTxFilter(event.target.value);
            }}
          >
            <option value="">الكل</option>
            {Object.entries(TX_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        }
      >
        {!transactions.data ? (
          <Empty text="جارٍ التحميل" />
        ) : (
          <Table head={['المستخدم', 'النوع', 'المبلغ', 'الرصيد بعد', 'التاريخ']}>
            {transactions.data.transactions.map((tx) => (
              <tr key={tx.id}>
                <td>{tx.userName}</td>
                <td>{TX_LABEL[tx.type] ?? tx.type}</td>
                <td style={{ color: tx.amount >= 0 ? '#4ade80' : '#f87171' }}>{formatCoins(tx.amount)}</td>
                <td>{formatCoins(tx.balanceAfter)}</td>
                <td className="tiny muted">{new Date(tx.createdAt).toLocaleString('ar-IQ')}</td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title="تعديل العائلة">
        <div className="stack">
          <div className="family-logo-upload">
            <span className="family-logo" style={{ width: 70, height: 70 }}>
              {editLogo ? <img src={assetUrl(editLogo)} alt={editName} /> : <Icon name="shield" size={24} />}
            </span>
            <button className="btn btn-ghost btn-xs" onClick={() => fileRef.current?.click()} disabled={uploading}>
              <Icon name="image" size={14} /> {uploading ? 'جارٍ الرفع' : 'تغيير الشعار'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = '';
              }}
            />
          </div>
          <Field label="اسم العائلة">
            <input className="input" value={editName} maxLength={24} onChange={(event) => setEditName(event.target.value)} />
          </Field>
          <Field label="الوصف">
            <textarea
              className="input"
              rows={3}
              maxLength={300}
              value={editDescription}
              onChange={(event) => setEditDescription(event.target.value)}
            />
          </Field>
          <label className="inline tiny">
            <input type="checkbox" checked={editActive} onChange={(event) => setEditActive(event.target.checked)} />
            العائلة نشطة
          </label>
          <button className="btn btn-primary btn-block" onClick={() => void saveFamily()} disabled={busy || uploading}>
            حفظ التغييرات
          </button>
        </div>
      </Sheet>
    </div>
  );
}
