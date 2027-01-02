import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, useToast } from '../../lib/ui';
import { AdminCard, Field, Table } from './shared';

interface PermissionItem {
  key: string;
  label: string;
  group: string;
  section: string;
  parent?: string;
  hint?: string;
}

interface PermissionGroupRow {
  key: string;
  label: string;
  hint: string;
  memberDefault?: boolean;
}

interface PresetRow {
  key: string;
  label: string;
  hint: string;
  group: string;
  permissions: string[];
}

interface FunctionRow {
  id: string;
  key: string;
  nameAr: string;
  nameEn: string;
  icon: string;
  url: string;
  permission: string | null;
  kind: string;
  sortOrder: number;
  isActive: boolean;
}

interface GrantRow {
  id: string;
  actorName: string;
  permission: string;
  action: 'grant' | 'revoke';
  createdAt: string;
  targetName: string | null;
  targetDisplay: string | null;
}

interface UserPermissions {
  user: { id: string; username: string; displayName: string };
  direct: string[];
  effective: string[];
  rank: { nameAr: string; nameEn: string } | null;
}

const ICONS = [
  'sparkle',
  'shield',
  'users',
  'gift',
  'card',
  'star',
  'play',
  'game',
  'phone',
  'chat',
  'mic',
  'chart',
  'heart',
  'home',
  'package',
  'check',
];

/**
 * «الوظائف والصلاحيات» — 50 صلاحية في خمس فئات (عامة • موظفون رسميون • وكالات •
 * أدمن • سوبر أدمن). Grants/revokes an account's administrative permissions in
 * bulk or as a ready bundle (وكيل شحن، وكيل مضيفين…), and manages the profile's
 * function tiles. Every route is protected on the server (superadmin).
 */
export default function PermissionsTab() {
  const toast = useToast();
  const [catalog, setCatalog] = useState<PermissionItem[]>([]);
  const [groups, setGroups] = useState<PermissionGroupRow[]>([]);
  const [memberPermissions, setMemberPermissions] = useState<PermissionItem[]>([]);
  const [presets, setPresets] = useState<PresetRow[]>([]);
  const [group, setGroup] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<UserPermissions | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [functions, setFunctions] = useState<FunctionRow[]>([]);
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [form, setForm] = useState({
    nameAr: '',
    icon: 'sparkle',
    url: '/',
    permission: '',
    sortOrder: '400',
  });

  const loadFunctions = useCallback(async () => {
    const response = await api<{ functions: FunctionRow[] }>('/admin/profile-functions', { admin: true });
    setFunctions(response.functions);
  }, []);

  const loadGrants = useCallback(async () => {
    const response = await api<{ grants: GrantRow[] }>('/admin/permission-grants?limit=100', { admin: true });
    setGrants(response.grants);
  }, []);

  useEffect(() => {
    api<{
      permissions: PermissionItem[];
      groups?: PermissionGroupRow[];
      memberPermissions?: PermissionItem[];
      presets?: PresetRow[];
    }>('/admin/permissions/catalog', { admin: true })
      .then((response) => {
        setCatalog(response.permissions);
        setGroups(response.groups ?? []);
        setMemberPermissions(response.memberPermissions ?? []);
        setPresets(response.presets ?? []);
      })
      .catch((error: Error) => toast.push(error.message, 'error'));
    void loadFunctions().catch((error: Error) => toast.push(error.message, 'error'));
    void loadGrants().catch(() => null);
  }, [loadFunctions, loadGrants, toast]);

  const findUser = async () => {
    if (!search.trim()) return;
    setBusy(true);
    try {
      const response = await api<UserPermissions>(
        `/admin/users/${encodeURIComponent(search.trim())}/permissions`,
        { admin: true }
      );
      setTarget(response);
      setSelected(response.direct);
    } catch (error) {
      setTarget(null);
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const grant = async () => {
    if (!target || !selected.length) return;
    setBusy(true);
    try {
      const response = await api<{ direct: string[]; effective: string[] }>(
        `/admin/users/${target.user.id}/permissions`,
        { admin: true, method: 'POST', body: { permissions: selected } }
      );
      setTarget({ ...target, direct: response.direct, effective: response.effective });
      toast.push('تم منح الصلاحيات المحددة', 'success');
      void loadGrants();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!target || !selected.length) return;
    setBusy(true);
    try {
      let direct = target.direct;
      for (const permission of selected) {
        const response = await api<{ direct: string[]; effective: string[] }>(
          `/admin/users/${target.user.id}/permissions/${encodeURIComponent(permission)}`,
          { admin: true, method: 'DELETE' }
        );
        direct = response.direct;
      }
      setTarget({ ...target, direct });
      toast.push('تم سحب الصلاحيات المحددة', 'success');
      void loadGrants();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  /** A ready bundle: وكيل شحن، وكيل مضيفين، موظف رسمي، موظف وكالة، أدمن، سوبر أدمن. */
  const applyPreset = async (preset: PresetRow) => {
    if (!target) {
      toast.push('ابحث عن الحساب أولاً', 'error');
      return;
    }
    setBusy(true);
    try {
      const response = await api<{ direct: string[]; effective: string[]; label: string }>(
        `/admin/users/${target.user.id}/permissions/preset/${encodeURIComponent(preset.key)}`,
        { admin: true, method: 'POST' }
      );
      setTarget({ ...target, direct: response.direct, effective: response.effective });
      setSelected(response.direct);
      toast.push(`تم منح صلاحيات «${response.label}»`, 'success');
      void loadGrants();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleSelected = (key: string) =>
    setSelected((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    );

  const visible = useMemo(
    () => (group === 'all' ? catalog : catalog.filter((item) => item.group === group)),
    [catalog, group]
  );

  /** The catalog grouped into the five tiers, empty tiers dropped. */
  const tierBlocks = useMemo(() => {
    const order = groups.length ? groups.map((item) => item.key) : ['official', 'agency', 'admin', 'super'];
    return order
      .map((key) => {
        const meta = groups.find((item) => item.key === key);
        const items = visible.filter((item) => item.group === key);
        return {
          key,
          label: meta?.label ?? key,
          hint: meta?.hint ?? '',
          memberDefault: Boolean(meta?.memberDefault),
          items,
        };
      })
      .filter((block) => block.items.length > 0);
  }, [groups, visible]);

  const toggleTier = (items: PermissionItem[]) => {
    const keys = items.map((item) => item.key);
    const allOn = keys.every((key) => selected.includes(key));
    setSelected((current) =>
      allOn
        ? current.filter((key) => !keys.includes(key))
        : [...new Set([...current, ...keys])]
    );
  };

  const createFunction = async () => {
    if (!form.nameAr.trim()) {
      toast.push('اكتب اسم الوظيفة', 'error');
      return;
    }
    setBusy(true);
    try {
      await api('/admin/profile-functions', {
        admin: true,
        method: 'POST',
        body: {
          nameAr: form.nameAr.trim(),
          icon: form.icon,
          url: form.url.trim() || '/',
          permission: form.permission || null,
          sortOrder: Number(form.sortOrder) || 400,
        },
      });
      setForm({ nameAr: '', icon: 'sparkle', url: '/', permission: '', sortOrder: '400' });
      toast.push('تمت إضافة الوظيفة', 'success');
      await loadFunctions();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const patchFunction = async (id: string, changes: Record<string, unknown>) => {
    try {
      await api(`/admin/profile-functions/${id}`, { admin: true, method: 'PATCH', body: changes });
      await loadFunctions();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const removeFunction = async (row: FunctionRow) => {
    try {
      const response = await api<{ hidden?: boolean }>(`/admin/profile-functions/${row.id}`, {
        admin: true,
        method: 'DELETE',
      });
      toast.push(response.hidden ? 'تم إخفاء الوظيفة' : 'تم حذف الوظيفة', 'success');
      await loadFunctions();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  const labelOf = (key: string) =>
    catalog.find((item) => item.key === key)?.label ??
    memberPermissions.find((item) => item.key === key)?.label ??
    key;

  return (
    <div className="stack">
      <AdminCard
        title="صلاحيات المستخدم"
        subtitle="50 صلاحية بخمس فئات — ابحث برقم الحساب (ID) ثم امنح الحزمة الجاهزة أو الصلاحيات المحددة"
      >
        <div className="inline" style={{ gap: 8 }}>
          <input
            className="input grow"
            placeholder="رقم الحساب أو ID"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            dir="ltr"
          />
          <button className="btn btn-primary btn-sm" onClick={() => void findUser()} disabled={busy}>
            <Icon name="search" size={15} /> بحث
          </button>
        </div>

        {target ? (
          <>
            <div className="tiny muted">
              {target.user.displayName} — <span dir="ltr">#{target.user.username}</span>
              {target.rank ? ` • ${target.rank.nameAr}` : ''} •{' '}
              {target.effective.includes('*')
                ? 'كل الصلاحيات'
                : `${target.effective.length} صلاحية فعّالة`}
            </div>

            <div className="admin-perm-presets">
              {presets.map((preset) => (
                <button
                  key={preset.key}
                  className="btn btn-outline btn-sm"
                  onClick={() => void applyPreset(preset)}
                  disabled={busy}
                  title={preset.hint}
                >
                  <Icon name="check" size={14} /> {preset.label}
                </button>
              ))}
            </div>

            <div className="admin-perm-groups">
              <button
                className={`chip ${group === 'all' ? 'is-on' : ''}`}
                onClick={() => setGroup('all')}
              >
                الكل ({catalog.length})
              </button>
              {groups
                .filter((item) => !item.memberDefault)
                .map((item) => (
                  <button
                    key={item.key}
                    className={`chip ${group === item.key ? 'is-on' : ''}`}
                    onClick={() => setGroup(item.key)}
                  >
                    {item.label} ({catalog.filter((perm) => perm.group === item.key).length})
                  </button>
                ))}
            </div>

            {tierBlocks.map((block) => (
              <div key={block.key} className="admin-perm-tier">
                <div className="admin-perm-tier-head">
                  <div>
                    <strong>{block.label}</strong>
                    {block.hint ? <span className="tiny muted"> — {block.hint}</span> : null}
                  </div>
                  <button className="btn btn-ghost btn-xs" onClick={() => toggleTier(block.items)} disabled={busy}>
                    {block.items.every((item) => selected.includes(item.key)) ? 'إلغاء تحديد الفئة' : 'تحديد الفئة'}
                  </button>
                </div>
                <div className="admin-perm-grid">
                  {block.items.map((item) => (
                    <label
                      key={item.key}
                      className={`admin-perm-item${selected.includes(item.key) ? ' is-on' : ''}`}
                      title={item.hint ?? item.key}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(item.key)}
                        onChange={() => toggleSelected(item.key)}
                      />
                      <span>{item.label}</span>
                      {target.effective.includes('*') || target.effective.includes(item.key) ? (
                        <span className="tiny muted">فعّالة</span>
                      ) : null}
                    </label>
                  ))}
                </div>
              </div>
            ))}

            <div className="inline" style={{ gap: 8 }}>
              <button className="btn btn-primary btn-sm grow" onClick={() => void grant()} disabled={busy || !selected.length}>
                منح المحدد
              </button>
              <button className="btn btn-ghost btn-sm grow" onClick={() => void revoke()} disabled={busy || !selected.length}>
                سحب المحدد
              </button>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setSelected(catalog.map((item) => item.key))}
                disabled={busy}
              >
                تحديد الكل
              </button>
            </div>
          </>
        ) : (
          <div className="tiny muted">ابحث عن حساب لعرض صلاحياته ومنحها أو سحبها.</div>
        )}
      </AdminCard>

      {memberPermissions.length ? (
        <AdminCard
          title="الصلاحيات العامة — مفعّلة لكل الأعضاء"
          subtitle="لا تُمنح ولا تُسحب من هنا: كل حساب جديد يحملها تلقائياً، وسحبها يتم من الحماية الذكية"
        >
          <div className="admin-perm-grid">
            {memberPermissions.map((item) => (
              <span key={item.key} className="admin-perm-item is-on">
                <span>{item.label}</span>
                <span className="tiny muted">عامة</span>
              </span>
            ))}
          </div>
        </AdminCard>
      ) : null}

      <AdminCard title="إنشاء وظيفة جديدة" subtitle="اسم وأيقونة ورابط وترتيب — تظهر في قسم الوظائف شائعة الاستخدام">
        <div className="grid-2">
          <Field label="اسم الوظيفة">
            <input
              className="input"
              value={form.nameAr}
              onChange={(event) => setForm({ ...form, nameAr: event.target.value })}
            />
          </Field>
          <Field label="الأيقونة">
            <select
              className="select"
              value={form.icon}
              onChange={(event) => setForm({ ...form, icon: event.target.value })}
            >
              {ICONS.map((icon) => (
                <option key={icon} value={icon}>
                  {icon}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الرابط">
            <input
              className="input"
              value={form.url}
              onChange={(event) => setForm({ ...form, url: event.target.value })}
              dir="ltr"
              placeholder="/rooms"
            />
          </Field>
          <Field label="الصلاحية المطلوبة">
            <select
              className="select"
              value={form.permission}
              onChange={(event) => setForm({ ...form, permission: event.target.value })}
            >
              <option value="">لجميع المستخدمين</option>
              {groups
                .filter((item) => !item.memberDefault)
                .map((item) => (
                  <optgroup key={item.key} label={item.label}>
                    {catalog
                      .filter((perm) => perm.group === item.key)
                      .map((perm) => (
                        <option key={perm.key} value={perm.key}>
                          {perm.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
            </select>
          </Field>
          <Field label="الترتيب">
            <input
              className="input"
              type="number"
              value={form.sortOrder}
              onChange={(event) => setForm({ ...form, sortOrder: event.target.value })}
              dir="ltr"
            />
          </Field>
        </div>
        <button className="btn btn-primary btn-block" onClick={() => void createFunction()} disabled={busy}>
          <Icon name="plus" size={15} /> إضافة الوظيفة
        </button>
      </AdminCard>

      <AdminCard title="الوظائف الحالية" subtitle="أيقونة ثلاثية الأبعاد لكل وظيفة — الترتيب والإخفاء والتفعيل">
        <Table head={['الوظيفة', 'الرابط', 'الصلاحية', 'الترتيب', 'الحالة', '']}>
          {functions.map((row) => (
            <tr key={row.id}>
              <td>
                <span className="inline" style={{ gap: 6 }}>
                  <Icon name={row.icon} size={15} />
                  <input
                    className="input"
                    style={{ maxWidth: 150 }}
                    value={row.nameAr}
                    onChange={(event) =>
                      setFunctions((current) =>
                        current.map((item) =>
                          item.id === row.id ? { ...item, nameAr: event.target.value } : item
                        )
                      )
                    }
                    onBlur={() => void patchFunction(row.id, { nameAr: row.nameAr })}
                  />
                </span>
              </td>
              <td dir="ltr" className="tiny">
                {row.url}
              </td>
              <td className="tiny">{row.permission ? labelOf(row.permission) : 'الجميع'}</td>
              <td>
                <input
                  className="input"
                  style={{ width: 70 }}
                  type="number"
                  value={row.sortOrder}
                  onChange={(event) =>
                    setFunctions((current) =>
                      current.map((item) =>
                        item.id === row.id ? { ...item, sortOrder: Number(event.target.value) } : item
                      )
                    )
                  }
                  onBlur={() => void patchFunction(row.id, { sortOrder: row.sortOrder })}
                  dir="ltr"
                />
              </td>
              <td>
                <button
                  className={`btn btn-xs ${row.isActive ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => void patchFunction(row.id, { isActive: !row.isActive })}
                >
                  {row.isActive ? 'ظاهرة' : 'مخفية'}
                </button>
              </td>
              <td>
                <button className="btn btn-ghost btn-xs" onClick={() => void removeFunction(row)}>
                  {row.kind === 'builtin' ? 'إخفاء' : 'حذف'}
                </button>
              </td>
            </tr>
          ))}
        </Table>
      </AdminCard>

      <AdminCard title="سجل منح وسحب الصلاحيات" subtitle="آخر 100 عملية — من فعلها وعلى من">
        <Table head={['الوقت', 'المنفذ', 'المستخدم', 'الصلاحية', 'العملية']}>
          {grants.map((row) => (
            <tr key={row.id}>
              <td className="tiny">{new Date(row.createdAt).toLocaleString('ar-IQ')}</td>
              <td className="tiny">{row.actorName}</td>
              <td className="tiny">
                {row.targetDisplay ?? '—'}
                {row.targetName ? <span className="muted" dir="ltr"> #{row.targetName}</span> : null}
              </td>
              <td className="tiny">{labelOf(row.permission)}</td>
              <td className="tiny">{row.action === 'grant' ? 'منح' : 'سحب'}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>
    </div>
  );
}
