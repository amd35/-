import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Sheet, Spinner, useToast } from '../lib/ui';

interface Category {
  key: string;
  label: string;
}

const DESCRIPTIONS: Record<string, string> = {
  messages: 'الرسائل الخاصة والأصدقاء',
  calls: 'المكالمات الواردة والفائتة',
  rooms: 'دعوات الغرف الصوتية',
  gifts: 'الهدايا المستلمة وجنطة الهدايا',
  friends: 'طلبات الصداقة والمتابعون',
  vip: 'VIP والاشتراكات وتنبيهات الانتهاء',
  rewards: 'المكافآت والمستويات والجوائز',
  admin: 'إعلانات وتنبيهات إدارة يلا فون',
  events: 'الفعاليات والمسابقات والعروض',
};

/**
 * «أنواع الإشعارات» — the member's own choices. The server honours them for
 * every push (automatic events and admin campaigns alike).
 */
export function NotificationPrefsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [categories, setCategories] = useState<Category[]>([]);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api<{ categories: Category[]; prefs: Record<string, boolean> }>('/push/config')
      .then((response) => {
        setCategories(response.categories);
        setPrefs(response.prefs);
      })
      .catch((error) => toast.push((error as Error).message, 'error'))
      .finally(() => setLoading(false));
  }, [open, toast]);

  const toggle = async (key: string) => {
    const next = !prefs[key];
    setPrefs((current) => ({ ...current, [key]: next }));
    try {
      await api('/push/prefs', { method: 'PATCH', body: { prefs: { [key]: next } } });
    } catch (error) {
      setPrefs((current) => ({ ...current, [key]: !next }));
      toast.push((error as Error).message, 'error');
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="أنواع الإشعارات">
      {loading ? (
        <Spinner />
      ) : (
        <div className="stack">
          <p className="tiny muted" style={{ lineHeight: 1.8 }}>
            اختر ما يصلك على هاتفك حتى وأنت خارج التطبيق. الإيقاف هنا لا يغيّر إعدادات الهاتف نفسها.
          </p>
          {categories.map((category) => (
            <div key={category.key} className="row">
              <div className="row-main">
                <div className="row-title">{category.label}</div>
                <div className="row-sub">{DESCRIPTIONS[category.key] || ''}</div>
              </div>
              <button
                type="button"
                className={`btn btn-xs ${prefs[category.key] ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => void toggle(category.key)}
              >
                {prefs[category.key] ? 'مفعّل' : 'متوقف'}
              </button>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
