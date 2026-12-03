import { useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { Avatar, Icon, Sheet, Spinner, formatCoins, useToast } from '../../lib/ui';
import { RoyalLevelBadge } from '../profile/RoyalLevelBadge';

interface PalaceDetail {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  username: string;
  title: string | null;
  level: number;
  royalId: string | null;
  royalIdFinal: boolean;
  totals: { recharge: number; consumption: number; total: number };
  reachedAt: string | null;
  claims: { id: string; level: number; kind: string; name: string; amount: number; createdAt: string }[];
  vault: {
    items: { id: string; kind: string; name: string; level: number; equipped: boolean }[];
    cosmetics: { id: string; name: string; category: string; equipped: boolean }[];
  };
  history: { id: string; level: number; previousLevel: number | null; source: string; createdAt: string }[];
  achievements: { key: string; name: string; unlocked: boolean }[];
}

const SOURCE_LABELS: Record<string, string> = {
  auto: 'ترقية تلقائية',
  monthly_decay: 'انخفاض الدورة الشهرية',
  admin: 'تعديل إداري',
};

/** «القصر الملكي» — the real record of one level-50 emperor. */
export function RoyalPalaceSheet({
  open,
  onClose,
  userId,
}: {
  open: boolean;
  onClose: () => void;
  userId: string | null;
}) {
  const toast = useToast();
  const [data, setData] = useState<PalaceDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !userId) return;
    setLoading(true);
    setData(null);
    api<PalaceDetail>(`/royal/palace/${userId}`)
      .then(setData)
      .catch((error) => toast.push((error as Error).message, 'error'))
      .finally(() => setLoading(false));
  }, [open, userId, toast]);

  return (
    <Sheet open={open} onClose={onClose} title="القصر الملكي">
      {loading || !data ? (
        <Spinner label="جارٍ فتح القصر…" />
      ) : (
        <div className="royal-palace-sheet">
          <div className="royal-palace-hero">
            <Avatar user={{ displayName: data.displayName, avatarUrl: data.avatarUrl }} size={72} />
            <RoyalLevelBadge level={50} size={64} />
            <b>{data.displayName}</b>
            <span className="royal-title">{data.title ?? 'الإمبراطور الخالد'}</span>
            <span className="royal-id" dir="ltr">
              <Icon name="card" size={13} /> {data.royalId ?? '—'}
              {data.royalIdFinal ? ' • نهائية' : ''}
            </span>
            <span className="tiny muted">
              المستوى 50 • وصل في{' '}
              {data.reachedAt ? new Date(data.reachedAt).toLocaleDateString('ar-IQ') : '—'}
            </span>
          </div>

          <div className="royal-stats">
            <div className="royal-stat">
              <span className="tiny muted">إجمالي الشحن</span>
              <b>{formatCoins(data.totals.recharge)}</b>
            </div>
            <div className="royal-stat">
              <span className="tiny muted">إجمالي الاستهلاك</span>
              <b>{formatCoins(data.totals.consumption)}</b>
            </div>
            <div className="royal-stat">
              <span className="tiny muted">المكافآت</span>
              <b>{data.claims.length}</b>
            </div>
          </div>

          <section className="royal-palace-block">
            <div className="royal-vault-head">
              <Icon name="star" size={15} />
              <b>الإنجازات</b>
            </div>
            <div className="royal-palace-chips">
              {data.achievements.map((item) => (
                <span key={item.key} className={`pill${item.unlocked ? ' is-on' : ''}`}>
                  {item.name}
                </span>
              ))}
            </div>
          </section>

          <section className="royal-palace-block">
            <div className="royal-vault-head">
              <Icon name="crown" size={15} />
              <b>التيجان والدخوليات</b>
            </div>
            <div className="royal-palace-chips">
              {data.vault.cosmetics
                .filter((item) => ['frame', 'entry', 'namecard', 'bubble'].includes(item.category))
                .slice(0, 12)
                .map((item) => (
                  <span key={item.id} className="pill">
                    {item.name}
                  </span>
                ))}
              {data.vault.items
                .filter((item) => ['crown', 'badge', 'title', 'background'].includes(item.kind))
                .slice(0, 12)
                .map((item) => (
                  <span key={item.id} className="pill">
                    {item.name}
                  </span>
                ))}
            </div>
          </section>

          <section className="royal-palace-block">
            <div className="royal-vault-head">
              <Icon name="gift" size={15} />
              <b>مكافآت المستوى 50</b>
            </div>
            <div className="royal-palace-chips">
              {data.claims
                .filter((claim) => claim.level >= 50)
                .map((claim) => (
                  <span key={claim.id} className="pill">
                    {claim.name}
                    {claim.amount ? ` • ${formatCoins(claim.amount)}` : ''}
                  </span>
                ))}
            </div>
          </section>

          <section className="royal-palace-block">
            <div className="royal-vault-head">
              <Icon name="clock" size={15} />
              <b>سجل الترقيات</b>
            </div>
            <div className="royal-history">
              {data.history.slice(0, 12).map((row) => (
                <div key={row.id} className="royal-history-row">
                  <span className="royal-history-level">{row.level}</span>
                  <span className="royal-history-main">
                    <b>{SOURCE_LABELS[row.source] ?? row.source}</b>
                    <span className="tiny muted">
                      {new Date(row.createdAt).toLocaleDateString('ar-IQ')}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </Sheet>
  );
}

/** Small clickable emperor card used in the palace strip. */
export function PalaceEmperorCard({
  name,
  avatarUrl,
  royalId,
  title,
  onClick,
}: {
  name: string;
  avatarUrl: string | null;
  royalId: string | null;
  title: string | null;
  onClick: () => void;
}) {
  return (
    <button type="button" className="royal-palace-card" onClick={onClick}>
      {avatarUrl ? (
        <img src={assetUrl(avatarUrl)} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="royal-palace-initial">{name.slice(0, 1)}</span>
      )}
      <RoyalLevelBadge level={50} size={38} />
      <b>{name}</b>
      <span className="tiny muted">{title ?? 'الإمبراطور الخالد'}</span>
      <span className="tiny royal-palace-id" dir="ltr">
        {royalId ?? '—'}
      </span>
    </button>
  );
}
