import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { Icon, Spinner, useToast } from '../../lib/ui';
import { YouTubeIcon } from './YouTubeIcon';
import { YouTubePlayer } from './YouTubePlayer';

/**
 * «مشاهدة يوتيوب» — watch a YouTube video inside Yalla Phone.
 *
 * The member pastes a link, the video id is read from it, and YouTube's own embedded
 * player plays it here. The watch history and the favourites are stored per member on
 * the server, so they follow the account between the web app and the Android app.
 * Nothing is downloaded and no YouTube login is ever requested.
 */

export interface YouTubeEntry {
  videoId: string;
  title: string | null;
  favorite: boolean;
  watchCount: number;
  watchedAt: string;
}

interface Library {
  history: YouTubeEntry[];
  favorites: YouTubeEntry[];
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Reads the video id out of any YouTube link, or out of a bare id. */
export function parseVideoId(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  if (VIDEO_ID_RE.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_RE.test(id) ? id : null;
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  const direct = url.searchParams.get('v') ?? '';
  if (VIDEO_ID_RE.test(direct)) return direct;
  const [first, second] = url.pathname.split('/').filter(Boolean);
  if (['embed', 'shorts', 'live', 'v'].includes(first ?? '') && VIDEO_ID_RE.test(second ?? '')) {
    return second;
  }
  return null;
}

function watchedLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ar-IQ', { day: 'numeric', month: 'short' });
}

export function YouTubeWatch({
  onClose,
  onPlayed,
}: {
  onClose?: () => void;
  /** The room hands the chosen video to the stage above the mic seats. */
  onPlayed?: (entry: YouTubeEntry) => void;
}) {
  const toast = useToast();
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<YouTubeEntry | null>(null);
  const [library, setLibrary] = useState<Library>({ history: [], favorites: [] });
  const [tab, setTab] = useState<'history' | 'favorites'>('history');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const listRef = useRef<HTMLDivElement | null>(null);

  const reload = useCallback(async () => {
    try {
      const data = await api<Library>('/youtube', { fresh: true });
      setLibrary({ history: data.history ?? [], favorites: data.favorites ?? [] });
    } catch {
      // The list keeps whatever it already shows.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const play = async (value: string) => {
    const videoId = parseVideoId(value);
    if (!videoId) {
      setCurrent(null);
      setError(
        'الرابط غير صحيح. الصق رابط فيديو من يوتيوب، مثل https://youtu.be/XXXXXXXXXXX أو https://www.youtube.com/watch?v=XXXXXXXXXXX'
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const outcome = await api<{ available: boolean | null; entry: YouTubeEntry | null }>('/youtube/watch', {
        method: 'POST',
        body: { videoId },
      });
      if (outcome.available === false || !outcome.entry) {
        setCurrent(null);
        setError('هذا الفيديو محذوف أو خاص أو غير متاح للتضمين، لذلك لا يمكن تشغيله.');
      } else {
        setCurrent(outcome.entry);
        setLink(`https://youtu.be/${videoId}`);
        listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      await reload();
      if (outcome.entry) onPlayed?.(outcome.entry);
    } catch (err) {
      setCurrent(null);
      setError(
        err instanceof ApiError && err.code === 'invalid_video'
          ? 'الرابط غير صحيح. تأكد أنه رابط فيديو يوتيوب كامل.'
          : 'تعذّر تشغيل الفيديو الآن. تحقق من اتصال الإنترنت وأعد المحاولة.'
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleFavorite = async (entry: YouTubeEntry) => {
    const favorite = !entry.favorite;
    try {
      await api(`/youtube/${entry.videoId}/favorite`, { method: 'POST', body: { favorite } });
      if (current?.videoId === entry.videoId) setCurrent({ ...current, favorite });
      await reload();
      toast.push(favorite ? 'أُضيف إلى المفضلة' : 'أُزيل من المفضلة', 'success');
    } catch {
      toast.push('تعذّر تحديث المفضلة', 'error');
    }
  };

  const remove = async (entry: YouTubeEntry) => {
    try {
      await api(`/youtube/${entry.videoId}`, { method: 'DELETE' });
      if (current?.videoId === entry.videoId) setCurrent({ ...entry, favorite: false });
      await reload();
      toast.push('حُذف من السجل', 'success');
    } catch {
      toast.push('تعذّر حذف الفيديو', 'error');
    }
  };

  const rows = tab === 'favorites' ? library.favorites : library.history;

  return (
    <div className="yt-wrap">
      <header className="yt-head">
        <span className="yt-head-mark">
          <YouTubeIcon size={26} />
        </span>
        <div className="yt-head-text">
          <h2>مشاهدة يوتيوب</h2>
          <p>شغّل أي فيديو داخل التطبيق — بدون تنزيل وبدون تسجيل دخول</p>
        </div>
        {onClose ? (
          <button type="button" className="yt-close" onClick={onClose} aria-label="إغلاق">
            <Icon name="x" size={18} />
          </button>
        ) : null}
      </header>

      <div className="yt-link-card">
        <label className="yt-link-field">
          <YouTubeIcon size={20} />
          <input
            value={link}
            onChange={(event) => {
              setLink(event.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void play(link);
            }}
            placeholder="الصق رابط فيديو YouTube هنا"
            dir="ltr"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            aria-label="رابط فيديو يوتيوب"
          />
        </label>
        <button type="button" className="yt-play-btn" onClick={() => void play(link)} disabled={busy}>
          {busy ? <Spinner /> : <Icon name="play" size={16} fill="currentColor" />}
          <span>تشغيل الفيديو</span>
        </button>
      </div>

      {error ? (
        <p className="yt-error" role="alert">
          <Icon name="shield" size={15} /> {error}
        </p>
      ) : null}

      {current ? (
        <section className="yt-now">
          <YouTubePlayer
            key={current.videoId}
            videoId={current.videoId}
            onFail={(message) => setError(message)}
          />
          <div className="yt-now-bar">
            <div className="yt-now-text">
              <strong>{current.title ?? 'فيديو يوتيوب'}</strong>
              <span>{current.watchCount > 1 ? `شوهد ${current.watchCount} مرات` : 'يُعرض الآن'}</span>
            </div>
            <button
              type="button"
              className={`yt-icon-btn${current.favorite ? ' on' : ''}`}
              onClick={() => void toggleFavorite(current)}
              aria-label={current.favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
              aria-pressed={current.favorite}
            >
              <Icon name="star" size={18} fill={current.favorite ? 'currentColor' : 'none'} />
            </button>
          </div>
        </section>
      ) : (
        <section className="yt-empty">
          <YouTubeIcon size={44} />
          <p>الصق رابط فيديو واضغط «تشغيل الفيديو» ليعمل هنا داخل التطبيق.</p>
        </section>
      )}

      <div className="yt-tabs" ref={listRef}>
        <button
          type="button"
          className={`yt-tab${tab === 'history' ? ' active' : ''}`}
          onClick={() => setTab('history')}
        >
          <Icon name="clock" size={16} /> السجل
          <span className="yt-count">{library.history.length}</span>
        </button>
        <button
          type="button"
          className={`yt-tab${tab === 'favorites' ? ' active' : ''}`}
          onClick={() => setTab('favorites')}
        >
          <Icon name="star" size={16} /> المفضلة
          <span className="yt-count">{library.favorites.length}</span>
        </button>
      </div>

      {loading ? (
        <div className="yt-list-loading">
          <Spinner label="جارٍ تحميل السجل" />
        </div>
      ) : rows.length === 0 ? (
        <p className="yt-list-empty">
          {tab === 'favorites' ? 'لا توجد فيديوهات في المفضلة بعد.' : 'سجلك فارغ — شغّل أول فيديو ليظهر هنا.'}
        </p>
      ) : (
        <ul className="yt-list">
          {rows.map((entry) => (
            <li key={entry.videoId} className="yt-row">
              <button type="button" className="yt-row-main" onClick={() => void play(entry.videoId)}>
                <img
                  className="yt-thumb"
                  src={`https://i.ytimg.com/vi/${entry.videoId}/mqdefault.jpg`}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
                <span className="yt-row-text">
                  <strong>{entry.title ?? 'فيديو يوتيوب'}</strong>
                  <small>
                    {watchedLabel(entry.watchedAt)}
                    {entry.watchCount > 1 ? ` · ${entry.watchCount} مشاهدة` : ''}
                  </small>
                </span>
              </button>
              <div className="yt-row-actions">
                <button
                  type="button"
                  className={`yt-icon-btn${entry.favorite ? ' on' : ''}`}
                  onClick={() => void toggleFavorite(entry)}
                  aria-label={entry.favorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                  aria-pressed={entry.favorite}
                >
                  <Icon name="star" size={16} fill={entry.favorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  className="yt-icon-btn danger"
                  onClick={() => void remove(entry)}
                  aria-label="حذف من السجل"
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
