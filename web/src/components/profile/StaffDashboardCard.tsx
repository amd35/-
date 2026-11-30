import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { formatCoins, Icon } from '../../lib/ui';
import { RankBadge, rankName, type RankInfo } from '../RankBadge';
import './staffDashboard.css';

/**
 * «لوحة الموظف» — the personal dashboard every staff member (agent, support,
 * supervisor, super admin…) sees in their own profile. One tile per permission
 * their rank carries, each opening the dedicated tool inside the staff or agent
 * panel. The tiles are a shortcut only: every route re-checks the permission on
 * the server.
 */

interface StaffSections {
  tickets: boolean;
  users: boolean;
  moderate: boolean;
  rooms: boolean;
  orders: boolean;
  ranks: boolean;
  boxes: boolean;
  balances: boolean;
  agent: boolean;
}

interface StaffMe {
  staff: boolean;
  rank: RankInfo | null;
  permissions: string[];
  sections: StaffSections | null;
  stats: {
    openTickets: number;
    unreadTickets: number;
    todayTickets: number;
    totalUsers: number;
    bannedUsers: number;
    activeRooms: number;
    pendingOrders: number;
  } | null;
}

interface Tile {
  key: string;
  label: string;
  hint: string;
  icon: string;
  to: string;
  count?: number;
}

export function StaffDashboardCard() {
  const { me } = useAuth();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const ar = lang === 'ar';
  const [staff, setStaff] = useState<StaffMe | null>(null);

  const hasStaffPanel = (me?.staffPermissions?.length ?? 0) > 0;

  useEffect(() => {
    if (!hasStaffPanel) return;
    let alive = true;
    api<StaffMe>('/staff/me')
      .then((response) => {
        if (alive) setStaff(response);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [hasStaffPanel]);

  if (!me) return null;

  const agent = me.agent?.status === 'active' ? me.agent : null;
  const isAdmin = Boolean(me.user.isAdmin);
  const sections = staff?.sections ?? null;
  const stats = staff?.stats ?? null;

  if (!sections && !agent && !isAdmin) return null;

  const tiles: Tile[] = [];
  if (sections?.tickets) {
    tiles.push({
      key: 'tickets',
      label: ar ? 'الدعم والشكاوى' : 'Support inbox',
      hint: ar ? 'بلاغات ومحادثات الأعضاء' : 'Member tickets',
      icon: 'chat',
      to: '/staff?tab=tickets',
      count: stats?.openTickets,
    });
  }
  if (sections?.users) {
    tiles.push({
      key: 'users',
      label: ar ? 'المستخدمون' : 'Users',
      hint: ar ? 'بحث وتفعيل وحظر' : 'Search and moderation',
      icon: 'users',
      to: '/staff?tab=users',
      count: stats?.totalUsers,
    });
  }
  if (sections?.balances) {
    tiles.push({
      key: 'balances',
      label: ar ? 'اشحن المستخدم الآن' : 'Charge a member',
      hint: ar ? 'كونز وذهب وفاصوليا' : 'Coins, gold, beans',
      icon: 'wallet',
      to: '/staff?tab=balances',
    });
  }
  if (sections?.ranks) {
    tiles.push({
      key: 'ranks',
      label: ar ? 'الرتب والصلاحيات' : 'Ranks',
      hint: ar ? 'منح وسحب الرتب' : 'Grant and revoke',
      icon: 'shield',
      to: '/staff?tab=ranks',
    });
  }
  if (sections?.boxes) {
    tiles.push({
      key: 'boxes',
      label: ar ? 'البوكسات اليومية' : 'Daily boxes',
      hint: ar ? 'هدايا الأعضاء اليومية' : 'Daily member rewards',
      icon: 'package',
      to: '/staff?tab=boxes',
    });
  }
  if (sections?.rooms) {
    tiles.push({
      key: 'rooms',
      label: ar ? 'إدارة الغرف' : 'Rooms',
      hint: ar ? 'تفعيل وإخفاء الغرف' : 'Activate and hide',
      icon: 'home',
      to: '/staff?tab=rooms',
      count: stats?.activeRooms,
    });
  }
  if (sections?.orders) {
    tiles.push({
      key: 'orders',
      label: ar ? 'طلبات الشحن' : 'Recharge orders',
      hint: ar ? 'متابعة عمليات الدفع' : 'Payment follow-up',
      icon: 'card',
      to: '/staff?tab=orders',
      count: stats?.pendingOrders,
    });
  }
  if (agent) {
    tiles.push({
      key: 'agent-send',
      label: ar ? 'إرسال سريع' : 'Quick send',
      hint: ar ? 'أيدي المستخدم + العدد' : 'Account ID + amount',
      icon: 'send',
      to: '/agent?focus=send',
    });
    tiles.push({
      key: 'agent-recharge',
      label: ar ? 'شحن باقة' : 'Recharge a package',
      hint: ar ? 'شحن مستخدم بباقة معتمدة' : 'Charge a member',
      icon: 'package',
      to: '/agent?focus=recharge',
    });
    tiles.push({
      key: 'agent-requests',
      label: ar ? 'طلبات العملاء' : 'Customer requests',
      hint: ar ? 'قبول أو رفض الطلب' : 'Accept or reject',
      icon: 'bell',
      to: '/agent?focus=requests',
    });
  }
  // A rank may carry the agent permission before an agency is opened for it.
  if (sections?.agent && !agent && !(staff?.permissions ?? []).includes('*')) {
    tiles.push({
      key: 'agent-panel',
      label: ar ? 'لوحة الوكيل' : 'Agent panel',
      hint: ar ? 'الشحن المباشر وأرصدة الوكالة' : 'Direct recharge and agency stock',
      icon: 'shield',
      to: '/staff?tab=agent',
    });
  }
  if (isAdmin) {
    tiles.push({
      key: 'admin',
      label: ar ? 'لوحة الأدمن' : 'Admin panel',
      hint: ar ? 'كل أدوات الإدارة' : 'All admin tools',
      icon: 'chart',
      to: '/admin',
    });
  }
  if (!tiles.length) return null;

  const role = staff?.rank
    ? rankName(staff.rank, ar ? 'ar' : 'en')
    : agent
      ? ar
        ? 'وكيل شحن رسمي'
        : 'Official recharge agent'
      : ar
        ? 'الأدمن العام'
        : 'General admin';

  const chips: { label: string; value: string }[] = [];
  if (sections?.tickets) {
    chips.push({
      label: ar ? 'بلاغات مفتوحة' : 'Open tickets',
      value: formatCoins(stats?.openTickets ?? 0),
    });
  }
  if (sections?.orders) {
    chips.push({
      label: ar ? 'شحن معلّق' : 'Pending orders',
      value: formatCoins(stats?.pendingOrders ?? 0),
    });
  }
  if (agent) {
    chips.push({ label: ar ? 'رصيد اللوحة' : 'Panel stock', value: formatCoins(agent.coinsBalance) });
    chips.push({ label: ar ? 'أرباح مستحقة' : 'Due commission', value: formatCoins(agent.dueCommission) });
  }
  if (!agent && sections?.users) {
    chips.push({
      label: ar ? 'المستخدمون' : 'Users',
      value: formatCoins(stats?.totalUsers ?? 0),
    });
  }

  return (
    <section className="sd-card">
      <header className="sd-head">
        <div className="sd-head-id">
          <span className="sd-eyebrow">{ar ? 'لوحة الموظف' : 'Staff dashboard'}</span>
          <span className="sd-role">
            {staff?.rank ? <RankBadge rank={staff.rank} size={22} /> : null}
            {role}
          </span>
          {staff?.rank?.jobTitle ? <span className="sd-job">{staff.rank.jobTitle}</span> : null}
        </div>
        {hasStaffPanel ? (
          <button
            className="btn btn-ghost btn-xs"
            onClick={() => navigate('/staff')}
          >
            {ar ? 'اللوحة الكاملة' : 'Full panel'}
            <Icon name="arrowLeft" size={13} />
          </button>
        ) : null}
      </header>

      {chips.length ? (
        <div className="sd-stats">
          {chips.slice(0, 4).map((chip) => (
            <div key={chip.label} className="sd-stat">
              <b>{chip.value}</b>
              <span>{chip.label}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="sd-grid">
        {tiles.map((tile) => (
          <button key={tile.key} className="sd-tile" onClick={() => navigate(tile.to)}>
            <span className="sd-tile-icon">
              <Icon name={tile.icon} size={17} />
            </span>
            <span className="sd-tile-main">
              <span className="sd-tile-label">{tile.label}</span>
              <span className="sd-tile-hint">{tile.hint}</span>
            </span>
            {typeof tile.count === 'number' && tile.count > 0 ? (
              <span className="sd-tile-count">{formatCoins(tile.count)}</span>
            ) : null}
          </button>
        ))}
      </div>
    </section>
  );
}
