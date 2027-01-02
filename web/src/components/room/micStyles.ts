/** Mic seat designs an admin can pick per room — all transparent, no solid box. */
export const MIC_STYLES = [
  { id: 'fire', label: 'ناري' },
  { id: 'glass', label: 'زجاج شفاف' },
  { id: 'crystal', label: 'كريستال' },
  { id: 'neon', label: 'نيون' },
  { id: 'gold', label: 'ذهبي' },
  { id: 'ice', label: 'ثلجي' },
] as const;

export const MIC_COLORS = [
  '#d13d51',
  '#4aa3e2',
  '#5c8ff6',
  '#329fde',
  '#7cb2cd',
  '#4f92b8',
  '#ffffff',
] as const;
