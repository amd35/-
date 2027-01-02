import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { EmptyState, Icon, Spinner, useToast } from '../lib/ui';
import { AppShell } from '../components/AppShell';
import { AgentCard, type PublicAgent } from '../components/topup/AgentCard';
import '../topup.css';

/**
 * «الوكلاء المعتمدون من يلا فون» — OFFICIAL YALLA PHONE AGENTS.
 *
 * Open to every member. The list, the search, the availability and the verified
 * filter all come from `GET /api/topup/agents`, which only returns live agencies
 * the administration has not hidden; the blue badge is `agents.verified`, set by
 * the administration alone.
 */
type Filter = 'all' | 'available' | 'verified' | 'top';

export default function AgentsDirectory() {
  const navigate = useNavigate();
  const toast = useToast();
  const { lang } = useI18n();
  const [agents, setAgents] = useState<PublicAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(async () => {
    try {
      const result = await api<{ agents: PublicAgent[] }>('/topup/agents', { fresh: true });
      setAgents(result.agents);
    } catch (error) {
      toast.push((error as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    let rows = agents;
    if (filter === 'available') rows = rows.filter((row) => row.available);
    if (filter === 'verified') rows = rows.filter((row) => row.verified);
    if (term) {
      rows = rows.filter(
        (row) =>
          (row.displayName || '').toLowerCase().includes(term) || row.username.includes(term)
      );
    }
    if (filter === 'top') {
      rows = [...rows].sort((a, b) => (b.rating.average ?? 0) - (a.rating.average ?? 0));
    }
    return rows;
  }, [agents, filter, query]);

  const openChat = async (agent: PublicAgent) => {
    try {
      const result = await api<{ conversationId: string }>('/chat/conversations', {
        method: 'POST',
        body: { userId: agent.id },
      });
      navigate(`/chats/${result.conversationId}`);
    } catch (error) {
      const failure = error as ApiError;
      if (failure.code === 'follow_required') {
        toast.push('تابع الوكيل أولاً ثم افتح المحادثة', 'info');
        navigate(`/u/${agent.id}`);
        return;
      }
      toast.push(failure.message, 'error');
    }
  };

  return (
    <AppShell
      title={lang === 'ar' ? 'الوكلاء المعتمدون' : 'Official agents'}
      subtitle={lang === 'ar' ? 'OFFICIAL YALLA PHONE AGENTS' : 'OFFICIAL YALLA PHONE AGENTS'}
      active="profile"
    >
      <div className="page tp-page">
        <section className="tp-hero">
          <div className="tp-hero-top">
            <span className="tp-hero-mark">
              <Icon name="shield" size={22} />
            </span>
            <div>
              <h2 className="tp-hero-title">
                <span>OFFICIAL AGENTS</span>
              </h2>
              <p className="tp-hero-sub">الوكلاء المعتمدون من يلا فون — بشعار التوثيق الأزرق</p>
            </div>
          </div>
          <div className="tp-hero-facts">
            <div className="tp-fact">
              <b>{agents.length}</b>
              <span>وكيل معتمد</span>
            </div>
            <div className="tp-fact">
              <b>{agents.filter((row) => row.available).length}</b>
              <span>متاح الآن</span>
            </div>
            <div className="tp-fact">
              <b>{agents.filter((row) => row.verified).length}</b>
              <span>موثّق ✓</span>
            </div>
          </div>
        </section>

        <div className="tp-dir-search">
          <input
            className="input grow"
            placeholder="ابحث باسم الوكيل أو رقم ID"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            <Icon name="refresh" size={14} />
          </button>
        </div>

        <div className="tp-dir-chips">
          {(
            [
              ['all', 'الكل'],
              ['available', 'متاح الآن'],
              ['verified', 'المعتمدون'],
              ['top', 'الأعلى تقييماً'],
            ] as Array<[Filter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`tp-chip ${filter === key ? 'on' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <Spinner label={lang === 'ar' ? 'جارٍ تحميل الوكلاء…' : 'Loading agents…'} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon="users"
            title="لا يوجد وكيل مطابق"
            hint="جرّب بحثاً آخر أو أزل التصفية."
          />
        ) : (
          <div className="tp-dir-grid">
            {visible.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                onMessage={(row) => void openChat(row)}
                onRequest={(row) => navigate(`/topup?agent=${row.id}`)}
              />
            ))}
          </div>
        )}

        <button type="button" className="btn btn-ghost" onClick={() => navigate('/topup')}>
          <Icon name="sparkle" size={15} /> صفحة ICE TOPUP
        </button>
      </div>
    </AppShell>
  );
}
