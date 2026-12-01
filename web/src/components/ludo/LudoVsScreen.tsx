import { Avatar, formatCoins, Icon } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import { LudoLogo } from './LudoLogo';
import { LUDO_COLOR_HEX, type LudoPlayer } from '../../lib/ludoTypes';

interface Props {
  players: LudoPlayer[];
  maxPlayers: number;
  meId: string | null;
  code: string | null;
  entryFee: number;
  prize: number;
  isHost: boolean;
  busy: boolean;
  onAddBot: () => void;
  onShare: () => void;
  onCopy: () => void;
  onLeave: () => void;
  onPlayer: (player: LudoPlayer) => void;
}

/** Gold coin stack of the reference match-up screen. */
function CoinPile() {
  return (
    <div className="lg-coins" aria-hidden="true">
      {Array.from({ length: 9 }, (_, index) => {
        const row = Math.floor(index / 3);
        const column = index % 3;
        return (
          <span
            key={index}
            className="lg-coin"
            style={{
              ['--i' as string]: index,
              insetInlineStart: `${20 + column * 40 + row * 9}px`,
              bottom: `${4 + row * 13}px`,
            }}
          />
        );
      })}
    </div>
  );
}

/**
 * The match-up screen: the wordmark and the dice badge above a gold pedestal of
 * coins, the two (or four) seats facing each other with a lit VS between them,
 * and the invite actions under the arena.
 */
export function LudoVsScreen({
  players,
  maxPlayers,
  meId,
  code,
  entryFee,
  prize,
  isHost,
  busy,
  onAddBot,
  onShare,
  onCopy,
  onLeave,
  onPlayer,
}: Props) {
  // Players arrive in seat order; the free seats of a half-filled table are the gaps.
  const seats = Array.from({ length: maxPlayers }, (_, index) => players[index] ?? null);
  const left = seats.filter((_, index) => index % 2 === 0);
  const right = seats.filter((_, index) => index % 2 === 1);
  const filled = players.length;

  const seatNode = (player: LudoPlayer | null, index: number) => {
    if (!player) {
      return (
        <div key={`empty-${index}`} className="lg-vs-seat empty">
          <span className="lg-vs-avatar empty">
            <Icon name="users" size={20} />
          </span>
          <b className="lg-vs-name">مقعد فارغ</b>
          <span className="lg-vs-hint">بانتظار لاعب…</span>
        </div>
      );
    }
    const mine = player.userId === meId;
    return (
      <div
        key={player.userId}
        className={`lg-vs-seat ${mine ? 'mine' : ''}`}
        style={{ ['--seat' as string]: LUDO_COLOR_HEX[player.color] }}
      >
        <button
          type="button"
          className="lg-vs-avatar"
          onClick={() => (player.isBot ? undefined : onPlayer(player))}
          aria-label={player.isBot ? `${player.displayName} لاعب آلي` : `بيانات ${player.displayName}`}
          disabled={player.isBot}
        >
          <span className="lg-vs-flame" aria-hidden="true" />
          <Avatar user={{ displayName: player.displayName, avatarUrl: player.avatarUrl }} size={64} />
          <span className="lg-vs-ring" aria-hidden="true" />
        </button>
        <b className="lg-vs-name">{player.displayName}</b>
        <span className="lg-vs-hint">
          {player.isBot ? 'لاعب آلي' : mine ? 'أنت' : player.isHost ? 'المضيف' : 'لاعب'}
        </span>
      </div>
    );
  };

  return (
    <section className="lg-vs" dir="rtl">
      <div className="lg-vs-head">
        <LudoLogo className="lg-vs-logo" />
        <span className="lg-vs-count">
          <span className="lg-vs-die" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <i key={index} />
            ))}
          </span>
          <b>{filled}</b>/{maxPlayers}
        </span>
      </div>

      <div className="lg-pedestal">
        <span className="lg-pedestal-row">
          الجائزة <b>{prize > 0 ? formatCoins(prize) : 'مجاناً'}</b>
          {prize > 0 ? <CurrencyIcon code="GOLD" size={14} /> : null}
        </span>
        <div className="lg-pedestal-top">
          <span className="lg-pedestal-glow" aria-hidden="true" />
          <CoinPile />
        </div>
        <span className="lg-pedestal-base" aria-hidden="true" />
        <span className="lg-pedestal-row">
          عملات الدخول{' '}
          <b>{entryFee > 0 ? formatCoins(entryFee) : 'مجاناً'}</b>
          {entryFee > 0 ? <CurrencyIcon code="GOLD" size={14} /> : null}
        </span>
      </div>

      <div className="lg-arena">
        <div className="lg-arena-side">{left.map((player, index) => seatNode(player, index * 2))}</div>
        <span className="lg-vs-mark" aria-hidden="true">
          <i className="lg-vs-spark a" />
          <i className="lg-vs-spark b" />
          VS
        </span>
        <div className="lg-arena-side">{right.map((player, index) => seatNode(player, index * 2 + 1))}</div>
      </div>

      <div className="lg-vs-foot">
        {code ? (
          <button type="button" className="lg-code" onClick={onCopy}>
            <span>كود الغرفة</span>
            <b>{code}</b>
            <Icon name="copy" size={14} />
          </button>
        ) : (
          <span className="lg-vs-note">غرفة عامة — تظهر لكل اللاعبين في ساحة اللودو</span>
        )}
        <div className="lg-vs-actions">
          <button type="button" className="lg-chip" onClick={onShare}>
            <Icon name="copy" size={14} /> نسخ دعوة صديق
          </button>
          {isHost && entryFee === 0 && filled < maxPlayers ? (
            <button type="button" className="lg-chip gold" disabled={busy} onClick={onAddBot}>
              <Icon name="sparkle" size={14} /> لاعب آلي
            </button>
          ) : null}
          <button type="button" className="lg-chip danger" onClick={onLeave}>
            <Icon name="close" size={14} /> خروج
          </button>
        </div>
        <span className="lg-vs-note">تبدأ المباراة تلقائياً عند اكتمال المقاعد — الرسوم تُخصم حينها فقط.</span>
      </div>
    </section>
  );
}
