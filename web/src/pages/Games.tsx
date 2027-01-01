import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatCoins, Icon, Spinner } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { CurrencyIcon } from '../components/CurrencyIcon';
import type { GameSnapshot } from '../lib/gameTypes';
import type { LudoLobby } from '../lib/ludoTypes';
import type { JackarooLobby } from '../lib/jackarooTypes';

/** Games section: a stage for the app's games only. */
export default function Games() {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const [data, setData] = useState<GameSnapshot | null>(null);
  const [ludo, setLudo] = useState<LudoLobby | null>(null);
  const [jackaroo, setJackaroo] = useState<JackarooLobby | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [stones, ludoLobby, jackarooLobby] = await Promise.all([
      api<GameSnapshot>('/game').catch(() => null),
      api<LudoLobby>('/ludo').catch(() => null),
      api<JackarooLobby>('/jackaroo').catch(() => null),
    ]);
    setData(stones);
    setLudo(ludoLobby);
    setJackaroo(jackarooLobby);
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
                <b className="games-tile-name">كيرم CARROM</b>
                <span className="games-tile-sub">اللوحة الخشبية والملكة الحمراء — مباريات حقيقية فقط</span>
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

            <button
              type="button"
              className="games-tile games-tile-jackaroo"
              onClick={() => navigate(jackaroo?.active ? `/jackaroo/${jackaroo.active.id}` : '/jackaroo')}
            >
              <span className="games-tile-cover games-tile-cover-jackaroo">
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <defs>
                    <linearGradient id="jkrTileGold" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#fff2c2" />
                      <stop offset="50%" stopColor="#e8b64a" />
                      <stop offset="100%" stopColor="#b8860b" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M 50,6 C 78,6 94,22 94,50 C 94,78 78,94 50,94 C 22,94 6,78 6,50 C 6,22 22,6 50,6 Z"
                    fill="url(#jkrTileGold)"
                  />
                  <path
                    d="M 50,11 C 75,11 89,25 89,50 C 89,75 75,89 50,89 C 25,89 11,75 11,50 C 11,25 25,11 50,11 Z"
                    fill="#efdcae"
                  />
                  <polygon points="50,32 62,50 50,68 38,50" fill="#0d0b0a" stroke="#e8b64a" strokeWidth="2" />
                  <text x="50" y="24" textAnchor="middle" fontSize="13" fill="#0d0b0a">
                    ♣
                  </text>
                  <text x="50" y="82" textAnchor="middle" fontSize="13" fill="#0d0b0a">
                    ♠
                  </text>
                  <text x="22" y="55" textAnchor="middle" fontSize="13" fill="#e8402f">
                    ♥
                  </text>
                  <text x="78" y="55" textAnchor="middle" fontSize="13" fill="#e8402f">
                    ♦
                  </text>
                </svg>
                <span className="games-tile-cover-tag">جديد</span>
              </span>
              <span className="games-tile-body">
                <span className="games-tile-badge">
                  <span className="game-online-dot" aria-hidden="true" />
                  {t('gamesPlayersOnline', { n: jackaroo?.live ?? 0 })}
                </span>
                <b className="games-tile-name">جاكارو — JACKAROO</b>
                <span className="games-tile-sub">لعبة الأوراق والكرات — 4 لاعبين وفريقان</span>
                <span className="games-tile-meta">
                  <span>{jackaroo?.active ? 'لديك طاولة قائمة' : 'غرف عامة وخاصة'}</span>
                  <span>أوراق حقيقية</span>
                </span>
              </span>
              <span className="games-tile-cta">
                <Icon name="play" size={15} fill="currentColor" />
                {jackaroo?.active ? 'متابعة' : t('gamesPlayNow')}
              </span>
            </button>

          </>
        )}
      </div>
    </AppShell>
  );
}
