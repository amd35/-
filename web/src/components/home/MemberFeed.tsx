import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useRealtime } from '../../lib/realtime';
import { Avatar, EmptyState, Icon, Sheet, useToast } from '../../lib/ui';
import { LevelBadge } from '../ProgressionBadges';
import { RankBadge, type RankInfo } from '../RankBadge';
import { GenderFilter, type Gender } from '../GenderPicker';
import { countryCodeOf } from './HomeFlags';
import '../../memberFeed.css';

type Tab = 'recommended' | 'online' | 'new' | 'popular';

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'recommended', label: 'التوصيات' },
  { key: 'online', label: 'أونلاين' },
  { key: 'new', label: 'جديد' },
  { key: 'popular', label: 'رائج' },
];

interface Member {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  gender: string | null;
  country: string | null;
  age: number | null;
  heightCm: number | null;
  city: string | null;
  occupation: string | null;
  level: number;
  online: boolean;
  verified: boolean;
  photoCount?: number;
  rank?: RankInfo | null;
}

const COUNTRY_NAMES: Record<string, string> = {
  IQ: 'العراق',
  SA: 'السعودية',
  AE: 'الإمارات',
  KW: 'الكويت',
  JO: 'الأردن',
  EG: 'مصر',
  SY: 'سوريا',
  LB: 'لبنان',
  TR: 'تركيا',
  MA: 'المغرب',
  DZ: 'الجزائر',
  TN: 'تونس',
  YE: 'اليمن',
  OM: 'عُمان',
  QA: 'قطر',
  BH: 'البحرين',
  PS: 'فلسطين',
  SD: 'السودان',
  LY: 'ليبيا',
};

function countryName(code: string | null): string {
  if (!code) return '';
  return COUNTRY_NAMES[code.toUpperCase()] ?? code.toUpperCase();
}

function metaChips(member: Member): string[] {
  const chips: string[] = [];
  if (member.heightCm) chips.push(`${member.heightCm}cm`);
  if (member.age) chips.push(`${member.age} سنة`);
  const place = countryName(member.country);
  if (place) chips.push(place);
  if (member.city) chips.push(member.city);
  if (member.occupation) chips.push(member.occupation);
  return chips;
}

/**
 * «التوصيات · أونلاين · جديد · رائج» — the member list of the reference home
 * screen. Every row is a real account read from `/api/users`; presence comes from
 * the websocket (`online`) and refreshes through the coalescer, so the list stays
 * live without refetching on every presence event.
 */
export function MemberFeed() {
  const navigate = useNavigate();
  const toast = useToast();
  const { online, onCoalesced } = useRealtime();

  const [tab, setTab] = useState<Tab>('recommended');
  const [users, setUsers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [gender, setGender] = useState<'' | Gender>('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const query = new URLSearchParams({ filter: tab, limit: '30' });
        if (gender) query.set('gender', gender);
        const response = await api<{ users: Member[] }>(`/users?${query.toString()}`);
        setUsers(response.users ?? []);
      } catch (error) {
        if (!quiet) toast.push((error as Error).message, 'error');
      } finally {
        setLoading(false);
      }
    },
    [tab, gender, toast]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const off = onCoalesced(
      'presence',
      () => {
        if (!document.hidden) void load(true);
      },
      3000
    );
    return off;
  }, [onCoalesced, load]);

  const visible = useMemo(() => {
    let list = users;
    if (tab === 'online') list = list.filter((user) => online.has(user.id) || user.online);
    if (verifiedOnly) list = list.filter((user) => user.verified);
    return list;
  }, [users, tab, online, verifiedOnly]);

  const sayHi = async (member: Member) => {
    try {
      const response = await api<{ conversationId: string }>('/chat/conversations', {
        method: 'POST',
        body: { userId: member.id },
      });
      navigate(`/chats/${response.conversationId}`);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    }
  };

  return (
    <section className="mf">
      {/* 1 · the four entry buttons of the reference bar */}
      <div className="mf-actions">
        <button type="button" className="mf-act" onClick={() => navigate('/invite')} aria-label="الدعوات">
          <Icon name="gift" size={17} />
          <span>الدعوات</span>
        </button>
        <button type="button" className="mf-act" onClick={() => navigate('/rewards')} aria-label="مركز المكافآت">
          <Icon name="crown" size={17} />
          <span>المكافآت</span>
        </button>
        <button type="button" className="mf-act" onClick={() => navigate('/leaderboards')} aria-label="الكؤوس">
          <Icon name="trophy" size={17} />
        </button>
        <button
          type="button"
          className={`mf-act ${gender || verifiedOnly ? 'is-on' : ''}`}
          onClick={() => setFiltersOpen(true)}
          aria-label="الفلاتر"
        >
          <Icon name="filter" size={17} />
        </button>
      </div>

      {/* 2 · the two promo cards */}
      <div className="mf-cards">
        <button type="button" className="mf-card mf-card-gold" onClick={() => navigate('/rewards')}>
          <span className="mf-card-art" aria-hidden="true">🪙</span>
          <span className="mf-card-txt">
            <b>صندوق المكافآت</b>
            <em>500 للمتابعة</em>
          </span>
        </button>
        <button type="button" className="mf-card mf-card-green" onClick={() => navigate('/invite')}>
          <span className="mf-card-art" aria-hidden="true">🎁</span>
          <span className="mf-card-txt">
            <b>هدية</b>
            <em>اكسب مكافآت</em>
          </span>
        </button>
      </div>

      {/* 3 · the discovery tabs */}
      <div className="mf-tabs" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`mf-tab ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 4 · the member list */}
      {loading ? (
        <div className="mf-list">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton" style={{ height: 96, borderRadius: 18 }} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState icon="users" title="لا يوجد أعضاء في هذا التبويب" />
      ) : (
        <div className="mf-list">
          {visible.map((member) => {
            const isOnline = online.has(member.id) || member.online;
            const chips = metaChips(member);
            const flag = member.country ? countryCodeOf(member.country) : null;
            return (
              <article key={member.id} className="mf-row">
                <button
                  type="button"
                  className="mf-avatar"
                  onClick={() => navigate(`/u/${member.id}`)}
                  aria-label={member.displayName}
                >
                  <Avatar user={{ ...member, online: isOnline }} size={58} />
                  <i className={`mf-presence ${isOnline ? 'is-on' : ''}`} aria-hidden="true" />
                </button>

                <div className="mf-main">
                  <div className="mf-name">
                    {member.rank ? <RankBadge rank={member.rank} size={14} /> : null}
                    <LevelBadge level={member.level} size={13} />
                    <b>{member.displayName}</b>
                    {member.verified ? (
                      <span className="mf-verified" title="حساب موثّق">
                        <Icon name="check" size={10} />
                      </span>
                    ) : null}
                    {member.username ? <span className="mf-id">«{member.username}»</span> : null}
                  </div>

                  <div className="mf-meta">
                    {flag ? <span className={`fi fi-${flag.toLowerCase()} mf-flag`} /> : null}
                    {chips.map((chip) => (
                      <span key={chip} className="mf-chip">
                        {chip}
                      </span>
                    ))}
                    {member.photoCount ? (
                      <span className="mf-chip mf-chip-photo">
                        <Icon name="image" size={10} /> {member.photoCount}
                      </span>
                    ) : null}
                  </div>

                  {member.bio ? <p className="mf-bio">{member.bio}</p> : null}
                </div>

                <button
                  type="button"
                  className="mf-hi"
                  onClick={() => void sayHi(member)}
                  aria-label={`قل مرحباً لـ ${member.displayName}`}
                >
                  Hi
                </button>
              </article>
            );
          })}
        </div>
      )}

      <button type="button" className="mf-more" onClick={() => navigate('/rooms')}>
        <Icon name="users" size={15} /> كل الأعضاء والغرف
      </button>

      <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title="الفلاتر">
        <div className="stack">
          <div className="field">
            <label>الجنس</label>
            <GenderFilter value={gender} onChange={setGender} />
          </div>
          <label className="mf-toggle">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(event) => setVerifiedOnly(event.target.checked)}
            />
            <span>الحسابات الموثّقة فقط</span>
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              setGender('');
              setVerifiedOnly(false);
            }}
          >
            مسح الفلاتر
          </button>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setFiltersOpen(false)}>
            عرض النتائج
          </button>
          <span className="tiny muted center">تظهر لك {visible.length} عضوة الآن</span>
        </div>
      </Sheet>
    </section>
  );
}
