import { Component, useEffect, useState, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';
import { setToken } from '../lib/api';
import type { BootErrorKind } from '../lib/auth';

/**
 * شاشات التشغيل والخطأ + حدود الأخطاء.
 *
 * The app had no error boundary at all: one component throwing (a null field in
 * an unexpected shape, a failed lazy chunk after a new release) unmounted the
 * whole tree and left a blank white page. These screens are deliberately styled
 * with inline CSS so they render even when a stylesheet or a lazy chunk failed.
 */

const wrap: CSSProperties = {
  minHeight: '100dvh',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 14,
  padding: 24,
  textAlign: 'center',
  background: '#0b1622',
  color: '#eaf3ff',
  fontFamily: "system-ui, 'Segoe UI', Tahoma, sans-serif",
  boxSizing: 'border-box',
};

const logo: CSSProperties = {
  width: 74,
  height: 74,
  borderRadius: 24,
  display: 'grid',
  placeItems: 'center',
  background: 'radial-gradient(circle at 30% 25%, #3caafc, #1c6fb8)',
  boxShadow: '0 12px 34px rgba(60, 170, 252, 0.35)',
  fontSize: 34,
  color: '#fff',
};

const card: CSSProperties = {
  maxWidth: 340,
  borderRadius: 20,
  background: '#132437',
  border: '1px solid rgba(120, 180, 240, 0.22)',
  padding: 22,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  alignItems: 'center',
  boxSizing: 'border-box',
};

const button: CSSProperties = {
  display: 'block',
  width: '100%',
  border: 0,
  borderRadius: 14,
  padding: 12,
  fontSize: 14,
  fontWeight: 700,
  background: '#3caafc',
  color: '#05243c',
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const ghost: CSSProperties = {
  ...button,
  background: 'transparent',
  color: '#cfe4f7',
  border: '1px solid rgba(120, 180, 240, 0.35)',
};

const muted: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.7, color: '#a9bdd2' };

/** شاشة تشغيل حقيقية — تظهر أثناء تهيئة الجلسة والبيانات الأساسية. */
export function BootScreen() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div style={wrap}>
      <div style={logo}>♥</div>
      <h1 style={{ margin: 0, fontSize: 20, letterSpacing: 0.4 }}>يلا فون</h1>
      <p style={muted}>{slow ? 'الاتصال بطيء… لحظات من فضلك' : 'جارٍ تشغيل التطبيق…'}</p>
      <div
        style={{
          width: 150,
          height: 4,
          borderRadius: 99,
          background: 'rgba(255,255,255,0.12)',
          overflow: 'hidden',
        }}
      >
        <i
          style={{
            display: 'block',
            width: '40%',
            height: '100%',
            borderRadius: 99,
            background: '#3caafc',
            animation: 'bs 1.1s ease-in-out infinite',
          }}
        />
      </div>
    </div>
  );
}

const BOOT_MESSAGES: Record<BootErrorKind | 'crash', string> = {
  network: 'تحقّق من اتصالك بالإنترنت ثم أعد المحاولة.',
  timeout: 'استغرق تشغيل التطبيق وقتاً أطول من المعتاد. تحقّق من الاتصال ثم أعد المحاولة.',
  server: 'الخدمة غير متاحة مؤقتاً. أعد المحاولة بعد لحظات.',
  crash: 'حدث خطأ غير متوقع أثناء العرض. أعد المحاولة، وستبقى بياناتك كما هي.',
};

/** شاشة خطأ واضحة — بلا تفاصيل تقنية وبلا شاشة بيضاء. */
export function BootErrorScreen({
  kind,
  onRetry,
  title,
}: {
  kind: BootErrorKind | 'crash';
  onRetry: () => void;
  title?: string;
}) {
  const backToLogin = () => {
    setToken(null);
    window.location.replace('/welcome');
  };
  return (
    <div style={wrap}>
      <div style={card}>
        <b style={{ fontSize: 17 }}>{title || 'تعذّر تشغيل التطبيق'}</b>
        <span style={muted}>{BOOT_MESSAGES[kind]}</span>
        <button type="button" style={button} onClick={onRetry}>
          إعادة المحاولة
        </button>
        <button type="button" style={ghost} onClick={backToLogin}>
          العودة إلى تسجيل الدخول
        </button>
      </div>
    </div>
  );
}

/**
 * بوابة التشغيل: تعرض شاشة التحميل أثناء التهيئة، وتتحوّل إلى شاشة خطأ عند
 * فشل الاتصال أو عند تجاوز المهلة — بدل التحميل اللانهائي.
 */
export function BootGate({
  bootError,
  onRetry,
  timeoutMs = 15000,
}: {
  bootError: BootErrorKind | null;
  onRetry: () => void;
  timeoutMs?: number;
}) {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    // A retry starts the clock again, so the card does not reappear instantly.
    setTimedOut(false);
    const timer = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [timeoutMs, bootError]);
  if (bootError || timedOut) {
    return <BootErrorScreen kind={bootError ?? 'timeout'} onRetry={onRetry} />;
  }
  return <BootScreen />;
}

const CHUNK_RELOAD_KEY = 'yalal.chunk-reload';
const CHUNK_RELOAD_WINDOW_MS = 60_000;

/** A lazy route whose file is gone (new release, stale cache) must self-heal once. */
function isChunkError(error: Error): boolean {
  return /dynamically imported module|Loading chunk|Importing a module script failed|error loading dynamically imported module/i.test(
    error.message || ''
  );
}

interface BoundaryProps {
  children: ReactNode;
  /** Changing this resets the boundary (used per route). */
  resetKey?: string;
  /** 'route' keeps the app shell usable, 'root' takes over the whole page. */
  scope?: 'root' | 'route';
}

interface BoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Logged for diagnosis; the visitor only sees the friendly card below.
    console.error('[boot] render failed', error, info.componentStack);
    if (isChunkError(error)) {
      try {
        const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
        if (Date.now() - last > CHUNK_RELOAD_WINDOW_MS) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        /* storage unavailable: the card below still offers a retry */
      }
    }
  }

  componentDidUpdate(previous: BoundaryProps): void {
    if (this.state.error && previous.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private retry = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <BootErrorScreen
        kind="crash"
        onRetry={this.retry}
        title={this.props.scope === 'route' ? 'تعذّر فتح هذه الصفحة' : 'تعذّر تشغيل التطبيق'}
      />
    );
  }
}
