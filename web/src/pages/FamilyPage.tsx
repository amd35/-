import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, assetUrl } from '../lib/api';
import { useRealtime } from '../lib/realtime';
import { Icon, Sheet, Spinner, formatCoins, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { VipBadge } from '../components/ProgressionBadges';
import { FamilyChat } from '../components/families/FamilyChat';
import {
  FAMILY_ROLE_ICON,
  FAMILY_ROLE_LABEL,
  FamilyLogo,
  type FamilyDetailResponse,
  type FamilyMemberItem,
  type FamilyRole,
} from '../components/families/FamilyBits';

type Tab = 'members' | 'requests' | 'chat' | 'activity';

const PERMISSIONS: { key: string; label: string }[] = [
  { key: 'manage_members', label: 'إدارة الأعضاء (طرد وحظر)' },
  { key: 'approve_requests', label: 'قبول ورفض الطلبات' },
  { key: 'manage_chat', label: 'إدارة الدردشة' },
  { key: 'edit_family', label: 'تعديل الاسم والشعار' },
];

const EVENT_LABEL: Record<string, string> = {
  created: 'أسّس العائلة',
  joined: 'انضم للعائلة',
  left: 'غادر العائلة',
  kicked: 'تم إخراجه من العائلة',
  banned: 'تم حظره من العائلة',
  role: 'تغيّرت رتبته',
  transfer: 'انتقلت إليه القيادة',
  rejected: 'رُفض طلبه',
};

function levelFloor(level: number): number {
  return Math.max(0, level - 1) ** 2 * 500;
}

/**
 * صفحة العائلة: الهوية والمستوى، الأعضاء وصلاحياتهم، طلبات الانضمام، الدردشة
 * العائلية وسجل النشاط — كل الأرقام من الخادم.
 */
export default function FamilyPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { on } = useRealtime();
  const [data, setData] = useState<FamilyDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('members');
  const [busy, setBusy] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinMessage, setJoinMessage] = useState('');
  const [confirm, setConfirm] = useState<'leave' | 'dissolve' | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editLogo, setEditLogo] = useState('');
  const [uploading, setUploading] = useState(false);
  const [actionMember, setActionMember] = useState<FamilyMemberItem | null>(null);
  const [roleDraft, setRoleDraft] = useState<FamilyRole>('member');
  const [permissionDraft, setPermissionDraft] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await api<FamilyDetailResponse>(`/families/${id}`);
      setData(response);
      setEditName(response.family.name);
      setEditDescription(response.family.description);
      setEditLogo(response.family.logoUrl ?? '');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const off = on('family:update', (payload) => {
      if (String(payload.familyId) === id) void load();
    });
    return off;
  }, [id, load, on]);

  const run = async (work: () => Promise<unknown>, success?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      if (success) toast.push(success, 'success');
      await load();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const requestJoin = () =>
    run(
      () =>
        api(`/families/${id}/join`, {
          method: 'POST',
          body: { message: joinMessage.trim() },
        }),
      'تم إرسال طلب الانضمام'
    ).then(() => {
      setJoinOpen(false);
      setJoinMessage('');
    });

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ url: string }>('/uploads', { method: 'POST', form });
      setEditLogo(uploaded.url);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const openMemberActions = (member: FamilyMemberItem) => {
    setActionMember(member);
    setRoleDraft(member.role === 'leader' ? 'member' : (member.role as FamilyRole));
    setPermissionDraft(member.permissions ?? []);
  };

  if (loading && !data) {
    return (
      <AppShell title="العائلة" active="home">
        <div className="page">
          <Spinner label="جارٍ تحميل العائلة" />
        </div>
      </AppShell>
    );
  }

  if (!data) {
    return (
      <AppShell title="العائلة" active="home">
        <div className="page">
          <div className="lb-empty">
            <Icon name="alert" size={22} />
            <span>العائلة غير موجودة</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => navigate('/families')}>
              العودة للعائلات
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  const { family, me, requests, myRequest, banned } = data;
  const floor = levelFloor(family.level);
  const progress =
    family.nextLevelPoints <= floor
      ? 100
      : Math.max(0, Math.min(100, Math.round(((family.points - floor) / (family.nextLevelPoints - floor)) * 100)));

  return (
    <AppShell
      title={family.name}
      subtitle={`المستوى ${family.level} • ${family.members} عضو`}
      active="home"
      right={
        <button type="button" className="icon-btn" onClick={() => navigate('/families')} aria-label="العائلات">
          <Icon name="arrowRight" size={18} />
        </button>
      }
    >
      <div className="page family-page">
        <section className="family-head">
          <FamilyLogo url={family.logoUrl} name={family.name} size={74} />
          <div className="family-head-main">
            <h2>{family.name}</h2>
            <p className="tiny muted">
              <Icon name="star" size={11} /> القائد {family.leaderName || '—'}
              {family.rank ? ` • المركز ${family.rank}` : ''}
            </p>
            {family.description ? <p className="family-head-desc">{family.description}</p> : null}
          </div>
        </section>

        <div className="family-stats">
          <div>
            <span className="tiny muted">المستوى</span>
            <b>{family.level}</b>
          </div>
          <div>
            <span className="tiny muted">النقاط</span>
            <b>{formatCoins(family.points)}</b>
          </div>
          <div>
            <span className="tiny muted">الأعضاء</span>
            <b>{family.members}</b>
          </div>
          <div>
            <span className="tiny muted">الترتيب</span>
            <b>{family.rank ?? '—'}</b>
          </div>
        </div>

        <div className="family-progress">
          <div className="family-progress-bar">
            <span style={{ width: `${progress}%` }} />
          </div>
          <span className="tiny muted">
            {formatCoins(family.points)} / {formatCoins(family.nextLevelPoints)} نقطة للمستوى {family.level + 1}
          </span>
        </div>

        <div className="family-actions">
          {me ? (
            <>
              {me.canEdit ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditOpen(true)}>
                  <Icon name="settings" size={14} /> تعديل العائلة
                </button>
              ) : null}
              {me.role === 'leader' ? (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm('dissolve')}>
                  <Icon name="trash" size={14} /> حل العائلة
                </button>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm('leave')}>
                  <Icon name="logout" size={14} /> مغادرة العائلة
                </button>
              )}
            </>
          ) : myRequest === 'pending' ? (
            <span className="family-pending">
              <Icon name="clock" size={14} /> طلبك قيد المراجعة
            </span>
          ) : banned ? (
            <span className="family-pending">
              <Icon name="ban" size={14} /> لا يمكنك الانضمام لهذه العائلة
            </span>
          ) : (
            <button type="button" className="btn btn-primary btn-block" onClick={() => setJoinOpen(true)}>
              <Icon name="plus" size={16} /> طلب الانضمام للعائلة
            </button>
          )}
        </div>

        <div className="family-tabs" role="tablist">
          <button type="button" className={tab === 'members' ? 'on' : ''} onClick={() => setTab('members')}>
            الأعضاء
          </button>
          {me?.canApprove ? (
            <button type="button" className={tab === 'requests' ? 'on' : ''} onClick={() => setTab('requests')}>
              الطلبات {requests.length ? `(${requests.length})` : ''}
            </button>
          ) : null}
          <button type="button" className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
            الدردشة
          </button>
          <button type="button" className={tab === 'activity' ? 'on' : ''} onClick={() => setTab('activity')}>
            النشاط
          </button>
        </div>

        {tab === 'members' ? (
          <div className="family-members">
            {data.members.map((member) => (
              <div key={member.id} className="family-member-row">
                <button type="button" className="family-member-main" onClick={() => navigate(`/u/${member.id}`)}>
                  <span className="family-member-avatar">
                    {member.avatarUrl ? (
                      <img src={assetUrl(member.avatarUrl)} alt={member.displayName} loading="lazy" />
                    ) : (
                      member.displayName.slice(0, 1)
                    )}
                  </span>
                  <span className="family-member-info">
                    <span className="family-member-name">
                      {member.displayName}
                      {member.vip ? <VipBadge vip={member.vip} size={13} /> : null}
                    </span>
                    <span className="family-member-role">
                      {FAMILY_ROLE_ICON[member.role]} {FAMILY_ROLE_LABEL[member.role]}
                      {member.spent ? ` • ${formatCoins(member.spent)} ماسة` : ''}
                    </span>
                  </span>
                </button>
                {me && (me.role === 'leader' || (me.canManageMembers && member.role !== 'leader')) ? (
                  <button
                    type="button"
                    className="icon-btn plain"
                    onClick={() => openMemberActions(member)}
                    aria-label="إدارة العضو"
                  >
                    <Icon name="settings" size={16} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {tab === 'requests' && me?.canApprove ? (
          <div className="family-members">
            {requests.length === 0 ? (
              <p className="tiny muted center" style={{ padding: 18 }}>
                لا طلبات انضمام جديدة
              </p>
            ) : (
              requests.map((request) => (
                <div key={request.id} className="family-request">
                  <button type="button" className="family-member-main" onClick={() => navigate(`/u/${request.userId}`)}>
                    <span className="family-member-avatar">
                      {request.avatarUrl ? (
                        <img src={assetUrl(request.avatarUrl)} alt={request.displayName} loading="lazy" />
                      ) : (
                        request.displayName.slice(0, 1)
                      )}
                    </span>
                    <span className="family-member-info">
                      <span className="family-member-name">{request.displayName}</span>
                      <span className="family-member-role">المستوى {request.level}</span>
                      {request.message ? <span className="family-request-msg">{request.message}</span> : null}
                    </span>
                  </button>
                  <div className="family-request-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            api(`/families/requests/${request.id}/decide`, {
                              method: 'POST',
                              body: { accept: true },
                            }),
                          'تم قبول العضو'
                        )
                      }
                    >
                      قبول
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            api(`/families/requests/${request.id}/decide`, {
                              method: 'POST',
                              body: { accept: false },
                            }),
                          'تم رفض الطلب'
                        )
                      }
                    >
                      رفض
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}

        {tab === 'chat' ? <FamilyChat familyId={id} canChat={Boolean(me)} /> : null}

        {tab === 'activity' ? (
          <div className="family-events">
            {data.events.length === 0 ? (
              <p className="tiny muted center" style={{ padding: 18 }}>
                لا نشاط بعد
              </p>
            ) : (
              data.events.map((event) => (
                <div key={event.id} className="family-event">
                  <span className="family-event-dot" aria-hidden="true" />
                  <div>
                    <b>{EVENT_LABEL[event.kind] ?? event.kind}</b>
                    <span className="tiny muted">
                      {new Date(event.createdAt).toLocaleString('ar-IQ', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>

      <Sheet open={joinOpen} onClose={() => setJoinOpen(false)} title="طلب الانضمام">
        <div className="stack">
          <p className="tiny muted">أرسل طلبك لقائد العائلة — يمكنك إضافة رسالة قصيرة.</p>
          <div className="field">
            <label>رسالة (اختياري)</label>
            <textarea
              className="input"
              rows={3}
              maxLength={200}
              value={joinMessage}
              onChange={(event) => setJoinMessage(event.target.value)}
              placeholder="مثال: أحب المشاركة في الغرف الصوتية"
            />
          </div>
          <button className="btn btn-primary btn-block" onClick={() => void requestJoin()} disabled={busy}>
            إرسال الطلب
          </button>
        </div>
      </Sheet>

      <Sheet
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === 'dissolve' ? 'حل العائلة' : 'مغادرة العائلة'}
      >
        <div className="stack">
          <p className="tiny muted">
            {confirm === 'dissolve'
              ? 'سيتم حذف العائلة وكل أعضائها نهائياً. لا يمكن التراجع.'
              : 'هل تريد مغادرة العائلة؟ يمكنك الانضمام لعائلة أخرى لاحقاً.'}
          </p>
          <button
            className="btn btn-danger btn-block"
            disabled={busy}
            onClick={() =>
              void run(
                () =>
                  confirm === 'dissolve'
                    ? api(`/families/${id}`, { method: 'DELETE' })
                    : api(`/families/${id}/leave`, { method: 'POST' }),
                confirm === 'dissolve' ? 'تم حل العائلة' : 'غادرت العائلة'
              ).then(() => {
                setConfirm(null);
                if (confirm === 'dissolve') navigate('/families');
              })
            }
          >
            {confirm === 'dissolve' ? 'حل العائلة نهائياً' : 'تأكيد المغادرة'}
          </button>
        </div>
      </Sheet>

      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title="تعديل العائلة">
        <div className="stack">
          <div className="family-logo-upload">
            <FamilyLogo url={editLogo || null} name={editName || family.name} size={76} />
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              <Icon name="image" size={14} /> {uploading ? 'جارٍ الرفع' : 'تغيير الشعار'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = '';
              }}
            />
          </div>
          <div className="field">
            <label>اسم العائلة</label>
            <input
              className="input"
              value={editName}
              maxLength={24}
              onChange={(event) => setEditName(event.target.value)}
            />
          </div>
          <div className="field">
            <label>الوصف</label>
            <textarea
              className="input"
              rows={3}
              maxLength={300}
              value={editDescription}
              onChange={(event) => setEditDescription(event.target.value)}
            />
          </div>
          <button
            className="btn btn-primary btn-block"
            disabled={busy || uploading}
            onClick={() =>
              void run(
                () =>
                  api(`/families/${id}`, {
                    method: 'PATCH',
                    body: {
                      name: editName.trim(),
                      description: editDescription.trim(),
                      logoUrl: editLogo || null,
                    },
                  }),
                'تم حفظ بيانات العائلة'
              ).then(() => setEditOpen(false))
            }
          >
            حفظ التغييرات
          </button>
        </div>
      </Sheet>

      <Sheet open={actionMember !== null} onClose={() => setActionMember(null)} title="إدارة العضو">
        {actionMember ? (
          <div className="stack">
            <div className="inline" style={{ justifyContent: 'space-between' }}>
              <b>{actionMember.displayName}</b>
              <span className="tiny muted">{FAMILY_ROLE_LABEL[actionMember.role]}</span>
            </div>
            {me?.role === 'leader' && actionMember.role !== 'leader' ? (
              <>
                <div className="family-role-picker">
                  {(['deputy', 'supervisor', 'member'] as FamilyRole[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      className={roleDraft === role ? 'on' : ''}
                      onClick={() => setRoleDraft(role)}
                    >
                      {FAMILY_ROLE_ICON[role]} {FAMILY_ROLE_LABEL[role]}
                    </button>
                  ))}
                </div>
                {roleDraft !== 'member' ? (
                  <div className="family-permission-list">
                    <span className="tiny muted">صلاحيات {FAMILY_ROLE_LABEL[roleDraft]}:</span>
                    {PERMISSIONS.map((permission) => (
                      <label key={permission.key} className="family-permission">
                        <input
                          type="checkbox"
                          checked={permissionDraft.includes(permission.key)}
                          onChange={(event) =>
                            setPermissionDraft((current) =>
                              event.target.checked
                                ? [...current, permission.key]
                                : current.filter((item) => item !== permission.key)
                            )
                          }
                        />
                        <span>{permission.label}</span>
                      </label>
                    ))}
                  </div>
                ) : null}
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api(`/families/${id}/role`, {
                          method: 'POST',
                          body: {
                            userId: actionMember.id,
                            role: roleDraft,
                            permissions: roleDraft === 'member' ? [] : permissionDraft,
                          },
                        }),
                      'تم تحديث الرتبة'
                    ).then(() => setActionMember(null))
                  }
                >
                  حفظ الرتبة والصلاحيات
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api(`/families/${id}/transfer`, { method: 'POST', body: { userId: actionMember.id } }),
                      'انتقلت القيادة'
                    ).then(() => setActionMember(null))
                  }
                >
                  <Icon name="star" size={14} /> نقل قيادة العائلة إليه
                </button>
              </>
            ) : null}
            {me?.canManageMembers && actionMember.role !== 'leader' ? (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api(`/families/${id}/kick`, { method: 'POST', body: { userId: actionMember.id } }),
                      'تم إخراج العضو'
                    ).then(() => setActionMember(null))
                  }
                >
                  طرد من العائلة
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-block"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api(`/families/${id}/kick`, {
                          method: 'POST',
                          body: { userId: actionMember.id, ban: true },
                        }),
                      'تم حظر العضو'
                    ).then(() => setActionMember(null))
                  }
                >
                  طرد وحظر طلباته
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </AppShell>
  );
}
