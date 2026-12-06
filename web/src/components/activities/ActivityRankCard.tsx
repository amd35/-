import type { ReactNode } from 'react';
import { assetUrl } from '../../lib/api';
import { Avatar, formatCoins, Icon } from '../../lib/ui';

export interface RankMember {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  value: number;
}

const MEDALS = ['🥇', '🥈', '🥉'];
/** Left = second, centre = first (bigger), right = third. */
const COLUMNS: Array<{ rank: 1 | 2 | 3; index: number }> = [
  { rank: 2, index: 1 },
  { rank: 1, index: 0 },
  { rank: 3, index: 2 },
];

/**
 * One activity ranking card: its own artwork, name and the top three members on a
 * crowning podium. Every card reads its own leaderboard, so recharge, spending and
 * the rankings board never share a total.
 */
export function ActivityRankCard({
  title,
  subtitle,
  imageUrl,
  unit,
  members,
  icon,
  accent,
  onOpen,
  children,
}: {
  title: string;
  subtitle?: string;
  imageUrl: string | null;
  unit: string;
  members: RankMember[];
  icon: string;
  accent: 'gold' | 'rose' | 'violet';
  onOpen: (userId: string) => void;
  children?: ReactNode;
}) {
  return (
    <section className={`act-rank accent-${accent}`}>
      {imageUrl ? <img className="act-rank-bg" src={assetUrl(imageUrl)} alt="" /> : null}
      <span className="act-rank-shine" aria-hidden="true" />
      <header className="act-rank-head">
        <span className="act-rank-icon">
          <Icon name={icon} size={16} />
        </span>
        <div className="act-rank-titles">
          <h3>{title}</h3>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
      </header>
      {children ? <div className="act-rank-extra">{children}</div> : null}

      <div className="act-podium">
        {COLUMNS.map(({ rank, index }) => {
          const member = members[index];
          if (!member) {
            return (
              <div key={`empty-${rank}`} className={`act-podium-slot rank-${rank} empty`}>
                <span className="act-podium-medal" aria-hidden="true">
                  {MEDALS[rank - 1]}
                </span>
                <span className="act-podium-avatar">
                  <Icon name="user" size={rank === 1 ? 26 : 20} />
                </span>
                <span className="act-podium-name">—</span>
                <span className="act-podium-block" aria-hidden="true">
                  <span className="act-podium-num">{rank}</span>
                </span>
              </div>
            );
          }
          return (
            <button
              key={member.id}
              type="button"
              className={`act-podium-slot rank-${rank}`}
              onClick={() => onOpen(member.id)}
            >
              <span className="act-podium-medal" aria-hidden="true">
                {MEDALS[rank - 1]}
              </span>
              <span className="act-podium-avatar">
                <Avatar
                  user={{ displayName: member.displayName, avatarUrl: member.avatarUrl }}
                  size={rank === 1 ? 76 : 56}
                />
                {rank === 1 ? (
                  <span className="act-podium-crown" aria-hidden="true">
                    👑
                  </span>
                ) : null}
              </span>
              <span className="act-podium-name">{member.displayName}</span>
              <span className="act-podium-id">ID {member.username || '—'}</span>
              <span className="act-podium-value">
                {formatCoins(member.value)} <em>{unit}</em>
              </span>
              <span className="act-podium-block" aria-hidden="true">
                <span className="act-podium-num">{rank}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
