/** Shared types for YALLA PHONE — ROYAL LOVE (server payloads + stage bands). */

export interface LoveLevelInfo {
  key: string;
  nameAr: string;
  color: string;
  from: number;
  to: number;
}

export const LOVE_STAGES: LoveLevelInfo[] = [
  { key: 'intro', nameAr: 'بداية التعارف', color: '#8a7bff', from: 0, to: 19 },
  { key: 'like', nameAr: 'الإعجاب', color: '#b06bff', from: 20, to: 39 },
  { key: 'closer', nameAr: 'التقارب', color: '#ff4fa3', from: 40, to: 59 },
  { key: 'harmony', nameAr: 'الانسجام', color: '#ff3d6e', from: 60, to: 79 },
  { key: 'royal', nameAr: 'الحب الملكي', color: '#ff5d8f', from: 80, to: 99 },
  { key: 'double', nameAr: 'الحب المزدوج المكتمل', color: '#ffd75e', from: 100, to: 100 },
];

export interface LovePartnerInfo {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  gender: string | null;
}

export interface LoveFrameInfo {
  id: string;
  name: string;
  kind: string;
  design: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  minHearts: number;
}

export interface LoveChallengeState {
  day: string;
  challenge: {
    key: string;
    title: string;
    description: string;
    kind: string;
    target: number;
    hearts: number;
  };
  question: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
  myAnswer: string | null;
  partnerAnswer: string | null;
  heartsGranted: number;
}

export interface LoveRelationshipState {
  id: string;
  partner: LovePartnerInfo;
  hearts: number;
  level: LoveLevelInfo;
  frame: LoveFrameInfo | null;
  startedAt: string;
  days: number;
  status: 'active';
}

export interface LovePairPayload {
  pairId: string;
  hearts: number;
  targetHearts: number;
  level: LoveLevelInfo;
  daily: { day: string; hearts: number; cap: number };
  challenge: LoveChallengeState | null;
  relationship: LoveRelationshipState | null;
  incoming: { id: string; price: number; createdAt: string; requester: LovePartnerInfo } | null;
  outgoing: { id: string; price: number; createdAt: string; target: LovePartnerInfo } | null;
  canPropose: { ok: boolean; reason: string | null };
  price: number;
  myBalance: number;
  partner: LovePartnerInfo;
  peerBusy: boolean;
  rewards: { message: number; gift: number; challenge: number; daily: number };
}

export interface LoveInboxPayload {
  settings: { enabled: boolean; targetHearts: number; price: number; dailyCap: number };
  current: LoveRelationshipState | null;
  incoming: {
    id: string;
    price: number;
    createdAt: string;
    user: LovePartnerInfo | null;
  }[];
  outgoing: {
    id: string;
    price: number;
    createdAt: string;
    status: string;
    user: LovePartnerInfo | null;
  }[];
  history: {
    id: string;
    startedAt: string;
    endedAt: string | null;
    reason: string | null;
    hearts: number;
    partner: LovePartnerInfo;
  }[];
  frames: LoveFrameInfo[];
  stats: { total: number; active: number };
}

export function stageOf(hearts: number): LoveLevelInfo {
  const value = Math.max(0, Math.min(100, Math.round(hearts)));
  return LOVE_STAGES.find((stage) => value >= stage.from && value <= stage.to) ?? LOVE_STAGES[0];
}
