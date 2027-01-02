import { useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { Icon, Sheet, useToast } from '../../lib/ui';
import { Toggle } from './shared';
import type { RoyalDiceDesignView } from '../../lib/royalDice';

export interface RoyalDiceDesign extends RoyalDiceDesignView {
  isActive: boolean;
  createdAt: string;
}

const FACE_LABELS = ['الوجه ١', 'الوجه ٢', 'الوجه ٣', 'الوجه ٤', 'الوجه ٥', 'الوجه ٦'];
const EMPTY_FACES = ['', '', '', '', '', ''];

/**
 * One ROYAL DICE design: its six faces, the full artwork, the 6 celebration video
 * and the two sounds. Every upload is a real file on the persistent uploads volume
 * and every URL is saved in `royal_dice_designs` — nothing is kept in the browser.
 */
export default function RoyalDiceDesignForm({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: RoyalDiceDesign | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [faces, setFaces] = useState<string[]>(EMPTY_FACES);
  const [image, setImage] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [rollSoundUrl, setRollSoundUrl] = useState('');
  const [sixSoundUrl, setSixSoundUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [uploading, setUploading] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setFaces(initial ? [...initial.faces] : [...EMPTY_FACES]);
    setImage(initial?.image ?? '');
    setVideoUrl(initial?.videoUrl ?? '');
    setRollSoundUrl(initial?.rollSoundUrl ?? '');
    setSixSoundUrl(initial?.sixSoundUrl ?? '');
    setIsActive(initial?.isActive ?? true);
  }, [open, initial]);

  const upload = async (slot: string, file: File, apply: (url: string) => void) => {
    setUploading(slot);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ url: string }>('/admin/royal-dice/upload', {
        method: 'POST',
        admin: true,
        form,
      });
      apply(uploaded.url);
      toast.push('تم رفع الملف', 'success');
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
    setSaving(true);
    try {
      const body = {
        name: name.trim(),
        faces,
        image,
        videoUrl,
        rollSoundUrl,
        sixSoundUrl,
        isActive,
      };
      if (initial) {
        await api(`/admin/royal-dice/designs/${initial.id}`, { method: 'PATCH', admin: true, body });
        toast.push('تم تحديث التصميم', 'success');
      } else {
        await api('/admin/royal-dice/designs', { method: 'POST', admin: true, body });
        toast.push('تم حفظ التصميم — اضغط «نشر» ليصل للاعبين', 'success');
      }
      onSaved();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const picker = (
    slot: string,
    accept: string,
    label: string,
    apply: (url: string) => void,
    icon: 'image' | 'video' | 'music' = 'image'
  ) => (
    <label className="btn btn-ghost btn-sm" style={{ position: 'relative', overflow: 'hidden' }}>
      <Icon name={icon} size={14} /> {uploading === slot ? 'جارٍ الرفع…' : label}
      <input
        type="file"
        accept={accept}
        style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
        disabled={Boolean(uploading)}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void upload(slot, file, apply);
        }}
      />
    </label>
  );

  return (
    <Sheet open={open} onClose={onClose} title={initial ? 'تعديل تصميم النرد الملكي' : 'تصميم نرد ملكي جديد'}>
      <div className="stack" style={{ gap: 12 }}>
        <label className="field">
          <span>اسم التصميم</span>
          <input
            className="input"
            value={name}
            maxLength={80}
            placeholder="مثال: النرد الملكي الذهبي"
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <div>
          <span className="tiny muted" style={{ display: 'block', marginBottom: 6 }}>
            أوجه النرد الستة — صورة مستقلة لكل وجه (PNG شفاف أو WebP). الوجه الذي لا صورة له يبقى مرسوماً.
          </span>
          <div className="rds-faces">
            {FACE_LABELS.map((label, index) => (
              <div key={label} className="rds-face-slot">
                <span className="rds-face-preview">
                  {faces[index] ? (
                    <img src={assetUrl(faces[index])} alt={label} loading="lazy" decoding="async" />
                  ) : (
                    <b>{index + 1}</b>
                  )}
                </span>
                <span className="tiny">{label}</span>
                <div className="inline" style={{ gap: 4 }}>
                  {picker(
                    `face-${index}`,
                    'image/png,image/webp,image/jpeg,image/gif',
                    'رفع',
                    (url) => setFaces((current) => current.map((item, i) => (i === index ? url : item)))
                  )}
                  {faces[index] ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`حذف صورة ${label}`}
                      onClick={() => setFaces((current) => current.map((item, i) => (i === index ? '' : item)))}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rds-media-row">
          <span className="tiny" style={{ flex: 1 }}>
            تصميم كامل للنرد (يُلبس كل الأوجه)
          </span>
          {image ? <img className="rds-thumb" src={assetUrl(image)} alt="" loading="lazy" decoding="async" /> : null}
          {picker('image', 'image/png,image/webp,image/jpeg,image/gif', image ? 'استبدال' : 'رفع صورة', setImage)}
          {image ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setImage('')}>
              إزالة
            </button>
          ) : null}
        </div>

        <div className="rds-media-block">
          <div className="rds-media-row">
            <span className="tiny" style={{ flex: 1 }}>
              فيديو احتفال الرقم ٦ (MP4 أو WebM)
            </span>
            {picker('video', 'video/mp4,video/webm', videoUrl ? 'استبدال' : 'رفع فيديو', setVideoUrl, 'video')}
            {videoUrl ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVideoUrl('')}>
                حذف
              </button>
            ) : null}
          </div>
          {videoUrl ? (
            <video className="rds-video-preview" src={assetUrl(videoUrl)} controls playsInline preload="metadata" />
          ) : null}
        </div>

        <div className="rds-media-block">
          <div className="rds-media-row">
            <span className="tiny" style={{ flex: 1 }}>
              صوت رمي النرد
            </span>
            {picker('roll', 'audio/*', rollSoundUrl ? 'استبدال' : 'رفع صوت', setRollSoundUrl, 'music')}
            {rollSoundUrl ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRollSoundUrl('')}>
                حذف
              </button>
            ) : null}
          </div>
          {rollSoundUrl ? <audio className="rds-audio" src={assetUrl(rollSoundUrl)} controls preload="none" /> : null}
        </div>

        <div className="rds-media-block">
          <div className="rds-media-row">
            <span className="tiny" style={{ flex: 1 }}>
              صوت نتيجة الرقم ٦
            </span>
            {picker('six', 'audio/*', sixSoundUrl ? 'استبدال' : 'رفع صوت', setSixSoundUrl, 'music')}
            {sixSoundUrl ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSixSoundUrl('')}>
                حذف
              </button>
            ) : null}
          </div>
          {sixSoundUrl ? <audio className="rds-audio" src={assetUrl(sixSoundUrl)} controls preload="none" /> : null}
        </div>

        <Toggle checked={isActive} onChange={setIsActive} label="التصميم متاح للاختيار" />

        <div className="inline" style={{ gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            {saving ? 'جارٍ الحفظ…' : 'حفظ التصميم'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            إغلاق
          </button>
        </div>
      </div>
    </Sheet>
  );
}
