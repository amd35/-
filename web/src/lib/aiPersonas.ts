import { api } from './api';

/** Client side of the AI companions API (مكالمات الذكاء الاصطناعي). */

export interface AiPersona {
  id: string;
  code: string;
  name: string;
  gender: string;
  age: number;
  country: string | null;
  dialect: string | null;
  personality: string | null;
  style: string | null;
  greeting: string | null;
  bio?: string | null;
  interests?: string[];
  traits?: string[];
  tone?: string | null;
  voicePitch: number;
  voiceRate: number;
  voiceHint: string | null;
  look: Record<string, unknown>;
  avatarUrl: string | null;
  photoStatus?: string;
  photoLicense?: string | null;
  photoCredit?: string | null;
  isActive: boolean;
  isBanned?: boolean;
  messagesSent?: number;
  isFavorite?: boolean;
}

export interface AiCallRecord {
  id: string;
  kind: string;
  mode: string;
  seconds: number;
  turns: number;
  startedAt: string;
  endedAt: string | null;
  persona: { id: string; name: string; look: Record<string, unknown> };
}

export interface AiReply {
  text: string;
  emotion: 'happy' | 'love' | 'shy' | 'sad' | 'excited' | 'neutral';
  provider: 'local' | 'openai';
}

export async function listPersonas(params: {
  gender?: string;
  q?: string;
  favorite?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ personas: AiPersona[]; total: number }> {
  const search = new URLSearchParams();
  search.set('gender', params.gender || 'all');
  if (params.q) search.set('q', params.q);
  if (params.favorite) search.set('favorite', '1');
  search.set('limit', String(params.limit ?? 60));
  search.set('offset', String(params.offset ?? 0));
  return api(`/ai-girls/personas?${search.toString()}`);
}

export async function getPersona(id: string): Promise<{ persona: AiPersona }> {
  return api(`/ai-girls/personas/${id}`);
}

export async function favoritePersonas(): Promise<{ personas: AiPersona[] }> {
  return api('/ai-girls/favorites');
}

export async function randomPersona(gender = 'female', exclude?: string): Promise<{ persona: AiPersona }> {
  const search = new URLSearchParams({ gender });
  if (exclude) search.set('exclude', exclude);
  return api(`/ai-girls/personas/random?${search.toString()}`);
}

export async function toggleFavorite(id: string): Promise<{ favorite: boolean }> {
  return api(`/ai-girls/personas/${id}/favorite`, { method: 'POST' });
}

export async function startAiCall(
  personaId: string,
  kind: 'video' | 'voice',
  mode: 'voice' | 'text' = 'voice'
): Promise<{ call: { id: string; startedAt: string }; persona: AiPersona; greeting: string | null }> {
  return api('/ai-girls/calls', { method: 'POST', body: { personaId, kind, mode } });
}

export async function sendAiMessage(
  callId: string,
  text: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<AiReply> {
  return api(`/ai-girls/calls/${callId}/reply`, { method: 'POST', body: { text, history } });
}

export async function updateAiCall(
  callId: string,
  patch: { seconds?: number; turns?: number; ended?: boolean }
): Promise<{ ok: boolean }> {
  return api(`/ai-girls/calls/${callId}`, { method: 'PATCH', body: patch });
}

export async function aiCallHistory(): Promise<{ calls: AiCallRecord[] }> {
  return api('/ai-girls/calls?limit=50');
}
