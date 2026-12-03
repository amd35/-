import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Avatar, formatCoins, Icon, Sheet, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Table, Toggle, useAdminData } from './shared';
import { CosmeticPreview, type CosmeticCategory } from '../Cosmetics';
import { VIP_EAGLE_DESIGNS } from '../VipEagleFrame';
import { PREMIUM_DESIGNS } from '../frames/PremiumAnimatedFrame';

interface AdminFrame {
  id: string;
  slug: string;
  name: string;
  nameEn: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
  price: number;
  currency: 'diamond' | 'gold';
  rarity: string;
  durationDays: number;
  isRare: boolean;
  isActive: boolean;
  sortOrder: number;
  category: string;
  minVip: number;
  owners: number;
  equippedCount: number;
  description: string;
  tier: string;
  videoUrl: string | null;
  videoPosterUrl: string | null;
  videoDurationSeconds: number;
  videoLoop: boolean;
  videoSound: boolean;
}

const DESIGN_KEYS = [
  ...VIP_EAGLE_DESIGNS,
  'eagle-gold',
  'eagle-silver',
  'royal-crown',
  'sports-car',
  'racing-led',
  'fire',
  'lightning',
  'royal-purple',
  'diamond-gold',
  'galaxy',
  'aurora',
  'emerald',
  'rainbow',
  ...PREMIUM_DESIGNS,
];

const SECTIONS: { key: CosmeticCategory; label: string; designs: string[] }[] = [
  { key: 'frame', label: 'إطارات الصور الشخصية', designs: DESIGN_KEYS },
  { key: 'royal_frame', label: 'إطارات الأيدي والملكية', designs: ['gold', 'royal', 'crown', 'eagle'] },
  {
    key: 'id',
    label: 'المعرّفات',
    designs: ['neon', 'gold', 'blue', 'fire', 'diamond', 'crown', 'eagle', 'glass', 'flame', 'silver', 'royal'],
  },
  {
    key: 'namecard',
    label: 'بطاقات الأسماء',
    designs: ['glass', 'neon', 'gold', 'holo', 'eagle-gold', 'crown', 'fire', 'ice', 'purple', 'pink', 'black-gold'],
  },
  {
    key: 'bubble',
    label: 'فقاعات الدردشة',
    designs: [
      'glass',
      'neon',
      'gradient',
      'fire',
      'glass-gold',
      'glass-silver',
      'royal',
      'eagle',
      'hearts',
      'stars',
      'ice',
      'crimson',
      'black-gold',
    ],
  },
  { key: 'profile_entry', label: 'دخوليات الملف الشخصي', designs: ['rose', 'lightning', 'fireworks', 'crown'] },
  { key: 'entry', label: 'دخوليات الغرف', designs: ['rose', 'lightning', 'fireworks', 'crown'] },
  { key: 'title', label: 'ألقاب المستخدمين', designs: ['royal'] },
  { key: 'name_style', label: 'ألوان وأشكال الأسماء', designs: ['gold', 'neon', 'fire', 'royal', 'ice', 'glass'] },
  { key: 'profile_bg', label: 'خلفيات الملف الشخصي', designs: ['night'] },
  { key: 'card_bg', label: 'خلفيات البطاقات', designs: ['glass', 'gold'] },
  { key: 'entry_effect', label: 'تأثيرات دخول المستخدم', designs: ['sparkle'] },
  { key: 'gift_effect', label: 'تأثيرات إرسال الهدايا', designs: ['sparkle'] },
  { key: 'visual_effect', label: 'مؤثرات بصرية متحركة', designs: ['aurora'] },
  { key: 'badge', label: 'شارات وأوسمة VIP', designs: ['gold'] },
  { key: 'crown', label: 'تيجان وإكسسوارات ملكية', designs: ['crown'] },
];

const RARITIES = ['common', 'rare', 'epic', 'legendary', 'vip'];

const AUDIT_LABELS: Record<string, string> = {
  create: 'إضافة',
  update: 'تعديل',
  delete: 'حذف',
  grant: 'منح',
  revoke: 'سحب',
};

const EMPTY_FORM = {
  id: '',
  name: '',
  nameEn: '',
  kind: 'design',
  design: 'eagle-gold',
  imageUrl: '',
  price: 1000,
  currency: 'diamond' as 'diamond' | 'gold',
  rarity: 'common',
  durationDays: 0,
  isRare: false,
  sortOrder: 0,
  category: 'frame' as CosmeticCategory,
  minVip: 0,
  description: '',
  tier: 'purchasable',
  videoUrl: '',
  videoPosterUrl: '',
  videoDurationSeconds: 0,
  videoLoop: false,
  videoSound: false,
};

export default function FramesTab() {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<{ frames: AdminFrame[] }>('/admin/frames');
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [grantFor, setGrantFor] = useState<AdminFrame | null>(null);
  const [grantUser, setGrantUser] = useState('');
  const [granting, setGranting] = useState(false);
  const [audit, setAudit] = useState<
    { id: string; itemName: string; action: string; adminName: string; createdAt: string }[]
  >([]);

  const loadAudit = async () => {
    try {
      const response = await api<{ entries: typeof audit }>('/admin/cosmetics/audit', { admin: true });
      setAudit(response.entries);
    } catch {
      // The log is informational; a failure must not block the panel.
    }
  };

  useEffect(() => {
    void loadAudit();
  }, []);

  const reset = () => setForm(EMPTY_FORM);

  const edit = (frame: AdminFrame) => {
    setForm({
      id: frame.id,
      name: frame.name,
      nameEn: frame.nameEn,
      kind: frame.kind,
      design: frame.design ?? 'eagle-gold',
      imageUrl: frame.imageUrl ?? '',
      price: frame.price,
      currency: frame.currency === 'gold' ? 'gold' : 'diamond',
      rarity: frame.rarity,
      durationDays: frame.durationDays,
      isRare: frame.isRare,
      sortOrder: frame.sortOrder,
      category: (frame.category as CosmeticCategory) || 'frame',
      minVip: frame.minVip ?? 0,
      description: frame.description ?? '',
      tier: frame.tier ?? 'purchasable',
      videoUrl: frame.videoUrl ?? '',
      videoPosterUrl: frame.videoPosterUrl ?? '',
      videoDurationSeconds: frame.videoDurationSeconds ?? 0,
      videoLoop: Boolean(frame.videoLoop),
      videoSound: Boolean(frame.videoSound),
    });
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast.push('اسم الإطار مطلوب', 'error');
      return;
    }
    if (form.kind === 'image' && !form.imageUrl) {
      toast.push('ارفع صورة العنصر أولاً', 'error');
      return;
    }
    if (form.kind === 'video' && !form.videoUrl) {
      toast.push('ارفع فيديو العنصر أولاً', 'error');
      return;
    }
    setBusy(true);
    try {
      const body = {
        name: form.name,
        nameEn: form.nameEn,
        kind: form.kind,
        design: form.kind === 'design' ? form.design : null,
        imageUrl: form.kind === 'image' ? form.imageUrl : null,
        videoUrl: form.kind === 'video' ? form.videoUrl : null,
        videoPosterUrl: form.kind === 'video' ? form.videoPosterUrl : null,
        videoDurationSeconds: Number(form.videoDurationSeconds),
        videoLoop: form.videoLoop,
        videoSound: form.videoSound,
        description: form.description,
        tier: form.tier,
        price: Number(form.price),
        currency: form.currency,
        rarity: form.rarity,
        durationDays: Number(form.durationDays),
        isRare: form.isRare,
        sortOrder: Number(form.sortOrder),
        category: form.category,
        minVip: Number(form.minVip),
      };
      if (form.id) {
        await api(`/admin/frames/${form.id}`, { method: 'PATCH', admin: true, body });
        toast.push('تم تحديث الإطار', 'success');
      } else {
        await api('/admin/frames', { method: 'POST', admin: true, body });
        toast.push('تمت إضافة الإطار', 'success');
      }
      reset();
      await Promise.all([reload(), loadAudit()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (frame: AdminFrame) => {
    try {
      await api(`/admin/frames/${frame.id}`, {
        method: 'PATCH',
        admin: true,
        body: { isActive: !frame.isActive },
      });
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const remove = async (frame: AdminFrame) => {
    if (!window.confirm(`حذف "${frame.name}"؟ سيُسحب من جميع المستخدمين.`)) return;
    try {
      await api(`/admin/frames/${frame.id}`, { method: 'DELETE', admin: true });
      toast.push('تم حذف التصميم', 'success');
      await Promise.all([reload(), loadAudit()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const grant = async () => {
    if (!grantFor) return;
    if (!grantUser.trim()) {
      toast.push('أدخل آي دي المستخدم', 'error');
      return;
    }
    setGranting(true);
    try {
      await api(`/admin/frames/${grantFor.id}/grant`, {
        method: 'POST',
        admin: true,
        body: { user: grantUser.trim() },
      });
      toast.push('تم منح التصميم للمستخدم', 'success');
      setGrantFor(null);
      setGrantUser('');
      await Promise.all([reload(), loadAudit()]);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setGranting(false);
    }
  };

  const uploadImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    setUploading(true);
    try {
      const response = await api<{ url: string }>('/admin/frames/upload', {
        method: 'POST',
        admin: true,
        form: body,
      });
      setForm((current) => ({ ...current, kind: 'image', imageUrl: response.url }));
      toast.push('تم رفع الصورة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const uploadPoster = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    setUploading(true);
    try {
      const response = await api<{ url: string }>('/admin/frames/upload', {
        method: 'POST',
        admin: true,
        form: body,
      });
      setForm((current) => ({ ...current, videoPosterUrl: response.url }));
      toast.push('تم رفع الصورة المصغّرة', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const uploadVideo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    setUploading(true);
    try {
      const response = await api<{ url: string }>('/admin/frames/upload', {
        method: 'POST',
        admin: true,
        form: body,
      });
      setForm((current) => ({ ...current, kind: 'video', videoUrl: response.url }));
      toast.push('تم رفع الفيديو', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  return (
    <div className="stack">
      <AdminCard
        title={form.id ? 'تعديل مظهر' : 'إضافة مظهر جديد'}
        subtitle="تصميم جاهز، صورة PNG/WebP شفافة، أو فيديو MP4/WebM يُشغَّل كما هو (لا يُحوَّل إلى صورة)"
        actions={
          form.id ? (
            <button className="btn btn-ghost btn-xs" onClick={reset}>
              إلغاء التعديل
            </button>
          ) : undefined
        }
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 12,
          }}
        >
          <Field label="اسم المظهر (عربي)">
            <input
              className="input"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </Field>
          <Field label="الاسم الإنجليزي">
            <input
              className="input"
              dir="ltr"
              value={form.nameEn}
              onChange={(event) => setForm({ ...form, nameEn: event.target.value })}
            />
          </Field>
          <Field label="القسم في المتجر">
            <select
              className="select"
              value={form.category}
              onChange={(event) => {
                const category = event.target.value as CosmeticCategory;
                const designs = SECTIONS.find((section) => section.key === category)?.designs ?? DESIGN_KEYS;
                setForm({ ...form, category, design: designs[0] });
              }}
            >
              {SECTIONS.map((section) => (
                <option key={section.key} value={section.key}>
                  {section.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="نوع المظهر">
            <select
              className="select"
              value={form.kind}
              onChange={(event) => setForm({ ...form, kind: event.target.value })}
            >
              <option value="design">تصميم متحرك جاهز</option>
              <option value="image">صورة مرفوعة (PNG/WebP)</option>
              <option value="video">فيديو متحرك (MP4/WebM)</option>
            </select>
          </Field>
          {form.kind === 'design' ? (
            <Field label="التصميم">
              <select
                className="select"
                dir="ltr"
                value={form.design}
                onChange={(event) => setForm({ ...form, design: event.target.value })}
              >
                {(SECTIONS.find((section) => section.key === form.category)?.designs ?? DESIGN_KEYS).map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </Field>
          ) : form.kind === 'video' ? (
            <Field label="ملف الفيديو" hint="MP4/WebM حتى 25MB — يُشغَّل كفيديو حقيقي">
              <div className="inline" style={{ flexWrap: 'wrap' }}>
                <label className="btn btn-ghost btn-xs">
                  <Icon name="image" size={14} /> {uploading ? 'جارٍ الرفع…' : 'رفع فيديو'}
                  <input type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={(event) => void uploadVideo(event)} />
                </label>
                <label className="btn btn-ghost btn-xs">
                  <Icon name="image" size={14} /> صورة مصغّرة
                  <input type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={(event) => void uploadPoster(event)} />
                </label>
                {form.videoUrl ? <span className="tiny muted" dir="ltr">{form.videoUrl}</span> : null}
              </div>
              <div className="inline" style={{ gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
                <label className="tiny">مدة العرض (0 = كامل الفيديو)</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={120}
                  dir="ltr"
                  style={{ width: 90 }}
                  value={form.videoDurationSeconds}
                  onChange={(event) => setForm({ ...form, videoDurationSeconds: Number(event.target.value) })}
                />
                <Toggle checked={form.videoLoop} onChange={(value) => setForm({ ...form, videoLoop: value })} label="تكرار" />
                <Toggle checked={form.videoSound} onChange={(value) => setForm({ ...form, videoSound: value })} label="صوت" />
              </div>
            </Field>
          ) : (
            <Field label="صورة المظهر" hint="PNG أو WebP شفافة، بمقاس مربع">
              <div className="inline">
                <label className="btn btn-ghost btn-xs">
                  <Icon name="image" size={14} /> {uploading ? 'جارٍ الرفع…' : 'رفع صورة'}
                  <input type="file" accept="image/png,image/webp,image/gif" hidden onChange={(event) => void uploadImage(event)} />
                </label>
                {form.imageUrl ? <span className="tiny muted" dir="ltr">{form.imageUrl}</span> : null}
              </div>
            </Field>
          )}
          <Field label="الوصف" hint="يظهر في بطاقة المظهر بمركز مظاهري">
            <input
              className="input"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
          <Field label="نوع التملّك">
            <select
              className="select"
              value={form.tier}
              onChange={(event) => setForm({ ...form, tier: event.target.value })}
            >
              <option value="free">مجاني</option>
              <option value="purchasable">قابل للشراء</option>
              <option value="exclusive">حصري (منح إداري)</option>
            </select>
          </Field>
          <Field label="عملة السعر">
            <select
              className="select"
              value={form.currency}
              onChange={(event) => setForm({ ...form, currency: event.target.value as 'diamond' | 'gold' })}
            >
              <option value="diamond">ألماس</option>
              <option value="gold">ذهب</option>
            </select>
          </Field>
          <Field label={form.currency === 'gold' ? 'السعر بالذهب' : 'السعر بالألماس'}>
            <input
              className="input"
              type="number"
              min={0}
              dir="ltr"
              value={form.price}
              onChange={(event) => setForm({ ...form, price: Number(event.target.value) })}
            />
          </Field>
          <Field label="الفئة">
            <select
              className="select"
              dir="ltr"
              value={form.rarity}
              onChange={(event) => setForm({ ...form, rarity: event.target.value })}
            >
              {RARITIES.map((rarity) => (
                <option key={rarity} value={rarity}>
                  {rarity}
                </option>
              ))}
            </select>
          </Field>
          <Field label="مدة الصلاحية (0 = دائم)">
            <input
              className="input"
              type="number"
              min={0}
              dir="ltr"
              value={form.durationDays}
              onChange={(event) => setForm({ ...form, durationDays: Number(event.target.value) })}
            />
          </Field>
          <Field label="ترتيب العرض">
            <input
              className="input"
              type="number"
              dir="ltr"
              value={form.sortOrder}
              onChange={(event) => setForm({ ...form, sortOrder: Number(event.target.value) })}
            />
          </Field>
          <Field label="إطار نادر">
            <Toggle checked={form.isRare} onChange={(value) => setForm({ ...form, isRare: value })} label="نادر / VIP" />
          </Field>
          <Field label="رتبة VIP المطلوبة" hint="0 = متاح للجميع، 1-5 = لأعضاء VIP فقط">
            <select
              className="select"
              dir="ltr"
              value={form.minVip}
              onChange={(event) => setForm({ ...form, minVip: Number(event.target.value) })}
            >
              {[0, 1, 2, 3, 4, 5].map((tier) => (
                <option key={tier} value={tier}>
                  {tier === 0 ? 'بدون شرط' : `VIP ${tier}+`}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="inline" style={{ gap: 14 }}>
          <div className="frame-preview" style={{ height: 96 }}>
            {form.category === 'frame' && form.kind !== 'video' ? (
              <Avatar
                user={{
                  displayName: form.name || 'A',
                  frame: {
                    id: 'preview',
                    kind: form.kind,
                    design: form.kind === 'design' ? form.design : null,
                    imageUrl: form.kind === 'image' ? form.imageUrl : null,
                    rarity: form.rarity,
                  },
                }}
                size={72}
              />
            ) : (
              <CosmeticPreview
                cosmetic={{
                  id: 'preview',
                  kind: form.kind,
                  design: form.kind === 'design' ? form.design : null,
                  imageUrl: form.kind === 'image' ? form.imageUrl : null,
                  rarity: form.rarity,
                  name: form.name,
                  videoUrl: form.kind === 'video' ? form.videoUrl : null,
                  videoPosterUrl: form.kind === 'video' ? form.videoPosterUrl : null,
                  videoDurationSeconds: form.videoDurationSeconds,
                  videoLoop: form.videoLoop,
                  videoSound: form.videoSound,
                }}
                category={form.category}
                sampleName={form.name || 'A'}
              />
            )}
          </div>
          <button className="btn btn-primary" onClick={() => void save()} disabled={busy}>
            <Icon name="check" size={16} /> {busy ? 'جارٍ الحفظ…' : form.id ? 'حفظ التعديلات' : 'إضافة المظهر'}
          </button>
        </div>
      </AdminCard>

      <AdminCard title="إدارة المظاهر والدخوليات" subtitle="كل الأقسام: تفعيل/تعطيل، الأسعار، المدة، المنح والحذف">
        {loading ? (
          <div className="skeleton" style={{ height: 160 }} />
        ) : (data?.frames.length ?? 0) === 0 ? (
          <Empty text="لا توجد إطارات" />
        ) : (
          <Table
            head={[
              'معاينة',
              'الاسم',
              'القسم',
              'النوع',
              'السعر',
              'الفئة',
              'VIP',
              'المدة',
              'المالكون',
              'مفعّل',
              'الحالة',
              'إجراءات',
            ]}
          >
            {data?.frames.map((frame) => (
              <tr key={frame.id}>
                <td>
                  {frame.kind === 'video' || (frame.category && frame.category !== 'frame') ? (
                    <CosmeticPreview
                      cosmetic={{
                        id: frame.id,
                        kind: frame.kind,
                        design: frame.design,
                        imageUrl: frame.imageUrl,
                        rarity: frame.rarity,
                        name: frame.name,
                        videoUrl: frame.videoUrl,
                        videoPosterUrl: frame.videoPosterUrl,
                        videoDurationSeconds: frame.videoDurationSeconds,
                        videoLoop: frame.videoLoop,
                        videoSound: frame.videoSound,
                      }}
                      category={frame.category as CosmeticCategory}
                      sampleName={frame.name}
                    />
                  ) : (
                    <Avatar
                      user={{
                        displayName: frame.name,
                        frame: {
                          id: frame.id,
                          kind: frame.kind,
                          design: frame.design,
                          imageUrl: frame.imageUrl,
                          rarity: frame.rarity,
                        },
                      }}
                      size={40}
                    />
                  )}
                </td>
                <td>
                  <b>{frame.name}</b>
                  <div className="tiny muted" dir="ltr">
                    {frame.slug}
                  </div>
                </td>
                <td className="tiny">
                  {SECTIONS.find((section) => section.key === frame.category)?.label ?? 'إطارات الصور'}
                </td>
                <td className="tiny" dir="ltr">
                  {frame.kind === 'video' ? 'video' : frame.kind === 'image' ? 'image' : frame.design}
                </td>
                <td>
                  {frame.price > 0
                    ? `${formatCoins(frame.price)} ${frame.currency === 'gold' ? 'ذهب' : 'ألماس'}`
                    : 'مجاني'}
                </td>
                <td>
                  <span className={`pill rarity-${frame.rarity}`} style={{ fontSize: 10 }}>
                    {frame.rarity}
                  </span>
                </td>
                <td className="tiny" dir="ltr">
                  {frame.minVip > 0 ? `VIP ${frame.minVip}+` : '—'}
                </td>
                <td className="tiny">{frame.durationDays > 0 ? `${frame.durationDays} يوم` : 'دائم'}</td>
                <td dir="ltr">{frame.owners}</td>
                <td dir="ltr">{frame.equippedCount}</td>
                <td>
                  <span className={`pill ${frame.isActive ? 'pill-green' : 'pill-red'}`} style={{ fontSize: 10 }}>
                    {frame.isActive ? 'نشط' : 'معطّل'}
                  </span>
                </td>
                <td>
                  <div className="inline">
                    <button className="btn btn-ghost btn-xs" onClick={() => edit(frame)}>
                      <Icon name="sparkle" size={13} /> تعديل
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => void toggle(frame)}>
                      {frame.isActive ? 'تعطيل' : 'تفعيل'}
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => setGrantFor(frame)}>
                      <Icon name="user" size={13} /> منح
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => void remove(frame)}>
                      <Icon name="trash" size={13} /> حذف
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </AdminCard>

      <AdminCard title="سجل عمليات المظاهر" subtitle="من أضاف أو عدّل أو منح أو حذف، ومتى">
        {audit.length === 0 ? (
          <Empty text="لا توجد عمليات مسجّلة" />
        ) : (
          <div className="stack" style={{ gap: 6 }}>
            {audit.slice(0, 40).map((entry) => (
              <div key={entry.id} className="inline" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span className="tiny">
                  <b>{entry.itemName}</b> — {AUDIT_LABELS[entry.action] ?? entry.action}
                </span>
                <span className="tiny muted">
                  {entry.adminName} · {new Date(entry.createdAt).toLocaleString('ar-IQ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </AdminCard>

      <Sheet
        open={Boolean(grantFor)}
        onClose={() => {
          setGrantFor(null);
          setGrantUser('');
        }}
        title={grantFor ? `منح "${grantFor.name}"` : 'منح تصميم'}
        center
      >
        <div className="stack">
          <Field label="آي دي المستخدم" hint="رقم الحساب (6-8 أرقام) أو المعرّف الداخلي">
            <input
              className="input"
              dir="ltr"
              value={grantUser}
              onChange={(event) => setGrantUser(event.target.value)}
              placeholder="123456"
            />
          </Field>
          <button className="btn btn-primary btn-block" disabled={granting} onClick={() => void grant()}>
            <Icon name="check" size={16} /> {granting ? 'جارٍ المنح…' : 'منح التصميم مجاناً'}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
