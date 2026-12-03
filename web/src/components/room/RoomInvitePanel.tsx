import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { Avatar, Icon, Sheet, Spinner, useToast } from '../../lib/ui';
import type { FrameInfo } from '../AvatarFrame';

interface Friend {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  online: boolean;
  frame: FrameInfo | null;
}

const REASON_TEXT: Record<string, string> = {
  blocked: 'محظور — لا يمكن إرسال الدعوة',
  follow_required: 'يجب متابعة المستخدم أولاً',
  already_invited: 'أرسلت له الدعوة قبل قليل',
  user_not_found: 'الحساب غير متاح',
  invalid_recipient: 'حساب غير صالح',
};

/**
 * «مشاركة الغرفة»: picks friends or searches members, then sends a real
 * invitation card into each selected private chat.
 */
export function RoomInvitePanel({
  open,
  onClose,
  roomId,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
}) {
  const toast = useToast();
  const [friends, setFriends] = useState<Friend[]>([]);
  const [found, setFound] = useState<Friend[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [sending, setSending] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api<{ users: Friend[] }>('/users?filter=friends&limit=50')
      .then((response) => setFriends(response.users))
      .catch((error: Error) => toast.push(error.message, 'error'))
      .finally(() => setLoading(false));
  }, [open, toast]);

  useEffect(() => {
    if (!open) return;
    const term = query.trim();
    if (term.length < 2) {
      setFound([]);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => {
      api<{ users: Friend[] }>(`/users?q=${encodeURIComponent(term)}&limit=20`)
        .then((response) => {
          if (alive) setFound(response.users);
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 320);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, open]);

  // Friends first; a search narrows the list to the matching members.
  const people = useMemo(() => {
    const list = query.trim().length >= 2 ? found : friends;
    return list.filter((person) => !sent.has(person.id));
  }, [query, friends, found, sent]);

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const share = async () => {
    if (!selected.size || sending) return;
    setSending(true);
    try {
      const response = await api<{ sent: string[]; skipped: { userId: string; reason: string }[] }>(
        `/rooms/${roomId}/invite`,
        { method: 'POST', body: { userIds: [...selected] } }
      );
      setSent((current) => {
        const next = new Set(current);
        response.sent.forEach((id) => next.add(id));
        return next;
      });
      setSelected(new Set());
      if (response.sent.length) {
        toast.push(`تم إرسال الدعوة إلى ${response.sent.length} — وصلت في المحادثة الخاصة`, 'success');
      }
      const refusal = response.skipped[0];
      if (refusal) {
        toast.push(REASON_TEXT[refusal.reason] || 'لم تُرسل بعض الدعوات', 'error');
      }
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="مشاركة الغرفة">
      <input
        className="input"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="ابحث بالاسم أو رقم الحساب"
        aria-label="بحث عن عضو"
      />
      {loading || searching ? <Spinner label="جارٍ التحميل…" /> : null}
      {!loading && !searching && people.length === 0 ? (
        <p className="tiny muted center">
          {query.trim().length >= 2
            ? 'لا يوجد عضو بهذا الاسم'
            : 'لا يوجد أصدقاء بعد — ابحث عن أي عضو بالاسم أو رقم الحساب'}
        </p>
      ) : null}
      <div className="room-panel-list">
        {people.map((friend) => {
          const checked = selected.has(friend.id);
          return (
            <button
              key={friend.id}
              type="button"
              className={`room-panel-row${checked ? ' is-selected' : ''}`}
              onClick={() => toggle(friend.id)}
              aria-pressed={checked}
            >
              <Avatar
                user={{
                  displayName: friend.displayName,
                  avatarUrl: friend.avatarUrl,
                  online: friend.online,
                  frame: friend.frame,
                }}
                id={friend.id}
                size={34}
              />
              <span className="room-panel-copy">
                <b>{friend.displayName}</b>
                <span className="tiny muted">{friend.online ? 'متصل الآن' : 'غير متصل'}</span>
              </span>
              <span className={`room-panel-check${checked ? ' is-on' : ''}`}>
                {checked ? <Icon name="check" size={14} /> : null}
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="btn btn-primary invite-send"
        onClick={() => void share()}
        disabled={!selected.size || sending}
      >
        {sending ? 'جارٍ الإرسال…' : `إرسال الدعوة${selected.size ? ` (${selected.size})` : ''}`}
      </button>
    </Sheet>
  );
}
