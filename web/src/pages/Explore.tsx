import { useNavigate } from 'react-router-dom';
import { Icon } from '../lib/ui';
import { AppShell, BellButton } from '../components/AppShell';
import { SectionSearch } from '../components/SectionTabs';
import '../sections.css';

interface HubSection {
  key: string;
  title: string;
  hint: string;
  icon: string;
  path: string;
  links: Array<{ label: string; path: string }>;
}

/**
 * مركز الأقسام — خريطة واحدة لكل أقسام التطبيق.
 * كل بطاقة تقود إلى صفحة القسم الحقيقية، وكل رابط فرعي يفتح الشاشة التي تخصه فقط،
 * فلا تُكرَّر صفحة ولا وظيفة في مكانين.
 */
const SECTIONS: HubSection[] = [
  {
    key: 'games',
    title: 'الألعاب',
    hint: 'لودو · جاكارو · كيرم · مسابقات',
    icon: 'game',
    path: '/games',
    links: [
      { label: 'لودو', path: '/ludo' },
      { label: 'جاكارو', path: '/jackaroo' },
      { label: 'كيرم', path: '/game' },
      { label: 'التصنيفات', path: '/leaderboards' },
    ],
  },
  {
    key: 'rooms',
    title: 'الغرف الصوتية',
    hint: 'غرف مباشرة · إنشاء غرفة · عائلات',
    icon: 'mic',
    path: '/rooms',
    links: [
      { label: 'كل الغرف', path: '/rooms' },
      { label: 'العائلات', path: '/families' },
      { label: 'ترتيب الغرف', path: '/leaderboards' },
    ],
  },
  {
    key: 'chats',
    title: 'الدردشة',
    hint: 'محادثات خاصة · الدعم · الإشعارات',
    icon: 'chat',
    path: '/chats',
    links: [
      { label: 'المحادثات', path: '/chats' },
      { label: 'الدعم الفني', path: '/support' },
      { label: 'الإشعارات', path: '/notifications' },
    ],
  },
  {
    key: 'calls',
    title: 'الاتصالات',
    hint: 'سجل المكالمات · اتصال عشوائي',
    icon: 'phone',
    path: '/calls',
    links: [
      { label: 'السجل', path: '/calls' },
      { label: 'اتصال عشوائي', path: '/random-calls' },
      { label: 'جهات الاتصال', path: '/users' },
    ],
  },
  {
    key: 'users',
    title: 'المستخدمون',
    hint: 'أعضاء جدد · أصدقاء · مفضلة · بحث',
    icon: 'users',
    path: '/users',
    links: [
      { label: 'كل الأعضاء', path: '/users' },
      { label: 'البحث الشامل', path: '/search' },
      { label: 'العائلات', path: '/families' },
    ],
  },
  {
    key: 'progress',
    title: 'التقدّم والمكافآت',
    hint: 'مستويات · رتب · مكافآت · ملكي',
    icon: 'star',
    path: '/rewards',
    links: [
      { label: 'المكافآت', path: '/rewards' },
      { label: 'المستويات', path: '/levels' },
      { label: 'الرتب', path: '/ranks' },
      { label: 'المستويات الملكية', path: '/royal' },
    ],
  },
  {
    key: 'store',
    title: 'المتجر والمظاهر',
    hint: 'إطارات · مظاهر · محفظة',
    icon: 'shoppingBag',
    path: '/frames',
    links: [
      { label: 'المظاهر', path: '/frames' },
      { label: 'المحفظة', path: '/wallet' },
      { label: 'المستويات الملكية', path: '/royal' },
    ],
  },
  {
    key: 'account',
    title: 'حسابي',
    hint: 'الملف · الخصوصية · الدعم',
    icon: 'user',
    path: '/profile',
    links: [
      { label: 'ملفي', path: '/profile' },
      { label: 'الإعدادات والخصوصية', path: '/settings' },
      { label: 'الدعم الفني', path: '/support' },
    ],
  },
];

export default function Explore() {
  const navigate = useNavigate();

  return (
    <AppShell title="مركز الأقسام" subtitle="كل شيء في مكانه" active="home" right={<BellButton />}>
      <div className="page page-tight">
        <SectionSearch value="" onChange={() => navigate('/search')} placeholder="ابحث في كل التطبيق" />
        <div className="hub">
          {SECTIONS.map((section) => (
            <div key={section.key} className="hub-card">
              <button
                type="button"
                className="hub-card-head"
                style={{ background: 'none', border: 0, color: 'inherit', padding: 0, width: '100%', cursor: 'pointer' }}
                onClick={() => navigate(section.path)}
              >
                <span className="hub-card-icon">
                  <Icon name={section.icon} size={18} />
                </span>
                <span className="hub-card-title">
                  <b>{section.title}</b>
                  <em>{section.hint}</em>
                </span>
                <span className="spacer" />
                <Icon name="arrowLeft" size={16} />
              </button>
              <div className="hub-card-links">
                {section.links.map((link) => (
                  <button
                    key={section.key + link.path + link.label}
                    type="button"
                    className="hub-chip"
                    onClick={() => navigate(link.path)}
                  >
                    {link.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
