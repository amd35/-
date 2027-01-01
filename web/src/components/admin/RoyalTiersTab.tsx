/**
 * «مستويات الرويال 👑» — the five original crown tiers.
 *
 * The admin edits what the ladder needs: the name, the diamonds each tier pays
 * once («مكافأة كل رويال»), the real royal level that opens the tier, whether it
 * is shown, and the privileges printed in its details. The badge artwork is the
 * shipped file in `web/public/royal/badges/` — there is no upload and no
 * replacement.
 */
import { useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
import type { RoyalTier } from '../../lib/royalTiers';
import { royalBadgeArt } from '../RoyalBadge';
import { AdminCard, Field, Toggle, useAdminData } from './shared';

interface Payload {
  tiers: RoyalTier[];
  crowns: string[];
}

function TierCard({ tier, onSaved }: { tier: RoyalTier; onSaved: () => void }) {
  const toast = useToast();
  const [nameAr, setNameAr] = useState(tier.nameAr);
  const [minLevel, setMinLevel] = useState(String(tier.minLevel));
  const [reward, setReward] = useState(String(tier.rewardDiamonds));
  const [privileges, setPrivileges] = useState(tier.privileges.join('\n'));
  const [active, setActive] = useState(tier.isActive);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api(`/admin/royal/tiers/${tier.tier}`, {
        method: 'PUT',
        admin: true,
        body: {
          nameAr,
          minLevel: Number(minLevel),
          rewardDiamonds: Number(reward),
          isActive: active,
          privileges: privileges.split('\n'),
        },
      });
      toast.push(`تم حفظ ${nameAr}`, 'success');
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <img
          src={royalBadgeArt(tier.tier) ?? tier.crownUrl}
          alt={tier.nameAr}
          loading="lazy"
          decoding="async"
          style={{ height: 44, width: 'auto', flex: '0 0 auto' }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <b style={{ fontSize: 14 }}>{tier.nameAr}</b>
          <span className="tiny muted">
            {tier.nameEn || `ROYAL ${tier.tier}`} · {tier.points.toLocaleString('en-US')} نقطة ·{' '}
            {tier.isActive ? 'ظاهر' : 'مخفي'}
          </span>
        </div>
      </div>

      <Field label="اسم المستوى">
        <input
          className="input"
          value={nameAr}
          maxLength={40}
          onChange={(event) => setNameAr(event.target.value)}
        />
      </Field>

      <Field
        label="مكافأة هذا الرويال (ماسات)"
        hint="تُدفع مرة واحدة عند فتح المستوى — 0 يعني بلا مكافأة"
      >
        <input
          className="input"
          type="number"
          min={0}
          step={1000}
          value={reward}
          onChange={(event) => setReward(event.target.value)}
        />
      </Field>

      <Field
        label="المستوى الملكي الذي يفتح هذا التاج"
        hint="من 1 إلى 50، ويجب أن يكون أعلى من المستوى السابق وأقل من التالي"
      >
        <input
          className="input"
          type="number"
          min={1}
          max={50}
          value={minLevel}
          onChange={(event) => setMinLevel(event.target.value)}
        />
      </Field>

      <Field label="الامتيازات والمكافآت" hint="سطر لكل امتياز — يظهر في تفاصيل المستوى">
        <textarea
          className="textarea"
          rows={4}
          value={privileges}
          onChange={(event) => setPrivileges(event.target.value)}
        />
      </Field>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Toggle checked={active} onChange={setActive} label="إظهار هذا المستوى في الملف الشخصي" />
        <button className="btn btn-primary btn-sm" type="button" onClick={() => void save()} disabled={saving}>
          {saving ? 'جارٍ الحفظ…' : 'حفظ'}
        </button>
      </div>
    </div>
  );
}

export default function RoyalTiersTab() {
  const { data, loading, reload } = useAdminData<Payload>('/admin/royal/tiers');

  if (loading && !data) return <AdminCard title="مستويات الرويال">جارٍ التحميل…</AdminCard>;
  if (!data) return <AdminCard title="مستويات الرويال">تعذّر تحميل المستويات.</AdminCard>;

  return (
    <AdminCard
      title="مستويات الرويال 👑"
      subtitle="الشارات الخمس تظهر كما هي في الملف الشخصي — تحكّم بالاسم ومكافأة كل رويال والامتيازات"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {data.tiers.map((tier) => (
          <TierCard key={tier.tier} tier={tier} onSaved={() => void reload()} />
        ))}
      </div>
    </AdminCard>
  );
}
