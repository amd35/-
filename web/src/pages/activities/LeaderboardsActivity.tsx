import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../../lib/api';
import { Avatar, formatCoins, Icon, Spinner, useToast } from '../../lib/ui';
import { ActivityRankCard } from '../../components/activities/ActivityRankCard';
import { ActivityPageShell, SectionWindowNotice } from '../../components/activities/ActivityPageShell';
import type { LeaderboardsResponse } from '../../components/activities/types';

/**
 * «التصنيفات والترتيب» — its own route. It reads the live boards (supporters and
 * rooms) computed from the real ledgers, never the recharge/consumption ladders.
 */
export default function LeaderboardsActivity() {
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<LeaderboardsResponse | null>(null);

  useEffect(() => {
    api<LeaderboardsResponse>('/activities/leaderboards', { fresh: true })
      .then(setData)
      .catch((error) => toast.push((error as Error).message, 'error'));
  }, [toast]);

  if (!data) {
    return (
      <ActivityPageShell current="leaderboards">
        <Spinner label="جارٍ تحميل الترتيب…" />
      </ActivityPageShell>
    );
  }

  const supporters = data.supporters.map((row) => ({
    id: row.id,
    displayName: row.displayName,
    username: row.username,
    avatarUrl: row.avatarUrl,
    value: row.diamonds,
  }));

  return (
    <ActivityPageShell current="leaderboards">
      <SectionWindowNotice section={data.section} />

      <ActivityRankCard
        title={data.section.title || 'التصنيفات والترتيب'}
        subtitle={data.section.subtitle || 'أفضل الداعمين وأقوى الغرف'}
        imageUrl={data.section.imageUrl}
        unit="ماسة داعمة"
        members={supporters}
        icon="chart"
        accent="violet"
        onOpen={(userId) => navigate(`/u/${userId}`)}
      >
        <div className="act-total">
          <span className="tiny muted">إجمالي الماس الداعم</span>
          <b>{formatCoins(data.totals.diamonds)}</b>
        </div>
      </ActivityRankCard>

      <section className="card">
        <h2 style={{ fontSize: 15, marginBottom: 8 }}>أفضل الداعمين</h2>
        <div className="act-leaders">
          {data.supporters.map((leader) => (
            <div
              key={leader.id}
              className={`act-leader${leader.rank <= 3 ? ` top-${leader.rank}` : ''}`}
              onClick={() => navigate(`/u/${leader.id}`)}
            >
              <span className="act-leader-rank">{leader.rank}</span>
              <Avatar user={{ displayName: leader.displayName, avatarUrl: leader.avatarUrl }} size={30} />
              <span className="act-leader-name">{leader.displayName}</span>
              <b>{formatCoins(leader.diamonds)}</b>
            </div>
          ))}
        </div>
        {!data.supporters.length ? <span className="tiny muted">لا يوجد ترتيب بعد</span> : null}
      </section>

      <section className="card">
        <h2 style={{ fontSize: 15, marginBottom: 8 }}>أقوى الغرف</h2>
        <div className="act-leaders">
          {data.rooms.map((room) => (
            <div
              key={room.id}
              className={`act-leader${room.rank <= 3 ? ` top-${room.rank}` : ''}`}
              onClick={() => navigate(`/rooms/${room.id}`)}
            >
              <span className="act-leader-rank">{room.rank}</span>
              {room.avatarUrl || room.coverUrl ? (
                <img
                  className="act-board-thumb"
                  src={assetUrl(room.avatarUrl || room.coverUrl || '')}
                  alt=""
                />
              ) : (
                <span className="act-board-thumb act-board-thumb-empty" aria-hidden="true">
                  <Icon name="mic" size={14} />
                </span>
              )}
              <span className="act-leader-name">
                {room.name} <span className="tiny muted">• {room.members} عضو</span>
              </span>
              <b>{formatCoins(room.diamonds)}</b>
            </div>
          ))}
        </div>
        {!data.rooms.length ? <span className="tiny muted">لا توجد غرف بعد</span> : null}
      </section>
    </ActivityPageShell>
  );
}
