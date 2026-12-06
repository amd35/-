import { useState } from 'react';
import { Icon, Sheet } from '../../lib/ui';

const DURATIONS: { label: string; minutes: number | null }[] = [
  { label: '10 دقائق', minutes: 10 },
  { label: 'ساعة', minutes: 60 },
  { label: '24 ساعة', minutes: 24 * 60 },
];

/**
 * «كتم» confirmation: the room restriction (not the mic mute). It records the
 * reason and either a duration or, for the owner/vice-owner, until it is lifted.
 */
export function RoomMuteDialog({
  open,
  displayName,
  canPermanent,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  displayName: string;
  canPermanent: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string, minutes: number | null) => void;
}) {
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState<number | null>(canPermanent ? null : 60);

  return (
    <Sheet open={open} onClose={onClose} title="كتم عضو في الغرفة" center>
      <div className="room-mute-dialog">
        <p className="room-mute-warn">
          <Icon name="ban" size={18} />
          <span>
            سيُمنع <b>{displayName}</b> من الرسائل والمايك والهدايا والتفاعل داخل الغرفة حتى إلغاء
            الكتم. لا يمكنه إلغاؤه بنفسه.
          </span>
        </p>

        <label className="room-mute-label">
          سبب الكتم (اختياري)
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            placeholder="مثال: إساءة للآخرين"
          />
        </label>

        <div className="room-mute-label">
          المدة
          <div className="room-mute-durations">
            {DURATIONS.map((option) => (
              <button
                key={option.label}
                type="button"
                className={minutes === option.minutes ? 'on' : ''}
                onClick={() => setMinutes(option.minutes)}
              >
                {option.label}
              </button>
            ))}
            {canPermanent ? (
              <button
                type="button"
                className={minutes === null ? 'on' : ''}
                onClick={() => setMinutes(null)}
              >
                حتى إلغاء المشرف
              </button>
            ) : null}
          </div>
        </div>

        <div className="room-mute-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            إلغاء
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || (!canPermanent && minutes === null)}
            onClick={() => onConfirm(reason.trim(), minutes)}
          >
            <Icon name="ban" size={15} /> {busy ? 'جارٍ الكتم…' : 'تأكيد الكتم'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
