import { useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { compressImage } from '../../lib/imageCompress';
import { Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Toggle, useAdminData } from './shared';

interface AdminMedia {
  id: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  sortOrder: number;
}

interface AdminPrize {
  rank: number;
  titleAr: string;
  titleEn: string;
  coins: number;
}

interface AdminActivity {
  id: string;
  kind: 'recharge' | 'spend' | 'room';
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  isActive: boolean;
  slideIntervalMs: number;
  animationSpeed: number;
  sortOrder: number;
  media: AdminMedia[];
  prizes: AdminPrize[];
}

const KIND_HINT: Record<AdminActivity['kind'], string> = {
  recharge: 'ترتيب المستخدمين حسب الكونز المشحون فعلياً (طلبات الشحن المدفوعة).',
  spend: 'ترتيب المستخدمين حسب الكونز المستهلك في المكالمات والهدايا والإطارات و VIP.',
  room: 'ترتيب الغرف حسب كونز الهدايا المستلمة داخلها (سجل كأس الغرف).',
};

function ActivityEditor({ activity, onSaved }: { activity: AdminActivity; onSaved: () => void }) {
  const toast = useToast();
  const [titleAr, setTitleAr] = useState(activity.titleAr);
  const [titleEn, setTitleEn] = useState(activity.titleEn);
  const [bodyAr, setBodyAr] = useState(activity.bodyAr);
  const [bodyEn, setBodyEn] = useState(activity.bodyEn);
  const [isActive, setIsActive] = useState(activity.isActive);
  const [seconds, setSeconds] = useState(String(Math.round(activity.slideIntervalMs / 1000)));
  const [speed, setSpeed] = useState(String(activity.animationSpeed));
  const [sortOrder, setSortOrder] = useState(String(activity.sortOrder));
  const [prizes, setPrizes] = useState<AdminPrize[]>(activity.prizes);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  const saveContent = async () => {
    setBusy(true);
    try {
      await api(`/admin/activities/${activity.kind}`, {
        method: 'PATCH',
        admin: true,
        body: {
          titleAr,
          titleEn,
          bodyAr,
          bodyEn,
          isActive,
          slideIntervalMs: Math.round((Number(seconds) || 5) * 1000),
          animationSpeed: Number(speed) || 2,
          sortOrder: Number(sortOrder) || 0,
        },
      });
      toast.push('تم حفظ إعدادات النشاط', 'success');
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async () => {
    try {
      await api(`/admin/activities/${activity.kind}`, {
        method: 'PATCH',
        admin: true,
        body: { isActive: !isActive },
      });
      setIsActive((value) => !value);
      toast.push(isActive ? 'تم إيقاف النشاط' : 'تم تشغيل النشاط', 'success');
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const uploadMedia = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setUploading(true);
    try {
      const isVideo = picked.type.startsWith('video/');
      const file = isVideo ? picked : await compressImage(picked);
      const body = new FormData();
      body.append('file', file);
      const uploaded = await api<{ url: string; mediaType: 'image' | 'video' }>('/admin/ads/upload', {
        method: 'POST',
        admin: true,
        form: body,
      });
      await api(`/admin/activities/${activity.kind}/media`, {
        method: 'POST',
        admin: true,
        body: { mediaType: uploaded.mediaType, mediaUrl: uploaded.url },
      });
      toast.push(isVideo ? 'تم رفع الفيديو' : 'تم رفع الصورة', 'success');
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const removeMedia = async (media: AdminMedia) => {
    if (!window.confirm('حذف هذه الصورة من البنر؟')) return;
    try {
      await api(`/admin/activities/media/${media.id}`, { method: 'DELETE', admin: true });
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const moveMedia = async (media: AdminMedia, direction: 'up' | 'down') => {
    try {
      await api(`/admin/activities/media/${media.id}/move`, {
        method: 'POST',
        admin: true,
        body: { direction },
      });
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const setPrize = (index: number, patch: Partial<AdminPrize>) =>
    setPrizes((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const addPrize = () => {
    const nextRank = prizes.reduce((max, row) => Math.max(max, row.rank), 0) + 1;
    if (nextRank > 100) {
      toast.push('الحد الأقصى 100 مركز', 'error');
      return;
    }
    setPrizes((current) => [
      ...current,
      { rank: nextRank, titleAr: `المركز ${nextRank}`, titleEn: `Rank ${nextRank}`, coins: 0 },
    ]);
  };

  const savePrizes = async () => {
    const ranks = prizes.map((row) => row.rank);
    if (new Set(ranks).size !== ranks.length) {
      toast.push('كل مركز يجب أن يظهر مرة واحدة فقط', 'error');
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/activities/${activity.kind}/prizes`, {
        method: 'PUT',
        admin: true,
        body: { prizes },
      });
      toast.push('تم حفظ الجوائز', 'success');
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminCard
      title={activity.titleAr || activity.kind}
      subtitle={KIND_HINT[activity.kind]}
      actions={
        <button
          type="button"
          className={`btn btn-sm ${isActive ? 'btn-outline' : 'btn-primary'}`}
          onClick={() => void toggleActive()}
        >
          <Icon name={isActive ? 'ban' : 'play'} size={14} />
          {isActive ? 'إيقاف النشاط' : 'تشغيل النشاط'}
        </button>
      }
    >
      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
        <Field label="العنوان (عربي)">
          <input className="input" value={titleAr} maxLength={160} onChange={(e) => setTitleAr(e.target.value)} />
        </Field>
        <Field label="العنوان (إنجليزي)">
          <input
            className="input"
            dir="ltr"
            value={titleEn}
            maxLength={160}
            onChange={(e) => setTitleEn(e.target.value)}
          />
        </Field>
      </div>
      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
        <Field label="النص (عربي)">
          <textarea className="textarea" rows={2} value={bodyAr} maxLength={600} onChange={(e) => setBodyAr(e.target.value)} />
        </Field>
        <Field label="النص (إنجليزي)">
          <textarea
            className="textarea"
            rows={2}
            dir="ltr"
            value={bodyEn}
            maxLength={600}
            onChange={(e) => setBodyEn(e.target.value)}
          />
        </Field>
      </div>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' }}>
        <Field label="مدة عرض كل صورة (ثانية)" hint="من 2 إلى 30 ثانية">
          <input
            className="input"
            type="number"
            min={2}
            max={30}
            dir="ltr"
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
          />
        </Field>
        <Field label="سرعة الحركة">
          <select className="input" value={speed} onChange={(e) => setSpeed(e.target.value)}>
            <option value="1">بطيئة</option>
            <option value="2">متوسطة</option>
            <option value="3">سريعة</option>
          </select>
        </Field>
        <Field label="ترتيب البنر" hint="الأصغر يظهر أولاً">
          <input
            className="input"
            type="number"
            dir="ltr"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
          />
        </Field>
      </div>

      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <button className="btn btn-primary btn-sm" onClick={() => void saveContent()} disabled={busy}>
          <Icon name="check" size={14} /> حفظ إعدادات النشاط
        </button>
        <Toggle checked={isActive} onChange={(value) => setIsActive(value)} label="النشاط ظاهر في الرئيسية" />
      </div>

      <div className="section-head" style={{ marginTop: 4 }}>
        <div>
          <h2 style={{ fontSize: 14 }}>صور وفيديوهات البنر</h2>
          <span className="tiny muted">تتغيّر تلقائياً بانتظام — يمكنك رفع صورة أو فيديو متحرك</span>
        </div>
        <label className="btn btn-outline btn-sm">
          <Icon name="image" size={14} />
          {uploading ? 'جارٍ الرفع…' : 'رفع صورة أو فيديو'}
          <input
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
            onChange={(event) => void uploadMedia(event)}
          />
        </label>
      </div>

      {activity.media.length === 0 ? (
        <Empty text="لا توجد صور بعد — ارفع صورة أو فيديو" />
      ) : (
        <div className="activity-admin-media">
          {activity.media.map((media, index) => (
            <div key={media.id} className="activity-admin-thumb">
              {media.mediaType === 'video' ? (
                <video src={assetUrl(media.mediaUrl)} muted loop playsInline />
              ) : (
                <img src={assetUrl(media.mediaUrl)} alt="" />
              )}
              <div className="activity-admin-thumb-actions">
                <button
                  type="button"
                  className="icon-btn plain"
                  disabled={index === 0}
                  onClick={() => void moveMedia(media, 'up')}
                  aria-label="تحريك لليمين"
                >
                  →
                </button>
                <button
                  type="button"
                  className="icon-btn plain"
                  disabled={index === activity.media.length - 1}
                  onClick={() => void moveMedia(media, 'down')}
                  aria-label="تحريك لليسار"
                >
                  ←
                </button>
                <button
                  type="button"
                  className="icon-btn plain"
                  onClick={() => void removeMedia(media)}
                  aria-label="حذف"
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="section-head" style={{ marginTop: 4 }}>
        <div>
          <h2 style={{ fontSize: 14 }}>جوائز المراكز</h2>
          <span className="tiny muted">الفائزون يُحدَّدون تلقائياً من الترتيب الحقيقي، وهذه جائزة كل مركز</span>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={addPrize}>
          <Icon name="plus" size={14} /> إضافة مركز
        </button>
      </div>

      {prizes.length === 0 ? (
        <Empty text="لا توجد جوائز — أضف مركزاً" />
      ) : (
        <div className="activity-prize-list">
          {prizes.map((prize, index) => (
            <div key={index} className="activity-prize-row">
              <input
                className="input"
                type="number"
                min={1}
                max={100}
                dir="ltr"
                value={prize.rank}
                onChange={(e) => setPrize(index, { rank: Number(e.target.value) || 1 })}
                aria-label="المركز"
              />
              <input
                className="input"
                type="number"
                min={0}
                dir="ltr"
                value={prize.coins}
                onChange={(e) => setPrize(index, { coins: Number(e.target.value) || 0 })}
                aria-label="عدد الكونز"
              />
              <input
                className="input"
                value={prize.titleAr}
                onChange={(e) => setPrize(index, { titleAr: e.target.value })}
                placeholder="وصف الجائزة"
              />
              <input
                className="input"
                dir="ltr"
                value={prize.titleEn}
                onChange={(e) => setPrize(index, { titleEn: e.target.value })}
                placeholder="Prize description"
              />
              <button
                type="button"
                className="icon-btn plain"
                onClick={() => setPrizes((current) => current.filter((_, i) => i !== index))}
                aria-label="حذف الجائزة"
              >
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <button className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => void savePrizes()} disabled={busy}>
        <Icon name="check" size={14} /> حفظ الجوائز
      </button>
    </AdminCard>
  );
}

/** Admin panel for the three interactive home banners. */
export default function ActivitiesTab() {
  const { data, loading, reload } = useAdminData<{ activities: AdminActivity[] }>('/admin/activities');

  if (loading && !data) return <div className="skeleton" style={{ height: 220 }} />;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <AdminCard
        title="بنرات الأنشطة التفاعلية"
        subtitle="ثلاثة بنرات فوق غرفة الدردشة في الرئيسية — كل بنر يفتح نافذة ترتيب حقيقية من قاعدة البيانات"
      >
        <span className="tiny muted">
          الترتيبات اليومية والأسبوعية والشهرية تُحسب مباشرة من عمليات الشحن والاستهلاك وهدايا الغرف، وتظهر أعلى 100
          وترتيب المستخدم الحالي حتى خارج القائمة. التعديلات تظهر في التطبيق فوراً.
        </span>
      </AdminCard>

      {(data?.activities ?? []).map((activity) => (
        <ActivityEditor key={activity.id} activity={activity} onSaved={reload} />
      ))}
    </div>
  );
}
