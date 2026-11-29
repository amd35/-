import { useMemo, useRef, useState } from 'react';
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

export type GiftCategory = 'legendary' | 'vip' | 'epic' | 'common' | 'rare' | 'flags';

const RARITY_LABEL: Record<string, string> = {
  common: 'عادي',
  rare: 'نادر',
  epic: 'ملحمي',
  legendary: 'أسطوري',
  vip: 'VIP',
};

/** Sections in the order the gallery stacks them: the rarest tiers first, flags last. */
const GIFT_SECTIONS: { key: GiftCategory; label: string }[] = [
  { key: 'legendary', label: RARITY_LABEL.legendary },
  { key: 'vip', label: RARITY_LABEL.vip },
  { key: 'epic', label: RARITY_LABEL.epic },
  { key: 'rare', label: RARITY_LABEL.rare },
  { key: 'common', label: RARITY_LABEL.common },
];

/**
 * «معرض الهدايا»: one scroll holds every gift, grouped under a titled section
 * per rarity (أسطوري، VIP، ملحمي، نادر، عادي) with «أعلام الدول» last. The
 * chips at the top only jump to a section; nothing is hidden behind a filter.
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
  const [active, setActive] = useState<GiftCategory>('legendary');
  const sectionRefs = useRef<Partial<Record<GiftCategory, HTMLElement | null>>>({});

  const sections = useMemo(() => {
    const regular = gifts.filter((gift) => !isFlagGift(gift));
    return [
      ...GIFT_SECTIONS.map((section) => ({
        ...section,
        items: regular.filter((gift) => gift.rarity === section.key),
      })),
      { key: 'flags' as GiftCategory, label: t('giftTabFlags'), items: gifts.filter(isFlagGift) },
    ];
  }, [gifts, t]);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          items: needle
            ? section.items.filter((gift) =>
                `${gift.name} ${gift.nameEn ?? ''}`.toLowerCase().includes(needle)
              )
            : section.items,
        }))
        .filter((section) => section.items.length > 0),
    [needle, sections]
  );

  const jump = (key: GiftCategory) => {
    setActive(key);
    sectionRefs.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="gift-boutique">
      <div className="gift-gallery-search">
        <Icon name="search" size={14} />
        <input
          className="gift-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('giftSearchAll')}
        />
      </div>

      <div className="gift-cats">
        {sections.map((section) => (
          <button
            key={section.key}
            type="button"
            className={`gift-cat rarity-${section.key}${active === section.key ? ' active' : ''}`}
            onClick={() => jump(section.key)}
          >
            {section.label}
            <span className="gift-cat-count">{section.items.length}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          <Icon name="gift" size={22} />
          <span className="tiny">{t('noResults')}</span>
        </div>
      ) : (
        visible.map((section) => (
          <section
            key={section.key}
            className="gift-section"
            ref={(node) => {
              sectionRefs.current[section.key] = node;
            }}
          >
            <header className={`gift-section-head rarity-${section.key}`}>
              <span className="gift-section-title">{section.label}</span>
              <span className="gift-section-count">{section.items.length}</span>
              <span className="gift-section-rule" />
            </header>
            <div className="gift-grid">
              {section.items.map((gift) => (
                <button
                  key={gift.id}
                  type="button"
                  className={`gift-card ${
                    (gift.currency === 'gold' ? goldBalance : balance) < gift.price ? 'locked' : ''
                  } ${selectedId === gift.id ? 'selected' : ''}`}
                  onClick={() => onSelect(gift)}
                >
                  <span className={`gift-rarity-pill rarity-${gift.rarity}`}>
                    {RARITY_LABEL[gift.rarity] ?? gift.rarity}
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
          </section>
        ))
      )}
    </div>
  );
}
