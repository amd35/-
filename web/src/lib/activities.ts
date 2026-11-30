import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { useRealtime } from './realtime';

/**
 * The three interactive home banners. Everything here is served by the API from
 * the database: the banners, their rotating artwork and the live rankings.
 */

export type ActivityKind = 'recharge' | 'spend' | 'room';
export type ActivityPeriod = 'daily' | 'weekly' | 'monthly';

export interface ActivityMedia {
  id: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  sortOrder: number;
}

export interface ActivityPrize {
  rank: number;
  titleAr: string;
  titleEn: string;
  coins: number;
}

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  isActive: boolean;
  slideIntervalMs: number;
  animationSpeed: number;
  sortOrder: number;
  media: ActivityMedia[];
  prizes: ActivityPrize[];
}

export interface RankingEntry {
  rank: number;
  id: string;
  code: string;
  name: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  subtitle: string | null;
  value: number;
  isMe: boolean;
}

export interface ActivityRanking {
  activity: ActivityItem;
  period: ActivityPeriod;
  entries: RankingEntry[];
  me: RankingEntry | null;
  prizes: ActivityPrize[];
  stats: { participants: number; total: number };
  generatedAt: string;
}

export const PERIODS: ActivityPeriod[] = ['daily', 'weekly', 'monthly'];

export function activityText(lang: 'ar' | 'en', ar: string, en: string): string {
  const primary = (lang === 'ar' ? ar : en).trim();
  if (primary) return primary;
  return (lang === 'ar' ? en : ar).trim();
}

export function useActivities() {
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { on } = useRealtime();

  const reload = useCallback(async () => {
    try {
      const response = await api<{ activities: ActivityItem[] }>('/activities');
      setActivities(response.activities);
    } catch {
      /* the home page stays usable without banners */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // The admin panel broadcasts whenever a banner, its artwork or a prize changes.
  useEffect(() => on('activities', () => void reload()), [on, reload]);

  return { activities, loading, reload };
}

export function fetchRanking(kind: ActivityKind, period: ActivityPeriod): Promise<ActivityRanking> {
  return api<ActivityRanking>(`/activities/${kind}/ranking?period=${period}`);
}
