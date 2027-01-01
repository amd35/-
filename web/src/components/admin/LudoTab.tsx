import { useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Stat, Toggle, useAdminData } from './shared';
import LudoCosmeticForm, { LUDO_KIND_LABEL, type LudoCosmetic, type LudoKind } from './LudoCosmeticForm';

interface LudoAdminData {
  settings: {
    enabled: boolean;
    entryFee: number;
    minEntry: number;
    maxEntry: number;
    appPercent: number;
    turnSeconds: number;
    botFillSeconds: number;
    rerollCost: number;
    sixOutSeconds: number;
  };
  cosmetics: LudoCosmetic[];
  stats: { matches: number; live: number; playersToday: number; members: number; bots: number };
}

const KIND_ORDER: LudoKind[] = ['board', 'table', 'dice', 'piece', 'roll', 'entry', 'effect'];

/** A small preview of the artwork a cosmetic ships: an uploaded image, or its colours. */
function ArtPreview({ cosmetic }: { cosmetic: LudoCosmetic }) {
  const image =
    cosmetic.art.image ||
    cosmetic.art.spriteGreen ||
    cosmetic.art.sprite ||
    cosmetic.art.spriteRed ||
    cosmetic.art.spriteBlue ||
    cosmetic.art.spriteYellow;
  if (image) {
    return (
      <img
        src={assetUrl(image)}
        alt=""
        loading="lazy"
        decoding="async"
        style={{ width: 46, height: 46, objectFit: 'cover', borderRadius: 10, border: '1px solid rgba(255,255,255,.12)' }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'block',
        width: 46,
        height: 46,
        borderRadius: 10,
        border: '1px solid rgba(255,255,255,.12)',
        background: `linear-gradient(135deg, ${cosmetic.art.light || '#fff6d8'}, ${cosmetic.art.dark || '#3a1d55'})`,
        boxShadow: cosmetic.art.glow ? `0 0 14px ${cosmetic.art.glow}` : undefined,
      }}
    />
  );
}

/** Admin control of TON LUDO GOLD: settings, matchmaking fill, and the artwork catalogue. */
export default function LudoTab() {
  const { data, loading, reload } = useAdminData<LudoAdminData>('/admin/ludo');
  const toast = useToast();
  const [form, setForm] = useState<LudoAdminData['settings'] | null>(null);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<LudoKind>('board');
  const [editing, setEditing] = useState<LudoCosmetic | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (data) setForm(data.settings);
  }, [data]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await api('/admin/ludo/settings', { method: 'PATCH', admin: true, body: form });
      toast.push('تم حفظ إعدادات لودو', 'success');
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const list = (data?.cosmetics ?? []).filter((item) => item.kind === kind);

  /** Writes the whole visible order of one kind: the arrows are the full ordering. */
  const move = async (index: number, direction: -1 | 1) => {
    const next = [...list];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    try {
      await api('/admin/ludo/cosmetics/order', {
        method: 'POST',
        admin: true,
        body: { ids: next.map((item) => item.id) },
      });
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const toggleActive = async (item: LudoCosmetic) => {
    try {
      await api(`/admin/ludo/cosmetics/${item.id}`, {
        method: 'PATCH',
        admin: true,
        body: { isActive: !item.isActive },
      });
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const remove = async (item: LudoCosmetic) => {
    try {
      const result = await api<{ deactivated: boolean }>(`/admin/ludo/cosmetics/${item.id}`, {
        method: 'DELETE',
        admin: true,
      });
      toast.push(
        result.deactivated ? 'التصميم مملوك لأعضاء — تم إخفاؤه من المتجر' : 'تم حذف التصميم',
        'success'
      );
      await reload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  if (loading || !data || !form) return <Empty text="جاري تحميل إعدادات لودو…" />;

  return (
    <div className="stack">
      <AdminCard title="إعدادات لعبة لودو 🎲" subtitle="الرسوم والنسبة وزمن الدور وتعبئة المقاعد">
        <Toggle checked={form.enabled} onChange={(value) => setForm({ ...form, enabled: value })} label="تشغيل اللعبة" />
        <div className="grid-2">
          <Field label="رسوم الدخول الافتراضية (ذهب)">
            <input
              className="input"
              type="number"
              min={0}
              value={form.entryFee}
              onChange={(event) => setForm({ ...form, entryFee: Number(event.target.value) })}
            />
          </Field>
          <Field label="الحد الأدنى للرسوم">
            <input
              className="input"
              type="number"
              min={0}
              value={form.minEntry}
              onChange={(event) => setForm({ ...form, minEntry: Number(event.target.value) })}
            />
          </Field>
          <Field label="الحد الأعلى للرسوم">
            <input
              className="input"
              type="number"
              min={0}
              value={form.maxEntry}
              onChange={(event) => setForm({ ...form, maxEntry: Number(event.target.value) })}
            />
          </Field>
          <Field label="نسبة التطبيق %" hint="الباقي جائزة الفائز">
            <input
              className="input"
              type="number"
              min={0}
              max={50}
              value={form.appPercent}
              onChange={(event) => setForm({ ...form, appPercent: Number(event.target.value) })}
            />
          </Field>
          <Field label="زمن الدور (ثانية)" hint="بين 10 و 90">
            <input
              className="input"
              type="number"
              min={10}
              max={90}
              value={form.turnSeconds}
              onChange={(event) => setForm({ ...form, turnSeconds: Number(event.target.value) })}
            />
          </Field>
          <Field
            label="تعبئة المقاعد بعد (ثانية)"
            hint="الطاولات المجانية تُكمل مقاعدها بالحسابات الجاهزة بعد هذه المدة — 0 يوقفها"
          >
            <input
              className="input"
              type="number"
              min={0}
              max={120}
              value={form.botFillSeconds}
              onChange={(event) => setForm({ ...form, botFillSeconds: Number(event.target.value) })}
            />
          </Field>
          <Field
            label="تكلفة إعادة الرمي (جواهر)"
            hint="تُخصم من محفظة اللاعب عند إعادة الرمي داخل نافذة الثلاث ستات"
          >
            <input
              className="input"
              type="number"
              min={0}
              max={1000}
              value={form.rerollCost}
              onChange={(event) => setForm({ ...form, rerollCost: Number(event.target.value) })}
            />
          </Field>
          <Field label="مهلة الثلاث ستات (ثانية)" hint="بين 5 و 60 — بعدها ينتقل الدور تلقائياً">
            <input
              className="input"
              type="number"
              min={5}
              max={60}
              value={form.sixOutSeconds}
              onChange={(event) => setForm({ ...form, sixOutSeconds: Number(event.target.value) })}
            />
          </Field>
        </div>
        <div className="inline">
          <button type="button" className="btn btn-gold" disabled={saving} onClick={() => void save()}>
            حفظ الإعدادات
          </button>
        </div>
      </AdminCard>

      <div className="stat-grid">
        <Stat label="حسابات اللعبة" value={data.stats.members.toLocaleString('ar-IQ')} hint="حسابات حقيقية" />
        <Stat label="حسابات جاهزة" value={data.stats.bots} hint="تكمل المقاعد" accent="#ffd75e" />
        <Stat label="طاولات مباشرة" value={data.stats.live} accent="#7ff0b0" />
        <Stat label="لاعبون آخر 24 ساعة" value={data.stats.playersToday} accent="#9ad8ff" />
      </div>

      <AdminCard
        title="تصاميم اللعبة والترتيب"
        subtitle="أغلفة اللوحات، خلفيات الطاولات، النرد، القطع، ورمي النرد وتأثيرات الفوز"
        actions={
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
            + تصميم جديد
          </button>
        }
      >
        <div className="inline" style={{ flexWrap: 'wrap', gap: 6 }}>
          {KIND_ORDER.map((option) => (
            <button
              key={option}
              type="button"
              className={`chip${kind === option ? ' on' : ''}`}
              onClick={() => setKind(option)}
            >
              {LUDO_KIND_LABEL[option]}
            </button>
          ))}
        </div>

        {list.length ? (
          <div className="stack" style={{ gap: 8 }}>
            {list.map((item, index) => (
              <div
                key={item.id}
                className="inline"
                style={{
                  gap: 10,
                  alignItems: 'center',
                  padding: 8,
                  borderRadius: 12,
                  border: '1px solid rgba(255,255,255,.08)',
                  opacity: item.isActive ? 1 : 0.55,
                }}
              >
                <div className="inline" style={{ gap: 2, flexDirection: 'column' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label="تقديم"
                    disabled={index === 0}
                    onClick={() => void move(index, -1)}
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label="تأخير"
                    disabled={index === list.length - 1}
                    onClick={() => void move(index, 1)}
                  >
                    ▼
                  </button>
                </div>
                <ArtPreview cosmetic={item} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b className="tiny" style={{ display: 'block' }}>{item.name}</b>
                  <span className="tiny muted" dir="ltr">
                    {item.slug}
                  </span>
                  <div className="tiny muted">
                    {item.price ? `${item.price.toLocaleString('ar-IQ')} ${item.currency === 'gold' ? 'ذهب' : 'ماسة'}` : 'مجاني'}
                    {item.owners ? ` · ${item.owners} مالك` : ''}
                  </div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleActive(item)}>
                  {item.isActive ? 'مفعّل' : 'مخفي'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(item)}>
                  تعديل
                </button>
                <button type="button" className="btn btn-ghost btn-sm" aria-label="حذف التصميم" onClick={() => void remove(item)}>
                  ✕
                </button>
              </div>
            ))}
          </div>
        ) : (
          <Empty text="لا تصاميم في هذا القسم بعد" />
        )}
      </AdminCard>

      <LudoCosmeticForm
        open={creating || Boolean(editing)}
        initial={editing}
        defaultKind={kind}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => {
          setCreating(false);
          setEditing(null);
          void reload();
        }}
      />
    </div>
  );
}
