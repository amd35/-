import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, assetUrl } from '../../lib/api';
import { Icon } from '../../lib/ui';
import type { RoomData } from './types';
import { MusicDeviceImport, type DeviceSong } from './music/MusicDeviceImport';
import { FolderGlyph, MusicNoteGlyph } from './music/MusicGlyphs';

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
 * «قسم الموسيقى» — the room's shared music, in the app's green & gold identity.
 *
 * Every song played here is also saved in the room's library, so it stays after the app
 * closes, after a sign-out and after everyone leaves — «الموسيقى المحفوظة» lists them and
 * plays any of them again without adding it a second time. «إضافة موسيقى من الجهاز» opens
 * the real phone picker (folders → songs → download) and saves what the member chose.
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
  onPlay: (input: RoomMusicPlayInput) => Promise<RoomMusicTrack[] | void>;
  onDelete: (trackId: string) => Promise<void>;
  localMuted: boolean;
  onToggleLocal: () => void;
}) {
  const [url, setUrl] = useState(room.musicUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tracks, setTracks] = useState<RoomMusicTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<MusicSort>('new');
  const [query, setQuery] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);

  useEffect(() => {
    if (open) setUrl(room.musicUrl ?? '');
  }, [open, room.musicUrl]);

  /** The saved list lives on the server, so every device shows the same songs. */
  useEffect(() => {
    if (!open) {
      setImportOpen(false);
      setLinkOpen(false);
      setQuery('');
      setNotice('');
      setError('');
      return;
    }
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

  const refreshTracks = async () => {
    const response = await api<{ tracks: RoomMusicTrack[] }>(`/rooms/${room.id}/music`, { fresh: true });
    setTracks(response.tracks);
  };

  const play = async (input: RoomMusicPlayInput) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      // The play answer already carries the saved list, so no second request is needed:
      // the row shows as playing as soon as the server confirms.
      const next = await onPlay(input);
      if (Array.isArray(next)) setTracks(next);
    } catch (playError) {
      setError((playError as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async (value: string) => {
    await play({ url: value });
    setLinkOpen(false);
  };

  /** Songs chosen on the phone: uploaded once, then saved in the room library. */
  const importSongs = async (picked: DeviceSong[], report: (done: number, total: number) => void) => {
    let done = 0;
    try {
      for (const song of picked) {
        const form = new FormData();
        form.append('file', song.file);
        const uploaded = await api<{ url: string }>('/uploads', { method: 'POST', form });
        await api(`/rooms/${room.id}/music/tracks`, {
          method: 'POST',
          body: {
            url: uploaded.url,
            title: song.title,
            durationSeconds: Math.round(song.duration) || 0,
          },
        });
        done += 1;
        report(done, picked.length);
      }
    } finally {
      await refreshTracks().catch(() => undefined);
    }
    setNotice(`تمت إضافة ${picked.length} أغنية إلى الموسيقى المحفوظة`);
    setError('');
    setImportOpen(false);
  };

  const remove = async (track: RoomMusicTrack) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onDelete(track.id);
      await refreshTracks();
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

  const currentTrack = tracks.find((track) => track.id === room.musicTrackId) ?? null;

  const visibleTracks = useMemo(() => {
    const list = sortedTracks(tracks, sort);
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((track) => track.title.toLowerCase().includes(needle));
  }, [tracks, sort, query]);

  if (!open) return null;

  return createPortal(
    <div className="ms-shell" dir="rtl">
      <div className="ms-head">
        <button type="button" className="ms-back" aria-label="رجوع" onClick={onClose}>
          <Icon name="arrowLeft" size={20} />
        </button>
        <h2>قسم الموسيقى</h2>
        <span className="ms-head-count">{tracks.length} أغنية</span>
      </div>

      <div className="ms-scroll">
        <div className={`ms-now${room.musicUrl ? ' on' : ''}`}>
          <span className="ms-now-icon">
            <MusicNoteGlyph size={20} />
          </span>
          <div className="ms-now-body">
            <b>{room.musicUrl ? 'موسيقى تعمل الآن' : 'لا توجد موسيقى'}</b>
            <small dir="auto">
              {currentTrack?.title || (room.musicUrl ? decodeURIComponent(room.musicUrl.split('/').pop() || '') : 'اختر أغنية من الموسيقى المحفوظة')}
            </small>
          </div>
          <button type="button" className="ms-mini" onClick={onToggleLocal}>
            <Icon name={localMuted ? 'volumeOff' : 'volume'} size={15} />
            {localMuted ? 'تشغيل لدي' : 'كتم لدي'}
          </button>
        </div>

        <label className="ms-search">
          <Icon name="search" size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث عن الموسيقى..."
            inputMode="search"
          />
          {query ? (
            <button type="button" className="ms-search-clear" aria-label="مسح البحث" onClick={() => setQuery('')}>
              <Icon name="x" size={14} />
            </button>
          ) : null}
        </label>

        {notice ? <p className="ms-notice">{notice}</p> : null}
        {error ? <p className="ms-error">{error}</p> : null}

        <div className="ms-subhead">
          <span>الموسيقى المحفوظة</span>
          <div className="ms-subhead-actions">
            {canManage && tracks.length > 1 ? (
              <button type="button" className="ms-chip" disabled={busy} onClick={() => void shuffle()}>
                <Icon name="shuffle" size={13} /> عشوائي
              </button>
            ) : null}
          </div>
        </div>

        {tracks.length > 1 ? (
          <div className="ms-sorts">
            {MUSIC_SORTS.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`ms-chip${sort === option.key ? ' on' : ''}`}
                onClick={() => setSort(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}

        {loading && !tracks.length ? (
          <p className="ms-empty">جارٍ تحميل القائمة…</p>
        ) : tracks.length && !visibleTracks.length ? (
          <p className="ms-empty">لا توجد أغنية تطابق بحثك.</p>
        ) : visibleTracks.length ? (
          <div className="ms-saved">
            {visibleTracks.map((track) => {
              const playing = track.id === room.musicTrackId;
              return (
                <div key={track.id} className={`ms-track${playing ? ' playing' : ''}`}>
                  <span className="ms-track-cover">
                    {track.coverUrl ? (
                      <img src={assetUrl(track.coverUrl)} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <MusicNoteGlyph size={16} />
                    )}
                  </span>
                  <div className="ms-track-body">
                    <b>{track.title}</b>
                    <small>{playing ? 'تعمل الآن' : clock(track.durationSeconds)}</small>
                  </div>
                  {canManage ? (
                    <div className="ms-track-actions">
                      <button
                        type="button"
                        className="ms-play"
                        aria-label={`تشغيل ${track.title}`}
                        disabled={busy}
                        onClick={() =>
                          void play({
                            url: track.url,
                            title: track.title,
                            coverUrl: track.coverUrl ?? undefined,
                            durationSeconds: track.durationSeconds,
                          })
                        }
                      >
                        <Icon name="play" size={15} />
                      </button>
                      <button
                        type="button"
                        className="ms-remove"
                        aria-label={`حذف ${track.title}`}
                        disabled={busy}
                        onClick={() => void remove(track)}
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  ) : (
                    <span className="ms-lock">
                      <Icon name="lock" size={14} />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="ms-empty">لا توجد أغانٍ محفوظة بعد — أضف موسيقى من جهازك لتظهر هنا وتبقى محفوظة.</p>
        )}

        {canManage ? (
          <>
            <button type="button" className="ms-link-toggle" onClick={() => setLinkOpen((value) => !value)}>
              <Icon name={linkOpen ? 'x' : 'plus'} size={14} /> {linkOpen ? 'إغلاق الرابط' : 'إضافة أغنية برابط'}
            </button>
            {linkOpen ? (
              <div className="ms-link-box">
                <input
                  className="ms-input"
                  dir="ltr"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://.../track.mp3"
                />
                <div className="ms-link-actions">
                  <button
                    type="button"
                    className="ms-gold"
                    disabled={busy || !url.trim()}
                    onClick={() => void save(url.trim())}
                  >
                    تشغيل للجميع
                  </button>
                  {room.musicUrl ? (
                    <button type="button" className="ms-ghost" disabled={busy} onClick={() => void save('')}>
                      إيقاف الموسيقى
                    </button>
                  ) : null}
                </div>
              </div>
            ) : room.musicUrl ? (
              <button type="button" className="ms-ghost ms-stop" disabled={busy} onClick={() => void save('')}>
                إيقاف الموسيقى للجميع
              </button>
            ) : null}
          </>
        ) : (
          <p className="ms-empty">صاحب الغرفة أو مديرها فقط يمكنه تغيير الموسيقى.</p>
        )}
      </div>

      {canManage ? (
        <div className="ms-bar">
          <button type="button" className="ms-gold ms-add" onClick={() => setImportOpen(true)}>
            <FolderGlyph size={20} /> إضافة موسيقى من الجهاز
          </button>
        </div>
      ) : null}

      {importOpen ? <MusicDeviceImport onClose={() => setImportOpen(false)} onImport={importSongs} /> : null}
    </div>,
    document.body
  );
}
