import { useI18n } from '../lib/i18n';

/** The two account genders the server accepts. */
export type Gender = 'male' | 'female';

const OPTIONS: { id: Gender; symbol: string }[] = [
  { id: 'male', symbol: '♂️' },
  { id: 'female', symbol: '♀️' },
];

function isGender(value: string | null | undefined): value is Gender {
  return value === 'male' || value === 'female';
}

/** Small ♂/♀ mark shown next to a member's name or avatar. */
export function GenderBadge({ gender, size = 12 }: { gender?: string | null; size?: number }) {
  const { t } = useI18n();
  if (!isGender(gender)) return null;
  const label = gender === 'male' ? t('genderMale') : t('genderFemale');
  return (
    <span
      className={`gender-badge ${gender}`}
      style={{ fontSize: size }}
      title={label}
      aria-label={label}
    >
      {gender === 'male' ? '♂' : '♀'}
    </span>
  );
}

/** The two elegant cards used at signup and in the profile editor. */
export function GenderPicker({
  value,
  onChange,
}: {
  value: string | null | undefined;
  onChange: (gender: Gender) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="gender-picker" role="radiogroup" aria-label={t('gender')}>
      {OPTIONS.map((option) => {
        const active = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            className={`gender-card ${option.id}${active ? ' active' : ''}`}
            onClick={() => onChange(option.id)}
          >
            <span className="gender-symbol" aria-hidden="true">
              {option.symbol}
            </span>
            <span className="gender-label">
              {t(option.id === 'male' ? 'genderMale' : 'genderFemale')}
            </span>
            {active ? (
              <span className="gender-tick" aria-hidden="true">
                ✓
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Filter chips for the member search: everyone / girls / guys. */
export function GenderFilter({
  value,
  onChange,
}: {
  value: '' | Gender;
  onChange: (gender: '' | Gender) => void;
}) {
  const { t } = useI18n();
  const chips: { id: '' | Gender; label: string; symbol?: string }[] = [
    { id: '', label: t('allGenders') },
    { id: 'female', label: t('girls'), symbol: '♀' },
    { id: 'male', label: t('boys'), symbol: '♂' },
  ];
  return (
    <div className="gender-filter" role="group" aria-label={t('gender')}>
      {chips.map((chip) => (
        <button
          key={chip.id || 'all'}
          type="button"
          className={`gender-chip${value === chip.id ? ' active' : ''}`}
          aria-pressed={value === chip.id}
          onClick={() => onChange(chip.id)}
        >
          {chip.symbol ? <span aria-hidden="true">{chip.symbol}</span> : null}
          {chip.label}
        </button>
      ))}
    </div>
  );
}
