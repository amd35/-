import { useState } from 'react';
import { api } from '../../lib/api';
import { Icon, Sheet, useToast } from '../../lib/ui';

export interface VaultItem {
  id: string;
  kind: string;
  key: string;
  name: string;
  level: number;
  source: string;
  equipped: boolean;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface VaultCosmetic {
  id: string;
  slug: string;
  name: string;
  category: string;
  design: string | null;
  kind: string;
  imageUrl: string | null;
  equipped: boolean;
  expiresAt: string | null;
}

export interface RoyalVaultData {
  items: VaultItem[];
  cosmetics: VaultCosmetic[];
}

const ITEM_GROUPS: { kind: string; label: string; icon: string; wearable: boolean }[] = [
  { kind: 'title', label: 'الألقاب الملكية', icon: 'crown', wearable: true },
  { kind: 'badge', label: 'الشارات', icon: 'star', wearable: true },
  { kind: 'crown', label: 'التيجان', icon: 'crown', wearable: true },
  { kind: 'background', label: 'خلفيات الملف', icon: 'image', wearable: true },
  { kind: 'effect', label: 'المؤثرات البصرية', icon: 'sparkle', wearable: true },
  { kind: 'sticker', label: 'الملصقات والإيموجيات', icon: 'smile', wearable: true },
  { kind: 'sound', label: 'المؤثرات الصوتية', icon: 'volume', wearable: true },
  { kind: 'color', label: 'ألوان الأسماء', icon: 'sparkle', wearable: true },
  { kind: 'box', label: 'صناديق المكافآت', icon: 'package', wearable: false },
  { kind: 'privilege', label: 'الامتيازات المفتوحة', icon: 'shield', wearable: false },
];

const COSMETIC_GROUPS: { category: string; label: string; icon: string }[] = [
  { category: 'frame', label: 'الإطارات', icon: 'frame' },
  { category: 'namecard', label: 'بطاقات الاسم', icon: 'card' },
  { category: 'bubble', label: 'فقاعات الدردشة', icon: 'chat' },
  { category: 'entry', label: 'دخوليات الغرف', icon: 'play' },
  { category: 'id', label: 'معرّفات الهوية', icon: 'id' },
];

/**
 * «خزانة الامتيازات»: everything the member owns from the royal ladder.
 * Frames, name cards, bubbles and entry animations live in the existing
 * cosmetic collection, so equipping one here is the same action as in the
 * store — it is worn on the profile and inside the rooms immediately.
 */
export function RoyalVault({
  open,
  onClose,
  vault,
  onReload,
}: {
  open: boolean;
  onClose: () => void;
  vault: RoyalVaultData;
  onReload: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const toggleItem = async (item: VaultItem) => {
    setBusy(item.id);
    try {
      await api(`/royal/vault/${item.id}/equip`, {
        method: 'POST',
        body: { equipped: !item.equipped },
      });
      await onReload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleCosmetic = async (item: VaultCosmetic) => {
    setBusy(item.id);
    try {
      if (item.equipped) {
        await api('/frames/unequip', { method: 'POST', body: { category: item.category } });
      } else {
        await api(`/frames/${item.id}/equip`, { method: 'POST' });
      }
      await onReload();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const total = vault.items.length + vault.cosmetics.length;

  return (
    <Sheet open={open} onClose={onClose} title="خزانة الامتيازات الملكية">
      <div className="royal-vault">
        <p className="tiny muted center">
          {total} مقتنى ملكي — كل ما وصلت إليه يبقى هنا حتى لو انخفض مستواك
        </p>

        {COSMETIC_GROUPS.map((group) => {
          const rows = vault.cosmetics.filter((item) => item.category === group.category);
          if (!rows.length) return null;
          return (
            <section key={group.category} className="royal-vault-group">
              <div className="royal-vault-head">
                <Icon name={group.icon} size={15} />
                <b>{group.label}</b>
                <span className="tiny muted">{rows.length}</span>
              </div>
              <div className="royal-vault-grid">
                {rows.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`royal-vault-card${item.equipped ? ' is-equipped' : ''}`}
                    disabled={busy === item.id}
                    onClick={() => void toggleCosmetic(item)}
                  >
                    {item.imageUrl ? (
                      <img src={item.imageUrl} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className="royal-vault-glyph">
                        <Icon name={group.icon} size={20} />
                      </span>
                    )}
                    <b>{item.name}</b>
                    <span className="tiny">{item.equipped ? 'مفعّل' : 'تفعيل'}</span>
                  </button>
                ))}
              </div>
            </section>
          );
        })}

        {ITEM_GROUPS.map((group) => {
          const rows = vault.items.filter((item) => item.kind === group.kind);
          if (!rows.length) return null;
          return (
            <section key={group.kind} className="royal-vault-group">
              <div className="royal-vault-head">
                <Icon name={group.icon} size={15} />
                <b>{group.label}</b>
                <span className="tiny muted">{rows.length}</span>
              </div>
              <div className="royal-vault-list">
                {rows.map((item) => (
                  <div
                    key={item.id}
                    className={`royal-vault-row${item.equipped ? ' is-equipped' : ''}`}
                  >
                    <span className="royal-vault-glyph">
                      <Icon name={group.icon} size={15} />
                    </span>
                    <span className="royal-vault-main">
                      <b>{item.name}</b>
                      <span className="tiny muted">المستوى {item.level}</span>
                    </span>
                    {group.wearable ? (
                      <button
                        type="button"
                        className={`btn btn-xs ${item.equipped ? 'btn-ghost' : 'btn-primary'}`}
                        disabled={busy === item.id}
                        onClick={() => void toggleItem(item)}
                      >
                        {item.equipped ? 'إيقاف' : 'تفعيل'}
                      </button>
                    ) : (
                      <span className="pill tiny">مملوك</span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        })}

        {total === 0 ? (
          <p className="tiny muted center">خزانتك فارغة — مكافآت مستواك تصل إليها تلقائياً</p>
        ) : null}
      </div>
    </Sheet>
  );
}
