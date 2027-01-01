import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useRealtime } from '../lib/realtime';
import { Avatar, EmptyState, Icon, useDebounced } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { SectionHeading, SectionSearch } from '../components/SectionTabs';
import type { UserCardData } from '../components/UserCard';
import '../sections.css';

interface RoomHit {
  id: string;
  name: string;
  description: string;
  code: string;
  ownerName?: string;
  occupied: number;
  micCount: number;
  level: number;
}

interface Destination {
  label: string;
  hint: string;
  icon: string;
  path: string;
  keywords: string;
}

/** كل وجهة داخل التطبيق — البحث الشامل يصل إليها بالاسم أو بالكلمة المفتاحية. */
const DESTINATIONS: Destination[] = [
  { label: 'الألعاب', hint: 'لودو · جاكارو · كيرم', icon: 'game', path: '/games', keywords: 'العاب لعبة لودو جاكارو كيرم رهان مسابقات' },
  { label: 'لودو', hint: 'طاولة اللودو', icon: 'game', path: '/ludo', keywords: 'لودو لودو قمار طاولة' },
  { label: 'جاكارو', hint: 'لعبة الورق الجماعية', icon: 'game', path: '/jackaroo', keywords: 'جاكارو ورق كروت' },
  { label: 'كيرم', hint: 'طاولة الكيرم', icon: 'game', path: '/game', keywords: 'كيرم كروم بليارد' },
  { label: 'الغرف الصوتية', hint: 'الغرف المباشرة', icon: 'mic', path: '/rooms', keywords: 'غرف غرفة صوت مايك' },
  { label: 'الدردشة', hint: 'محادثاتك', icon: 'chat', path: '/chats', keywords: 'دردشة محادثة رسائل شات' },
  { label: 'المكالمات', hint: 'السجل وجهات الاتصال', icon: 'phone', path: '/calls', keywords: 'مكالمات اتصال سجل هاتف' },
  { label: 'اتصال عشوائي', hint: 'تحدث مع عضو جديد', icon: 'shuffle', path: '/random-calls', keywords: 'عشوائي اتصال جديد' },
  { label: 'المستخدمون', hint: 'بحث · أصدقاء · متصلون', icon: 'users', path: '/users', keywords: 'مستخدمين اعضاء اشخاص اصدقاء بحث' },
  { label: 'المكافآت', hint: 'المهام والصندوق اليومي', icon: 'gift', path: '/rewards', keywords: 'مكافات جوائز مهام هدايا' },
  { label: 'المستويات', hint: 'خبرتك وترقياتك', icon: 'star', path: '/levels', keywords: 'مستويات خبرة نقاط' },
  { label: 'الرتب', hint: 'رتبتك وصندوقها', icon: 'crown', path: '/ranks', keywords: 'رتبة رتب شرف' },
  { label: 'المستويات الملكية', hint: 'VIP 1–50', icon: 'crown', path: '/royal', keywords: 'ملكي vip مستويات' },
  { label: 'المظاهر والإطارات', hint: 'متجر المظاهر', icon: 'frame', path: '/frames', keywords: 'اطارات مظاهر متجر ستايل' },
  { label: 'التصنيفات', hint: 'أفضل الداعمين والغرف', icon: 'trophy', path: '/leaderboards', keywords: 'تصنيف ترتيب توب' },
  { label: 'العائلات', hint: 'عائلتك وأعضاؤها', icon: 'users', path: '/families', keywords: 'عائلة عوائل' },
  { label: 'المحفظة', hint: 'الألماس والذهب', icon: 'wallet', path: '/wallet', keywords: 'محفظة رصيد شحن الماس ذهب' },
  { label: 'الإشعارات', hint: 'كل ما وصلك', icon: 'bell', path: '/notifications', keywords: 'اشعارات تنبيهات' },
  { label: 'الإعدادات والخصوصية', hint: 'حسابك وأمانك', icon: 'settings', path: '/settings', keywords: 'اعدادات خصوصية امان حساب' },
  { label: 'الدعم الفني', hint: 'محادثة رسمية مع الدعم', icon: 'shieldCheck', path: '/support', keywords: 'دعم مساعدة شكوى بلاغ' },
  { label: 'مركز الأقسام', hint: 'كل أقسام التطبيق', icon: 'layers', path: '/explore', keywords: 'اقسام مركز خريطة' },
];

/** تطبيع عربي بسيط: يشيل التشكيل ويوحّد الألف والياء والتاء المربوطة. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function Search() {
  const navigate = useNavigate();
  const { online } = useRealtime();
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 350);
  const [people, setPeople] = useState<UserCardData[]>([]);
  const [rooms, setRooms] = useState<RoomHit[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    api<{ rooms: RoomHit[] }>('/rooms')
      .then((response) => setRooms(response.rooms ?? []))
      .catch(() => setRooms([]));
  }, []);

  const term = normalize(debounced);

  useEffect(() => {
    if (!term) {
      setPeople([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    api<{ users: UserCardData[] }>(`/users?q=${encodeURIComponent(debounced)}&limit=20`)
      .then((response) => {
        if (!cancelled) setPeople(response.users ?? []);
      })
      .catch(() => {
        if (!cancelled) setPeople([]);
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [term, debounced]);

  const destinations = useMemo(() => {
    if (!term) return DESTINATIONS.slice(0, 8);
    return DESTINATIONS.filter(
      (item) => normalize(item.label).includes(term) || normalize(item.keywords).includes(term)
    ).slice(0, 8);
  }, [term]);

  const roomHits = useMemo(() => {
    if (!term) return [];
    return rooms
      .filter((room) =>
        [room.name, room.description, room.code, room.ownerName ?? ''].some((value) =>
          normalize(value || '').includes(term)
        )
      )
      .slice(0, 8);
  }, [rooms, term]);

  const empty = Boolean(term) && !searching && people.length === 0 && roomHits.length === 0 && destinations.length === 0;

  return (
    <AppShell title="البحث الشامل" subtitle="أعضاء · غرف · أقسام" active="home">
      <div className="page page-tight">
        <SectionSearch value={query} onChange={setQuery} placeholder="اكتب اسماً أو رقم حساب أو اسم غرفة" autoFocus />

        {empty ? <EmptyState icon="search" title="لا نتائج" hint="جرّب اسماً آخر أو رقم حساب" /> : null}

        {people.length > 0 ? (
          <>
            <SectionHeading title="الأعضاء" count={people.length} />
            <div className="search-group">
              {people.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  className="search-row"
                  onClick={() => navigate(`/u/${person.id}`)}
                >
                  <Avatar user={{ ...person, online: online.has(person.id) || person.online }} size={32} />
                  <span className="search-row-txt">
                    <b>{person.displayName}</b>
                    <em>#{person.username}</em>
                  </span>
                  <Icon name="arrowLeft" size={15} />
                </button>
              ))}
            </div>
          </>
        ) : null}

        {roomHits.length > 0 ? (
          <>
            <SectionHeading title="الغرف" count={roomHits.length} />
            <div className="search-group">
              {roomHits.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  className="search-row"
                  onClick={() => navigate(`/rooms/${room.id}`)}
                >
                  <span className="search-row-icon">
                    <Icon name="mic" size={16} />
                  </span>
                  <span className="search-row-txt">
                    <b>{room.name}</b>
                    <em>
                      ID {room.code} · LV {room.level ?? 1} · {room.occupied}/{room.micCount}
                    </em>
                  </span>
                  <Icon name="arrowLeft" size={15} />
                </button>
              ))}
            </div>
          </>
        ) : null}

        {destinations.length > 0 ? (
          <>
            <SectionHeading title={term ? 'أقسام وألعاب' : 'أقسام مقترحة'} count={destinations.length} />
            <div className="search-group">
              {destinations.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  className="search-row"
                  onClick={() => navigate(item.path)}
                >
                  <span className="search-row-icon">
                    <Icon name={item.icon} size={16} />
                  </span>
                  <span className="search-row-txt">
                    <b>{item.label}</b>
                    <em>{item.hint}</em>
                  </span>
                  <Icon name="arrowLeft" size={15} />
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
