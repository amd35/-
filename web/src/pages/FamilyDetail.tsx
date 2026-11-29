import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/realtime';
import { AppShell } from '../components/AppShell';
import { Avatar, formatCoins, Icon, Sheet, Spinner, useToast } from '../lib/ui';

interface FamilyInfo {
  id: string;
  name: string;
  description: string;
  avatarUrl: string | null;
  leaderId: string;
  points: number;
  level: number;
  members: number;
  status: 'active' | 'suspended';
  myRole: string | null;
}

interface Member {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  level: number;
  role: 'leader' | 'deputy' | 'moderator' | 'member';
  points: number;
  isMe: boolean;
}

interface JoinRequest {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  level: number;
}

interface ChatMessage {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  body: string;
  createdAt: string;
  isMe: boolean;
}

interface Detail {
  family: FamilyInfo;
  members: Member[];
  requests: JoinRequest[];
  messages: ChatMessage[];
}

const ROLE_LABEL: Record<string, string> = {
  leader: 'القائد',
  deputy: 'نائب القائد',
  moderator: 'مشرف',
  member: 'عضو',
};

const ROLE_RANK: Record<string, number> = { leader: 4, deputy: 3, moderator: 2, member: 1 };

/** «صفحة العائلة»: الأعضاء، الطلبات، الإدارة والدردشة. */
export default function FamilyDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { me } = useAuth();
  const { on } = useRealtime();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<Member | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '' });
  const [avatar, setAvatar] = useState<{ url: string; name: string } | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(() => {
    api<Detail>(`/families/${id}`)
      .then((response) => {
        setDetail(response);
        setForm({ name: response.family.name, description: response.family.description });
      })
      .catch((error: Error) => toast.push(error.message, 'error'))
      .finally(() => setLoading(false));
  }, [id, toast]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  // Family chat is pushed live to every member.
  useEffect(
    () =>
      on('family_message', (payload) => {
        const data = payload as { familyId?: string; message?: ChatMessage };
        if (data.familyId !== id || !data.message) return;
        setDetail((current) =>
          current
            ? {
                ...current,
                messages: [...current.messages, { ...data.message!, isMe: data.message!.userId === me?.user.id }],
              }
            : current
        );
      }),
    [id, me?.user.id, on]
  );

  const act = async (path: string, body: Record<string, unknown> | undefined, done: string) => {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body });
      toast.push(done, 'success');
      setTarget(null);
      setManageOpen(false);
      load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const body = message.trim();
    if (!body) return;
    setMessage('');
    try {
      await api(`/families/${id}/messages`, { method: 'POST', body: { body } });
    } catch (error) {
      setMessage(body);
      toast.push((error as Error).message, 'error');
    }
  };

  const uploadAvatar = async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    try {
      const response = await api<{ url: string; name: string }>('/uploads', { form: body });
      setAvatar(response);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const saveFamily = async () => {
    setBusy(true);
    try {
      await api(`/families/${id}`, {
        method: 'PATCH',
        body: { name: form.name, description: form.description, avatarUrl: avatar?.url ?? undefined },
      });
      toast.push('تم حفظ بيانات العائلة', 'success');
      setAvatar(null);
      setManageOpen(false);
      load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) {
    return (
      <AppShell title="العائلة" active="home">
        <Spinner label="جارٍ تحميل العائلة" />
      </AppShell>
    );
  }

  if (!detail) {
    return (
      <AppShell title="العائلة" active="home">
        <div className="family-empty">العائلة غير موجودة</div>
      </AppShell>
    );
  }

  const myRole = detail.family.myRole;
  const rank = myRole ? ROLE_RANK[myRole] : 0;
  const isStaff = rank >= ROLE_RANK.moderator;
  const isDeputyOrLeader = rank >= ROLE_RANK.deputy;

  return (
    <AppShell
      title={detail.family.name}
      subtitle={`مستوى ${detail.family.level} · ${detail.family.members} عضو`}
      active="home"
      right={
        <button type="button" className="icon-btn" onClick={() => navigate(-1)} aria-label="رجوع">
          <Icon name="arrowLeft" size={19} />
        </button>
      }
    >
      <div className="family-page">
        <section className="family-hero">
          <Avatar
            user={{ displayName: detail.family.name, avatarUrl: assetUrl(detail.family.avatarUrl) }}
            size={64}
          />
          <h2>{detail.family.name}</h2>
          <p>{detail.family.description || 'عائلة في يلا فون'}</p>
          <div className="family-hero-stats">
            <span>
              <b>{detail.family.level}</b>
              المستوى
            </span>
            <span>
              <b>{detail.family.members}</b>
              الأعضاء
            </span>
            <span>
              <b dir="ltr">{formatCoins(detail.family.points)}</b>
              النقاط
            </span>
          </div>
          {myRole ? (
            <div className="family-hero-actions">
              <span className="family-hero-role">رتبتك: {ROLE_LABEL[myRole] ?? 'عضو'}</span>
              {isDeputyOrLeader ? (
                <button type="button" className="family-link" onClick={() => setManageOpen(true)}>
                  إدارة العائلة
                </button>
              ) : null}
              {myRole !== 'leader' ? (
                <button
                  type="button"
                  className="family-link danger"
                  disabled={busy}
                  onClick={() => void act(`/families/${id}/leave`, undefined, 'تم مغادرة العائلة')}
                >
                  مغادرة العائلة
                </button>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={busy}
              onClick={() => void act(`/families/${id}/join`, undefined, 'أُرسل طلب الانضمام')}
            >
              طلب الانضمام
            </button>
          )}
        </section>

        {isStaff && detail.requests.length ? (
          <section className="family-block">
            <h3>طلبات الانضمام</h3>
            <ul className="family-requests">
              {detail.requests.map((request) => (
                <li key={request.id}>
                  <Avatar
                    user={{ displayName: request.displayName, avatarUrl: assetUrl(request.avatarUrl) }}
                    size={32}
                  />
                  <span className="family-request-name">
                    {request.displayName}
                    <em>مستوى {request.level}</em>
                  </span>
                  <button
                    type="button"
                    className="family-approve"
                    disabled={busy}
                    onClick={() =>
                      void act(`/families/requests/${request.id}/accept`, undefined, 'تم قبول العضو')
                    }
                  >
                    قبول
                  </button>
                  <button
                    type="button"
                    className="family-reject"
                    disabled={busy}
                    onClick={() =>
                      void act(`/families/requests/${request.id}/reject`, undefined, 'تم رفض الطلب')
                    }
                  >
                    رفض
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="family-block">
          <h3>الأعضاء</h3>
          <ul className="family-members">
            {detail.members.map((member) => (
              <li key={member.id}>
                <Avatar
                  user={{ displayName: member.displayName, avatarUrl: assetUrl(member.avatarUrl) }}
                  size={34}
                />
                <span className="family-member-name">
                  {member.displayName}
                  <em>
                    {ROLE_LABEL[member.role]} · مستوى {member.level} · {formatCoins(member.points)} نقطة
                  </em>
                </span>
                {!member.isMe && isStaff ? (
                  <button
                    type="button"
                    className="family-member-more"
                    onClick={() => setTarget(member)}
                    aria-label="إدارة العضو"
                  >
                    ⋯
                  </button>
                ) : (
                  <span className={`family-role-pill ${member.role}`}>{ROLE_LABEL[member.role]}</span>
                )}
              </li>
            ))}
          </ul>
        </section>

        {myRole ? (
          <section className="family-block family-chat">
            <h3>دردشة العائلة</h3>
            <div className="family-chat-list">
              {detail.messages.length === 0 ? (
                <p className="family-empty">لا رسائل بعد — ابدأ الحديث</p>
              ) : (
                detail.messages.map((item) => (
                  <div key={item.id} className={`family-msg${item.isMe ? ' mine' : ''}`}>
                    {!item.isMe ? (
                      <Avatar
                        user={{ displayName: item.displayName, avatarUrl: assetUrl(item.avatarUrl) }}
                        size={26}
                      />
                    ) : null}
                    <div className="family-msg-bubble">
                      {!item.isMe ? <strong>{item.displayName}</strong> : null}
                      <span>{item.body}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="family-chat-send">
              <input
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="اكتب رسالة للعائلة"
                maxLength={500}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void send();
                }}
              />
              <button type="button" onClick={() => void send()} aria-label="إرسال">
                <Icon name="chat" size={18} />
              </button>
            </div>
          </section>
        ) : null}
      </div>

      <Sheet open={Boolean(target)} onClose={() => setTarget(null)} title={target?.displayName}>
        {target ? (
          <div className="family-member-actions">
            {rank >= ROLE_RANK.leader && target.role !== 'leader' ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act(`/families/${id}/role`, { userId: target.id, role: 'moderator' }, 'تم تعيين مشرف')
                  }
                >
                  تعيين مشرفاً
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act(`/families/${id}/role`, { userId: target.id, role: 'deputy' }, 'تم تعيين نائب القائد')
                  }
                >
                  تعيين نائب القائد
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act(`/families/${id}/transfer`, { userId: target.id }, 'تم نقل القيادة')
                  }
                >
                  نقل القيادة إليه
                </button>
              </>
            ) : null}
            {isDeputyOrLeader && target.role === 'moderator' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(`/families/${id}/role`, { userId: target.id, role: 'member' }, 'تم تخفيض الرتبة')
                }
              >
                إعادة إلى عضو
              </button>
            ) : null}
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => void act(`/families/${id}/kick`, { userId: target.id }, 'تم إخراج العضو')}
            >
              طرد من العائلة
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                void act(`/families/${id}/kick`, { userId: target.id, block: true }, 'تم الطرد والحظر')
              }
            >
              طرد وحظر طلباته
            </button>
          </div>
        ) : null}
      </Sheet>

      <Sheet open={manageOpen} onClose={() => setManageOpen(false)} title="إدارة العائلة">
        <div className="family-create">
          <label className="family-field">
            <span>اسم العائلة</span>
            <input
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              maxLength={24}
            />
          </label>
          <label className="family-field">
            <span>وصف العائلة</span>
            <textarea
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
              maxLength={200}
              rows={3}
            />
          </label>
          <label className="family-upload">
            <Icon name="image" size={17} />
            <span>{avatar ? avatar.name : 'تغيير شعار العائلة'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void uploadAvatar(file);
              }}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={busy}
            onClick={() => void saveFamily()}
          >
            حفظ التغييرات
          </button>
        </div>
      </Sheet>
    </AppShell>
  );
}
