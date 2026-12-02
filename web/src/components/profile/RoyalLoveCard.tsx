import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatCoins, Icon, useToast } from '../../lib/ui';
import type { LoveFrameInfo, LoveLevelInfo, LovePartnerInfo } from '../../lib/love';
import { LoveFrameAvatar } from '../love/RoyalLoveFrame';
import { MiniHeart } from '../love/LoveHeart';

export interface LoveProfileSummary {
  partner: LovePartnerInfo;
  hearts: number;
  level: LoveLevelInfo;
  frame: LoveFrameInfo | null;
  startedAt: string;
  days: number;
  isMine: boolean;
  memories: { kind: string; hearts: number; day: string; createdAt: string }[];
}

const MEMORY_LABELS: Record<string, string> = {
  message_exchange: 'رسائل متبادلة',
  gift: 'هدية داخل الدردشة',
  challenge: 'تحدي يومي مشترك',
  daily: 'تفاعل يومي',
};

/** «❤️ ارتباطي الملكي» — the royal relationship card on both partners' profiles. */
export function RoyalLoveCard({
  love,
  me,
  onEnded,
}: {
  love: LoveProfileSummary;
  me: { displayName?: string | null; avatarUrl?: string | null } | null;
  onEnded?: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const end = async () => {
    setBusy(true);
    try {
      await api('/love/relationship/end', { method: 'POST', body: { reason: 'إنهاء من الملف الشخصي' } });
      toast.push('تم إنهاء الارتباط وإزالة الإطار', 'success');
      setConfirming(false);
      onEnded?.();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rl-card stack">
      <div className="inline" style={{ justifyContent: 'space-between' }}>
        <div className="row-title" style={{ fontSize: 14 }}>
          <Icon name="heart" size={16} /> ارتباطي الملكي
        </div>
        <span className="rl-badge">❤️ ROYAL LOVE</span>
      </div>

      <div className="rl-pair">
        <LoveFrameAvatar user={me} frame={love.frame} size={48} />
        <MiniHeart size={28} />
        <LoveFrameAvatar user={love.partner} frame={love.frame} size={48} />
      </div>

      <div className="center-col" style={{ gap: 2 }}>
        <div className="row-title" style={{ fontSize: 15 }}>
          {love.partner.displayName}
        </div>
        <div className="tiny muted" style={{ color: love.level.color }}>
          {love.level.nameAr}
        </div>
        <span className="rl-tag">مرتبط ❤️</span>
      </div>

      <div className="rl-meter">
        <i style={{ width: `${Math.min(100, love.hearts)}%` }} />
      </div>
      <div className="inline" style={{ justifyContent: 'space-between' }}>
        <span className="tiny muted">
          الحب المزدوج: <b style={{ color: '#ffd75e' }}>{formatCoins(love.hearts)}</b> / 100
        </span>
        <span className="tiny muted">{love.days} يوم ارتباط</span>
      </div>

      <div className="tiny muted">
        تاريخ الارتباط:{' '}
        {new Date(love.startedAt).toLocaleDateString('ar-IQ', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        })}
      </div>

      {love.frame ? (
        <div className="tiny muted">
          الإطار الملكي الفعّال: <b style={{ color: '#ffd75e' }}>{love.frame.name}</b>
        </div>
      ) : null}

      {love.memories.length ? (
        <div className="stack" style={{ gap: 4 }}>
          <div className="rl-section-title">
            <span>ذكريات وإنجازات مشتركة</span>
          </div>
          {love.memories.slice(0, 5).map((memory, index) => (
            <div key={`${memory.day}-${index}`} className="inline" style={{ justifyContent: 'space-between' }}>
              <span className="tiny">
                {MEMORY_LABELS[memory.kind] ?? 'قلوب'}
                <span className="muted"> · {new Date(memory.day).toLocaleDateString('ar-IQ')}</span>
              </span>
              <span className="rl-tag">+{memory.hearts}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="inline" style={{ gap: 8 }}>
        <button
          className="btn btn-outline btn-sm grow"
          onClick={() => navigate(`/u/${love.partner.username}`)}
        >
          <Icon name="user" size={14} /> زيارة ملف الشريك
        </button>
        <button className="btn btn-ghost btn-sm grow" onClick={() => navigate('/love')}>
          <Icon name="heart" size={14} /> قسم الارتباط
        </button>
      </div>

      {love.isMine ? (
        confirming ? (
          <div className="stack" style={{ gap: 6 }}>
            <div className="tiny" style={{ color: '#ff8fc4' }}>
              إنهاء الارتباط يزيل الإطار والشارة عن الطرفين، ويُبقي السجل التاريخي.
            </div>
            <div className="inline" style={{ gap: 8 }}>
              <button className="btn btn-danger btn-sm grow" disabled={busy} onClick={() => void end()}>
                تأكيد الإنهاء
              </button>
              <button className="btn btn-ghost btn-sm grow" onClick={() => setConfirming(false)}>
                رجوع
              </button>
            </div>
          </div>
        ) : (
          <button className="btn btn-ghost btn-xs" onClick={() => setConfirming(true)}>
            إنهاء الارتباط
          </button>
        )
      ) : null}
    </section>
  );
}
