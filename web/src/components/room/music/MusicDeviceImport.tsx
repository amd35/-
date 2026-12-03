import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../../lib/ui';
import { DownloadGlyph, FolderGlyph, MusicNoteGlyph } from './MusicGlyphs';

/**
 * «إضافة موسيقى من الجهاز» — the real device import of the music section.
 *
 * Three screens, exactly as the reference artwork: the access window (3D green), the
 * phone's folders and the folder's songs with a checkbox and the gold download bar.
 * Nothing is invented here: every row is a real `File` the member picked in the phone's
 * own file picker (`<input type="file">` → Android's document picker, no fake list).
 */

export interface DeviceSong {
  key: string;
  file: File;
  title: string;
  artist: string;
  /** Folder name shown on the card (the last segment of the picked path). */
  folder: string;
  /** Full picked path, `''` for files picked one by one. */
  folderPath: string;
  size: number;
  /** Seconds, read from the file's own metadata; 0 until it is known. */
  duration: number;
}

interface DeviceFolder {
  key: string;
  name: string;
  path: string;
  songs: DeviceSong[];
}

const AUDIO_EXT = /\.(mp3|m4a|m4b|aac|ogg|oga|opus|wav|flac|amr|3gp|wma|aiff?)$/i;

/** One picked file → a song row. Non-audio files are dropped (the picker is filtered too). */
function parseSong(file: File): DeviceSong | null {
  if (!/^audio\//.test(file.type) && !AUDIO_EXT.test(file.name)) return null;
  const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
  const parts = relative.split('/').filter(Boolean);
  parts.pop();
  const folderPath = parts.join('/');
  const base = file.name.replace(/\.[^.]+$/, '').trim() || file.name;
  const split = base.split(' - ');
  const hasArtist = split.length > 1 && split[0].trim().length > 1;
  return {
    key: `${relative || file.name}|${file.size}|${file.lastModified}`,
    file,
    title: hasArtist ? split.slice(1).join(' - ').trim() || base : base,
    artist: hasArtist ? split[0].trim() : '',
    folder: parts.length ? parts[parts.length - 1] : 'الهاتف',
    folderPath,
    size: file.size,
    duration: 0,
  };
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function formatSize(bytes: number): string {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} م.ب` : `${Math.max(1, Math.round(bytes / 1024))} ك.ب`;
}

export function MusicDeviceImport({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (songs: DeviceSong[], report: (done: number, total: number) => void) => Promise<void>;
}) {
  const [stage, setStage] = useState<'permission' | 'folders' | 'songs'>('permission');
  const [songs, setSongs] = useState<DeviceSong[]>([]);
  const [folderKey, setFolderKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  const folderInput = useRef<HTMLInputElement | null>(null);
  const filesInput = useRef<HTMLInputElement | null>(null);
  const asking = useRef(false);
  const picked = useRef(false);

  /**
   * Android's picker closes without an event when the member backs out. The window gets
   * focus back and nothing arrived — that is a refused access, so it is reported clearly.
   */
  useEffect(() => {
    const onFocus = () => {
      if (!asking.current) return;
      window.setTimeout(() => {
        if (asking.current && !picked.current) {
          setError('لم يتم منح الوصول إلى الملفات. اضغط «السماح» مرة أخرى، أو اختر أغانٍ محددة من نافذة الهاتف.');
        }
      }, 700);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const folders = useMemo(() => {
    const map = new Map<string, DeviceFolder>();
    for (const song of songs) {
      const key = song.folderPath || '__phone__';
      const folder = map.get(key);
      if (folder) folder.songs.push(song);
      else {
        // The card shows the folder's own name plus the path it sits in.
        const parent = song.folderPath.split('/').filter(Boolean).slice(0, -1).join(' / ');
        map.set(key, { key, name: song.folder, path: parent || 'ذاكرة الهاتف', songs: [song] });
      }
    }
    const list = [...map.values()];
    for (const folder of list) folder.songs.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
    return list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [songs]);

  const currentFolder = folderKey ? folders.find((folder) => folder.key === folderKey) ?? null : null;
  const needle = query.trim().toLowerCase();

  const visibleSongs = useMemo(() => {
    const source = stage === 'songs' && currentFolder ? currentFolder.songs : songs;
    if (!needle) return source;
    return source.filter(
      (song) =>
        song.title.toLowerCase().includes(needle) ||
        song.artist.toLowerCase().includes(needle) ||
        song.folder.toLowerCase().includes(needle)
    );
  }, [stage, currentFolder, songs, needle]);

  const visibleFolders = useMemo(
    () => (needle ? folders.filter((folder) => folder.name.toLowerCase().includes(needle) || folder.path.toLowerCase().includes(needle)) : folders),
    [folders, needle]
  );

  /** Durations come from the files themselves, one at a time (never guessed). */
  useEffect(() => {
    if (stage !== 'songs' || !currentFolder) return;
    const pending = currentFolder.songs.filter((song) => !song.duration).slice(0, 120);
    if (!pending.length) return;
    let alive = true;
    const urls: string[] = [];
    const probe = (song: DeviceSong) =>
      new Promise<number>((resolve) => {
        const url = URL.createObjectURL(song.file);
        urls.push(url);
        const audio = new Audio();
        audio.preload = 'metadata';
        const done = (value: number) => {
          audio.onloadedmetadata = null;
          audio.onerror = null;
          audio.src = '';
          resolve(Number.isFinite(value) && value > 0 ? value : 0);
        };
        audio.onloadedmetadata = () => done(audio.duration);
        audio.onerror = () => done(0);
        audio.src = url;
      });
    void (async () => {
      for (const song of pending) {
        const duration = await probe(song);
        if (!alive) return;
        setSongs((prev) => prev.map((row) => (row.key === song.key ? { ...row, duration } : row)));
      }
    })();
    return () => {
      alive = false;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [stage, currentFolder?.key, songs.length]);

  const openPicker = (mode: 'folder' | 'files') => {
    setError('');
    picked.current = false;
    asking.current = true;
    const input = mode === 'folder' ? folderInput.current : filesInput.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  const handleFiles = (list: FileList | null) => {
    picked.current = true;
    asking.current = false;
    const parsed = Array.from(list || []).map(parseSong).filter((song): song is DeviceSong => Boolean(song));
    if (!parsed.length) {
      setError('لم نعثر على ملفات صوتية في ما اخترته. اختر مجلداً أو ملفات صوتية (MP3, M4A, WAV…).');
      return;
    }
    const unique = new Map<string, DeviceSong>();
    for (const song of parsed) unique.set(song.key, song);
    setSongs([...unique.values()]);
    setSelected(new Set());
    setQuery('');
    setFolderKey(null);
    setError('');
    setStage('folders');
  };

  const toggle = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allVisibleSelected = visibleSongs.length > 0 && visibleSongs.every((song) => selected.has(song.key));

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleSongs.forEach((song) => next.delete(song.key));
      else visibleSongs.forEach((song) => next.add(song.key));
      return next;
    });
  };

  const startImport = async () => {
    const list = songs.filter((song) => selected.has(song.key));
    if (!list.length || importing) return;
    setImporting(true);
    setError('');
    setProgress({ done: 0, total: list.length });
    try {
      await onImport(list, (done, total) => setProgress({ done, total }));
      setSelected(new Set());
    } catch (importError) {
      setError((importError as Error).message || 'تعذّر تحميل الملفات. تحقق من الاتصال وحاول مرة أخرى.');
    } finally {
      setImporting(false);
    }
  };

  const openFolder = (folder: DeviceFolder) => {
    setFolderKey(folder.key);
    setQuery('');
    setStage('songs');
  };

  return (
    <div className="ms-import">
      <input
        ref={folderInput}
        type="file"
        multiple
        accept="audio/*"
        hidden
        onChange={(event) => handleFiles(event.target.files)}
        {...({ webkitdirectory: 'true', directory: 'true' } as Record<string, string>)}
      />
      <input
        ref={filesInput}
        type="file"
        multiple
        accept="audio/*"
        hidden
        onChange={(event) => handleFiles(event.target.files)}
      />

      {stage === 'permission' ? (
        <div className="ms-perm-layer">
          <div className="ms-perm" role="dialog" aria-label="السماح بالوصول إلى الموسيقى">
            <span className="ms-perm-badge">
              <FolderGlyph size={54} />
            </span>
            <h3>السماح بالوصول إلى الموسيقى</h3>
            <p>
              يسمح هذا الإذن للتطبيق باختيار الموسيقى والملفات الصوتية من هاتفك. لا نقرأ أي ملف قبل أن تختاره بنفسك من
              نافذة الهاتف.
            </p>
            <button type="button" className="ms-gold ms-perm-allow" onClick={() => openPicker('folder')}>
              السماح
            </button>
            <button type="button" className="ms-ghost" onClick={() => openPicker('files')}>
              اختيار أغانٍ محددة
            </button>
            {error ? <p className="ms-error">{error}</p> : null}
            <button type="button" className="ms-link" onClick={onClose}>
              ليس الآن
            </button>
          </div>
        </div>
      ) : null}

      {stage === 'folders' ? (
        <div className="ms-page">
          <div className="ms-head">
            <button type="button" className="ms-back" aria-label="رجوع" onClick={onClose}>
              <Icon name="arrowLeft" size={20} />
            </button>
            <h2>مجلدات الهاتف</h2>
            <span className="ms-head-count">{songs.length} ملف</span>
          </div>

          <label className="ms-search">
            <Icon name="search" size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="ابحث عن مجلد..."
              inputMode="search"
            />
            {query ? (
              <button type="button" className="ms-search-clear" aria-label="مسح البحث" onClick={() => setQuery('')}>
                <Icon name="x" size={14} />
              </button>
            ) : null}
          </label>

          <div className="ms-list">
            {visibleFolders.map((folder) => (
              <button key={folder.key} type="button" className="ms-folder" onClick={() => openFolder(folder)}>
                <FolderGlyph size={34} />
                <span className="ms-folder-body">
                  <b>{folder.name}</b>
                  <small dir="auto">{folder.path}</small>
                </span>
                <span className="ms-folder-count">{folder.songs.length} أغنية</span>
              </button>
            ))}
            {!visibleFolders.length ? <p className="ms-empty">لا يوجد مجلد بهذا الاسم.</p> : null}

            <div className="ms-again">
              <button type="button" className="ms-ghost" onClick={() => openPicker('folder')}>
                <FolderGlyph size={18} /> مجلد آخر
              </button>
              <button type="button" className="ms-ghost" onClick={() => openPicker('files')}>
                <MusicNoteGlyph size={16} /> أغانٍ محددة
              </button>
            </div>
            {error ? <p className="ms-error">{error}</p> : null}
          </div>

          <div className="ms-bar">
            <button type="button" className="ms-all" onClick={toggleAll} aria-pressed={allVisibleSelected}>
              <span className={`ms-check${allVisibleSelected ? ' on' : ''}`}>
                {allVisibleSelected ? <Icon name="check" size={13} /> : null}
              </span>
              اختر الكل
            </button>
            <button
              type="button"
              className={`ms-gold ms-download${selected.size ? '' : ' off'}`}
              disabled={!selected.size || importing}
              onClick={() => void startImport()}
            >
              {importing ? `${progress.done}/${progress.total} جارٍ التحميل` : `تحميل${selected.size ? ` (${selected.size})` : ''}`}
              <DownloadGlyph size={17} />
            </button>
          </div>
        </div>
      ) : null}

      {stage === 'songs' && currentFolder ? (
        <div className="ms-page">
          <div className="ms-head">
            <button
              type="button"
              className="ms-back"
              aria-label="رجوع إلى المجلدات"
              onClick={() => {
                setStage('folders');
                setQuery('');
              }}
            >
              <Icon name="arrowLeft" size={20} />
            </button>
            <h2>{currentFolder.name}</h2>
            <span className="ms-head-count">{currentFolder.songs.length} أغنية</span>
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

          <div className="ms-list">
            {visibleSongs.map((song) => {
              const on = selected.has(song.key);
              const info = [song.artist, formatSize(song.size), song.duration ? clock(song.duration) : '']
                .filter(Boolean)
                .join(' · ');
              return (
                <button
                  key={song.key}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  aria-label={`تحديد ${song.title}`}
                  className={`ms-song${on ? ' on' : ''}`}
                  onClick={() => toggle(song.key)}
                >
                  <span className="ms-song-note">
                    <MusicNoteGlyph size={16} />
                  </span>
                  <span className="ms-song-body">
                    <b>{song.title}</b>
                    <small dir="auto">{info || 'ملف صوتي'}</small>
                  </span>
                  <span className={`ms-check${on ? ' on' : ''}`}>{on ? <Icon name="check" size={13} /> : null}</span>
                </button>
              );
            })}
            {!visibleSongs.length ? <p className="ms-empty">لا توجد أغانٍ تطابق بحثك.</p> : null}
            {error ? <p className="ms-error">{error}</p> : null}
          </div>

          <div className="ms-bar">
            <button type="button" className="ms-all" onClick={toggleAll} aria-pressed={allVisibleSelected}>
              <span className={`ms-check${allVisibleSelected ? ' on' : ''}`}>
                {allVisibleSelected ? <Icon name="check" size={13} /> : null}
              </span>
              اختر الكل
            </button>
            <button
              type="button"
              className={`ms-gold ms-download${selected.size ? '' : ' off'}`}
              disabled={!selected.size || importing}
              onClick={() => void startImport()}
            >
              {importing ? `${progress.done}/${progress.total} جارٍ التحميل` : `تحميل${selected.size ? ` (${selected.size})` : ''}`}
              <DownloadGlyph size={17} />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
