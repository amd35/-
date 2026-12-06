/**
 * WhatsApp Business Platform (Cloud API) — OTP delivery from the official
 * Yalla Phone number. Uses an approved authentication template when
 * `WHATSAPP_OTP_TEMPLATE` is set (required for business-initiated messages),
 * otherwise falls back to a plain text message inside an open 24h window.
 */
const GRAPH_VERSION = 'v21.0';

export function whatsappConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

export function otpMessage(code: string): string {
  return [
    'مرحباً بك في يلا فون ❤️',
    '',
    'رمز التحقق الخاص بحسابك:',
    '',
    code,
    '',
    'الرمز صالح لمدة 5 دقائق فقط.',
    '',
    'لا تشارك الرمز مع أي شخص.',
    '',
    'YALLA PHONE',
  ].join('\n');
}

/** Throws with the provider's reason when the message is not accepted. */
export async function sendWhatsappOtp(phone: string, code: string): Promise<void> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) throw new Error('whatsapp_not_configured');

  const to = String(phone).replace(/[^\d]/g, '');
  const template = (process.env.WHATSAPP_OTP_TEMPLATE || '').trim();
  const body = template
    ? {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_OTP_TEMPLATE_LANG || 'ar' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: code }] }],
        },
      }
    : {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { preview_url: false, body: otpMessage(code) },
      };

  const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`whatsapp ${response.status}: ${detail.slice(0, 300)}`);
  }
}
