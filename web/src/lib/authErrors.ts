/**
 * Arabic copy for the server's authentication error codes, so every sign-in,
 * signup and verification failure reads naturally in the app.
 */
const MESSAGES: Record<string, string> = {
  invalid_email: 'البريد الإلكتروني غير صحيح',
  email_taken: 'البريد الإلكتروني مستخدم مسبقاً',
  phone_taken: 'رقم الهاتف مستخدم مسبقاً',
  invalid_credentials: 'كلمة المرور غير صحيحة',
  missing_credentials: 'أدخل بيانات الدخول',
  invalid_code: 'رمز التحقق غير صحيح',
  code_expired: 'انتهت صلاحية الرمز، اطلب رمزاً جديداً',
  code_locked: 'محاولات كثيرة لهذا الرمز، اطلب رمزاً جديداً',
  missing_code: 'أدخل رقم الهاتف والرمز',
  invalid_phone: 'رقم الهاتف غير صحيح',
  too_many_attempts: 'محاولات كثيرة، حاول بعد قليل',
  sms_failed: 'تعذر إرسال الرسالة، حاول مرة أخرى',
  otp_unavailable: 'خدمة إرسال رموز التحقق غير مفعّلة بعد',
  email_unverified: 'تحقق من بريدك الإلكتروني أولاً',
  invalid_token: 'الرابط غير صالح أو منتهي الصلاحية',
  missing_token: 'الرابط غير مكتمل',
  session_revoked: 'انتهت الجلسة، سجّل الدخول من جديد',
  google_not_configured: 'تسجيل الدخول بجوجل غير مفعّل بعد',
  invalid_google_token: 'تعذر التحقق من حساب جوجل',
  google_taken: 'حساب جوجل مرتبط بحساب آخر',
  invalid_display_name: 'أدخل اسمك',
  missing_identifier: 'أدخل البريد الإلكتروني أو رقم الهاتف',
  account_missing: 'الحساب غير موجود',
  invalid_reset: 'رابط الاستعادة غير صالح أو منتهي',
  network_error: 'لا يوجد اتصال بالإنترنت',
};

export function authError(error: unknown): string {
  const known = error as { code?: string; message?: string };
  if (known?.code && MESSAGES[known.code]) return MESSAGES[known.code];
  return known?.message || 'حدث خطأ غير متوقع، حاول مرة أخرى';
}
