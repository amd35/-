import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, assetUrl } from '../../lib/api';
import { Avatar, formatCoinsCompact, Icon } from '../../lib/ui';
import '../../home-activities.css';

interface LeaderRow {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  total: number;
}

interface SupporterRow {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  diamonds: number;
}

interface SectionInfo {
  key: string;
  title: string;
  imageUrl: string | null;
}

interface ActivitiesResponse {
  recharge: { unit: string };
  consumption: { unit: string };
  topRecharge: LeaderRow[];
  topConsumption: LeaderRow[];
  sections: SectionInfo[];
}

interface RankMember {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  value: number;
}

/** Podium reading order: second on the left, first in the middle, third on the right. */
const PODIUM_ORDER = [1, 0, 2];

function Podium({ members, unit }: { members: RankMember[]; unit: string }) {
  return (
    <div className="home-act-podium">
      {PODIUM_ORDER.map((index) => {
        const member = members[index];
        const rank = index + 1;
        return (
          <div key={rank} className={`home-act-slot rank-${rank}${member ? '' : ' empty'}`}>
            <span className="home-act-avatar">
              <Avatar
                user={member ? { displayName: member.displayName, avatarUrl: member.avatarUrl } : null}
                size={rank === 1 ? 34 : 28}
              />
              <span className="home-act-num">{rank}</span>
            </span>
            <span className="home-act-name">{member?.displayName || '—'}</span>
            <span className="home-act-id">ID {member?.username || '—'}</span>
            <span className="home-act-value">{member ? formatCoinsCompact(member.value) : '0'}</span>
            <span className="home-act-unit">{unit}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The three activities on the home page, side by side: recharge, consumption and
 * the rankings board. Each card carries its own artwork/icon and its own real top
 * three, and opens only that activity.
 */
export function HomeActivityRow() {
  const navigate = useNavigate();
  const [data, setData] = useState<ActivitiesResponse | null>(null);
  const [supporters, setSupporters] = useState<RankMember[]>([]);

  useEffect(() => {
    api<ActivitiesResponse>('/activities')
      .then(setData)
      .catch(() => undefined);
    api<{ supporters: SupporterRow[] }>('/leaderboards/supporters?period=all')
      .then((response) =>
        setSupporters(
          (response.supporters ?? []).slice(0, 3).map((row) => ({
            id: row.id,
            displayName: row.displayName,
            username: row.username,
            avatarUrl: row.avatarUrl,
            value: row.diamonds,
          }))
        )
      )
      .catch(() => undefined);
  }, []);

  const sections = new Map((data?.sections ?? []).map((section) => [section.key, section]));
  const toMembers = (rows?: LeaderRow[]): RankMember[] =>
    (rows ?? []).map((row) => ({
      id: row.userId,
      displayName: row.displayName,
      username: row.username,
      avatarUrl: row.avatarUrl,
      value: row.total,
    }));

  const cards = [
    {
      key: 'recharge',
      title: 'نشاط الشحن',
      icon: 'card',
      accent: 'gold',
      unit: data?.recharge.unit || 'كونز',
      members: toMembers(data?.topRecharge),
      to: '/activities?tab=recharge',
    },
    {
      key: 'consumption',
      title: 'نشاط الاستهلاك',
      icon: 'gift',
      accent: 'rose',
      unit: data?.consumption.unit || 'كونز',
      members: toMembers(data?.topConsumption),
      to: '/activities?tab=consumption',
    },
    {
      key: 'leaderboards',
      title: 'التصنيفات والترتيب',
      icon: 'chart',
      accent: 'violet',
      unit: 'ماسة داعمة',
      members: supporters,
      to: '/leaderboards',
    },
  ];

  return (
    <div className="home-act-row">
      {cards.map((card) => {
        const art = sections.get(card.key)?.imageUrl;
        return (
          <article key={card.key} className={`home-act accent-${card.accent}`}>
            <button type="button" className="home-act-head" onClick={() => navigate(card.to)}>
              {art ? (
                <img className="home-act-art" src={assetUrl(art)} alt="" loading="lazy" />
              ) : (
                <span className="home-act-scene" aria-hidden="true">
                  <Icon name={card.icon} size={64} />
                </span>
              )}
              <span className="home-act-icon">
                <Icon name={card.icon} size={15} />
              </span>
              <b className="home-act-title">{card.title}</b>
            </button>
            <Podium members={card.members} unit={card.unit} />
          </article>
        );
      })}
    </div>
  );
}
