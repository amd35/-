import { Icon, useToast } from '../../lib/ui';

/**
 * «بطاقة الشحن» — the receipt of one completed top-up.
 *
 * It shows the operation number, the member, the agency, the diamonds and the amount,
 * and it can be saved as a PNG (drawn on a canvas, so nothing is uploaded anywhere) or
 * shared as text through the device's own share sheet. Every value is the server's.
 */
export interface ReceiptRow {
  id: string;
  diamonds: number;
  amountIqd: number;
  invoiceNo: string | null;
  createdAt: string;
  status: string;
  agent: { username: string | null; displayName: string | null };
  user: { username: string | null; displayName: string | null };
}

function dateLabel(value: string): string {
  try {
    return new Date(value).toLocaleString('ar-IQ', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return value;
  }
}

export function TopupReceipt({ row }: { row: ReceiptRow }) {
  const toast = useToast();
  const number = row.invoiceNo || `ICE-${row.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
  const member = row.user.displayName || `ID ${row.user.username}`;
  const agency = row.agent.displayName || row.agent.username || 'وكيل الشحن';

  const lines: Array<[string, string]> = [
    ['رقم العملية', number],
    ['العضو', `${member} · ID ${row.user.username ?? '—'}`],
    ['الوكيل', `${agency} · ID ${row.agent.username ?? '—'}`],
    ['الجواهر', `${row.diamonds.toLocaleString('en-US')} 💎`],
    ['المبلغ', `${row.amountIqd.toLocaleString('en-US')} د.ع`],
    ['التاريخ', dateLabel(row.createdAt)],
    ['الحالة', row.status === 'approved' ? 'مكتملة ✓' : row.status],
  ];

  const save = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 900;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      const gradient = ctx.createLinearGradient(0, 0, 720, 900);
      gradient.addColorStop(0, '#0b2a3c');
      gradient.addColorStop(1, '#071a26');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 720, 900);
      ctx.strokeStyle = '#a9ddf5';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 24, 672, 852);
      ctx.fillStyle = '#ddf4ff';
      ctx.textAlign = 'center';
      ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.fillText('YALLA PHONE', 360, 110);
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillStyle = '#79bde0';
      ctx.fillText('ICE TOPUP · بطاقة شحن', 360, 158);
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.font = '22px system-ui, sans-serif';
      let y = 250;
      lines.forEach(([label, value]) => {
        ctx.fillStyle = '#9fb6c6';
        ctx.fillText(label, 650, y);
        ctx.fillStyle = '#f8fcff';
        ctx.font = 'bold 24px system-ui, sans-serif';
        ctx.fillText(value, 650, y + 32);
        ctx.font = '22px system-ui, sans-serif';
        y += 82;
      });
      ctx.textAlign = 'center';
      ctx.fillStyle = '#a9ddf5';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.fillText('مبروك! وصلت جواهرك بنجاح', 360, 830);
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = url;
      link.download = `${number}.png`;
      link.click();
      toast.push('تم حفظ البطاقة', 'success');
    } catch {
      toast.push('تعذّر حفظ الصورة على هذا الجهاز', 'error');
    }
  };

  const share = async () => {
    const text = [
      `YALLA PHONE — ICE TOPUP`,
      `رقم العملية: ${number}`,
      `العضو: ${member}`,
      `الوكيل: ${agency}`,
      `الجواهر: ${row.diamonds.toLocaleString('en-US')} 💎`,
      `المبلغ: ${row.amountIqd.toLocaleString('en-US')} د.ع`,
      `التاريخ: ${dateLabel(row.createdAt)}`,
    ].join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: `ICE TOPUP ${number}`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.push('تم نسخ تفاصيل البطاقة', 'success');
    } catch {
      toast.push('تعذّرت المشاركة', 'error');
    }
  };

  return (
    <div className="tp-receipt">
      <div className="tp-receipt-head">
        <span className="tp-receipt-brand">
          <Icon name="sparkle" size={16} /> YALLA PHONE · ICE TOPUP
        </span>
        <span className="tp-receipt-ok">
          <Icon name="check" size={12} /> مكتملة
        </span>
      </div>
      <div className="tp-receipt-rows">
        {lines.map(([label, value]) => (
          <div key={label} className="tp-receipt-row">
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <div className="tp-receipt-total">
        <span className="tiny muted">الجواهر المستلمة</span>
        <b>{row.diamonds.toLocaleString('en-US')} 💎</b>
      </div>
      <div className="tp-actions" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={save}>
          <Icon name="image" size={14} /> حفظ البطاقة
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void share()}>
          <Icon name="send" size={14} /> مشاركة
        </button>
      </div>
    </div>
  );
}
