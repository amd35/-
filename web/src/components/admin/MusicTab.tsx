import { Link } from 'react-router-dom';
import { formatCoins } from '../../lib/ui';
import { AdminCard, AdminLoading, Empty, Stat, Table, useAdminData } from './shared';

interface MusicAdminData {
  rooms: {
    id: string;
    name: string;
    owner_name: string | null;
    music_title: string | null;
    music_playing: boolean | null;
    track_count: number;
    last_added: string | null;
  }[];
  tracks: {
    id: string;
    room_id: string;
    room_name: string;
    title: string;
    url: string;
    duration_seconds: number | null;
    added_by_name: string | null;
    created_at: string;
  }[];
  totals: { rooms: number; tracks: number };
}

function minutes(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '—';
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function when(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('ar-IQ', { dateStyle: 'short', timeStyle: 'short' });
}

/** «إدارة الموسيقى» — the real saved libraries of every room (`room_music_tracks`). */
export default function MusicTab() {
  const { data, loading, error } = useAdminData<MusicAdminData>('/admin/music');

  if (loading && !data) return <AdminLoading label="جارٍ تحميل مكتبات الموسيقى…" />;
  if (error) return <Empty text={error} />;
  if (!data) return <Empty text="لا توجد بيانات" />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))' }}>
        <Stat label="غرف فيها موسيقى" value={formatCoins(data.totals.rooms)} hint="مكتبة محفوظة" />
        <Stat label="الأغاني المحفوظة" value={formatCoins(data.totals.tracks)} hint="في كل الغرف" />
        <Stat
          label="تُعزف الآن"
          value={data.rooms.filter((room) => room.music_playing).length}
          hint="غرفة تشغّل موسيقى"
        />
      </div>

      <AdminCard title="مكتبات الغرف" subtitle="عدد الأغاني المحفوظة وما يُعزف الآن في كل غرفة">
        {data.rooms.length ? (
          <Table head={['الغرفة', 'المالك', 'الأغاني', 'يعزف الآن', 'آخر إضافة']}>
            {data.rooms.map((room) => (
              <tr key={room.id}>
                <td>
                  <Link to={`/rooms/${room.id}`}>{room.name}</Link>
                </td>
                <td>{room.owner_name ?? '—'}</td>
                <td>{formatCoins(room.track_count)}</td>
                <td>
                  {room.music_playing
                    ? `▶ ${room.music_title ?? 'موسيقى'}`
                    : room.music_title
                      ? `⏸ ${room.music_title}`
                      : '—'}
                </td>
                <td>{when(room.last_added)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="لا توجد غرفة حفظت موسيقى بعد" />
        )}
      </AdminCard>

      <AdminCard title="آخر الأغاني المحفوظة" subtitle="أحدث 300 ملف في مكتبات الغرف">
        {data.tracks.length ? (
          <Table head={['الأغنية', 'الغرفة', 'المدة', 'أضافها', 'التاريخ']}>
            {data.tracks.map((track) => (
              <tr key={track.id}>
                <td>{track.title}</td>
                <td>
                  <Link to={`/rooms/${track.room_id}`}>{track.room_name}</Link>
                </td>
                <td>{minutes(track.duration_seconds)}</td>
                <td>{track.added_by_name ?? '—'}</td>
                <td>{when(track.created_at)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty text="لا توجد أغاني محفوظة" />
        )}
      </AdminCard>
    </div>
  );
}
