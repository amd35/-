import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, useToast } from '../../lib/ui';
import { AdminCard, Field, Table } from './shared';

interface PermissionItem {
  key: string;
  label: string;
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
 * «الوظائف والصلاحيات» — grants/revokes an account's administrative permissions
 * and manages the profile's function tiles. Every route is protected on the
 * server (superadmin), so this screen is only a convenience.
 */
export default function PermissionsTab() {
  const toast = useToast();
  const [catalog, setCatalog] = useState<PermissionItem[]>([]);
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
    api<{ permissions: PermissionItem[] }>('/admin/permissions/catalog', { admin: true })
      .then((response) => setCatalog(response.permissions))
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
      const response = await api<{ direct: string[] }>(`/admin/users/${target.user.id}/permissions`, {
        admin: true,
        method: 'POST',
        body: { permissions: selected },
      });
      setTarget({ ...target, direct: response.direct });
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
        const response = await api<{ direct: string[] }>(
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

  const toggleSelected = (key: string) =>
    setSelected((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
    );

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

  return (
    <div className="stack">
      <AdminCard title="صلاحيات المستخدم" subtitle="ابحث برقم الحساب (ID) أو الاسم، ثم امنح أو اسحب عدة صلاحيات دفعة واحدة">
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
              {target.rank ? ` • ${target.rank.nameAr}` : ''}
            </div>
            <div className="admin-perm-grid">
              {catalog.map((item) => (
                <label key={item.key} className={`admin-perm-item${selected.includes(item.key) ? ' is-on' : ''}`}>
                  <input
                    type="checkbox"
                    checked={selected.includes(item.key)}
                    onChange={() => toggleSelected(item.key)}
                  />
                  <span>{item.label}</span>
                  {target.effective.includes(item.key) || target.effective.includes('*') ? (
                    <span className="tiny muted">فعّالة</span>
                  ) : null}
                </label>
              ))}
            </div>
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
              {catalog.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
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
              <td className="tiny">
                {row.permission ? catalog.find((item) => item.key === row.permission)?.label ?? row.permission : 'الجميع'}
              </td>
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
              <td className="tiny">{catalog.find((item) => item.key === row.permission)?.label ?? row.permission}</td>
              <td className="tiny">{row.action === 'grant' ? 'منح' : 'سحب'}</td>
            </tr>
          ))}
        </Table>
      </AdminCard>
    </div>
  );
}
