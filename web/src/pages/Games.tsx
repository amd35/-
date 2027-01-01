import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatCoins, Icon, Spinner } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { CurrencyIcon } from '../components/CurrencyIcon';
import type { GameSnapshot } from '../lib/gameTypes';
import type { LudoLobby } from '../lib/ludoTypes';

/** Games section: a stage for the app's games only. */
export default function Games() {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const [data, setData] = useState<GameSnapshot | null>(null);
  const [ludo, setLudo] = useState<LudoLobby | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [stones, ludoLobby] = await Promise.all([
      api<GameSnapshot>('/game').catch(() => null),
      api<LudoLobby>('/ludo').catch(() => null),
    ]);
    setData(stones);
    setLudo(ludoLobby);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const settings = data?.settings;
  const maxPrize = settings
    ? settings.maxEntry * 2 - Math.floor((settings.maxEntry * 2 * settings.appPercent) / 100)
    : 0;

  return (
    <AppShell title={t('gamesTitle')} subtitle={t('gamesSubtitle')} active="games">
      <div className="page games-page" dir={dir}>
        <section className="game-hero">
          <span className="game-hero-crown" aria-hidden="true">
            🎮
          </span>
          <h1>{t('gamesTitle')}</h1>
          <p className="game-hero-sub">{t('gamesHint')}</p>
          <div className="game-hero-board" aria-hidden="true">
            <span className="game-hero-ring" />
            <span className="game-hero-stone white s1" />
            <span className="game-hero-stone black s2" />
            <span className="game-hero-stone white s3" />
            <span className="game-hero-stone black s4" />
            <span className="game-hero-stone white s5" />
            <span className="game-hero-stone gold s6" />
          </div>
        </section>

        {loading && !data ? (
          <Spinner />
        ) : (
          <>
            <section className="games-stats">
              <div className="games-stat">
                <CurrencyIcon code="GOLD" size={18} />
                <b>{formatCoins(data?.gold ?? 0)}</b>
                <span>{t('gamesGold')}</span>
              </div>
              <div className="games-stat">
                <b>{data?.stats.wins ?? 0}</b>
                <span>{t('gamesWins')}</span>
              </div>
              <div className="games-stat">
                <b>{data?.stats.played ?? 0}</b>
                <span>{t('gamesPlayed')}</span>
              </div>
            </section>

            <button type="button" className="games-tile" onClick={() => navigate('/game')}>
              <span className="games-tile-art" aria-hidden="true">
                <span className="games-tile-stone white" />
                <span className="games-tile-stone black" />
                <span className="games-tile-stone gold" />
              </span>
              <span className="games-tile-body">
                <span className="games-tile-badge">
                  <span className="game-online-dot" aria-hidden="true" />
                  {settings?.enabled
                    ? t('gamesPlayersOnline', { n: data?.online ?? 0 })
                    : t('gamesOffline')}
                </span>
                <b className="games-tile-name">أم الحجار</b>
                <span className="games-tile-sub">لعبة الحجارة — مباريات حقيقية فقط</span>
                {settings?.enabled ? (
                  <span className="games-tile-meta">
                    <span>
                      {t('gamesEntryFrom')} <b>{formatCoins(settings.minEntry)}</b>
                    </span>
                    <span>
                      {t('gamesPrizeUpTo')} <b>{formatCoins(maxPrize)}</b>
                    </span>
                  </span>
                ) : null}
              </span>
              <span className="games-tile-cta">
                <Icon name="play" size={15} fill="currentColor" />
                {t('gamesPlayNow')}
              </span>
            </button>

            <button
              type="button"
              className="games-tile games-tile-ludo"
              onClick={() => navigate(ludo?.active ? `/ludo/${ludo.active.matchId}` : '/ludo')}
            >
              <span className="games-tile-cover">
                <img src="/games/ludo-board.jpg" alt="لوحة TON LUDO GOLD" loading="lazy" />
                <span className="games-tile-cover-tag">GOLD</span>
              </span>
              <span className="games-tile-body">
                <span className="games-tile-badge">
                  <span className="game-online-dot" aria-hidden="true" />
                  {ludo && !ludo.settings.enabled
                    ? t('gamesOffline')
                    : t('gamesPlayersOnline', { n: ludo?.online ?? 0 })}
                </span>
                <b className="games-tile-name">TON LUDO GOLD</b>
                <span className="games-tile-sub">لودو أونلاين — من 2 إلى 4 لاعبين حقيقيين</span>
                <span className="games-tile-meta">
                  <span>
                    {ludo?.active ? 'لديك طاولة قائمة' : 'غرف عامة وخاصة'}
                  </span>
                  <span>دردشة داخل الطاولة</span>
                </span>
              </span>
              <span className="games-tile-cta">
                <Icon name="play" size={15} fill="currentColor" />
                {ludo?.active ? 'متابعة' : t('gamesPlayNow')}
              </span>
            </button>

            <button type="button" className="games-tile games-tile-ludo" onClick={() => navigate('/interactive')}>
              <span className="games-tile-cover">
                <img src="/games/ludo-board.jpg" alt="عالم يلا فون التفاعلي" loading="lazy" />
                <span className="games-tile-cover-tag">تفاعلي</span>
              </span>
              <span className="games-tile-body">
                <span className="games-tile-badge">
                  <span className="game-online-dot" aria-hidden="true" />
                  10,000 حساب افتراضي
                </span>
                <b className="games-tile-name">عالم يلا فون التفاعلي</b>
                <span className="games-tile-sub">غرف · مهام · بطاقات مراسلة · ألعاب جماعية</span>
                <span className="games-tile-meta">
                  <span>حسابات افتراضية</span>
                  <span>مهام ومكافآت</span>
                </span>
              </span>
              <span className="games-tile-cta">
                <Icon name="play" size={15} fill="currentColor" />
                ادخل العالم
              </span>
            </button>
          </>
        )}
      </div>
    </AppShell>
  );
}
