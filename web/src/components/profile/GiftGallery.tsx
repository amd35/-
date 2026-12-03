import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { formatCoins, formatCoinsCompact, Icon, Spinner } from '../../lib/ui';
import { GiftAnimation, GiftCover } from '../GiftAnimation';

export interface ReceivedGift {
  giftId: string;
  name: string;
  nameEn: string;
  design: string | null;
  videoUrl: string | null;
  coverUrl: string | null;
  rarity: string;
  count: number;
  coins: number;
  lastReceivedAt: string;
  lastSender: { displayName: string; avatarUrl: string | null } | null;
}

const RARITY_LABEL: Record<string, string> = {
  common: 'عادي',
  rare: 'نادر',
  epic: 'ملحمي',
  legendary: 'أسطوري',
  vip: 'VIP',
};

const FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'vip', label: 'VIP' },
  { key: 'legendary', label: 'أسطوري' },
  { key: 'epic', label: 'ملحمي' },
  { key: 'rare', label: 'نادر' },
  { key: 'common', label: 'عادي' },
] as const;

const SORTS = [
  { key: 'recent', label: 'الأحدث' },
  { key: 'count', label: 'الأكثر' },
  { key: 'value', label: 'الأغلى' },
] as const;

type FilterKey = (typeof FILTERS)[number]['key'];
type SortKey = (typeof SORTS)[number]['key'];

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ar-IQ', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * 🎁 The permanent gift gallery: every gift this user received, grouped by gift.
 * Luxury showcase with rarity filters and sorting; tapping a card plays that
 * gift's animation once (never looping in the grid) so the list stays light.
 */
export function GiftGallery({ userId }: { userId: string }) {
  const { onCoalesced } = useRealtime();
  const [items, setItems] = useState<ReceivedGift[]>([]);
  const [totals, setTotals] = useState({ count: 0, coins: 0 });
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<ReceivedGift | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sort, setSort] = useState<SortKey>('recent');

  const load = useCallback(async () => {
    try {
      const response = await api<{ items: ReceivedGift[]; totals: { count: number; coins: number } }>(
        `/users/${userId}/gifts`
      );
      setItems(response.items);
      setTotals(response.totals);
    } catch {
      // A signed-out or removed user simply shows the empty gallery.
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  // A new gift lands in the gallery the moment it is broadcast.
  useEffect(() => {
    const offGift = onCoalesced(
      'room_message',
      (data) => {
        const message = data.message as { type?: string } | null;
        if (message?.type === 'gift') void load();
      },
      800
    );
    const offWallet = onCoalesced('wallet:update', () => void load(), 1500);
    return () => {
      offGift();
      offWallet();
    };
  }, [onCoalesced, load]);

  const visible = useMemo(() => {
    const list = filter === 'all' ? items : items.filter((item) => item.rarity === filter);
    return [...list].sort((a, b) => {
      if (sort === 'count') return b.count - a.count;
      if (sort === 'value') return b.coins - a.coins;
      return new Date(b.lastReceivedAt).getTime() - new Date(a.lastReceivedAt).getTime();
    });
  }, [items, filter, sort]);

  return (
    <section className="gift-gallery">
      <header className="gg-head">
        <span className="gg-orn" aria-hidden="true" />
        <div className="gg-head-text">
          <h2>معرض الهدايا</h2>
          <p>كل هدية وصلتك محفوظة هنا</p>
        </div>
        <span className="gg-orn" aria-hidden="true" />
      </header>

      <div className="gg-summary">
        <div className="gg-stat">
          <span className="gg-stat-icon">
            <Icon name="gift" size={16} />
          </span>
          <b>{formatCoins(totals.count)}</b>
          <span>إجمالي الهدايا</span>
        </div>
        <div className="gg-stat is-gold">
          <span className="gg-stat-icon">
            <Icon name="coins" size={16} />
          </span>
          <b>{formatCoins(totals.coins)}</b>
          <span>القيمة الإجمالية</span>
        </div>
      </div>

      {loading ? (
        <Spinner label="جارٍ تحميل الهدايا…" />
      ) : items.length === 0 ? (
        <div className="gg-empty">
          <Icon name="gift" size={26} />
          <span>لا توجد هدايا مستلمة بعد</span>
        </div>
      ) : (
        <>
          <div className="gg-toolbar">
            <div className="gg-chips">
              {FILTERS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`gg-chip${filter === item.key ? ' is-on' : ''}`}
                  onClick={() => setFilter(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="gg-sort">
              {SORTS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={sort === item.key ? 'is-on' : ''}
                  onClick={() => setSort(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="gg-empty">
              <Icon name="gift" size={22} />
              <span>لا توجد هدايا من هذا النوع</span>
            </div>
          ) : (
            <div className="gg-grid">
              {visible.map((item) => (
                <button
                  key={item.giftId}
                  type="button"
                  className={`gg-card rarity-${item.rarity}`}
                  onClick={() => setActive(item)}
                  title={item.name}
                >
                  <span className="gg-art">
                    <GiftCover gift={item} className="gg-art-inner" />
                  </span>
                  <span className="gg-count">×{formatCoins(item.count)}</span>
                  <span className="gg-body">
                    <span className="gg-name">{item.name}</span>
                    <span className="gg-tags">
                      <span className={`gg-rarity rarity-${item.rarity}`}>
                        {RARITY_LABEL[item.rarity] ?? item.rarity}
                      </span>
                      <span className="gg-value">
                        <Icon name="coins" size={10} /> {formatCoinsCompact(item.coins)}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {active
        ? createPortal(
            <div className="gift-gallery-reveal" onClick={() => setActive(null)}>
              <div className="gift-gallery-reveal-card" onClick={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  className="gift-gallery-reveal-close"
                  onClick={() => setActive(null)}
                  aria-label="إغلاق"
                >
                  <Icon name="x" size={18} />
                </button>
                <GiftAnimation gift={active} className="gift-gallery-reveal-art" sound loop={false} />
                <h3>{active.name}</h3>
                <div className={`gg-rarity rarity-${active.rarity}`}>
                  {RARITY_LABEL[active.rarity] ?? active.rarity}
                </div>
                <div className="gift-gallery-reveal-meta">
                  <span>
                    <Icon name="gift" size={13} /> استُلمت ×{formatCoins(active.count)}
                  </span>
                  <span>
                    <Icon name="coins" size={13} /> {formatCoins(active.coins)}
                  </span>
                </div>
                {active.lastSender ? (
                  <p className="tiny muted center">آخر مرسل: {active.lastSender.displayName}</p>
                ) : null}
                <p className="tiny muted center">{formatDate(active.lastReceivedAt)}</p>
              </div>
            </div>,
            document.body
          )
        : null}
    </section>
  );
}
