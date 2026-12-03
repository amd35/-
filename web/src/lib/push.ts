import { Capacitor } from '@capacitor/core';
import { api } from './api';

/**
 * Real Android push (Firebase Cloud Messaging) through
 * `@capacitor/push-notifications`.
 *
 * The browser build never loads the plugin. On a real device the token is sent
 * to the server (`POST /api/push/register`), which keeps it for the signed-in
 * account; a token refresh is sent again on every launch. Tapping a notification
 * opens the screen named by its `route` data field.
 */

interface ChannelDefinition {
  id: string;
  name: string;
  description: string;
  importance: 0 | 1 | 2 | 3 | 4 | 5;
  lightColor: string;
}

/** Must match the channel ids the server targets (`server/src/push.ts`). */
const CHANNELS: ChannelDefinition[] = [
  { id: 'yalal_messages', name: 'الرسائل الخاصة', description: 'رسائل الأصدقاء والمحادثات', importance: 5, lightColor: '#ff3ea5' },
  { id: 'yalal_calls', name: 'المكالمات', description: 'المكالمات الواردة والفائتة', importance: 5, lightColor: '#22d3ee' },
  { id: 'yalal_rooms', name: 'دعوات الغرف', description: 'دعوات الغرف الصوتية', importance: 4, lightColor: '#a855f7' },
  { id: 'yalal_gifts', name: 'الهدايا', description: 'الهدايا المستلمة والجنطة', importance: 4, lightColor: '#f6c453' },
  { id: 'yalal_friends', name: 'طلبات الصداقة', description: 'طلبات الصداقة والمتابعون', importance: 3, lightColor: '#38bdf8' },
  { id: 'yalal_vip', name: 'VIP والاشتراكات', description: 'تنبيهات VIP والاشتراكات', importance: 3, lightColor: '#fbbf24' },
  { id: 'yalal_rewards', name: 'المكافآت والمستويات', description: 'المكافآت والجوائز والمستويات', importance: 3, lightColor: '#34d399' },
  { id: 'yalal_admin', name: 'إشعارات الإدارة', description: 'إعلانات وتنبيهات إدارة يلا فون', importance: 4, lightColor: '#f6c453' },
  { id: 'yalal_events', name: 'الفعاليات والمسابقات', description: 'الفعاليات والمسابقات والعروض', importance: 3, lightColor: '#fb7185' },
];

export interface ForegroundPush {
  title: string;
  body: string;
  route?: string;
}

interface PushHandlers {
  onForeground?: (push: ForegroundPush) => void;
  onOpen?: (route: string) => void;
}

let started = false;

export async function initNativePush(handlers: PushHandlers): Promise<void> {
  if (!Capacitor.isNativePlatform() || started) return;
  started = true;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');

    for (const channel of CHANNELS) {
      await PushNotifications.createChannel({
        id: channel.id,
        name: channel.name,
        description: channel.description,
        importance: channel.importance,
        visibility: 1,
        lights: true,
        lightColor: channel.lightColor,
        vibration: true,
      }).catch(() => undefined);
    }

    let permission = await PushNotifications.checkPermissions();
    if (permission.receive !== 'granted') permission = await PushNotifications.requestPermissions();
    if (permission.receive !== 'granted') {
      // Not granted: let a later launch (after the member enables it in Android
      // settings) try again instead of staying disabled for the whole session.
      started = false;
      return;
    }

    await PushNotifications.addListener('registration', (token) => {
      void api('/push/register', {
        method: 'POST',
        body: { token: token.value, platform: Capacitor.getPlatform() },
      }).catch(() => undefined);
    });
    await PushNotifications.addListener('registrationError', () => undefined);

    await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      const data = notification.data || {};
      handlers.onForeground?.({
        title: notification.title || 'يلا فون',
        body: notification.body || '',
        route: typeof data.route === 'string' && data.route.startsWith('/') ? data.route : undefined,
      });
    });

    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action.notification?.data || {};
      const route = typeof data.route === 'string' ? data.route : '';
      if (route.startsWith('/')) handlers.onOpen?.(route);
    });

    await PushNotifications.register();
  } catch {
    started = false;
  }
}
