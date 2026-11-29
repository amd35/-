import { useState } from 'react';
import { api } from '../../lib/api';
import { formatCoins, useToast } from '../../lib/ui';
import { AdminCard, AdminLoading, Field, Table, adminError, useAdminData } from './shared';

interface AdminWagerGame {
  id: string;
  slug: string;
  nameAr: string;
  subtitleAr: string;
  entryFee: number;
  jackpot: number;
  jackpotShare: number;
  sortOrder: number;
  isActive: boolean;
  rounds: number;
  wagered: number;
  paid: number;
}

interface AdminRound {
  id: string;
  gameNameAr: string;
  displayName: string;
  entryFee: number;
  outcome: 'win' | 'lose' | 'jackpot';
  multiplier: number;
  payout: number;
  createdAt: string;
}

/** The editable fields of one game, kept as text until it is saved. */
interface Draft {
  entryFee: string;
  jackpot: string;
  jackpotShare: string;
  nameAr: string;
  subtitleAr: string;
}

const OUTCOME_LABEL: Record<AdminRound['outcome'], string> = {
  win: 'فوز',
  lose: 'خسارة',
  jackpot: 'جاكبوت',
};

/** «ألعاب الرهن»: prices, jackpot pool and the diamond ledger of every game. */
export default function WagerGamesTab() {
  const toast = useToast();
  const { data, loading, error, reload } = useAdminData<{
    games: AdminWagerGame[];
    rounds: AdminRound[];
  }>('/admin/wager-games');
  const [drafts, setDrafts] = useState<Record<string, Partial<Draft>>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const draftOf = (game: AdminWagerGame) => ({
    entryFee: String(drafts[game.id]?.entryFee ?? game.entryFee),
    jackpot: String(drafts[game.id]?.jackpot ?? game.jackpot),
    jackpotShare: String(drafts[game.id]?.jackpotShare ?? game.jackpotShare),
    nameAr: String(drafts[game.id]?.nameAr ?? game.nameAr),
    subtitleAr: String(drafts[game.id]?.subtitleAr ?? game.subtitleAr),
  });

  const save = async (game: AdminWagerGame) => {
    const draft = draftOf(game);
    setBusy(game.id);
    try {
      await api(`/admin/wager-games/${game.id}`, {
        admin: true,
        method: 'PATCH',
        body: {
          entryFee: Number(draft.entryFee),
          jackpot: Number(draft.jackpot),
          jackpotShare: Number(draft.jackpotShare),
          nameAr: draft.nameAr,
          subtitleAr: draft.subtitleAr,
        },
      });
      toast.push('تم تحديث اللعبة', 'success');
      void reload();
    } catch (err) {
      toast.push(adminError(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (game: AdminWagerGame) => {
    try {
      await api(`/admin/wager-games/${game.id}`, {
        admin: true,
        method: 'PATCH',
        body: { isActive: !game.isActive },
      });
      void reload();
    } catch (err) {
      toast.push(adminError(err), 'error');
    }
  };

  if (loading && !data) return <AdminLoading label="جارٍ تحميل ألعاب الرهن" />;
  if (error && !data) return <p className="tiny muted">{error}</p>;

  return (
    <div className="admin-stack">
      <AdminCard
        title="ألعاب الرهن"
        subtitle="قيمة المشاركة، الجاكبوت، ونسبة كل مشاركة التي تدخل الصندوق"
      >
        <div className="admin-stack">
          {(data?.games ?? []).map((game) => {
            const draft = draftOf(game);
            return (
              <div key={game.id} className="card" style={{ padding: 12 }}>
                <div className="section-head">
                  <div>
                    <h3 style={{ fontSize: 14 }}>{game.nameAr}</h3>
                    <span className="tiny muted">
                      {game.rounds} مشاركة · {formatCoins(game.wagered)} ماسة دخلت ·{' '}
                      {formatCoins(game.paid)} ماسة خرجت
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${game.isActive ? 'btn-ghost' : 'btn-primary'}`}
                    onClick={() => void toggle(game)}
                  >
                    {game.isActive ? 'إيقاف' : 'تشغيل'}
                  </button>
                </div>
                <div className="admin-grid-3">
                  <Field label="الاسم">
                    <input
                      value={draft.nameAr}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [game.id]: { ...current[game.id], nameAr: event.target.value },
                        }))
                      }
                    />
                  </Field>
                  <Field label="الوصف">
                    <input
                      value={draft.subtitleAr}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [game.id]: { ...current[game.id], subtitleAr: event.target.value },
                        }))
                      }
                    />
                  </Field>
                  <Field label="قيمة المشاركة (ماسة)">
                    <input
                      inputMode="numeric"
                      value={draft.entryFee}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [game.id]: { ...current[game.id], entryFee: event.target.value },
                        }))
                      }
                    />
                  </Field>
                  <Field label="الجاكبوت (ماسة)">
                    <input
                      inputMode="numeric"
                      value={draft.jackpot}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [game.id]: { ...current[game.id], jackpot: event.target.value },
                        }))
                      }
                    />
                  </Field>
                  <Field label="نسبة الجاكبوت من كل مشاركة">
                    <input
                      inputMode="decimal"
                      value={draft.jackpotShare}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [game.id]: { ...current[game.id], jackpotShare: event.target.value },
                        }))
                      }
                    />
                  </Field>
                  <Field label=" ">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy === game.id}
                      onClick={() => void save(game)}
                    >
                      حفظ
                    </button>
                  </Field>
                </div>
              </div>
            );
          })}
        </div>
      </AdminCard>

      <AdminCard title="سجل معاملات الماس" subtitle="آخر المشاركات والنتائج في ألعاب الرهن">
        <Table head={['اللعبة', 'اللاعب', 'المشاركة', 'النتيجة', 'المضاعف', 'الجائزة', 'الوقت']}>
          {(data?.rounds ?? []).map((round) => (
            <tr key={round.id}>
              <td>{round.gameNameAr}</td>
              <td>{round.displayName}</td>
              <td dir="ltr">{formatCoins(round.entryFee)}</td>
              <td>{OUTCOME_LABEL[round.outcome]}</td>
              <td dir="ltr">×{round.multiplier}</td>
              <td dir="ltr">{formatCoins(round.payout)}</td>
              <td className="tiny muted">{new Date(round.createdAt).toLocaleString('ar-IQ')}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>
    </div>
  );
}
