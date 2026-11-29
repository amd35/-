import { useCallback, useEffect, useState } from 'react';
import { api, assetUrl } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { Avatar, formatCoins, Icon, Sheet, Spinner, useToast } from '../../lib/ui';

interface WagerGame {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  entryFee: number;
  jackpot: number;
  accent: string;
}

interface WagerWinner {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  total: number;
}

interface WagerFeedEntry {
  id: string;
  gameSlug: string;
  gameNameAr: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  outcome: 'win' | 'lose' | 'jackpot';
  entryFee: number;
  multiplier: number;
  payout: number;
  detail: Record<string, unknown>;
  createdAt: string;
  isMe: boolean;
}

interface Catalog {
  games: WagerGame[];
  winners: WagerWinner[];
  feed: WagerFeedEntry[];
}

interface PlayResult {
  id: string;
  gameSlug: string;
  gameNameAr: string;
  outcome: 'win' | 'lose' | 'jackpot';
  entryFee: number;
  multiplier: number;
  payout: number;
  balance: number;
  detail: Record<string, unknown>;
  jackpot: number;
  createdAt: string;
}

/** Each game's own artwork: a scene drawn in the app's neon/gold identity. */
const ART: Record<string, { mark: string; symbols: string[] }> = {
  jackpot: { mark: '🍒', symbols: ['🍒', '🍋', '🍇', '7️⃣'] },
  'luck-roulette': { mark: '🎡', symbols: ['🎡', '✦', '✧', '★'] },
  dice: { mark: '🎲', symbols: ['⚀', '⚂', '⚄', '⚅'] },
  'luck-box': { mark: '🎁', symbols: ['🎁', '💎', '✨', '👑'] },
  cards: { mark: '🃏', symbols: ['🂡', '🂱', '🃏', '♠'] },
};

function artFor(slug: string) {
  return ART[slug] ?? ART.jackpot;
}

/** One result line: who played, on which game, and what it paid. */
function FeedRow({ entry }: { entry: WagerFeedEntry }) {
  return (
    <li className={`wager-feed-row ${entry.outcome}`}>
      <Avatar user={{ displayName: entry.displayName, avatarUrl: entry.avatarUrl }} size={26} />
      <span className="wager-feed-name">
        {entry.isMe ? 'أنت' : entry.displayName}
        <em>{entry.gameNameAr}</em>
      </span>
      <b dir="ltr">
        {entry.outcome === 'lose' ? `-${formatCoins(entry.entryFee)}` : `+${formatCoins(entry.payout)}`}
      </b>
    </li>
  );
}

/**
 * «ألعاب الرهن» inside the voice room: five collective games paid from the
 * diamond wallet. The server draws every result, so nothing here decides a win.
 */
export function WagerGamesSheet({
  open,
  onClose,
  roomId,
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
}) {
  const toast = useToast();
  const { on } = useRealtime();
  const [data, setData] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<PlayResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setResult(null);
    api<Catalog>(`/wager?roomId=${encodeURIComponent(roomId)}`)
      .then(setData)
      .catch((error: Error) => toast.push(error.message, 'error'))
      .finally(() => setLoading(false));
  }, [open, roomId, toast]);

  // Other players' rounds arrive live, so the room's feed stays current.
  useEffect(
    () =>
      on('room_wager', (payload) => {
        const entry = payload as unknown as WagerFeedEntry & { userId?: string; jackpot?: number };
        if (!entry?.id) return;
        setData((current) =>
          current
            ? {
                ...current,
                feed: [...current.feed, { ...entry, isMe: false }].slice(-20),
                games: current.games.map((game) =>
                  game.slug === entry.gameSlug ? { ...game, jackpot: Number(entry.jackpot ?? game.jackpot) } : game
                ),
              }
            : current
        );
      }),
    [on]
  );

  const play = useCallback(
    async (game: WagerGame) => {
      setPlaying(true);
      try {
        const response = await api<PlayResult>(`/wager/${game.slug}/play`, {
          method: 'POST',
          body: { roomId, requestId: crypto.randomUUID() },
        });
        setResult(response);
        setData((current) =>
          current
            ? {
                ...current,
                games: current.games.map((item) =>
                  item.slug === game.slug ? { ...item, jackpot: response.jackpot } : item
                ),
              }
            : current
        );
      } catch (error) {
        toast.push((error as Error).message, 'error');
      } finally {
        setPlaying(false);
      }
    },
    [roomId, toast]
  );

  const game = data?.games.find((item) => item.slug === selected) ?? null;
  const art = game ? artFor(game.slug) : null;

  return (
    <Sheet open={open} onClose={onClose} title="ألعاب الرهن">
      {loading && !data ? (
        <Spinner label="جارٍ تحميل الألعاب" />
      ) : (
        <div className="wager-sheet">
          {game && art ? (
            <div className="wager-stage">
              <button type="button" className="wager-back" onClick={() => setSelected(null)}>
                <Icon name="arrowLeft" size={16} /> كل الألعاب
              </button>
              <div className={`wager-art wager-art-${game.slug}`} style={{ borderColor: game.accent }}>
                <span className="wager-art-mark">{art.mark}</span>
                <span className="wager-art-row">
                  {art.symbols.map((symbol, index) => (
                    <em key={`${symbol}-${index}`}>{symbol}</em>
                  ))}
                </span>
                {game.jackpot > 0 ? (
                  <span className="wager-art-jackpot">
                    JACKPOT <b dir="ltr">{formatCoins(game.jackpot)}</b>
                  </span>
                ) : null}
              </div>
              <h3 className="wager-stage-title">{game.nameAr}</h3>
              <p className="wager-stage-sub">{game.subtitleAr}</p>
              <div className="wager-stage-meta">
                <span>
                  <Icon name="coins" size={15} /> قيمة المشاركة <b dir="ltr">{formatCoins(game.entryFee)}</b>
                </span>
                <span className="wager-stage-note">النتائج تُحسب على الخادم</span>
              </div>

              {result ? (
                <div className={`wager-result ${result.outcome}`}>
                  <strong>
                    {result.outcome === 'jackpot'
                      ? '🎉 جاكبوت!'
                      : result.outcome === 'win'
                        ? 'فزت!'
                        : 'حظ أوفر المرة القادمة'}
                  </strong>
                  <p dir="ltr">
                    {result.outcome === 'lose'
                      ? `-${formatCoins(result.entryFee)}`
                      : `+${formatCoins(result.payout)}`}
                  </p>
                  <span>رصيدك الآن: {formatCoins(result.balance)} ماسة</span>
                </div>
              ) : null}

              <button
                type="button"
                className="btn btn-primary btn-block wager-play"
                disabled={playing}
                onClick={() => void play(game)}
              >
                {playing ? 'جارٍ السحب…' : result ? 'العب مرة أخرى' : 'ادخل اللعبة'}
              </button>
              <p className="wager-play-note">يُخصم الماس عند تأكيد المشاركة، وتُضاف الأرباح إلى محفظتك — لا يوجد سحب نقدي.</p>
            </div>
          ) : (
            <>
              <div className="wager-head">
                <div>
                  <h3>ألعاب الرهن</h3>
                  <p>ألعاب جماعية لأعضاء الغرفة — الماس من محفظتك</p>
                </div>
                <span className="wager-head-mark">
                  <Icon name="game" size={22} />
                </span>
              </div>

              <div className="wager-grid">
                {(data?.games ?? []).map((item) => {
                  const itemArt = artFor(item.slug);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`wager-card wager-card-${item.slug}`}
                      style={{ borderColor: item.accent }}
                      onClick={() => {
                        setResult(null);
                        setSelected(item.slug);
                      }}
                    >
                      <span className="wager-card-art">
                        <span className="wager-card-mark">{itemArt.mark}</span>
                        <span className="wager-card-symbols">
                          {itemArt.symbols.slice(0, 3).map((symbol, index) => (
                            <em key={`${symbol}-${index}`}>{symbol}</em>
                          ))}
                        </span>
                      </span>
                      <span className="wager-card-body">
                        <strong>{item.nameAr}</strong>
                        <em>{item.subtitleAr}</em>
                        <span className="wager-card-foot">
                          <b dir="ltr">{formatCoins(item.entryFee)}</b>
                          <span className="wager-card-enter">دخول</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <section className="wager-feed">
                <h4>آخر النتائج في الغرفة</h4>
                {!data || data.feed.length === 0 ? (
                  <p className="wager-feed-empty">لا مشاركات بعد — كن أول من يلعب!</p>
                ) : (
                  <ul>
                    {[...data.feed].reverse().slice(0, 10).map((entry) => (
                      <FeedRow key={entry.id} entry={entry} />
                    ))}
                  </ul>
                )}
              </section>

              {data && data.winners.length ? (
                <section className="wager-winners">
                  <h4>أكبر الرابحين هذا الأسبوع</h4>
                  <ul>
                    {data.winners.map((winner, index) => (
                      <li key={winner.id}>
                        <span className="wager-winner-rank">{index + 1}</span>
                        <Avatar user={{ displayName: winner.displayName, avatarUrl: assetUrl(winner.avatarUrl) }} size={24} />
                        <span>{winner.displayName}</span>
                        <b dir="ltr">{formatCoins(winner.total)}</b>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
