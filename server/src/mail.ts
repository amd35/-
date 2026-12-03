/**
 * Outbound email delivery for account verification and password resets.
 *
 * Two providers are supported without extra dependencies:
 *  - Resend (`RESEND_API_KEY`) — the recommended one.
 *  - Any JSON mail webhook (`EMAIL_API_URL` + optional `EMAIL_API_KEY`).
 * With neither configured the caller gets `sent: false`, so a preview sandbox can
 * still finish the flow with the token echoed to the app instead of pretending
 * a message was delivered.
 */
const MAIL_FROM = process.env.MAIL_FROM || 'Yalla Phone <no-reply@yallaphone.app>';

export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY || process.env.EMAIL_API_URL);
}

/**
 * Public origin used inside links. `APP_PUBLIC_URL` wins; otherwise the caller's
 * own request origin is used, so a mailed link always points back at the app.
 */
export function appBaseUrl(origin = ''): string {
  const explicit = (process.env.APP_PUBLIC_URL || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const fromRequest = origin.trim();
  if (fromRequest) return fromRequest.replace(/\/+$/, '');
  const suffix = (process.env.BASE44_PUBLIC_HOST_SUFFIX || '').trim();
  if (process.env.BASE44_PREVIEW_MODE === '1' && suffix) return `https://3000-${suffix}`;
  return '';
}

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Returns true only when a provider accepted the message. */
export async function sendMail(mail: OutgoingMail): Promise<boolean> {
  const resendKey = process.env.RESEND_API_KEY;
  const webhookUrl = process.env.EMAIL_API_URL;
  if (!resendKey && !webhookUrl) return false;

  const url = resendKey ? 'https://api.resend.com/emails' : String(webhookUrl);
  const key = resendKey || process.env.EMAIL_API_KEY || '';
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({
      from: MAIL_FROM,
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`mail provider ${response.status}: ${detail.slice(0, 200)}`);
  }
  return true;
}

/** Arabic RTL password-reset mail. */
export function resetEmail(link: string) {
  const subject = 'استعادة كلمة المرور — يلا فون';
  const html = `<!doctype html>
<html dir="rtl" lang="ar"><body style="margin:0;background:#120718;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#f5ecff">
  <div style="max-width:520px;margin:0 auto;padding:28px 22px">
    <div style="text-align:center;font-size:26px;font-weight:800;color:#ffd75e">يلا فون</div>
    <div style="margin-top:18px;padding:24px 20px;border-radius:20px;background:linear-gradient(180deg,#1d0b29,#120718);border:1px solid rgba(255,199,92,.35)">
      <p style="margin:0 0 12px;font-size:17px;font-weight:700">طلب استعادة كلمة المرور</p>
      <p style="margin:0 0 18px;color:#cbb6e0;line-height:1.8">اضغط الزر أدناه لاختيار كلمة مرور جديدة. الرابط صالح لمدة 30 دقيقة ولمرة واحدة فقط.</p>
      <p style="text-align:center;margin:0 0 18px">
        <a href="${link}" style="display:inline-block;padding:12px 26px;border-radius:14px;background:linear-gradient(135deg,#a855f7,#ec4899);color:#fff;font-weight:700;text-decoration:none">تعيين كلمة مرور جديدة</a>
      </p>
      <p style="margin:0;color:#9b86b5;font-size:12px;line-height:1.8">إذا لم تطلب هذا، تجاهل الرسالة — حسابك بأمان.</p>
    </div>
  </div>
</body></html>`;
  return {
    subject,
    html,
    text: `استعادة كلمة المرور — يلا فون\n\nافتح الرابط التالي لتعيين كلمة مرور جديدة (صالح 30 دقيقة):\n${link}`,
  };
}

/** Arabic RTL verification mail (the app's own brand and colours). */
export function verificationEmail(link: string, email: string) {
  const subject = 'تأكيد بريدك الإلكتروني — يلا فون';
  const html = `<!doctype html>
<html dir="rtl" lang="ar"><body style="margin:0;background:#120718;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#f5ecff">
  <div style="max-width:520px;margin:0 auto;padding:28px 22px">
    <div style="text-align:center;font-size:26px;font-weight:800;color:#ffd75e">يلا فون</div>
    <div style="margin-top:18px;padding:24px 20px;border-radius:20px;background:linear-gradient(180deg,#1d0b29,#120718);border:1px solid rgba(255,199,92,.35)">
      <p style="margin:0 0 12px;font-size:17px;font-weight:700">مرحباً بك في يلا فون ❤️</p>
      <p style="margin:0 0 18px;color:#cbb6e0;line-height:1.8">اضغط الزر أدناه لتأكيد بريدك الإلكتروني <b dir="ltr">${email}</b> وتفعيل حسابك.</p>
      <p style="text-align:center;margin:0 0 18px">
        <a href="${link}" style="display:inline-block;padding:14px 26px;border-radius:14px;background:linear-gradient(135deg,#a234f4,#ff2d80);color:#fff;font-weight:800;text-decoration:none">تأكيد البريد الإلكتروني</a>
      </p>
      <p style="margin:0;color:#9c86b4;font-size:12px;line-height:1.8">الرابط صالح لمدة 24 ساعة. إذا لم تطلب إنشاء حساب فتجاهل هذه الرسالة.</p>
    </div>
    <p style="margin-top:18px;text-align:center;color:#7f6b93;font-size:12px">YALLA PHONE</p>
  </div>
</body></html>`;
  const text = `مرحباً بك في يلا فون\n\nأكد بريدك الإلكتروني ${email} من هذا الرابط:\n${link}\n\nإذا لم تطلب ذلك تجاهل الرسالة.\nYALLA PHONE`;
  return { subject, html, text };
}
