import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { readSavedMusicRoom, writeSavedMusicRoom } from '../lib/savedRoom';
import { Icon, useToast } from '../lib/ui';

interface SavedRoom {
  id: string;
  name: string;
  coverUrl: string | null;
  avatarUrl: string | null;
  saved?: boolean;
}

/**
 * The round bubble of the room pinned with «حفظ الغرفة» in the stage: it hangs
 * over the app and one tap drops the user back into the room.
 */
export function SavedRoomBubble() {
  const navigate = useNavigate();
  const location = useLocation();
  const { me } = useAuth();
  const toast = useToast();
  const { on } = useRealtime();
  const [room, setRoom] = useState<SavedRoom | null>(null);
  const [busy, setBusy] = useState(false);
  const [music, setMusic] = useState<{ url: string | null; playing: boolean; position: number } | null>(null);
  const [musicOn, setMusicOn] = useState(true);
  /** The room the member left with «احتفاظ»: only its song keeps playing outside. */
  const [keepMusic, setKeepMusic] = useState<string | null>(() => readSavedMusicRoom());
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    if (!me) {
      setRoom(null);
      return;
    }
    try {
      const response = await api<{ rooms: SavedRoom[] }>('/rooms');
      setRoom(response.rooms.find((item) => item.saved) ?? null);
    } catch {
      // The bubble is a shortcut only; it must never block a page.
    }
  }, [me]);

  useEffect(() => {
    void load();
  }, [load]);

  // The stage tells us the moment a room is saved or released.
  useEffect(() => {
    const reload = () => void load();
    window.addEventListener('rooms:saved', reload);
    return () => window.removeEventListener('rooms:saved', reload);
  }, [load]);

  const inside = Boolean(room && location.pathname === `/rooms/${room.id}`);

  // «الموسيقى تكمل معك»: while the saved room is off screen its song keeps playing here, so
  // leaving the room after «احتفاظ» never cuts the music.
  useEffect(() => {
    const roomId = room?.id;
    if (!roomId || inside) return;
    let alive = true;
    api<{ state: { url: string | null; playing: boolean; position: number } }>(`/rooms/${roomId}/music`, {
      fresh: true,
    })
      .then((response) => {
        if (alive) setMusic(response.state);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [room?.id, inside]);

  // The room broadcasts its music inside the room event, so a song change follows at once.
  useEffect(() => {
    const roomId = room?.id;
    if (!roomId) return;
    return on('room', (data) => {
      if (data.roomId !== roomId) return;
      const next = (data as { music?: { url?: string | null; playing?: boolean; position?: number } }).music;
      if (!next) return;
      setMusic({
        url: next.url ?? null,
        playing: next.playing !== false,
        position: Math.max(0, Number(next.position) || 0),
      });
    });
  }, [on, room?.id]);

  // Leaving the stage is what decides it: «احتفاظ» keeps the song, «خروج» stops it.
  useEffect(() => {
    if (inside) return;
    setKeepMusic(readSavedMusicRoom());
  }, [inside]);

  const playing = Boolean(
    !inside && musicOn && room?.id && keepMusic === room.id && music?.url && music.playing
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !playing) return;
    const start = Math.max(0, Number(music?.position) || 0);
    const seek = () => {
      if (start > 1 && Math.abs(audio.currentTime - start) > 2) {
        try {
          audio.currentTime = start;
        } catch {
          /* the file is not seekable yet */
        }
      }
    };
    if (audio.readyState >= 1) seek();
    else audio.addEventListener('loadedmetadata', seek, { once: true });
    void audio.play().catch(() => undefined);
  }, [playing, music?.url, music?.position]);

  if (!room || inside) return null;

  const picture = room.avatarUrl ?? room.coverUrl;

  const unsave = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/rooms/${room.id}/save`, { method: 'POST' });
      setRoom(null);
      writeSavedMusicRoom(null);
      setKeepMusic(null);
      toast.push('تم إزالة الغرفة المحفوظة', 'info');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // Portalled to the body: the page shell keeps a transform from its entrance
  // animation, which would otherwise pin a fixed bubble to the shell's bottom.
  return createPortal(
    <div className="saved-room-bubble">
      {playing ? <audio ref={audioRef} src={assetUrl(music?.url)} loop preload="auto" playsInline /> : null}
      {music?.url ? (
        <button
          type="button"
          className={`saved-room-bubble-music${musicOn ? ' on' : ''}`}
          onClick={() => setMusicOn((value) => !value)}
          aria-label={musicOn ? 'إيقاف موسيقى الغرفة' : 'تشغيل موسيقى الغرفة'}
          aria-pressed={musicOn}
        >
          <span className="saved-room-bubble-music-ring" aria-hidden="true" />
          <Icon name="heart" size={11} fill={musicOn ? 'currentColor' : undefined} />
        </button>
      ) : null}
      {/* «احتفاظ» المتحركة: حلقة ذهبية دوّارة حول دائرة الغرفة المحفوظة بدل أيقونة السماعة. */}
      <span className="saved-room-bubble-halo" aria-hidden="true">
        <button
          type="button"
          className="saved-room-bubble-main"
          onClick={() => navigate(`/rooms/${room.id}`)}
          aria-label={`العودة إلى ${room.name}`}
        >
          {picture ? <img src={assetUrl(picture)} alt="" /> : <span aria-hidden="true">♛</span>}
        </button>
      </span>
      <button
        type="button"
        className="saved-room-bubble-close"
        onClick={() => void unsave()}
        aria-label="إزالة حفظ الغرفة"
      >
        ×
      </button>
      <span className="saved-room-bubble-name">{room.name}</span>
    </div>,
    document.body
  );
}
