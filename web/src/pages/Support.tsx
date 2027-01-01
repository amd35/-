import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, EmptyState, Icon, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { SectionHeading, SectionShortcuts } from '../components/SectionTabs';
import { SUPPORT_FAQ } from '../lib/supportFaq';
import '../sections.css';

interface SupportPayload {
  ticketId: string;
  conversationId: string;
  status: string;
  support: { id: string; username: string; displayName: string; avatarUrl: string | null } | null;
}

// The FAQ list is shared with the support window on the sign-in screens.
const FAQ = SUPPORT_FAQ;

/** الدعم الفني — واجهة العضو الحقيقية لمحادثة الدعم الرسمية (GET /api/support). */
export default function Support() {
  const navigate = useNavigate();
  const toast = useToast();
  const { me } = useAuth();
  const [data, setData] = useState<SupportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    api<SupportPayload>('/support')
      .then(setData)
      .catch((error) => toast.push((error as Error).message, 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  const openChat = () => {
    if (!data) return;
    setOpening(true);
    navigate(`/chats/${data.conversationId}`);
  };

  return (
    <AppShell title="الدعم الفني" subtitle="محادثة رسمية مع فريق الدعم" active="home">
      <div className="page page-tight">
        {loading ? (
          <Spinner label="جارٍ تجهيز محادثة الدعم…" />
        ) : !data ? (
          <EmptyState icon="shield" title="تعذّر فتح الدعم" hint="تحقق من اتصالك ثم أعد المحاولة" />
        ) : (
          <>
            <div className="support-hero">
              <div className="inline" style={{ gap: 10, alignItems: 'center' }}>
                <Avatar user={data.support ?? null} size={44} />
                <div className="stack" style={{ gap: 2 }}>
                  <b>{data.support?.displayName || 'الدعم الفني'}</b>
                  <span className="tiny muted">
                    <Icon name="shieldCheck" size={12} /> حساب رسمي · ردّ خلال 24 ساعة
                  </span>
                </div>
              </div>
              <p>
                أرسل مشكلتك بالتفصيل (نوع المشكلة · رقم الحساب · وقت حدوثها) في محادثة الدعم، وستجد ردّ الفريق
                في نفس المحادثة داخل قائمة الدردشة.
              </p>
              <button type="button" className="btn btn-primary btn-block" onClick={openChat} disabled={opening}>
                <Icon name="chat" size={16} /> {opening ? '...' : 'افتح محادثة الدعم'}
              </button>
              <span className="tiny muted">
                رقم الحساب: {me?.user.username || '—'} · حالة التذكرة: {data.status === 'open' ? 'مفتوحة' : data.status}
              </span>
            </div>

            <SectionShortcuts
              items={[
                { label: 'الإعدادات والخصوصية', hint: 'الأمان والجلسات', icon: 'settings', path: '/settings' },
                { label: 'المستخدمون', hint: 'بحث وإبلاغ', icon: 'users', path: '/users' },
                { label: 'مركز الأقسام', hint: 'كل الأقسام', icon: 'layers', path: '/explore' },
              ]}
            />

            <SectionHeading title="أسئلة شائعة" />
            <div className="support-faq">
              {FAQ.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
