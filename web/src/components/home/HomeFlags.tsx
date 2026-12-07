import 'flag-icons/css/flag-icons.min.css';
import { COUNTRIES } from '../../lib/countries';
import type { HomeRoom } from './types';

/** The countries the strip always offers, in the reference order. */
export const BASE_FLAGS = ['IQ', 'SA', 'SY', 'LB', 'EG'];

/** A room stores the country by name; the strip needs its ISO code. */
export function countryCodeOf(name?: string | null): string | null {
  if (!name) return null;
  const needle = name.trim().toLowerCase();
  const hit = COUNTRIES.find(
    (country) =>
      country.code.toLowerCase() === needle ||
      country.ar === name.trim() ||
      country.en.toLowerCase() === needle
  );
  return hit?.code ?? null;
}

export function countryNameOf(code: string): string {
  return COUNTRIES.find((country) => country.code === code)?.ar ?? code;
}

/**
 * «شريط أعلام الدول»: the five reference flags plus every other country that
 * actually has a room, so a country the admin adds shows up on its own. Picking
 * one narrows the room cards to that country.
 */
export function HomeFlags({
  rooms,
  value,
  onChange,
}: {
  rooms: HomeRoom[];
  value: string | null;
  onChange: (code: string | null) => void;
}) {
  const present = new Set<string>();
  for (const room of rooms) {
    const code = countryCodeOf(room.country);
    if (code) present.add(code);
  }
  const codes = [...BASE_FLAGS, ...[...present].filter((code) => !BASE_FLAGS.includes(code))];

  return (
    <div className="hp-flags">
      <button
        type="button"
        className={`hp-flag ${value === null ? 'is-on' : ''}`}
        onClick={() => onChange(null)}
      >
        <span aria-hidden="true">🌍</span> الكل
      </button>
      {codes.map((code) => (
        <button
          key={code}
          type="button"
          className={`hp-flag ${value === code ? 'is-on' : ''}`}
          onClick={() => onChange(value === code ? null : code)}
        >
          <span className={`fi fi-${code.toLowerCase()}`} aria-hidden="true" />
          {countryNameOf(code)}
        </button>
      ))}
    </div>
  );
}
