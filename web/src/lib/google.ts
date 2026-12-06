/**
 * Real Google sign-in.
 *
 * In a browser it loads Google's client script on demand and opens the OAuth
 * popup flow. Inside the Android shell that window is blocked by Google, so the
 * ID token comes from the native Play Services SDK through the `GoogleSignIn`
 * Capacitor plugin instead. Both paths return tokens the server verifies
 * against `GOOGLE_CLIENT_ID`.
 */
interface GoogleTokenResponse {
  access_token?: string;
  id_token?: string;
  error?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (options?: { prompt?: string }) => void;
}

interface GoogleOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: { message?: string; type?: string }) => void;
  }) => GoogleTokenClient;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('Could not reach Google sign-in'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

interface GoogleSignInPlugin {
  signIn(options: { serverClientId: string }): Promise<{
    idToken?: string;
    email?: string;
    displayName?: string;
    photoUrl?: string;
  }>;
}

/**
 * Native path: the Android shell's Play Services SDK returns the ID token
 * directly, no browser window involved. Returns null in a normal browser.
 */
async function nativeCredential(
  clientId: string
): Promise<{ idToken?: string; accessToken?: string } | null> {
  const { Capacitor, registerPlugin } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return null;

  const plugin = registerPlugin<GoogleSignInPlugin>('GoogleSignIn');
  try {
    const result = await plugin.signIn({ serverClientId: clientId });
    if (!result?.idToken) throw new Error('missing_id_token');
    return { idToken: result.idToken };
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'cancelled') throw new Error('تم إلغاء تسجيل الدخول بجوجل');
    if (code === 'missing_client_id') throw new Error('تسجيل الدخول بجوجل غير مفعّل بعد');
    throw new Error('تعذّر تسجيل الدخول بجوجل، حاول مرة أخرى');
  }
}

export async function googleCredential(
  clientId: string
): Promise<{ idToken?: string; accessToken?: string }> {
  const native = await nativeCredential(clientId);
  if (native) return native;

  await loadScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Google sign-in is not available in this browser');

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      callback: (response) => {
        if (response.error) {
          reject(
            new Error(
              response.error === 'popup_closed_by_user'
                ? 'Google sign-in was cancelled'
                : 'Google sign-in failed'
            )
          );
          return;
        }
        if (!response.access_token) {
          reject(new Error('Google sign-in failed'));
          return;
        }
        resolve({ idToken: response.id_token, accessToken: response.access_token });
      },
      error_callback: (error) => reject(new Error(error?.message || 'Google sign-in failed')),
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });
}
