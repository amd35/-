import type { ReactNode } from 'react';
import { formatCoinsCompact, Icon } from '../../lib/ui';
import { assetUrl } from '../../lib/api';
import { CurrencyIcon } from '../CurrencyIcon';

/**
 * The room's top bar: power · ⋯ (كل الأدوات) · back · add friend · Yalla Phone
 * mark, then the room pill (level, name, crown, picture, ID) and the trophy.
 *
 * The mic sits in the bottom dock next to the sound button; every other tool
 * (settings, members, invite, families, upgrade…) lives in the ⋯ sheet.
 */
export function RoomHeader({
  name,
  code,
  avatar,
  level,
  levelXp,
  levelXpFloor,
  levelXpNext,
  micSlots,
  onBack,
  onIdentity,
  onMore,
  onInvite,
  onPower,
  saveButton,
  rankLabel,
  cupDiamonds,
  onOpenCup,
}: {
  name: string;
  code: string;
  avatar?: string | null;
  level?: number;
  levelXp?: number;
  levelXpFloor?: number;
  levelXpNext?: number | null;
  micSlots?: number;
  owner?: unknown;
  occupied?: number;
  total?: number;
  members?: number;
  capacity?: number;
  country?: string;
  language?: string;
  onBack: () => void;
  onIdentity?: () => void;
  /** Opens the full tools list (everything «المزيد» holds). */
  onMore?: () => void;
  onInvite?: () => void;
  /** The power button: leaving the room. */
  onPower?: () => void;
  /** «حفظ الغرفة» sits in the same top row as the back arrow. */
  saveButton?: ReactNode;
  /** The room's trophy line, e.g. «ترتيب الغرفة 15». */
  rankLabel?: string | null;
  /** The room's diamond total, shown beside the header cup. */
  cupDiamonds?: number | null;
  /** Opens «كأس الغرفة» — the header cup is the room's only cup. */
  onOpenCup?: () => void;
}) {
  const photo = avatar && /^(https?:|\/uploads\/)/.test(avatar) ? assetUrl(avatar) : null;
  const levelPercent =
    levelXpNext == null
      ? 100
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((Number(levelXp ?? 0) - Number(levelXpFloor ?? 0)) /
                Math.max(1, levelXpNext - Number(levelXpFloor ?? 0))) *
                100
            )
          )
        );

  return (
    <header className="room-top">
      <div className="room-top-left">
        <button type="button" className="rt-btn rt-power" onClick={onPower ?? onBack} aria-label="خروج">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M12 3v8" />
            <path d="M6.3 6.3a8 8 0 1 0 11.4 0" />
          </svg>
        </button>

        <button type="button" className="rt-btn rt-more" onClick={onMore} aria-label="المزيد">
          <span aria-hidden="true">⋯</span>
        </button>

        <button type="button" className="rt-btn rt-back" onClick={onBack} aria-label="رجوع">
          <Icon name="arrowLeft" size={15} />
        </button>

        <button type="button" className="rt-btn rt-add" onClick={onInvite} aria-label="إضافة صديق">
          <Icon name="plus" size={14} />
        </button>

        <span className="rt-logo" aria-label="يلا فون">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <defs>
              <linearGradient id="rt-logo-gold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#fff3c2" />
                <stop offset="60%" stopColor="#ffcf40" />
                <stop offset="100%" stopColor="#a86a08" />
              </linearGradient>
            </defs>
            <path
              d="M12 21C6 16.4 3 13.2 3 9.4 3 6.4 5.2 4 8.1 4c1.8 0 3.2.9 3.9 2.2C12.7 4.9 14.1 4 15.9 4 18.8 4 21 6.4 21 9.4c0 3.8-3 7-9 11.6z"
              fill="url(#rt-logo-gold)"
              stroke="#7a4d0a"
              strokeWidth="0.8"
            />
          </svg>
        </span>

        {saveButton ?? null}
      </div>

      <div className="room-top-right">
        <button type="button" className="rt-pill" onClick={onIdentity} aria-label="معلومات الغرفة">
          <span className="rt-level">
            <span>{level ?? 1}</span>
          </span>
          <span className="rt-spark" aria-hidden="true">
            ✦
          </span>
          <span className="rt-name">{name}</span>
          <span className="rt-crown" aria-hidden="true">
            ♛
          </span>
          <span className="rt-photo">
            {photo ? (
              <img src={photo} alt="" />
            ) : (
              <span aria-hidden="true">♛</span>
            )}
          </span>
          <span className="rt-id">ID: {code}</span>
        </button>
        <button type="button" className="rt-cup" onClick={onOpenCup} aria-label="كأس الغرفة">
          <span className="rt-cup-art" aria-hidden="true">🏆</span>
          {typeof cupDiamonds === 'number' ? (
            <span className="rt-cup-diamonds" dir="ltr">
              <CurrencyIcon code="DIAMOND" size={11} />
              <b>{formatCoinsCompact(cupDiamonds)}</b>
            </span>
          ) : null}
          <b>{rankLabel ?? `${level ?? 1}`}</b>
          {levelXpNext == null ? (
            <span className="rt-trophy-xp">أعلى مستوى</span>
          ) : (
            <span className="rt-trophy-bar" aria-hidden="true">
              <i style={{ width: `${levelPercent}%` }} />
            </span>
          )}
          {micSlots ? <span className="rt-trophy-xp">{micSlots} مايك</span> : null}
        </button>
      </div>
    </header>
  );
}
