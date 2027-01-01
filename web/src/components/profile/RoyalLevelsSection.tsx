/**
 * «مستوى الرويال» — ROYAL 1…5 inside the royal profile.
 *
 * The five cards are the **original** artwork shipped in `web/public/royal/`
 * (`ROYAL_1…5` from the member's ZIP, byte-for-byte, never redrawn). The crown a
 * member wears is derived on the server from their real royal level, so the
 * section can only ever show a level the account actually holds. Tapping a card
 * opens its full picture, its privileges and the progress towards the next one —
 * all inside the profile, with no separate page.
 */
import { useState } from 'react';
import { formatCoins, Icon, Sheet } from '../../lib/ui';
import { useRoyalTiers, type RoyalTier } from '../../lib/royalTiers';

export function RoyalLevelsSection() {
  const view = useRoyalTiers();
  const [detail, setDetail] = useState<RoyalTier | null>(null);

  if (!view || view.tiers.length === 0) return null;

  const currentTier = view.current?.tier ?? 0;
  const openTier = detail ? view.tiers.find((tier) => tier.tier === detail.tier) ?? detail : null;

  return (
    <section className="rt-section" aria-label="مستوى الرويال">
      <div className="rt-head">
        <h2 className="rt-title">
          <Icon name="crown" size={14} /> مستوى الرويال
        </h2>
        <span className="rt-head-now">
          {view.current ? view.current.nameAr : 'لم تصل بعد'}
          <i>· مستوى {view.level}</i>
        </span>
      </div>

      <div className="rt-grid">
        {view.tiers.map((tier) => {
          const isCurrent = tier.tier === currentTier;
          const locked = view.level < tier.minLevel;
          return (
            <button
              key={tier.tier}
              type="button"
              className={`rt-card${isCurrent ? ' is-current' : ''}${locked ? ' is-locked' : ''}`}
              onClick={() => setDetail(tier)}
              aria-label={`${tier.nameAr} — تفاصيل المستوى`}
            >
              <span className="rt-card-art">
                <img src={tier.crownUrl} alt={tier.nameAr} loading="lazy" decoding="async" />
              </span>
              <b>{tier.nameAr}</b>
              {isCurrent ? <span className="rt-card-now">مستواك</span> : null}
            </button>
          );
        })}
      </div>

      <div className="rt-progress">
        <div className="rt-progress-line">
          <span>
            المستوى الملكي <b dir="ltr">{view.level}</b>
          </span>
          <span>{view.next ? `التالي: ${view.next.nameAr}` : 'أعلى مستوى ملكي'}</span>
        </div>
        <div className="rt-bar">
          <span style={{ width: `${view.percent}%` }} />
        </div>
        <span className="rt-progress-hint">
          {view.next
            ? `يُفتح ${view.next.nameAr} عند المستوى الملكي ${view.next.minLevel}${
                view.nextRequiredDiamonds > 0
                  ? ` — ${formatCoins(view.nextRequiredDiamonds)} ماسة`
                  : ''
              }`
            : 'أنت في أعلى مستوى — حافظ على مستواك كل دورة'}
        </span>
      </div>

      <Sheet open={Boolean(openTier)} onClose={() => setDetail(null)} title={openTier?.nameAr}>
        {openTier ? (
          <div className="rt-detail">
            <div className="rt-detail-art">
              <img src={openTier.crownUrl} alt={openTier.nameAr} />
            </div>
            <div className="rt-detail-meta">
              <span className="rt-detail-pill">{openTier.nameEn || `ROYAL ${openTier.tier}`}</span>
              <span className="rt-detail-pill">يفتح عند المستوى الملكي {openTier.minLevel}</span>
              {openTier.tier === currentTier ? (
                <span className="rt-detail-pill is-now">مستواك الحالي</span>
              ) : view.level < openTier.minLevel ? (
                <span className="rt-detail-pill is-locked">مقفل</span>
              ) : (
                <span className="rt-detail-pill is-passed">تجاوزته</span>
              )}
            </div>

            <h3 className="rt-detail-title">الامتيازات والمكافآت</h3>
            <ul className="rt-privileges">
              {openTier.privileges.map((line) => (
                <li key={line}>
                  <Icon name="check" size={12} />
                  {line}
                </li>
              ))}
            </ul>

            <h3 className="rt-detail-title">تقدمك</h3>
            <div className="rt-progress">
              <div className="rt-progress-line">
                <span>
                  المستوى الملكي <b dir="ltr">{view.level}</b>
                </span>
                <span>{view.next ? `التالي: ${view.next.nameAr}` : 'أعلى مستوى ملكي'}</span>
              </div>
              <div className="rt-bar">
                <span style={{ width: `${view.percent}%` }} />
              </div>
            </div>
          </div>
        ) : null}
      </Sheet>
    </section>
  );
}

/** The crown of the member's current tier, worn beside the name on the profile. */
export function RoyalTierTag() {
  const view = useRoyalTiers();
  if (!view?.current) return null;
  return (
    <span
      className="rpv2-tag is-royal"
      title={`${view.current.nameAr} — المستوى الملكي ${view.level}`}
    >
      <span
        className="rt-tag-crown"
        style={{ backgroundImage: `url(${view.current.crownUrl})` }}
        aria-hidden="true"
      />
      {view.current.nameAr}
    </span>
  );
}
