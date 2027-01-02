import { Avatar, formatCoins, formatCoinsCompact, Icon } from '../../lib/ui';
import { CurrencyIcon } from '../CurrencyIcon';
import type { GamesHubOverview, HubRoom } from '../../lib/gamesHub';

/**
 * «اختيار عدد اللاعبين» — the three real seat sizes of the Ludo table.
 *
 * The count under each button is the matchmaker's live number (`GET /api/ludo` →
 * `matchmaking.waiting`), and the entry fee beside them is the fee the game really
 * charges — the hub never invents a table, a seat or a price.
 */
const SIZES = [
  { value: 2, label: '1 ضد 1', hint: 'ثنائي' },
  { value: 3, label: '3 لاعبين', hint: 'ثلاثي' },
  { value: 4, label: '4 لاعبين', hint: 'كامل' },
] as const;

export function GamesSizePicker({
  hub,
  size,
  onSize,
  onQuick,
  onCreateRoom,
  onSearch,
  busy,
}: {
  hub: GamesHubOverview;
  size: number;
  onSize: (size: number) => void;
  onQuick: () => void;
  onCreateRoom: () => void;
  onSearch: () => void;
  busy: boolean;
}) {
  const ludo = hub.games.find((game) => game.key === 'ludo');
  const ludoReady = Boolean(ludo && ludo.status === 'ready' && ludo.enabled);
  const fee = ludo?.entryFee ?? 0;
  const roomsOpen = hub.config.rooms;

  return (
    <section className="gh-block" aria-label="اختيار عدد اللاعبين">
      <div className="gh-block-head">
        <span className="gh-block-title">
          <span className="gh-sec-icon" aria-hidden="true">
            <Icon name="users" size={15} />
          </span>
          عدد اللاعبين
        </span>
        <span className="gh-block-tag">
          {hub.sizes.total > 0 ? `${hub.sizes.total} يبحثون الآن` : 'لا أحد يبحث الآن'}
        </span>
      </div>

      <div className="gh-glass gh-lobby">
        <div className="gh-size" role="group" aria-label="عدد اللاعبين">
          {SIZES.map((option) => {
            const waiting = hub.sizes.waiting?.[String(option.value)] ?? 0;
            return (
              <button
                key={option.value}
                type="button"
                className={size === option.value ? 'on' : ''}
                onClick={() => onSize(option.value)}
                aria-pressed={size === option.value}
              >
                <i>{option.value}</i>
                <b>{option.label}</b>
                <span>{option.hint}</span>
                {waiting > 0 ? <em>{waiting}</em> : null}
              </button>
            );
          })}
        </div>

        <div className="gh-lobby-fee">
          <span>
            رسوم الدخول
            <b>
              {fee > 0 ? (
                <>
                  <CurrencyIcon code="GOLD" size={14} /> {formatCoins(fee)}
                </>
              ) : (
                'مجاناً'
              )}
            </b>
          </span>
          <span className="gh-lobby-note">تُخصم عند بدء الطاولة فقط — والجائزة للفائز</span>
        </div>

        <div className="gh-actions">
          <button type="button" className="gh-btn is-gold" disabled={!ludoReady || busy} onClick={onQuick}>
            <Icon name="play" size={15} />
            العب الآن
          </button>
          {roomsOpen.search ? (
            <button type="button" className="gh-btn" disabled={!ludoReady || busy} onClick={onSearch}>
              <Icon name="search" size={15} />
              بحث عن مباراة
            </button>
          ) : null}
          {roomsOpen.createRoom ? (
            <button type="button" className="gh-btn" disabled={!ludoReady || busy} onClick={onCreateRoom}>
              <Icon name="plus" size={15} />
              إنشاء غرفة
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** «الغرف المتاحة» — the waiting tables with their real seats, fee and host. */
export function GamesRooms({
  rooms,
  busy,
  onJoin,
}: {
  rooms: HubRoom[];
  busy: boolean;
  onJoin: (room: HubRoom) => void;
}) {
  return (
    <section className="gh-block" aria-label="الغرف المتاحة">
      <div className="gh-block-head">
        <span className="gh-block-title">
          <span className="gh-sec-icon" aria-hidden="true">
            <Icon name="layers" size={15} />
          </span>
          الغرف المتاحة
        </span>
        <span className="gh-block-tag">
          {rooms.length ? `${rooms.length} غرفة بانتظار لاعبين` : 'لا غرفة مفتوحة الآن'}
        </span>
      </div>

      <div className="gh-glass gh-rooms">
        {rooms.length ? (
          <ul className="gh-room-list">
            {rooms.map((room) => (
              <li key={`${room.game}-${room.id}`}>
                <button
                  type="button"
                  className="gh-room"
                  disabled={busy}
                  onClick={() => onJoin(room)}
                  aria-label={`انضم إلى غرفة ${room.name}`}
                >
                  <Avatar
                    user={{ displayName: room.hostName ?? room.name, avatarUrl: room.hostAvatar }}
                    size={34}
                  />
                  <span className="gh-room-copy">
                    <b>
                      {room.name}
                      <i>{room.maxPlayers} مقاعد</i>
                    </b>
                    <span>
                      {room.seated} / {room.maxPlayers} لاعبين · {room.seats} مقعد متاح
                    </span>
                  </span>
                  <span className="gh-room-fee">
                    {room.fee > 0 ? (
                      <>
                        <CurrencyIcon code="GOLD" size={12} />
                        {formatCoinsCompact(room.fee)}
                      </>
                    ) : (
                      'مجاناً'
                    )}
                  </span>
                  <span className="gh-room-join">انضمام</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="gh-empty">
            لا توجد غرفة عامة بانتظار لاعبين — اضغط «إنشاء غرفة» وستظهر هنا لكل الأعضاء.
          </p>
        )}
      </div>
    </section>
  );
}
