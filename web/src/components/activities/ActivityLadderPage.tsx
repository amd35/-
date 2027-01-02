import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Avatar, formatCoins, Spinner, useToast } from '../../lib/ui';
import { ActivityRankCard, type RankMember } from './ActivityRankCard';
import { ActivityLadder } from './ActivityLadder';
import { ActivityPageShell, SectionWindowNotice } from './ActivityPageShell';
import type { ActivityChest, ActivityPageResponse, ActivityState, LeaderRow } from './types';

const COPY = {
  recharge: {
    accent: 'rose' as const,
    icon: 'card',
    fallback: 'نشاط الشحن',
  },
  consumption: {
    accent: 'violet' as const,
    icon: 'gift',
    fallback: 'نشاط الاستهلاك',
  },
};

function toMembers(rows: LeaderRow[]): RankMember[] {
  return rows.map((row) => ({
    id: row.userId,
    displayName: row.displayName,
    username: row.username,
    avatarUrl: row.avatarUrl,
    value: row.total,
  }));
}

/**
 * One ladder activity page («نشاط الشحن» or «نشاط الاستهلاك»). It reads only its own
 * endpoint, so it never shows the other activity's chests, progress or ranking.
 */
export function ActivityLadderPage({ kind }: { kind: 'recharge' | 'consumption' }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { refresh } = useAuth();
  const [data, setData] = useState<ActivityPageResponse | null>(null);
  const [busyChest, setBusyChest] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(await api<ActivityPageResponse>(`/activities/${kind}`, { fresh: true }));
  }, [kind]);

  useEffect(() => {
    void load().catch((error) => toast.push((error as Error).message, 'error'));
  }, [load, toast]);

  const claim = async (chest: ActivityChest) => {
    setBusyChest(chest.id);
    try {
      const result = await api<{ granted: { name: string }[]; state: ActivityState }>(
        `/activities/chests/${chest.id}/claim`,
        { method: 'POST' }
      );
      setData((current) => (current ? { ...current, activity: result.state } : current));
      toast.push(
        result.granted.length
          ? `تم فتح ${chest.name} • ${result.granted.map((reward) => reward.name).join(' • ')}`
          : `تم فتح ${chest.name}`,
        'success'
      );
      await refresh();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBusyChest(null);
    }
  };

  if (!data) {
    return (
      <ActivityPageShell current={kind}>
        <Spinner label="جارٍ التحميل…" />
      </ActivityPageShell>
    );
  }

  const copy = COPY[kind];
  const members = toMembers(data.leaders);
  const extra = data.leaders.slice(3);

  return (
    <ActivityPageShell current={kind}>
      <SectionWindowNotice section={data.section} />

      <ActivityRankCard
        title={data.section.title || copy.fallback}
        subtitle={data.section.subtitle}
        imageUrl={data.section.imageUrl}
        unit={data.activity.unit}
        members={members}
        icon={copy.icon}
        accent={copy.accent}
        onOpen={(userId) => navigate(`/u/${userId}`)}
      />

      {extra.length ? (
        <section className="card">
          <h2 style={{ fontSize: 15, marginBottom: 8 }}>بقية الترتيب</h2>
          <div className="act-leaders">
            {extra.map((row) => (
              <div key={row.userId} className="act-leader" onClick={() => navigate(`/u/${row.userId}`)}>
                <span className="act-leader-rank">{row.rank}</span>
                <Avatar user={{ displayName: row.displayName, avatarUrl: row.avatarUrl }} size={30} />
                <span className="act-leader-name">{row.displayName}</span>
                <b>{formatCoins(row.total)}</b>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <ActivityLadder section={data.section} activity={data.activity} busyChest={busyChest} onClaim={claim} />
    </ActivityPageShell>
  );
}
