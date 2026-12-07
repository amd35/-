import { one, q } from './db';
import { HttpError } from './utils';

/**
 * «بانرات الرئيسية»: the banner rail at the top of the home screen.
 *
 * The administration owns every row — artwork, headline, destination and the
 * order they rotate in — so the home screen can never show a banner nobody
 * published. Members only read the active list.
 */

export interface HomeBannerRow {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  image_url: string | null;
  link_url: string | null;
  is_active: boolean;
  sort_order: number;
}

export function serializeHomeBanner(row: HomeBannerRow) {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    badge: row.badge,
    imageUrl: row.image_url,
    linkUrl: row.link_url,
    isActive: row.is_active,
    sortOrder: Number(row.sort_order) || 0,
  };
}

export async function listHomeBanners(activeOnly = true) {
  const rows = await q<HomeBannerRow>(
    `SELECT * FROM home_banners
     ${activeOnly ? 'WHERE is_active = true' : ''}
     ORDER BY sort_order ASC, created_at ASC`
  );
  return rows.map(serializeHomeBanner);
}

/* ------------------------------------------------------------- home layout */

/** The sections the home screen can show, in the default top-to-bottom order. */
export const HOME_SECTIONS = ['banner', 'rankings', 'flags', 'rooms'] as const;
export type HomeSectionKey = (typeof HOME_SECTIONS)[number];

export interface HomeLayout {
  order: HomeSectionKey[];
  hidden: HomeSectionKey[];
}

function readLayout(value: unknown): HomeLayout {
  const source = (value ?? {}) as { order?: unknown; hidden?: unknown };
  const known = new Set<string>(HOME_SECTIONS);
  const rawOrder = Array.isArray(source.order) ? source.order.map(String) : [];
  // Keep only known sections, then append any the admin never touched.
  const order = [...new Set(rawOrder.filter((key) => known.has(key)))] as HomeSectionKey[];
  for (const key of HOME_SECTIONS) if (!order.includes(key)) order.push(key);
  const hidden = Array.isArray(source.hidden)
    ? ([...new Set(source.hidden.map(String).filter((key) => known.has(key)))] as HomeSectionKey[])
    : [];
  return { order, hidden };
}

export async function homeLayout(): Promise<HomeLayout> {
  const row = await one<{ value: unknown }>("SELECT value FROM app_settings WHERE key = 'home_layout'");
  return readLayout(row?.value);
}

export async function saveHomeLayout(input: unknown): Promise<HomeLayout> {
  if (!input || typeof input !== 'object') {
    throw new HttpError(400, 'Layout must be an object', 'invalid_layout');
  }
  const layout = readLayout(input);
  await q(
    `INSERT INTO app_settings (key, value) VALUES ('home_layout', $1::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = $1::jsonb, updated_at = now()`,
    [JSON.stringify(layout)]
  );
  return layout;
}
