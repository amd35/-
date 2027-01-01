import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { EmptyState, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { SectionShortcuts, SectionTabs } from '../components/SectionTabs';
import { HomeRoomCard } from '../components/home/HomeRoomCard';
import type { HomeRoom } from '../components/home/types';
import '../sections.css';
import '../home.css';

/**
 * One row of `GET /api/rooms`. It is exactly the shape the home screen's room
 * board draws, so this page renders the same `HomeRoomCard` — one room list in
 * the whole app, never a second (older) design.
 */
export type RoomItem = HomeRoom & { createdAt?: string };

type RoomTab = 'popular' | 'new' | 'mine' | 'all';

const ROOM_TABS: Array<{ key: RoomTab; label: string }> = [
  { key: 'popular', label: 'الأكثر تفاعلاً' },
  { key: 'new', label: 'غرف جديدة' },
  { key: 'mine', label: 'غرفي' },
  { key: 'all', label: 'كل الغرف' },
];

export default function Rooms() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [tab, setTab] = useState<RoomTab>('popular');
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api<{ rooms: RoomItem[] }>('/rooms');
      setRooms(
        [...response.rooms].sort((a, b) => Number(Boolean(b.mine)) - Number(Boolean(a.mine)))
      );
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const mine = rooms.find((room) => room.mine) ?? null;

  /** كل تبويب ترتيب حقيقي على نفس قائمة الغرف القادمة من الخادم. */
  const visibleRooms = useMemo(() => {
    const list = tab === 'mine' ? rooms.filter((room) => room.mine || room.member) : [...rooms];
    if (tab === 'new') {
      return list.sort(
        (a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime()
      );
    }
    if (tab === 'popular') {
      return list.sort((a, b) => b.occupied - a.occupied || b.level - a.level);
    }
    return list.sort((a, b) => Number(Boolean(b.mine)) - Number(Boolean(a.mine)));
  }, [rooms, tab]);

  const create = async () => {
    if (saving) return;
    if (name.trim().length < 2) {
      toast.push('اكتب اسم الغرفة', 'error');
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ room: { id: string } }>('/rooms', {
        method: 'POST',
        body: { name: name.trim(), description: description.trim() },
      });
      setFormOpen(false);
      setName('');
      setDescription('');
      toast.push('تم إنشاء غرفتك', 'success');
      navigate(`/rooms/${response.room.id}`);
    } catch (error) {
      const code = (error as { code?: string }).code;
      toast.push(
        code === 'room_exists' ? 'عندك غرفة وحدة فقط — افتحها من القائمة' : (error as Error).message,
        'error'
      );
      void load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell title={t('roomsTitle')} subtitle={t('roomsSub')} active="home">
      <div className="page">
        {loading ? (
          <Spinner label={t('loading')} />
        ) : (
          <>
            <SectionTabs tabs={ROOM_TABS} value={tab} onChange={(key) => setTab(key as RoomTab)} />
            <SectionShortcuts
              items={[
                { label: 'البحث الشامل', hint: 'ابحث عن غرفة', icon: 'search', path: '/search' },
                { label: 'ترتيب الغرف', hint: 'الأكثر تفاعلاً', icon: 'trophy', path: '/leaderboards' },
                { label: 'العائلات', hint: 'عائلتك وأعضاؤها', icon: 'users', path: '/families' },
              ]}
            />
            {!mine ? (
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => setFormOpen(true)}
              >
                <Icon name="plus" size={16} /> إنشاء غرفتي
              </button>
            ) : null}

            {visibleRooms.length === 0 ? (
              <EmptyState
                icon="mic"
                title={tab === 'mine' ? 'لم تدخل أي غرفة بعد' : t('roomsEmpty')}
                hint={tab === 'mine' ? 'ادخل أي غرفة من «كل الغرف» وستظهر هنا' : t('roomsEmptyHint')}
              />
            ) : (
              <div className="hp-rooms">
                {visibleRooms.map((room) => (
                  <HomeRoomCard key={room.id} room={room} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <Sheet open={formOpen} onClose={() => setFormOpen(false)} title="إنشاء غرفة">
        <div className="room-settings">
          <label className="room-field-label">اسم الغرفة</label>
          <input
            className="input"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            placeholder="مثال: غرفة الأصدقاء"
          />
          <label className="room-field-label">وصف قصير (اختياري)</label>
          <input
            className="input"
            value={description}
            maxLength={160}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="شنو راح يصير بهذي الغرفة؟"
          />
          <p className="tiny muted" style={{ margin: 0 }}>
            كل مستخدم يمكنه إنشاء غرفة واحدة فقط، وتظهر باسم «غرفتي» في القائمة.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => void create()} disabled={saving}>
            {saving ? 'جارٍ الإنشاء…' : 'إنشاء الغرفة'}
          </button>
        </div>
      </Sheet>
    </AppShell>
  );
}
