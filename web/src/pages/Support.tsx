import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, EmptyState, Icon, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { SectionHeading, SectionShortcuts } from '../components/SectionTabs';
import '../sections.css';

interface SupportPayload {
  ticketId: string;
  conversationId: string;
  status: string;
  support: { id: string; username: string; displayName: string; avatarUrl: string | null } | null;
}

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: 'كيف أتواصل مع الدعم؟',
    a: 'من هذه الصفحة نفسها: زر «افتح محادثة الدعم» يفتح محادثتك الرسمية مع فريق الدعم، وهي أول محادثة في قائمة الدردشة دائماً.',
  },
  {
    q: 'كيف أشحن الألماس؟',
    a: 'من المحفظة أو من زر إضافة العملات في أعلى الشاشات. الشحن يتم عبر وكلاء الشحن المعتمدين أو صفحة الحزم، ولا يُضاف أي رصيد قبل تأكيد الدفع.',
  },
  {
    q: 'لماذا لم يصلني رمز التحقق؟',
    a: 'أعد إرسال الرمز من شاشة الدخول أو من الإعدادات. إذا كان القناة غير مهيّأة على الخادم فلن يُرسل رمز وهمي، وستظهر لك رسالة توضّح ذلك.',
  },
  {
    q: 'كيف أبلّغ عن عضو أو مخالفة؟',
    a: 'افتح ملف العضو واضغط زر الإبلاغ؛ يُسجّل البلاغ ويصل إلى فريق الإشراف. ويمكنك أيضاً إرسال التفاصيل في محادثة الدعم.',
  },
  {
    q: 'كيف أغيّر صورتي أو بيانات ملفي؟',
    a: 'من «أنا» → تعديل الملف. الاسم والصور والنبذة كلها تُفحص آلياً قبل الحفظ لحماية الأعضاء.',
  },
  {
    q: 'لماذا تم إنهاء جلستي على جهاز آخر؟',
    a: 'سياسة الحساب: حساب واحد وجلسة نشطة واحدة. تسجيل الدخول من جهاز جديد ينهي الجلسة السابقة تلقائياً.',
  },
];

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
