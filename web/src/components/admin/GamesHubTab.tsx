import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { Icon, useToast } from '../../lib/ui';
import { AdminCard, Empty, Field, Toggle, useAdminData } from './shared';
import RoyalDiceTab from './RoyalDiceTab';
import { CurrencyIcon } from '../CurrencyIcon';
import type { HubRoom } from '../../lib/gamesHub';

/**
 * «إدارة قسم الألعاب» — the administration board of the hub.
 *
 * It publishes what the section shows: the game cards (name, description, cover,
 * on/off, Hot), the section switches, the two real entry fees and the reward of every
 * game mission and achievement. The dice design, the faces and the video of a 6 live
 * in the same panel (the ROYAL DICE board is embedded below), so one screen owns the
 * whole section.
 *
 * It can never change a rule or a result: a fee is written to the game's own
 * settings, and a reward override is read by `gameProgress`, so the claim pays the
 * published number through the same ledger.
 */
interface AdminCardRow {
  key: string;
  nameAr: string;
  nameEn: string;
  desc: string;
  cover: string;
  to: string | null;
  enabled: boolean;
  hot: boolean;
}

interface AdminConfig {
  version: number;
  publishedAt: string | null;
  cards: AdminCardRow[];
  tasks: { daily: boolean; weekly: boolean; login: boolean; dice: boolean; wins: boolean };
  achievements: { enabled: boolean };
  rooms: { enabled: boolean; quickJoin: boolean; createRoom: boolean; search: boolean };
  effects: { snow: boolean; stars: boolean };
  rewards: Record<string, number>;
  points: Record<string, number>;
}

interface MissionRow {
  game: string;
  gameName: string;
  key: string;
  title: string;
  period: 'day' | 'week';
  target: number;
  reward: number;
  points: number;
}

interface AchievementRow {
  game: string;
  gameName: string;
  key: string;
  title: string;
  target: number;
  points: number;
}

interface AdminData {
  config: AdminConfig;
  defaults: AdminConfig;
  covers: string[];
  routes: string[];
  fees: {
    ludo: { entryFee: number; minEntry: number; maxEntry: number };
    carrom: { entryFee: number; minEntry: number; maxEntry: number };
    jackaroo: { entryFee: number; minEntry: number; maxEntry: number };
  };
  counts: Record<string, { rooms: number; players: number }>;
  rooms: HubRoom[];
  missions: MissionRow[];
  achievements: AchievementRow[];
}

export default function GamesHubTab() {
  const toast = useToast();
  const { data, loading, error, reload } = useAdminData<AdminData>('/admin/games-hub');
  const [config, setConfig] = useState<AdminConfig | null>(null);
  const [feeLudo, setFeeLudo] = useState(0);
  const [feeCarrom, setFeeCarrom] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [diceOpen, setDiceOpen] = useState(false);

  useEffect(() => {
    if (!data) return;
    setConfig(data.config);
    setFeeLudo(data.fees.ludo.entryFee);
    setFeeCarrom(data.fees.carrom.entryFee);
  }, [data]);

  const games = useMemo(() => data?.counts ?? {}, [data]);

  if (loading && !data) return <AdminCard title="إدارة قسم الألعاب"><Empty text="جاري التحميل…" /></AdminCard>;
  if (error && !data) return <AdminCard title="إدارة قسم الألعاب"><Empty text={error} /></AdminCard>;
  if (!config || !data) return null;

  const setCard = (index: number, patch: Partial<AdminCardRow>) => {
    setConfig({
      ...config,
      cards: config.cards.map((card, position) => (position === index ? { ...card, ...patch } : card)),
    });
  };

  const addCard = () => {
    if (config.cards.length >= 12) {
      toast.push('الحد 12 بطاقة', 'error');
      return;
    }
    const key = `game${config.cards.length + 1}`;
    setConfig({
      ...config,
      cards: [
        ...config.cards,
        {
          key,
          nameAr: 'لعبة جديدة',
          nameEn: 'New Game',
          desc: 'قريباً — اللعبة قيد التطوير',
          cover: data.covers[0],
          to: null,
          enabled: true,
          hot: false,
        },
      ],
    });
  };

  const pickCover = async (index: number, event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    setUploading(config.cards[index].key);
    try {
      const form = new FormData();
      form.append('file', picked);
      const uploaded = await api<{ url: string }>('/admin/games-hub/upload', {
        method: 'POST',
        admin: true,
        form,
      });
      setCard(index, { cover: uploaded.url });
      toast.push('تم رفع صورة البطاقة', 'success');
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api<{ config: AdminConfig }>('/admin/games-hub', {
        method: 'PUT',
        admin: true,
        body: { ...config, fees: { ludo: feeLudo, carrom: feeCarrom } },
      });
      setConfig(saved.config);
      toast.push('تم حفظ ونشر قسم الألعاب لجميع المستخدمين', 'success');
      await reload();
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setSaving(true);
    try {
      const saved = await api<{ config: AdminConfig }>('/admin/games-hub/reset', {
        method: 'POST',
        admin: true,
      });
      setConfig(saved.config);
      toast.push('تمت استعادة البطاقات الافتراضية', 'success');
      await reload();
    } catch (err) {
      toast.push((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const cancelRoom = async (room: HubRoom) => {
    try {
      await api('/admin/games-hub/rooms/cancel', {
        method: 'POST',
        admin: true,
        body: { game: room.game, matchId: room.id },
      });
      toast.push('تم إغلاق الطاولة', 'success');
      await reload();
    } catch (err) {
      toast.push((err as Error).message, 'error');
    }
  };

  const missionReward = (row: MissionRow) =>
    config.rewards[`${row.game}:${row.key}`] ?? row.reward;
  const achievementPoints = (row: AchievementRow) =>
    config.points[`${row.game}:${row.key}`] ?? row.points;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <AdminCard
        title="قسم الألعاب 🎮"
        subtitle="البطاقات · الأقسام · رسوم الدخول · مكافآت المهام والإنجازات · النرد الملكي"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" disabled={saving} onClick={() => void reset()}>
              الافتراضي
            </button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
              {saving ? '…' : 'حفظ ونشر'}
            </button>
          </div>
        }
      >
        <p className="tiny muted" style={{ margin: 0 }}>
          المنشور الآن: النسخة {config.version} ·{' '}
          {config.publishedAt ? new Date(config.publishedAt).toLocaleString('ar-IQ') : 'لم يُنشر بعد'}
        </p>
        <div className="grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {(['ludo', 'jackaroo', 'carrom'] as const).map((key) => (
            <div key={key} className="stat">
              <span className="label">{key === 'ludo' ? 'لودو' : key === 'jackaroo' ? 'جاكارو' : 'كيرم'}</span>
              <span className="value">{games[key]?.players ?? 0}</span>
              <span className="delta">{games[key]?.rooms ?? 0} غرفة</span>
            </div>
          ))}
        </div>
      </AdminCard>

      <AdminCard
        title="بطاقات الألعاب"
        subtitle="الاسم والوصف والصورة والتفعيل وعلامة Hot — البطاقة بلا محرّك تظهر «قريباً»"
        actions={
          <button type="button" className="btn" onClick={addCard}>
            <Icon name="plus" size={14} /> إضافة لعبة
          </button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {config.cards.map((card, index) => (
            <div
              key={card.key}
              style={{
                border: '1px solid var(--line)',
                borderRadius: 14,
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <img
                  src={card.cover}
                  alt=""
                  style={{ width: 54, height: 54, borderRadius: 10, objectFit: 'cover' }}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <b>{card.nameAr}</b>
                  <div className="tiny muted" dir="ltr">
                    {card.key}
                  </div>
                </div>
                <span className="pill">{card.to ? card.to : 'قريباً'}</span>
              </div>

              <div className="grid-2">
                <Field label="الاسم بالعربية">
                  <input
                    className="input"
                    value={card.nameAr}
                    onChange={(event) => setCard(index, { nameAr: event.target.value })}
                  />
                </Field>
                <Field label="الاسم بالإنجليزية">
                  <input
                    className="input"
                    dir="ltr"
                    value={card.nameEn}
                    onChange={(event) => setCard(index, { nameEn: event.target.value })}
                  />
                </Field>
                <Field label="وصف مختصر">
                  <input
                    className="input"
                    value={card.desc}
                    onChange={(event) => setCard(index, { desc: event.target.value })}
                  />
                </Field>
                <Field label="الشاشة التي تفتحها البطاقة" hint="بلا شاشة = تظهر «قريباً» ولا تُفتح">
                  <select
                    className="input"
                    value={card.to ?? ''}
                    onChange={(event) => setCard(index, { to: event.target.value || null })}
                  >
                    <option value="">قريباً — بلا شاشة</option>
                    {data.routes.map((route) => (
                      <option key={route} value={route}>
                        {route}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {data.covers.map((cover) => (
                  <button
                    key={cover}
                    type="button"
                    className={card.cover === cover ? 'btn btn-primary' : 'btn'}
                    onClick={() => setCard(index, { cover })}
                    style={{ padding: 4 }}
                    aria-label={cover}
                  >
                    <img src={cover} alt="" style={{ width: 40, height: 30, borderRadius: 6, objectFit: 'cover' }} />
                  </button>
                ))}
                <label className="btn" style={{ cursor: 'pointer' }}>
                  {uploading === card.key ? '…' : 'رفع صورة'}
                  <input type="file" accept="image/*" hidden onChange={(event) => void pickCover(index, event)} />
                </label>
              </div>

              <div className="grid-2">
                <Toggle
                  checked={card.enabled}
                  onChange={(value) => setCard(index, { enabled: value })}
                  label="مفعّلة"
                />
                <Toggle
                  checked={card.hot}
                  onChange={(value) => setCard(index, { hot: value })}
                  label="علامة Hot 🔥"
                />
              </div>
            </div>
          ))}
        </div>
      </AdminCard>

      <AdminCard title="رسوم الدخول" subtitle="تُحفظ في إعدادات اللعبة نفسها — لا رقم خاص بالقسم">
        <div className="grid-2">
          <Field
            label="لودو — عملات الدخول"
            hint={`بين ${data.fees.ludo.minEntry} و ${data.fees.ludo.maxEntry} ذهب`}
          >
            <input
              className="input"
              type="number"
              min={data.fees.ludo.minEntry}
              max={data.fees.ludo.maxEntry}
              value={feeLudo}
              onChange={(event) => setFeeLudo(Number(event.target.value))}
            />
          </Field>
          <Field
            label="كيرم — عملات الدخول"
            hint={`بين ${data.fees.carrom.minEntry} و ${data.fees.carrom.maxEntry} ذهب`}
          >
            <input
              className="input"
              type="number"
              min={data.fees.carrom.minEntry}
              max={data.fees.carrom.maxEntry}
              value={feeCarrom}
              onChange={(event) => setFeeCarrom(Number(event.target.value))}
            />
          </Field>
        </div>
        <p className="tiny muted" style={{ margin: 0 }}>
          جاكارو مجاني دائماً (طاولات تدريبية). الجائزة تُحسب من مجموع رسوم الطاولة كما في محرّك اللعبة.
        </p>
      </AdminCard>

      <AdminCard title="الأقسام والمؤثرات" subtitle="ما يظهر في قسم الألعاب">
        <div className="grid-2">
          <Toggle
            checked={config.tasks.daily}
            onChange={(value) => setConfig({ ...config, tasks: { ...config.tasks, daily: value } })}
            label="المهام اليومية"
          />
          <Toggle
            checked={config.tasks.weekly}
            onChange={(value) => setConfig({ ...config, tasks: { ...config.tasks, weekly: value } })}
            label="المهام الأسبوعية"
          />
          <Toggle
            checked={config.tasks.login}
            onChange={(value) => setConfig({ ...config, tasks: { ...config.tasks, login: value } })}
            label="مكافآت تسجيل الدخول"
          />
          <Toggle
            checked={config.tasks.dice}
            onChange={(value) => setConfig({ ...config, tasks: { ...config.tasks, dice: value } })}
            label="مكافآت لعب النرد"
          />
          <Toggle
            checked={config.tasks.wins}
            onChange={(value) => setConfig({ ...config, tasks: { ...config.tasks, wins: value } })}
            label="مكافآت الفوز"
          />
          <Toggle
            checked={config.achievements.enabled}
            onChange={(value) => setConfig({ ...config, achievements: { enabled: value } })}
            label="قسم الإنجازات"
          />
          <Toggle
            checked={config.rooms.enabled}
            onChange={(value) => setConfig({ ...config, rooms: { ...config.rooms, enabled: value } })}
            label="قائمة الغرف المتاحة"
          />
          <Toggle
            checked={config.rooms.search}
            onChange={(value) => setConfig({ ...config, rooms: { ...config.rooms, search: value } })}
            label="زر البحث عن مباراة"
          />
          <Toggle
            checked={config.rooms.createRoom}
            onChange={(value) => setConfig({ ...config, rooms: { ...config.rooms, createRoom: value } })}
            label="زر إنشاء غرفة"
          />
          <Toggle
            checked={config.effects.snow}
            onChange={(value) => setConfig({ ...config, effects: { ...config.effects, snow: value } })}
            label="تأثير الثلج"
          />
          <Toggle
            checked={config.effects.stars}
            onChange={(value) => setConfig({ ...config, effects: { ...config.effects, stars: value } })}
            label="نجوم الخلفية"
          />
        </div>
      </AdminCard>

      <AdminCard
        title="مكافآت المهام والإنجازات"
        subtitle="الرقم الفارغ = القيمة الأصلية — والاستلام يدفع المنشور فقط"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <b style={{ fontSize: 13 }}>المهام (ذهب)</b>
          {data.missions.map((mission) => (
            <div
              key={`${mission.game}:${mission.key}`}
              style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 110px', gap: 8, alignItems: 'center' }}
            >
              <span style={{ minWidth: 0, fontSize: 12 }}>
                {mission.gameName} · {mission.title}
                <span className="tiny muted" style={{ display: 'block' }}>
                  {mission.period === 'week' ? 'أسبوعية' : 'يومية'} · الهدف {mission.target} · القيمة {mission.reward}
                </span>
              </span>
              <input
                className="input"
                type="number"
                min={0}
                value={missionReward(mission)}
                onChange={(event) =>
                  setConfig({
                    ...config,
                    rewards: {
                      ...config.rewards,
                      [`${mission.game}:${mission.key}`]: Number(event.target.value),
                    },
                  })
                }
              />
            </div>
          ))}

          <b style={{ fontSize: 13, marginTop: 6 }}>الإنجازات (نقاط)</b>
          {data.achievements.map((achievement) => (
            <div
              key={`${achievement.game}:${achievement.key}`}
              style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 110px', gap: 8, alignItems: 'center' }}
            >
              <span style={{ minWidth: 0, fontSize: 12 }}>
                {achievement.gameName} · {achievement.title}
                <span className="tiny muted" style={{ display: 'block' }}>
                  الهدف {achievement.target} · القيمة {achievement.points}
                </span>
              </span>
              <input
                className="input"
                type="number"
                min={0}
                value={achievementPoints(achievement)}
                onChange={(event) =>
                  setConfig({
                    ...config,
                    points: {
                      ...config.points,
                      [`${achievement.game}:${achievement.key}`]: Number(event.target.value),
                    },
                  })
                }
              />
            </div>
          ))}
        </div>
      </AdminCard>

      <AdminCard
        title="الغرف والمباريات"
        subtitle="الطاولات التي لم تبدأ بعد فقط — لا تُخصم رسوم قبل بدء الطاولة"
        actions={
          <button type="button" className="btn" onClick={() => void reload()}>
            تحديث
          </button>
        }
      >
        {data.rooms.length ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.rooms.map((room) => (
              <div
                key={`${room.game}-${room.id}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  border: '1px solid var(--line)',
                  borderRadius: 12,
                  padding: 8,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <b style={{ fontSize: 12 }}>
                    {room.name} · {room.seated}/{room.maxPlayers}
                  </b>
                  <div className="tiny muted">
                    {room.hostName ?? 'بدون مضيف'} ·{' '}
                    {room.fee > 0 ? (
                      <>
                        <CurrencyIcon code="GOLD" size={11} /> {room.fee}
                      </>
                    ) : (
                      'مجاناً'
                    )}
                  </div>
                </div>
                <button type="button" className="btn" onClick={() => void cancelRoom(room)}>
                  إغلاق
                </button>
              </div>
            ))}
          </div>
        ) : (
          <Empty text="لا طاولة بانتظار لاعبين الآن" />
        )}
      </AdminCard>

      <AdminCard
        title="النرد الملكي وتنين الرقم ٦"
        subtitle="الأوجه · الحجم · السرعة · فيديو ٦ · الأصوات · تنين ذهبي"
        actions={
          <button type="button" className="btn" onClick={() => setDiceOpen(!diceOpen)}>
            {diceOpen ? 'إخفاء' : 'فتح لوحة النرد'}
          </button>
        }
      >
        {diceOpen ? <RoyalDiceTab /> : <Empty text="افتح لوحة ROYAL DICE CONTROL من هنا" />}
      </AdminCard>
    </div>
  );
}
