import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/ui';
import { applyBubbleColors, useChatBubbles, type BubbleColors, type BubbleSkin } from '../../lib/chatBubbles';
import { RoomChatBubble } from '../room/RoomChatBubble';
import { AdminCard, Field, useAdminData } from './shared';

interface Overview {
  styles: BubbleSkin[];
  colors: Record<string, BubbleColors>;
  vipMinLevel: number;
}

const FIELDS: { key: keyof BubbleColors; label: string }[] = [
  { key: 'bg', label: 'الخلفية' },
  { key: 'border', label: 'الإطار' },
  { key: 'text', label: 'النص' },
  { key: 'glow', label: 'اللمعان' },
];

const SAMPLE = {
  id: 'preview',
  roomId: 'preview',
  userId: 'preview',
  displayName: 'عضو يلا فون',
  avatarUrl: null,
  body: 'أهلاً بكم في غرفة يلا فون 👑',
  type: 'text',
  level: 32,
  createdAt: new Date().toISOString(),
  gift: null,
};

/**
 * «فقاعات الدردشة 💬» — the room chat's bubble board.
 *
 * The seven looks are the ones the room chat really renders; each one is previewed
 * with the real `RoomChatBubble`, and editing a colour repaints the preview on the
 * admin's own screen. «حفظ الفقاعات» publishes the palette to every client through
 * the realtime `chat_bubbles` event, «الافتراضي» restores the shipped colours.
 */
export default function ChatBubblesTab() {
  const toast = useToast();
  const { data, loading, reload } = useAdminData<Overview>('/admin/chat-bubbles');
  const { colors: liveColors, reload: reloadLive } = useChatBubbles();
  const [colors, setColors] = useState<Record<string, BubbleColors>>({});
  const [vipMinLevel, setVipMinLevel] = useState(20);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    setColors(data.colors);
    setVipMinLevel(data.vipMinLevel);
  }, [data]);

  // Leaving the tab without saving restores what the app really shows.
  useEffect(() => {
    return () => applyBubbleColors(liveColors);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading || !data) return <div className="skeleton" style={{ height: 320 }} />;

  const setColor = (skin: string, field: keyof BubbleColors, value: string) => {
    setColors((current) => {
      const next = { ...current, [skin]: { ...current[skin], [field]: value } };
      applyBubbleColors({ [skin]: next[skin] });
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      await api('/admin/chat-bubbles', { method: 'PUT', admin: true, body: { colors, vipMinLevel } });
      toast.push('تم حفظ ألوان الفقاعات', 'success');
      await reloadLive();
      await reload();
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'تعذّر الحفظ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setSaving(true);
    try {
      await api('/admin/chat-bubbles', { method: 'DELETE', admin: true });
      toast.push('رجعت الفقاعات إلى ألوانها الافتراضية', 'success');
      await reloadLive();
      await reload();
    } catch (error) {
      toast.push(error instanceof Error ? error.message : 'تعذّرت الاستعادة', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <AdminCard
        title="فقاعات الدردشة 💬"
        subtitle="سبعة أشكال حقيقية في دردشة الغرف — عدّل الخلفية والإطار والنص واللمعان"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reset()} disabled={saving}>
              الافتراضي
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void save()} disabled={saving}>
              {saving ? 'جارٍ الحفظ…' : 'حفظ الفقاعات'}
            </button>
          </div>
        }
      >
        <Field
          label="المستوى الذي يفتح فقاعة VIP"
          hint={`من المستوى ${vipMinLevel} وأعلى — وأي اشتراك VIP أيضاً. البقية يحصلون على لون ثابت خاص بهم.`}
        >
          <input
            className="input"
            type="number"
            min={1}
            max={100}
            value={vipMinLevel}
            onChange={(event) => setVipMinLevel(Number(event.target.value) || 1)}
          />
        </Field>
        <p className="tiny muted" style={{ margin: 0 }}>
          الفقاعة السوداء الفاخرة تخص الرتب الرسمية، وفقاعة VIP لأصحاب المستويات العليا واشتراك VIP.
        </p>
      </AdminCard>

      <div style={{ display: 'grid', gap: 12 }}>
        {data.styles.map((skin) => (
          <AdminCard key={skin.key} title={`${skin.emoji} ${skin.label}`} subtitle={skin.hint}>
            <div style={{ pointerEvents: 'none' }}>
              <RoomChatBubble
                message={SAMPLE}
                mine={false}
                canModerate={false}
                onDelete={() => undefined}
                variant={skin.key}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
              {FIELDS.map((field) => (
                <Field key={field.key} label={field.label}>
                  <input
                    type="color"
                    value={colors[skin.key]?.[field.key] ?? skin.defaults[field.key]}
                    onChange={(event) => setColor(skin.key, field.key, event.target.value)}
                    style={{ width: '100%', height: 34, borderRadius: 10, border: '1px solid var(--line)' }}
                  />
                </Field>
              ))}
            </div>
          </AdminCard>
        ))}
      </div>
    </div>
  );
}
