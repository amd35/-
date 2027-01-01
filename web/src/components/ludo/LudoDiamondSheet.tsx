import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { formatCoins, Sheet, Spinner, useToast } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';

/**
 * شحن الماس داخل المتجر نفسه.
 *
 * The shop used to hand the member over to the recharge-agents page, so buying a
 * 150k-diamond die threw them out of the store. The packages are the app's real
 * `recharge_packages`; an order is created through `POST /wallet/orders` exactly as
 * the wallet does it, and the «أبلغ عن الدفع» button reports the transfer so the
 * agents can confirm it — all without leaving the shop.
 */

interface Package {
  id: string;
  name: string;
  totalCoins: number;
  priceIqd: number;
  priceUsdCents: number;
}

interface Method {
  id: string;
  name: string;
  enabled: boolean;
}

interface Order {
  id: string;
  coins: number;
  status: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
}

export function LudoDiamondSheet({ open, onClose }: Props) {
  const toast = useToast();
  const [packages, setPackages] = useState<Package[]>([]);
  const [provider, setProvider] = useState('manual');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [order, setOrder] = useState<Order | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ packages: Package[]; paymentMethods: Method[] }>('/wallet/packages');
      setPackages(data.packages);
      const enabled = data.paymentMethods.find((method) => method.enabled);
      if (enabled) setProvider(enabled.id);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) {
      setOrder(null);
      void load();
    }
  }, [open, load]);

  const buy = async (item: Package) => {
    if (busy) return;
    setBusy(item.id);
    try {
      const response = await api<{ order: Order }>('/wallet/orders', {
        method: 'POST',
        body: { packageId: item.id, currency: 'IQD', provider },
      });
      setOrder(response.order);
      toast.push('تم إنشاء الطلب — أكمل الدفع ثم أبلغ عنه', 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const report = async () => {
    if (!order) return;
    setBusy(order.id);
    try {
      await api(`/wallet/orders/${order.id}/mark-paid`, {
        method: 'POST',
        body: { note: 'user reported payment' },
      });
      toast.push('تم إبلاغ وكلاء الشحن — يصل الماس بعد التأكيد', 'info');
      setOrder(null);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="شحن الماس">
      <div className="ludo-shop" dir="rtl">
        <p className="tiny muted">
          اختر الباقة، وتبقى داخل المتجر. يصل الماس إلى محفظتك بعد تأكيد وكيل الشحن.
        </p>
        {loading ? <Spinner label="جاري تحميل الباقات…" /> : null}
        {!loading && !packages.length ? (
          <p className="tiny muted">لا توجد باقات شحن متاحة الآن — تواصل مع وكيل الشحن.</p>
        ) : null}
        <div className="ludo-shop-grid">
          {packages.map((item) => (
            <article key={item.id} className="ludo-shop-card">
              <b>{item.name}</b>
              <span className="ludo-shop-price">
                <CurrencyIcon code="DIAMOND" size={13} /> {formatCoins(item.totalCoins)}
              </span>
              <span className="ludo-shop-price">{formatCoins(item.priceIqd)} د.ع</span>
              <button
                type="button"
                className="btn btn-sm btn-gold"
                disabled={busy === item.id}
                onClick={() => void buy(item)}
              >
                شراء
              </button>
            </article>
          ))}
        </div>
        {order ? (
          <div className="ludo-shop-wallet">
            <span>طلب بقيمة {formatCoins(order.coins)} ماسة</span>
            <button type="button" className="btn btn-sm btn-gold" disabled={busy === order.id} onClick={() => void report()}>
              أبلغ عن الدفع
            </button>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
