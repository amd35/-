import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { Avatar, Icon, useToast } from '../../lib/ui';
import type { RoomData, RoomMic } from './types';

/**
 * «تحرير ترتيب المايكات» — the administration's live stage editor.
 * It only rearranges `room_mics.position`: occupants, mute/lock state and voice
 * stay untouched, so nobody is moved off a mic or re-connected to the audio.
 */
export function MicLayoutEditor({
  open,
  room,
  onClose,
  onSaved,
}: {
  open: boolean;
  room: RoomData;
  onClose: () => void;
  /** The room the server answered with after a save / reset. */
  onSaved: (room: RoomData) => void;
}) {
  const toast = useToast();
  const [order, setOrder] = useState<RoomMic[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const pressRef = useRef<{
    id: string;
    index: number;
    startX: number;
    startY: number;
    /** The long press (or the mouse press) completed: a drag may start. */
    active: boolean;
    /** The pointer really travelled: without this it is a tap, not a drag. */
    moved: boolean;
    timer: number;
  } | null>(null);
  const overRef = useRef<number | null>(null);

  // A fresh copy every time the editor opens.
  useEffect(() => {
    if (!open) return;
    setOrder(room.mics);
    setSelected(null);
    setDragId(null);
    setOverIndex(null);
    overRef.current = null;
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // People joining or leaving while the editor is open update the seats in place;
  // the order the admin is arranging is kept.
  useEffect(() => {
    if (!open) return;
    setOrder((current) => {
      if (!current.length) return room.mics;
      const byId = new Map(room.mics.map((mic) => [mic.id, mic]));
      const kept = current.filter((mic) => byId.has(mic.id)).map((mic) => byId.get(mic.id) as RoomMic);
      for (const mic of room.mics) if (!byId.has(mic.id) || !kept.some((item) => item.id === mic.id)) {
        if (!kept.some((item) => item.id === mic.id)) kept.push(mic);
      }
      return kept;
    });
  }, [open, room.mics]);

  useEffect(() => {
    if (!open) return;
    const cancel = () => {
      const press = pressRef.current;
      if (press) window.clearTimeout(press.timer);
      pressRef.current = null;
      setDragId(null);
      setOverIndex(null);
      overRef.current = null;
    };
    window.addEventListener('pointercancel', cancel);
    return () => window.removeEventListener('pointercancel', cancel);
  }, [open]);

  if (!open) return null;

  const moveItem = (list: RoomMic[], from: number, to: number): RoomMic[] => {
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
  };

  const swapItems = (list: RoomMic[], a: number, b: number): RoomMic[] => {
    const next = [...list];
    [next[a], next[b]] = [next[b], next[a]];
    return next;
  };

  const startPress = (event: ReactPointerEvent<HTMLDivElement>, mic: RoomMic, index: number) => {
    if (saving || resetting) return;
    const press = {
      id: mic.id,
      index,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      moved: false,
      timer: 0,
    };
    pressRef.current = press;
    // A mouse drags at once; a finger holds the seat first so the page can still scroll.
    press.timer = window.setTimeout(
      () => {
        press.active = true;
        setDragId(mic.id);
        setOverIndex(index);
        overRef.current = index;
        navigator.vibrate?.(12);
      },
      event.pointerType === 'mouse' ? 0 : 320
    );
  };

  const movePress = (event: ReactPointerEvent<HTMLDivElement>) => {
    const press = pressRef.current;
    if (!press) return;
    if (!press.active) {
      // Moved before the long press completed: that was a scroll, not a drag.
      if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) > 10) {
        window.clearTimeout(press.timer);
        pressRef.current = null;
      }
      return;
    }
    event.preventDefault();
    if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) > 8) press.moved = true;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const cell = hit?.closest('[data-mic-cell]') as HTMLElement | null;
    if (!cell) return;
    const index = Number(cell.dataset.micCell);
    if (Number.isNaN(index)) return;
    overRef.current = index;
    setOverIndex(index);
  };

  const endPress = () => {
    const press = pressRef.current;
    pressRef.current = null;
    if (!press) return;
    window.clearTimeout(press.timer);

    // A press that travelled moves the seat to the drop position; a press that
    // stayed put is a tap (select / swap).
    const dragged = press.active && press.moved;
    const target = overRef.current;
    setDragId(null);
    setOverIndex(null);
    overRef.current = null;
    if (dragged) {
      if (target !== null && target !== press.index) {
        setOrder((current) => moveItem(current, press.index, target));
        setDirty(true);
      }
      return;
    }

    // A quick tap: pick one seat, then tap another to swap the two.
    if (selected && selected !== press.id) {
      const from = order.findIndex((mic) => mic.id === selected);
      if (from >= 0) {
        setOrder((current) => swapItems(current, from, press.index));
        setDirty(true);
      }
      setSelected(null);
      return;
    }
    setSelected((current) => (current === press.id ? null : press.id));
  };

  const save = async () => {
    setSaving(true);
    try {
      const response = await api<{ room: RoomData }>(`/rooms/${room.id}/mics/layout`, {
        method: 'POST',
        body: { order: order.map((mic) => mic.id) },
      });
      onSaved(response.room);
      toast.push('تم حفظ ترتيب المايكات', 'success');
      onClose();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      const response = await api<{ room: RoomData }>(`/rooms/${room.id}/mics/layout/reset`, {
        method: 'POST',
      });
      setOrder(response.room.mics);
      setSelected(null);
      setDirty(false);
      onSaved(response.room);
      toast.push('تمت إعادة الترتيب الافتراضي', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setResetting(false);
    }
  };

  return createPortal(
    <div className="mle-backdrop" role="dialog" aria-label="تحرير ترتيب المايكات">
      <div className="mle-sheet">
        <header className="mle-head">
          <div className="mle-head-text">
            <strong>
              <Icon name="mic" size={15} /> تحرير ترتيب المايكات
            </strong>
            <p>اضغط مطوّلاً على المايك واسحبه للمكان الجديد، أو اضغط مايكين لتبديل مكانهما.</p>
          </div>
          <button type="button" className="mle-close" onClick={onClose} aria-label="إغلاق">
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="mle-grid" data-mic-style={room.micStyle}>
          {order.map((mic, index) => {
            const dragging = dragId === mic.id;
            const target = dragId !== null && overIndex === index && !dragging;
            return (
              <div
                key={mic.id}
                data-mic-cell={index}
                className={`mle-seat${mic.user ? ' is-taken' : ' is-empty'}${
                  selected === mic.id ? ' is-selected' : ''
                }${dragging ? ' is-dragging' : ''}${target ? ' is-drop-target' : ''}`}
                onPointerDown={(event) => startPress(event, mic, index)}
                onPointerMove={movePress}
                onPointerUp={endPress}
                onPointerCancel={endPress}
              >
                <span className="mle-num">{index + 1}</span>
                {mic.user ? (
                  <Avatar
                    user={{
                      displayName: mic.user.displayName,
                      avatarUrl: mic.user.avatarUrl,
                      online: mic.user.online,
                      frame: null,
                    }}
                    size={42}
                  />
                ) : (
                  <span className="mle-empty">
                    <Icon name={mic.isLocked ? 'lock' : 'mic'} size={20} />
                  </span>
                )}
                <span className="mle-name">
                  {mic.user ? mic.user.displayName : `مايك ${index + 1}`}
                </span>
                {mic.muted ? (
                  <span className="mle-mute" aria-label="مكتوم">
                    <Icon name="micOff" size={10} />
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="mle-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void reset()}
            disabled={saving || resetting}
          >
            {resetting ? 'جارٍ الإرجاع…' : 'إعادة الترتيب الافتراضي'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={saving}>
            إلغاء
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm mle-save"
            onClick={() => void save()}
            disabled={saving || resetting || !dirty}
          >
            {saving ? 'جارٍ الحفظ…' : 'حفظ الترتيب'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
