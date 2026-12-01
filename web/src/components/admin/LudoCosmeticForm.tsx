import { useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { Icon, Sheet, useToast } from '../../lib/ui';

export type LudoKind = 'dice' | 'piece' | 'effect' | 'board' | 'table' | 'roll' | 'entry';

export const LUDO_KIND_LABEL: Record<LudoKind, string> = {
  board: 'أغلفة اللوحات',
  table: 'خلفيات الطاولات',
  dice: 'النرد',
  piece: 'القطع',
  roll: 'رمي النرد',
  entry: 'دخول القطع',
  effect: 'تأثيرات الفوز',
};

export interface LudoCosmetic {
  id: string;
  slug: string;
  name: string;
  kind: LudoKind;
  price: number;
  currency: 'diamond' | 'gold';
  art: Record<string, string>;
  isActive: boolean;
  sortOrder: number;
  owners: number;
}

/** Which artwork slots each kind accepts: an image the admin uploads per slot. */
const SLOTS: Record<LudoKind, { key: string; label: string }[]> = {
  board: [{ key: 'image', label: 'صورة غلاف اللوحة' }],
  table: [{ key: 'image', label: 'صورة خلفية الطاولة' }],
  dice: [{ key: 'image', label: 'صورة وجه النرد' }],
  piece: [
    { key: 'spriteGreen', label: 'قطعة اللاعب الأخضر' },
    { key: 'spriteRed', label: 'قطعة اللاعب الأحمر' },
    { key: 'spriteBlue', label: 'قطعة اللاعب الأزرق' },
    { key: 'spriteYellow', label: 'قطعة اللاعب الأصفر' },
  ],
  roll: [],
  entry: [],
  effect: [],
};

/** Create/edit one Ludo cosmetic, uploading its artwork as real images. */
export default function LudoCosmeticForm({
  open,
  initial,
  defaultKind,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: LudoCosmetic | null;
  defaultKind: LudoKind;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [kind, setKind] = useState<LudoKind>(defaultKind);
  const [name, setName] = useState('');
  const [price, setPrice] = useState(0);
  const [currency, setCurrency] = useState<'diamond' | 'gold'>('diamond');
  const [isActive, setIsActive] = useState(true);
  const [art, setArt] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind(initial?.kind ?? defaultKind);
    setName(initial?.name ?? '');
    setPrice(initial?.price ?? 0);
    setCurrency(initial?.currency ?? 'diamond');
    setIsActive(initial?.isActive ?? true);
    setArt(initial?.art ?? {});
  }, [open, initial, defaultKind]);

  const upload = async (slot: string, file: File) => {
    setUploading(slot);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ url: string }>('/admin/ludo/upload', { method: 'POST', admin: true, form });
      setArt((current) => ({ ...current, [slot]: uploaded.url }));
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading('');
    }
  };

  const save = async () => {
    if (!name.trim()) {
      toast.push('اكتب اسم التصميم', 'error');
      return;
    }
    if ((kind === 'board' || kind === 'table') && !art.image) {
      toast.push('ارفع صورة التصميم أولاً', 'error');
      return;
    }
    setSaving(true);
    try {
      if (initial) {
        await api(`/admin/ludo/cosmetics/${initial.id}`, {
          method: 'PATCH',
          admin: true,
          body: { name: name.trim(), price, currency, isActive, art },
        });
        toast.push('تم تحديث التصميم', 'success');
      } else {
        await api('/admin/ludo/cosmetics', {
          method: 'POST',
          admin: true,
          body: { kind, name: name.trim(), price, currency, isActive, art },
        });
        toast.push('تمت إضافة التصميم', 'success');
      }
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const slots = SLOTS[kind];

  return (
    <Sheet open={open} onClose={onClose} title={initial ? 'تعديل تصميم لودو' : 'تصميم لودو جديد'}>
      <div className="stack" style={{ gap: 10 }}>
        <div className="grid-2">
          <label className="field">
            <span>القسم</span>
            <select
              className="input"
              value={kind}
              disabled={Boolean(initial)}
              onChange={(event) => setKind(event.target.value as LudoKind)}
            >
              {(Object.keys(LUDO_KIND_LABEL) as LudoKind[]).map((option) => (
                <option key={option} value={option}>
                  {LUDO_KIND_LABEL[option]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>الاسم</span>
            <input className="input" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
          </label>
          <label className="field">
            <span>السعر</span>
            <input
              className="input"
              type="number"
              min={0}
              value={price}
              onChange={(event) => setPrice(Number(event.target.value))}
            />
          </label>
          <label className="field">
            <span>العملة</span>
            <select
              className="input"
              value={currency}
              onChange={(event) => setCurrency(event.target.value as 'diamond' | 'gold')}
            >
              <option value="diamond">ماس</option>
              <option value="gold">ذهب</option>
            </select>
          </label>
        </div>

        {slots.map((slot) => (
          <div key={slot.key} className="inline" style={{ gap: 10, alignItems: 'center' }}>
            <span className="tiny" style={{ flex: 1 }}>
              {slot.label}
            </span>
            {art[slot.key] ? (
              <img
                src={assetUrl(art[slot.key])}
                alt=""
                style={{ width: 46, height: 46, objectFit: 'cover', borderRadius: 10 }}
              />
            ) : (
              <span className="tiny muted">لا صورة</span>
            )}
            <label className="btn btn-ghost btn-sm" style={{ position: 'relative', overflow: 'hidden' }}>
              <Icon name="image" size={14} /> {uploading === slot.key ? 'جارٍ الرفع…' : 'رفع صورة'}
              <input
                type="file"
                accept="image/*"
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                disabled={Boolean(uploading)}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void upload(slot.key, file);
                }}
              />
            </label>
            {art[slot.key] ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setArt((current) => ({ ...current, [slot.key]: '' }))}
              >
                إزالة
              </button>
            ) : null}
          </div>
        ))}

        <div className="grid-2">
          {(['light', 'dark', 'glow'] as const).map((key) => (
            <label key={key} className="field">
              <span>{key === 'light' ? 'اللون الفاتح' : key === 'dark' ? 'اللون الغامق' : 'لون التوهج'}</span>
              <input
                className="input"
                dir="ltr"
                placeholder="#ffd166"
                value={art[key] ?? ''}
                onChange={(event) => setArt((current) => ({ ...current, [key]: event.target.value }))}
              />
            </label>
          ))}
          <label className="field">
            <span>النمط (style)</span>
            <input
              className="input"
              dir="ltr"
              placeholder="gold / neon / royal"
              value={art.style ?? ''}
              onChange={(event) => setArt((current) => ({ ...current, style: event.target.value }))}
            />
          </label>
        </div>

        <div className="inline" style={{ gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            {saving ? 'جارٍ الحفظ…' : 'حفظ التصميم'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setIsActive(!isActive)}
            aria-pressed={isActive}
          >
            {isActive ? 'معروض في المتجر' : 'مخفي من المتجر'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
