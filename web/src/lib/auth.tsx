import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, getToken, setToken } from './api';

/** Why the first profile load failed — drives the Arabic error screen. */
export type BootErrorKind = 'network' | 'timeout' | 'server';

export interface SelfUser {
  frame: { id: string; design: string | null; kind: string; imageUrl: string | null; rarity: string } | null;
  id: string;
  email: string | null;
  phone: string | null;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  gender: string | null;
  country: string | null;
  age: number | null;
  /** بطاقة الاكتشاف: الطول والمدينة والمهنة. */
  heightCm?: number | null;
  city?: string | null;
  occupation?: string | null;
  /** The royal/activity title worn under the name. */
  title?: string | null;
  isAdmin: boolean;
  security?: {
    strikes: number;
    suspendedUntil: string | null;
    banned?: boolean;
    banReason?: string | null;
  };
  provider: string;
  createdAt: string;
  verified?: boolean;
  /** Approved female identity verification — shows the gold badge by the name. */
  identityVerified?: boolean;
  identityStatus?: 'none' | 'pending' | 'verified' | 'rejected' | 'recheck';
  /** Email confirmation state (drives the «تأكيد بريدك» row in Settings). */
  emailVerified?: boolean;
  phoneVerified?: boolean;
  googleLinked?: boolean;
  /** الخصوصية: يستقبل مكالمات عشوائية (default true). */
  randomCallsAllowed?: boolean;
  lastLoginAt?: string | null;
  /** «دخول زائر»: a temporary read-only account that can be upgraded. */
  isGuest?: boolean;
  guestExpiresAt?: string | null;
  /** An admin-issued temporary password that must be replaced first. */
  mustChangePassword?: boolean;
}

export interface WalletInfo {
  balance: number;
  reserved: number;
  earned: number;
  spent: number;
  /** Second currency, credited by official recharge agents. */
  gold?: number;
  /** Withdrawable gift profits (beans). */
  beans?: number;
}

/** Official recharge agency, present only while the admin keeps it active. */
export interface AgentSelfInfo {
  status: 'active' | 'suspended';
  commissionPercent: number;
  coinsBalance: number;
  goldBalance: number;
  dueCommission: number;
}

export interface FreeCallInfo {
  enabled: boolean;
  perDay: number;
  used: number;
  voiceUsed: number;
  videoUsed: number;
  remaining: number;
  voiceRemaining: number;
  videoRemaining: number;
  shared: boolean;
  exempt: boolean;
  usageDate: string;
  nextResetAt: string;
}

export interface AppConfig {
  appName: string;
  voicePrice: number;
  videoPrice: number;
  freeCallsPerDay: number;
  freeCallsEnabled: boolean;
  paidCallsEnabled: boolean;
  minWithdrawalCoins: number;
  coinToIqdRate: number;
  supportContact: string;
}

export interface Me {
  user: SelfUser;
  /** The official rank the signed-in user currently holds, if any. */
  rank: import('../components/RankBadge').RankInfo | null;
  /** Sections of «لوحة الطاقم» this rank grants (`*` = the official administration). */
  staffPermissions?: string[];
  /** Normal level state (XP), independent of VIP. */
  level: import('../components/ProgressionBadges').LevelState;
  /** «المستوى الملكي» (1–50): unlocks animated pictures and the royal perks. */
  royalLevel?: number;
  /** Active VIP subscription, or null. */
  vip: import('../components/ProgressionBadges').VipInfo | null;
  /** Equipped non-frame cosmetics, keyed by category (id | namecard | bubble | entry). */
  cosmetics: Record<
    string,
    | {
        id: string;
        design: string | null;
        kind: string;
        imageUrl: string | null;
        rarity: string;
        name?: string;
        videoUrl?: string | null;
        videoPosterUrl?: string | null;
        videoDurationSeconds?: number;
        videoLoop?: boolean;
        videoSound?: boolean;
      }
    | undefined
  >;
  /** Royal administration identity, or null for a regular user. */
  adminLook: {
    rankKey: string;
    label: string;
    effectsEnabled: boolean;
    frameId: string | null;
    namecardId: string | null;
    bubbleId: string | null;
    entryId: string | null;
  } | null;
  wallet: WalletInfo;
  agent: AgentSelfInfo | null;
  freeCalls: FreeCallInfo;
  unreadNotifications: number;
  friendRequests: number;
  unreadMessages: number;
  config: AppConfig;
}

interface AuthResponse extends Me {
  token: string;
}

interface AuthValue {
  token: string | null;
  me: Me | null;
  loading: boolean;
  /** A transient failure while loading the profile (never a real sign-out). */
  bootError: BootErrorKind | null;
  /** Retries the profile load — the «إعادة المحاولة» button. */
  retry: () => Promise<void>;
  refresh: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  register: (payload: Record<string, unknown>) => Promise<{ devLink?: string }>;
  applyAuth: (response: AuthResponse) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setTokenState] = useState<string | null>(() => getToken());
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(Boolean(getToken()));
  const [bootError, setBootError] = useState<BootErrorKind | null>(null);
  const meRef = useRef<Me | null>(null);
  const bootErrorRef = useRef<BootErrorKind | null>(null);
  const lastOkRef = useRef(Date.now());

  const setMeSafe = useCallback((value: Me | null) => {
    meRef.current = value;
    setMe(value);
  }, []);

  const setBootErrorSafe = useCallback((value: BootErrorKind | null) => {
    bootErrorRef.current = value;
    setBootError(value);
  }, []);

  /**
   * Loads the profile. A cold start retries a few times (the API may still be
   * waking up); only a real 401/403 signs the device out, so a dropped
   * connection never throws a signed-in member back to the welcome screen.
   */
  const refresh = useCallback(async () => {
    if (!getToken()) {
      setMeSafe(null);
      setBootErrorSafe(null);
      setLoading(false);
      return;
    }
    const isBoot = !meRef.current;
    setLoading(true);
    if (isBoot) setBootErrorSafe(null);
    const attempts = isBoot ? 3 : 1;
    let kind: BootErrorKind = 'network';
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const data = await api<Me>('/auth/me', { fresh: true });
        setMeSafe(data);
        setTokenState(getToken());
        lastOkRef.current = Date.now();
        setBootErrorSafe(null);
        setLoading(false);
        return;
      } catch (error) {
        const status = (error as { status?: number }).status ?? 0;
        if (status === 401 || status === 403) {
          setToken(null);
          setTokenState(null);
          setMeSafe(null);
          setBootErrorSafe(null);
          setLoading(false);
          return;
        }
        const code = (error as { code?: string }).code;
        kind = code === 'timeout' ? 'timeout' : status >= 500 || code === 'bad_response' ? 'server' : 'network';
        if (attempt + 1 < attempts) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        }
      }
    }
    setLoading(false);
    // A failed background refresh keeps the last known state on screen; only a
    // cold start with no profile yet surfaces the error screen.
    if (!meRef.current) setBootErrorSafe(kind);
  }, [setBootErrorSafe, setMeSafe]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Back from the background / a dropped network: re-read the profile instead of
  // keeping a stale shell (and retry at once if the boot screen is showing).
  useEffect(() => {
    const maybeRefresh = () => {
      if (!getToken()) return;
      const idleMs = Date.now() - lastOkRef.current;
      if (!meRef.current || bootErrorRef.current || idleMs > 5 * 60_000) void refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') maybeRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', maybeRefresh);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', maybeRefresh);
    };
  }, [refresh]);

  const applyAuth = useCallback(
    (response: AuthResponse) => {
      setToken(response.token);
      setTokenState(response.token);
      const { token: _token, ...rest } = response;
      setMeSafe(rest as Me);
      lastOkRef.current = Date.now();
      setBootErrorSafe(null);
      setLoading(false);
    },
    [setBootErrorSafe, setMeSafe]
  );

  const login = useCallback(
    async (identifier: string, password: string) => {
      const response = await api<AuthResponse>('/auth/login', {
        method: 'POST',
        body: { identifier, password },
      });
      applyAuth(response);
    },
    [applyAuth]
  );

  const register = useCallback(
    async (payload: Record<string, unknown>) => {
      const response = await api<AuthResponse & { emailVerification?: { devLink?: string } }>(
        '/auth/register',
        { method: 'POST', body: payload }
      );
      applyAuth(response);
      return { devLink: response.emailVerification?.devLink };
    },
    [applyAuth]
  );

  const logout = useCallback(() => {
    setToken(null);
    setTokenState(null);
    setMeSafe(null);
    setBootErrorSafe(null);
  }, [setBootErrorSafe, setMeSafe]);

  const value = useMemo<AuthValue>(
    () => ({
      token,
      me,
      loading,
      bootError,
      retry: refresh,
      refresh,
      login,
      register,
      applyAuth,
      logout,
    }),
    [token, me, loading, bootError, refresh, login, register, applyAuth, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
