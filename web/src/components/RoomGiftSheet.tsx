import { useCallback, useEffect, useRef, useState } from 'react';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { visibleInterval } from '../lib/timers';
import { formatCoins, Icon, Sheet, Spinner, useToast } from '../lib/ui';
import { GiftCatalog } from './GiftCatalog';
import { GiftCover } from './GiftAnimation';
import { GiftBagGrid, type BagGiftItem } from './GiftBag';
import { CurrencyIcon } from './CurrencyIcon';
import { LuckyClover } from './room/LuckyClover';
import type { GiftItem } from './GiftShop';
import type { RankInfo } from './RankBadge';

export interface RoomGiftInfo {
  id: string;
  name: string;
  nameEn: string;
  slug: string | null;
  design: string | null;
  videoUrl: string | null;
  coverUrl: string | null;
  rarity: string;
  price: number;
  recipientCoins: number;
  quantity?: number;
  /** Currency the sender paid in: `diamond` or `gold`. */
  currency?: string | null;
}

export interface RoomMessageData {
  id: string;
  roomId: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  body: string;
  type: string;
  isAnnouncement?: boolean;
  /** Normal level (1..100), shown on the bubble beside the name. */
  level?: number;
  rank?: RankInfo | null;
  /** Active VIP subscription, or null. */
  vip?: import('./ProgressionBadges').VipInfo | null;
  /** The crown tier the sender wears (0 = ROYAL 0 — no badge). */
  royalTier?: number;
  createdAt: string;
  gift: RoomGiftInfo | null;
}

export interface RoomSpeaker {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

/** What the «أرسل هدية» bar needs to repeat the last send. */
export interface RepeatGiftInfo {
  gift: GiftItem;
  recipient: RoomSpeaker;
  quantity: number;
  currency: 'diamond' | 'gold';
  balance: number;
}

export interface LuckyGiftInfo {
  enabled: boolean;
  price: number;
  prizes: number[];
}

/** «الهدية المجانية اليومية»: one claim per Baghdad day, set from the admin panel. */
export interface DailyFreeGift {
  enabled: boolean;
  giftId: string | null;
  giftName: string | null;
  claimed: boolean;
}

/** Quick quantity picks for one gift send. */
const QUANTITIES = [1, 7, 17, 77, 777, 999, 1000, 2000];

function newRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Picks a person on a mic, then a gift from the catalog, and sends it into the room. */
export function RoomGiftSheet({
  open,
  onClose,
  roomId,
  speakers,
  onSent,
  initialRecipientId,
  initialTab = 'gifts',
}: {
  open: boolean;
  onClose: () => void;
  roomId: string;
  speakers: RoomSpeaker[];
  onSent: (message: RoomMessageData, repeat?: RepeatGiftInfo) => void;
  /** Preselects the person whose profile card opened the gift shop. */
  initialRecipientId?: string | null;
  /** «هدايا اليوم» opens straight on the daily section when the floating ad is tapped. */
  initialTab?: 'gifts' | 'daily';
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { me } = useAuth();
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [balance, setBalance] = useState(0);
  const [goldBalance, setGoldBalance] = useState(0);
  const [tab, setTab] = useState<'gifts' | 'daily' | 'bag' | 'lucky'>('gifts');
  const [bag, setBag] = useState<BagGiftItem[]>([]);
  const [fromBag, setFromBag] = useState(false);
  const [lucky, setLucky] = useState<LuckyGiftInfo | null>(null);
  const [dailyGifts, setDailyGifts] = useState<GiftItem[]>([]);
  const [dailyResetsAt, setDailyResetsAt] = useState<string | null>(null);
  const [freeGift, setFreeGift] = useState<DailyFreeGift | null>(null);
  const [claimingFree, setClaimingFree] = useState(false);
  const [buyingBox, setBuyingBox] = useState(false);
  const [dailyAdminOpen, setDailyAdminOpen] = useState(false);
  const [togglingDailyId, setTogglingDailyId] = useState('');
  const [clock, setClock] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [recipientId, setRecipientId] = useState('');
  const [selected, setSelected] = useState<GiftItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [sending, setSending] = useState(false);
  const [sendingLucky, setSendingLucky] = useState(false);
  /** سرعة الإرسال المتكرر (1× · 2× · 3×) وحالة التشغيل. */
  const [speed, setSpeed] = useState(1);
  const [combo, setCombo] = useState(false);
  const [history, setHistory] = useState<
    { id: string; cost: number; prize: number; createdAt: string }[]
  >([]);
  const requestRef = useRef('');
  // `speakers` is a fresh array on every render of the room, so depend on the id
  // string instead — otherwise the effect re-fetches the gift list in a loop.
  const firstSpeakerId = speakers[0]?.id ?? '';

  const loadShop = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api<{
        gifts: GiftItem[];
        bag?: BagGiftItem[];
        balance: number;
        goldBalance: number;
        luckyGift?: LuckyGiftInfo;
        dailyGifts?: GiftItem[];
        dailyResetsAt?: string;
        dailyFreeGift?: DailyFreeGift;
      }>('/gifts');
      setGifts(response.gifts);
      setBag(response.bag ?? []);
      setBalance(response.balance);
      setGoldBalance(response.goldBalance ?? 0);
      setLucky(response.luckyGift ?? null);
      setDailyGifts(response.dailyGifts ?? []);
      setDailyResetsAt(response.dailyResetsAt ?? null);
      setFreeGift(response.dailyFreeGift ?? null);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setFromBag(false);
    setQuantity(1);
    setTab(initialTab);
    setRecipientId((current) => initialRecipientId || current || firstSpeakerId);
    requestRef.current = '';
    void loadShop();
  }, [open, firstSpeakerId, initialRecipientId, initialTab, loadShop]);

  // The «هدايا اليوم» countdown ticks only while that section is on screen.
  useEffect(() => {
    if (!open || tab !== 'daily') return;
    setClock(Date.now());
    return visibleInterval(() => setClock(Date.now()), 1000);
  }, [open, tab]);

  // The gift's own currency decides the wallet: gold only for the gifts the
  // admin marked as gold, diamonds for everything else.
  const payCurrency: 'diamond' | 'gold' = selected?.currency === 'gold' ? 'gold' : 'diamond';
  const activeBalance = payCurrency === 'gold' ? goldBalance : balance;
  const dailyRemaining = Math.max(
    0,
    (dailyResetsAt ? new Date(dailyResetsAt).getTime() : 0) - clock
  );
  const dailyCountdown = [
    Math.floor(dailyRemaining / 3_600_000),
    Math.floor((dailyRemaining % 3_600_000) / 60_000),
    Math.floor((dailyRemaining % 60_000) / 1000),
  ]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  const bagTotal = bag.reduce((sum, item) => sum + item.quantity, 0);
  const selectedBagLeft =
    selected && fromBag ? bag.find((item) => item.id === selected.id)?.quantity ?? 0 : 0;

  const send = useCallback(async (closeSheet = true): Promise<boolean> => {
    if (!selected || !recipientId || sending) return false;
    const bagLeft = fromBag ? bag.find((item) => item.id === selected.id)?.quantity ?? 0 : 0;
    if (fromBag) {
      if (bagLeft < quantity) {
        toast.push(t('giftBagEmpty'), 'error');
        return false;
      }
    } else if (activeBalance < selected.price * quantity) {
      toast.push(t('insufficientCoins'), 'error');
      return false;
    }
    if (!requestRef.current) requestRef.current = newRequestId();
    setSending(true);
    try {
      const response = await api<{ message: RoomMessageData }>(`/rooms/${roomId}/gifts`, {
        method: 'POST',
        body: {
          giftId: selected.id,
          recipientId,
          requestId: requestRef.current,
          quantity,
          currency: fromBag ? 'diamond' : payCurrency,
          fromBag,
        },
      });
      requestRef.current = '';
      let nextBalance = activeBalance;
      if (fromBag) {
        setBag((current) =>
          current
            .map((item) =>
              item.id === selected.id ? { ...item, quantity: item.quantity - quantity } : item
            )
            .filter((item) => item.quantity > 0)
        );
      } else {
        nextBalance = activeBalance - selected.price * quantity;
        if (payCurrency === 'gold') {
          setGoldBalance(nextBalance);
        } else {
          setBalance(nextBalance);
        }
      }
      const recipient =
        speakers.find((speaker) => speaker.id === recipientId) ?? {
          id: recipientId,
          displayName: '',
          avatarUrl: null,
        };
      // A bag gift was already paid for; the «أرسل المزيد» bar would charge
      // diamonds again, so it is only offered for paid sends.
      onSent(
        response.message,
        fromBag
          ? undefined
          : { gift: selected, recipient, quantity, currency: payCurrency, balance: nextBalance }
      );
      if (closeSheet) {
        setSelected(null);
        onClose();
      }
      return true;
    } catch (error) {
      toast.push((error as Error).message, 'error');
      return false;
    } finally {
      setSending(false);
    }
  }, [
    activeBalance,
    bag,
    payCurrency,
    fromBag,
    onClose,
    onSent,
    quantity,
    recipientId,
    roomId,
    selected,
    sending,
    speakers,
    t,
    toast,
  ]);

  // «الإرسال المتكرر»: يكرّر نفس الهدية بنفس المسار المحاسبي حتى الإيقاف أو
  // نفاد الرصيد. كل إرسال يمرّ على الخادم بطلب مستقل (requestId جديد).
  const comboRef = useRef(false);
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  const stopCombo = useCallback(() => {
    comboRef.current = false;
    setCombo(false);
  }, []);

  const startCombo = useCallback(async () => {
    if (comboRef.current) {
      stopCombo();
      return;
    }
    comboRef.current = true;
    setCombo(true);
    const delay = speed === 1 ? 900 : speed === 2 ? 500 : 280;
    while (comboRef.current) {
      const ok = await sendRef.current(false);
      if (!ok) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    comboRef.current = false;
    setCombo(false);
  }, [speed, stopCombo]);

  // سجل أرباح الحظ: قراءة فقط من سجل الخادم عند فتح القسم.
  useEffect(() => {
    if (!open || tab !== 'lucky') return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await api<{
          spins: { id: string; cost: number; prize: number; createdAt: string }[];
        }>(`/rooms/${roomId}/lucky-gifts`);
        if (!cancelled) setHistory(response.spins);
      } catch {
        // السجل لا يمنع اللعب — يكفي أن القسم يعمل.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tab, roomId]);

  // One lucky try: the server charges, draws and credits; the room gets the overlay.
  const sendLucky = useCallback(async () => {
    if (!lucky || sendingLucky) return;
    if (balance < lucky.price) {
      toast.push(t('insufficientCoins'), 'error');
      return;
    }
    setSendingLucky(true);
    try {
      const response = await api<{ spin: { id: string; cost: number; prize: number } }>(
        `/rooms/${roomId}/lucky-gifts`,
        { method: 'POST', body: { requestId: newRequestId() } }
      );
      setBalance((current) => current - response.spin.cost + response.spin.prize);
      onClose();
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setSendingLucky(false);
    }
  }, [balance, lucky, onClose, roomId, sendingLucky, t, toast]);

  // One free gift per Baghdad day; the server's claim row stops a second one.
  const claimFree = useCallback(async () => {
    if (claimingFree || !freeGift?.enabled || freeGift.claimed) return;
    setClaimingFree(true);
    try {
      const response = await api<{
        claimed: boolean;
        gift: { name: string };
        bag: BagGiftItem[];
        resetsAt: string;
      }>('/gifts/daily-free', { method: 'POST', body: {} });
      setBag(response.bag ?? []);
      setDailyResetsAt(response.resetsAt);
      setFreeGift((current) => (current ? { ...current, claimed: true } : current));
      toast.push(
        response.claimed
          ? `أضفنا «${response.gift.name}» إلى جنطة الهدايا`
          : 'استلمت هديتك المجانية لهذا اليوم',
        response.claimed ? 'success' : 'error'
      );
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setClaimingFree(false);
    }
  }, [claimingFree, freeGift, toast]);

  // «هدية عشوائية»: the server charges once, picks a random gift and drops it in the bag.
  const buyRandomBox = useCallback(async () => {
    if (buyingBox) return;
    setBuyingBox(true);
    try {
      const response = await api<{ giftName: string; balance: number; bagQuantity: number }>(
        '/room-ads/random-gift',
        { method: 'POST', body: { requestId: newRequestId() } }
      );
      setBalance(response.balance);
      const fresh = await api<{ bag?: BagGiftItem[] }>('/gifts');
      setBag(fresh.bag ?? []);
      toast.push(`فتحت الصندوق: «${response.giftName}» أضيفت إلى جنطتك`, 'success');
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setBuyingBox(false);
    }
  }, [buyingBox, toast]);

  // «هدايا اليوم» is one list for the whole app: what an admin adds from their
  // own room shows in every other room too.
  const toggleDaily = useCallback(
    async (gift: GiftItem) => {
      if (togglingDailyId) return;
      setTogglingDailyId(gift.id);
      try {
        await api(`/admin/gifts/${gift.id}`, {
          method: 'PATCH',
          body: { isDaily: !gift.isDaily },
        });
        await loadShop();
        toast.push(
          gift.isDaily
            ? `أزلنا «${gift.name}» من هدايا اليوم`
            : `أضفنا «${gift.name}» إلى هدايا اليوم في كل الغرف`,
          'success'
        );
      } catch (error) {
        toast.push((error as Error).message, 'error');
      } finally {
        setTogglingDailyId('');
      }
    },
    [togglingDailyId, loadShop, toast]
  );

  return (
    <Sheet
      open={open}
      onClose={() => {
        stopCombo();
        onClose();
      }}
      title={t('giftShop')}
    >
      <div className="gift-store">
        <div className="gs-hero">
          <span className="gs-hero-icon">
            <Icon name="gift" size={22} />
          </span>
          <span className="gs-hero-title">متجر الهدايا</span>
          <span className="gs-hero-sub">
            أرسل هديتك الآن · رصيدك <b>{formatCoins(activeBalance)}</b>{' '}
            {payCurrency === 'gold' ? 'ذهب' : 'ماس'}
          </span>
        </div>

        <div className="gs-tabs">
          <button
            className={`gs-tab${tab === 'gifts' ? ' active' : ''}`}
            onClick={() => {
              setTab('gifts');
              setSelected(null);
              setFromBag(false);
            }}
          >
            الهدايا
          </button>
          <button
            className={`gs-tab${tab === 'bag' ? ' active' : ''}`}
            onClick={() => {
              setTab('bag');
              setSelected(null);
              setFromBag(false);
            }}
          >
            {t('giftTabBag')}
            {bagTotal > 0 ? ` · ${bagTotal}` : ''}
          </button>
          <button
            className={`gs-tab${tab === 'daily' ? ' active' : ''}`}
            onClick={() => {
              setTab('daily');
              setSelected(null);
              setFromBag(false);
            }}
          >
            هدايا اليوم
          </button>
          {lucky?.enabled ? (
            <button
              className={`gs-tab${tab === 'lucky' ? ' active' : ''}`}
              onClick={() => {
                stopCombo();
                setTab('lucky');
              }}
            >
              🎈 الحظ الذهبي
            </button>
          ) : null}
        </div>

        {tab === 'lucky' && lucky ? (
          <div className="gs-lucky">
            <div className="gs-balloons" aria-hidden="true">
              <span className="gs-balloon" />
              <span className="gs-balloon" />
              <span className="gs-balloon" />
            </div>

            <div className="gs-lucky-title">
              <LuckyClover size={18} /> الحظ الذهبي
            </div>
            <p className="gs-lucky-note">
              بالون ذهبي ينفجر بجائزة ماس فورية تُضاف إلى رصيدك، ويشاهدها كل من في الغرفة
            </p>

            <div className="gs-lucky-prizes">
              {lucky.prizes.map((amount) => (
                <span key={amount} className={`gs-lucky-prize${amount === 0 ? ' empty' : ''}`}>
                  {amount === 0 ? 'لا شيء' : `+${formatCoins(amount)}`}
                  {amount > 0 ? <CurrencyIcon code="DIAMOND" size={11} /> : null}
                </span>
              ))}
            </div>

            <p className="gs-lucky-note">الجوائز تُسحب على الخادم حسب احتمالات لوحة الإدارة</p>

            <button
              type="button"
              className="gs-lucky-spin"
              onClick={() => void sendLucky()}
              disabled={sendingLucky || balance < lucky.price}
            >
              {sendingLucky ? 'جارٍ السحب…' : `جرّب حظك · ${formatCoins(lucky.price)} 💎`}
            </button>

            <div className="gs-history">
              <span className="gs-history-head">سجل أرباحك في هذه الغرفة</span>
              {history.length === 0 ? (
                <span className="gs-history-head">لا محاولات بعد — أول بالون قد يكون ربحك</span>
              ) : (
                history.map((spin) => (
                  <div key={spin.id} className="gs-history-row">
                    <span>{new Date(spin.createdAt).toLocaleDateString('ar-IQ')}</span>
                    <span className={spin.prize > 0 ? 'gs-history-win' : 'gs-history-lose'}>
                      {spin.prize > 0 ? `+${formatCoins(spin.prize)} 💎` : 'لا شيء'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <>
            {speakers.length === 0 ? (
              <p className="tiny muted center">{t('roomNoSpeakers')}</p>
            ) : (
              <div className="room-gift-people">
                {speakers.map((speaker) => (
                  <button
                    key={speaker.id}
                    type="button"
                    className={`room-gift-person ${recipientId === speaker.id ? 'active' : ''}`}
                    onClick={() => setRecipientId(speaker.id)}
                  >
                    <span className="room-gift-avatar">
                      {speaker.avatarUrl ? (
                        <img src={assetUrl(speaker.avatarUrl)} alt="" />
                      ) : (
                        speaker.displayName.charAt(0)
                      )}
                    </span>
                    <span>{speaker.displayName}</span>
                  </button>
                ))}
              </div>
            )}

            {loading ? (
              <Spinner label={t('loading')} />
            ) : tab === 'bag' ? (
              <GiftBagGrid
                items={bag}
                selectedId={selected?.id}
                onSelect={(gift) => {
                  setSelected(gift as unknown as GiftItem);
                  setFromBag(true);
                  setQuantity(1);
                }}
              />
            ) : tab === 'daily' ? (
              <div className="daily-gifts">
                <div className="daily-gifts-head">
                  <span className="daily-gifts-title">
                    <Icon name="gift" size={14} /> هدايا اليوم المحدودة
                  </span>
                  <span className="daily-gifts-timer" dir="ltr">
                    {dailyCountdown}
                  </span>
                </div>
                <p className="tiny muted daily-gifts-note">
                  ينتهي العرض بعد — تتجدد هدايا اليوم عند منتصف الليل بتوقيت بغداد
                </p>
                {freeGift?.enabled ? (
                  <button
                    type="button"
                    className="btn btn-gold btn-block"
                    onClick={() => void claimFree()}
                    disabled={claimingFree || freeGift.claimed}
                  >
                    {claimingFree ? <span className="spinner" /> : <Icon name="gift" size={16} />}
                    {freeGift.claimed
                      ? 'استلمت هديتك المجانية اليوم'
                      : `استلم «${freeGift.giftName}» مجاناً`}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => void buyRandomBox()}
                  disabled={buyingBox}
                >
                  {buyingBox ? <span className="spinner" /> : <Icon name="gift" size={16} />}
                  هدية عشوائية من المتجر
                </button>
                {me?.user.isAdmin ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-block"
                      onClick={() => setDailyAdminOpen((current) => !current)}
                    >
                      <Icon name="settings" size={16} />
                      إدارة هدايا اليوم — تظهر في كل الغرف
                    </button>
                    {dailyAdminOpen ? (
                      <div className="daily-admin-list">
                        {gifts.map((gift) => (
                          <button
                            key={gift.id}
                            type="button"
                            className={`daily-admin-item ${gift.isDaily ? 'on' : ''}`}
                            onClick={() => void toggleDaily(gift)}
                            disabled={togglingDailyId === gift.id}
                          >
                            <GiftCover gift={gift} className="daily-admin-art" />
                            <span className="daily-admin-name">{gift.name}</span>
                            <span className="daily-admin-state">
                              {gift.isDaily ? '✓ مضاف' : 'إضافة'}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : null}
                <div className="gift-grid">
                  {dailyGifts.map((gift) => (
                    <button
                      key={gift.id}
                      type="button"
                      className={`gift-card ${
                        (gift.currency === 'gold' ? goldBalance : balance) < gift.price ? 'locked' : ''
                      } ${selected?.id === gift.id && !fromBag ? 'selected' : ''}`}
                      onClick={() => {
                        setSelected(gift);
                        setFromBag(false);
                      }}
                    >
                      <span className="gift-rarity-pill rarity-legendary">اليوم</span>
                      <GiftCover gift={gift} className="gift-card-art" />
                      <span className="gift-card-name">{gift.name}</span>
                      <span className="gift-card-price">
                        <CurrencyIcon code={gift.currency === 'gold' ? 'GOLD' : 'DIAMOND'} size={12} />{' '}
                        {formatCoins(gift.price)}
                      </span>
                    </button>
                  ))}
                  {dailyGifts.length === 0 ? (
                    <div className="empty" style={{ gridColumn: '1 / -1' }}>
                      <Icon name="gift" size={22} />
                      <span className="tiny">لا توجد هدايا محدودة اليوم — تصفح بقية الهدايا</span>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <GiftCatalog
                gifts={gifts}
                balance={balance}
                goldBalance={goldBalance}
                selectedId={selected?.id}
                onSelect={(gift) => {
                  setSelected(gift);
                  setFromBag(false);
                }}
              />
            )}

            <div className="gs-dock">
              <div className="gs-qty">
                <span className="gs-qty-label">
                  الكمية
                  {fromBag && selected ? ` · ${t('giftBagLeft', { count: selectedBagLeft })}` : ''}
                </span>
                <div className="gs-qty-row">
                  {QUANTITIES.map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={`gs-qty-chip${quantity === count ? ' active' : ''}`}
                      onClick={() => setQuantity(count)}
                      disabled={fromBag && count > selectedBagLeft}
                    >
                      {count}
                    </button>
                  ))}
                  <input
                    className="gs-qty-input"
                    type="number"
                    min={1}
                    max={9999}
                    inputMode="numeric"
                    value={quantity}
                    onChange={(event) => {
                      const next = Math.trunc(Number(event.target.value) || 1);
                      setQuantity(Math.max(1, Math.min(9999, next)));
                    }}
                    aria-label="كمية الهدايا"
                  />
                </div>
              </div>

              <button
                type="button"
                className="gs-speed"
                onClick={() => setSpeed((current) => (current >= 3 ? 1 : current + 1))}
                title="سرعة الإرسال المتكرر"
              >
                {speed}×
              </button>

              <button
                type="button"
                className="gs-speed"
                onClick={() => void startCombo()}
                disabled={!selected || !recipientId}
                title="إرسال متكرر"
                aria-label="إرسال متكرر"
              >
                {combo ? '⏸' : '▶'}
              </button>

              <button
                type="button"
                className="gs-send"
                onClick={() => void send()}
                disabled={!selected || !recipientId || sending}
              >
                {sending ? (
                  <span className="spinner" />
                ) : (
                  <>
                    <Icon name="gift" size={17} />
                    {fromBag ? t('giftBagSend') : 'إرسال الهدية'}
                    {selected && !fromBag ? ` · ${formatCoins(selected.price * quantity)}` : ''}
                  </>
                )}
              </button>

              <button
                type="button"
                className="gs-stop"
                onClick={() => {
                  stopCombo();
                  onClose();
                }}
                aria-label="إيقاف وإغلاق"
              >
                ✕
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
