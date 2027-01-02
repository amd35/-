import { useMemo, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { formatCoins, Icon } from '../lib/ui';
import { GiftCover } from './GiftAnimation';
import { FlagThumb, isFlagGift } from './FlagGift';
import { CurrencyIcon } from './CurrencyIcon';

/** Catalog gift fields both gift sheets share. */
export interface CatalogGift {
  id: string;
  name: string;
  nameEn?: string;
  design?: string | null;
  videoUrl?: string | null;
  coverUrl?: string | null;
  rarity: string;
  price: number;
  /** `gold` only for the gifts the admin priced in gold; diamonds otherwise. */
  currency?: string | null;
}

const RARITY_LABEL: Record<string, string> = {
  common: 'عادي',
  rare: 'نادر',
  epic: 'ملحمي',
  legendary: 'أسطوري',
  vip: 'VIP',
};

/** Display order inside the single grid: the rarest tiers first, flags last. */
const RARITY_ORDER = ['legendary', 'vip', 'epic', 'rare', 'common'];

type CategoryKey = 'all' | 'legendary' | 'vip' | 'epic' | 'rare' | 'common' | 'flags';

const CATEGORIES: { key: CategoryKey; label: string }[] = [
  { key: 'all', label: 'الكل' },
  { key: 'legendary', label: 'أسطوري' },
  { key: 'vip', label: 'VIP' },
  { key: 'epic', label: 'ملحمي' },
  { key: 'rare', label: 'نادر' },
  { key: 'common', label: 'عادي' },
  { key: 'flags', label: 'أعلام' },
];

/**
 * «معرض الهدايا»: one place, one section — every gift (flags included) shows
 * together in a single grid. The search box only narrows the list while typing.
 */
export function GiftCatalog<T extends CatalogGift>({
  gifts,
  balance,
  goldBalance,
  selectedId,
  onSelect,
}: {
  gifts: T[];
  /** Diamond balance — gifts the admin priced in gold use `goldBalance`. */
  balance: number;
  goldBalance: number;
  selectedId?: string | null;
  onSelect: (gift: T) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryKey>('all');

  const ordered = useMemo(() => {
    const rank = (gift: T) => {
      if (isFlagGift(gift)) return RARITY_ORDER.length + 1;
      const index = RARITY_ORDER.indexOf(gift.rarity);
      return index === -1 ? RARITY_ORDER.length : index;
    };
    return gifts
      .map((gift, index) => ({ gift, index }))
      .sort((a, b) => rank(a.gift) - rank(b.gift) || a.index - b.index)
      .map((entry) => entry.gift);
  }, [gifts]);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const byCategory =
      category === 'all'
        ? ordered
        : category === 'flags'
          ? ordered.filter((gift) => isFlagGift(gift))
          : ordered.filter((gift) => !isFlagGift(gift) && gift.rarity === category);
    return needle
      ? byCategory.filter((gift) =>
          `${gift.name} ${gift.nameEn ?? ''}`.toLowerCase().includes(needle)
        )
      : byCategory;
  }, [category, needle, ordered]);

  return (
    <div className="gift-boutique">
      <div className="gs-search">
        <Icon name="search" size={14} />
        <input
          className="gift-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('giftSearchAll')}
        />
      </div>

      <div className="gs-cats">
        {CATEGORIES.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`gs-cat${category === item.key ? ' active' : ''}`}
            onClick={() => setCategory(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          <Icon name="gift" size={22} />
          <span className="tiny">{t('noResults')}</span>
        </div>
      ) : (
        <div className="gift-grid">
          {visible.map((gift) => (
            <button
              key={gift.id}
              type="button"
              className={`gift-card ${
                (gift.currency === 'gold' ? goldBalance : balance) < gift.price ? 'locked' : ''
              } ${selectedId === gift.id ? 'selected' : ''}`}
              onClick={() => onSelect(gift)}
            >
              <span className={`gift-rarity-pill rarity-${gift.rarity}`}>
                {isFlagGift(gift) ? 'علم' : RARITY_LABEL[gift.rarity] ?? gift.rarity}
              </span>
              {isFlagGift(gift) ? (
                <FlagThumb design={gift.design} className="gift-card-art" />
              ) : (
                <GiftCover gift={gift} className="gift-card-art" />
              )}
              <span className="gift-card-name">{gift.name}</span>
              <span className="gift-card-price">
                <CurrencyIcon code={gift.currency === 'gold' ? 'GOLD' : 'DIAMOND'} size={12} />{' '}
                {formatCoins(gift.price)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
