import { useNavigate } from 'react-router-dom';
import { Avatar, formatCoinsCompact, Icon } from '../../lib/ui';
import type { HomeBoard } from './types';

const BOARD_ICON: Record<string, string> = {
  lovers: 'heart',
  honor: 'crown',
  players: 'game',
};

/**
 * «بطاقات الترتيب»: the three cards side by side. Every row is a real member
 * read from the ledger boards (`/api/leaderboards/home`) — nothing is stored or
 * written by hand, so the top three is always the current top three.
 */
export function HomeRankCards({ boards }: { boards: HomeBoard[] }) {
  const navigate = useNavigate();
  if (!boards.length) return null;

  return (
    <div className="hp-ranks">
      {boards.map((board) => (
        <section key={board.key} className="hp-rank" aria-label={board.label}>
          <div className="hp-rank-head">
            <Icon name={BOARD_ICON[board.key] ?? 'star'} size={12} />
            <span>{board.label}</span>
          </div>
          <div className="hp-rank-list">
            {board.entries.length === 0 ? (
              <div className="hp-rank-empty">لا يوجد بعد</div>
            ) : (
              board.entries.slice(0, 3).map((entry) => (
                <div
                  key={entry.id}
                  className="hp-rank-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/u/${entry.id}`)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') navigate(`/u/${entry.id}`);
                  }}
                >
                  <span className={`hp-rank-num is-${entry.rank}`}>{entry.rank}</span>
                  <Avatar user={{ displayName: entry.displayName, avatarUrl: entry.avatarUrl }} size={22} />
                  <span className="hp-rank-name">{entry.displayName}</span>
                  <span className="hp-rank-val">{formatCoinsCompact(entry.value)}</span>
                </div>
              ))
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
