import { useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { Icon, Sheet } from '../../lib/ui';
import type { RoomData } from './types';

/** One song kept in the room's saved library (الموسيقى المحفوظة). */
export interface RoomMusicTrack {
  id: string;
  title: string;
  url: string;
  coverUrl: string | null;
  durationSeconds: number;
  addedBy: string | null;
  createdAt: string;
}

export interface RoomMusicPlayInput {
  url: string;
  title?: string;
  coverUrl?: string;
  durationSeconds?: number;
  position?: number;
}

/** How «الموسيقى المحفوظة» is ordered. */
type MusicSort = 'new' | 'old' | 'title' | 'duration';

const MUSIC_SORTS: Array<{ key: MusicSort; label: string }> = [
  { key: 'new', label: 'الأحدث' },
  { key: 'old', label: 'الأقدم' },
  { key: 'title', label: 'الاسم' },
  { key: 'duration', label: 'المدة' },
];

/** Sorts a copy of the library; the server list itself is left untouched. */
function sortedTracks(tracks: RoomMusicTrack[], sort: MusicSort): RoomMusicTrack[] {
  const list = [...tracks];
  if (sort === 'title') return list.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
  if (sort === 'duration') return list.sort((a, b) => b.durationSeconds - a.durationSeconds);
  const direction = sort === 'new' ? -1 : 1;
  return list.sort((a, b) => direction * a.createdAt.localeCompare(b.createdAt));
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/**
 * Shared room music: the owner picks a track, every member hears it.
 *
 * Every song played here is also saved in the room's library, so it stays after the app
 * closes, after a sign-out and after everyone leaves — «الموسيقى المحفوظة» lists them and
 * plays any of them again without adding it a second time.
 */
export function RoomMusicPanel({
  open,
  onClose,
  room,
  canManage,
  onPlay,
  onDelete,
  localMuted,
  onToggleLocal,
}: {
  open: boolean;
  onClose: () => void;
  room: RoomData;
  canManage: boolean;
  onPlay: (input: RoomMusicPlayInput) => Promise<void>;
  onDelete: (trackId: string) => Promise<void>;
  localMuted: boolean;
  onToggleLocal: () => void;
}) {
  const [url, setUrl] = useState(room.musicUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [tracks, setTracks] = useState<RoomMusicTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<MusicSort>('new');

  useEffect(() => {
    if (open) setUrl(room.musicUrl ?? '');
  }, [open, room.musicUrl]);

  /** The saved list lives on the server, so every device shows the same songs. */
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    api<{ tracks: RoomMusicTrack[] }>(`/rooms/${room.id}/music`, { fresh: true })
      .then((response) => {
        if (alive) setTracks(response.tracks);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, room.id, room.musicTrackId, room.musicUrl]);

  const play = async (input: RoomMusicPlayInput) => {
    setBusy(true);
    setError('');
    try {
      await onPlay(input);
      setTracks((await api<{ tracks: RoomMusicTrack[] }>(`/rooms/${room.id}/music`, { fresh: true })).tracks);
    } catch (playError) {
      setError((playError as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async (value: string) => {
    await play({ url: value });
    onClose();
  };

  /** A song picked from the device becomes the room's shared track and stays saved. */
  const upload = async (file: File) => {
    setUploading(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ url: string }>('/uploads', { method: 'POST', form });
      setUrl(uploaded.url);
      await play({ url: uploaded.url, title: file.name.replace(/\.[^.]+$/, '') });
      onClose();
    } catch (uploadError) {
      setError((uploadError as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const remove = async (track: RoomMusicTrack) => {
    setBusy(true);
    setError('');
    try {
      await onDelete(track.id);
      setTracks((await api<{ tracks: RoomMusicTrack[] }>(`/rooms/${room.id}/music`, { fresh: true })).tracks);
    } catch (deleteError) {
      setError((deleteError as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** «تشغيل عشوائي»: plays one saved song at random for everyone (never the one already on). */
  const shuffle = async () => {
    if (!tracks.length) return;
    const pool = tracks.length > 1 ? tracks.filter((track) => track.id !== room.musicTrackId) : tracks;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    await play({
      url: pick.url,
      title: pick.title,
      coverUrl: pick.coverUrl ?? undefined,
      durationSeconds: pick.durationSeconds,
    });
  };

  const shownTracks = sortedTracks(tracks, sort);

  return (
    <Sheet open={open} onClose={onClose} title="موسيقى الغرفة">
      <div className="room-settings">
        <div className="room-music-state">
          <span className={`room-music-icon${room.musicUrl ? ' on' : ''}`}>
            <Icon name="volume" size={20} />
          </span>
          <div>
            <b>{room.musicUrl ? 'موسيقى تعمل الآن' : 'لا توجد موسيقى'}</b>
            <div className="tiny muted" dir="ltr">
              {room.musicUrl || 'اختر رابط ملف صوتي MP3'}
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onToggleLocal}>
            <Icon name={localMuted ? 'volumeOff' : 'volume'} size={14} /> {localMuted ? 'تشغيل لدي' : 'كتم لدي'}
          </button>
        </div>

        {canManage ? (
          <>
            <label className="room-field-label">أغنية من الجهاز (يسمعها الجميع)</label>
            <label className="btn btn-ghost btn-block btn-sm" style={{ position: 'relative', overflow: 'hidden' }}>
              <Icon name="volume" size={14} /> {uploading ? 'جارٍ رفع الأغنية…' : 'اختيار أغنية من الجهاز'}
              <input
                type="file"
                accept="audio/*"
                style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                disabled={busy || uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void upload(file);
                }}
              />
            </label>
            {error ? <p className="tiny" style={{ color: '#ff8a8a' }}>{error}</p> : null}
            <label className="room-field-label">أو رابط ملف صوتي (يسمعه الجميع)</label>
            <input
              className="input"
              dir="ltr"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://.../track.mp3"
            />
            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !url.trim()}
                onClick={() => void save(url.trim())}
              >
                تشغيل للجميع
              </button>
              {room.musicUrl ? (
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void save('')}>
                  إيقاف الموسيقى
                </button>
              ) : null}
            </div>
          </>
        ) : (
          <p className="tiny muted">صاحب الغرفة أو مديرها فقط يمكنه تغيير الموسيقى.</p>
        )}

        <div
          className="room-field-label"
          style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}
        >
          <span style={{ flex: 1 }}>الموسيقى المحفوظة</span>
          {canManage && tracks.length ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void shuffle()}>
              <Icon name="shuffle" size={14} /> عشوائي
            </button>
          ) : null}
        </div>
        {tracks.length > 1 ? (
          <div className="inline" style={{ gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="tiny muted">الترتيب</span>
            {MUSIC_SORTS.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`chip${sort === option.key ? ' on' : ''}`}
                onClick={() => setSort(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
        {loading && !tracks.length ? (
          <p className="tiny muted">جارٍ تحميل القائمة…</p>
        ) : tracks.length ? (
          <div className="stack" style={{ gap: 8 }}>
            {shownTracks.map((track) => (
              <div
                key={track.id}
                className="inline"
                style={{ gap: 10, alignItems: 'center', opacity: busy ? 0.7 : 1 }}
              >
                <span className="room-music-icon on" style={{ overflow: 'hidden', flex: '0 0 auto' }}>
                  {track.coverUrl ? (
                    <img
                      src={assetUrl(track.coverUrl)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Icon name="volume" size={16} />
                  )}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b
                    className="tiny"
                    style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {track.title}
                  </b>
                  <div className="tiny muted" dir="ltr">
                    {clock(track.durationSeconds)}
                  </div>
                </div>
                {canManage ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => void play({ url: track.url, title: track.title, coverUrl: track.coverUrl ?? undefined, durationSeconds: track.durationSeconds })}
                    >
                      تشغيل
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      aria-label="حذف الأغنية"
                      onClick={() => void remove(track)}
                    >
                      <Icon name="x" size={14} />
                    </button>
                  </>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="tiny muted">لا توجد أغانٍ محفوظة بعد — أول أغنية تشغّلها تُحفظ هنا تلقائياً.</p>
        )}
        {error && !canManage ? <p className="tiny" style={{ color: '#ff8a8a' }}>{error}</p> : null}
      </div>
    </Sheet>
  );
}
