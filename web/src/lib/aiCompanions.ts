import { api } from './api';
import type { AiPersona } from './aiPersonas';

/** Client of the 2,500-companion chat, inbox, subscription and engine status. */

export interface CompanionStatus {
  engine: { provider: 'ai' | 'local'; ready: boolean; model: string; keyConfigured: boolean };
  budget: {
    spentToday: number;
    spentMonth: number;
    callsToday: number;
    failuresToday: number;
    dailyBudgetUsd: number;
    monthlyBudgetUsd: number;
    dailyLeftUsd: number;
    monthlyLeftUsd: number;
    allowed: boolean;
  };
  subscription: { enabled: boolean };
  eligible: boolean;
  settings: {
    enabled: boolean;
    autoMessagesEnabled: boolean;
    messagesPerHour: number;
    quietStart: number;
    quietEnd: number;
  };
  disclosure: string;
}

export interface CompanionInboxItem {
  personaId: string;
  name: string;
  avatarUrl: string | null;
  look: Record<string, unknown>;
  dialect: string | null;
  photoStatus: string;
  banned: boolean;
  autoEnabled: boolean;
  blocked: boolean;
  unread: number;
  lastMessage: { body: string | null; role: string | null; createdAt: string } | null;
}

export interface CompanionMessage {
  id: string;
  role: 'user' | 'persona';
  body: string;
  provider?: string | null;
  createdAt: string;
}

export interface CompanionConversation {
  conversation: { id: string; personaId: string; autoEnabled: boolean; blocked: boolean };
  persona: AiPersona;
  messages: CompanionMessage[];
}

export async function companionStatus(): Promise<CompanionStatus> {
  return api('/ai-girls/status');
}

export async function setCompanionSubscription(enabled: boolean): Promise<{ enabled: boolean }> {
  return api('/ai-girls/subscription', { method: 'POST', body: { enabled } });
}

export async function companionInbox(): Promise<{ conversations: CompanionInboxItem[] }> {
  return api('/ai-girls/inbox');
}

export async function openCompanionConversation(personaId: string): Promise<CompanionConversation> {
  return api('/ai-girls/conversations', { method: 'POST', body: { personaId } });
}

export async function getCompanionConversation(personaId: string): Promise<CompanionConversation> {
  return api(`/ai-girls/conversations/${personaId}`);
}

export async function sendCompanionMessage(
  personaId: string,
  text: string
): Promise<{ userMessage: CompanionMessage; reply: CompanionMessage }> {
  return api(`/ai-girls/conversations/${personaId}/messages`, { method: 'POST', body: { text } });
}

export async function markCompanionRead(personaId: string): Promise<{ ok: boolean }> {
  return api(`/ai-girls/conversations/${personaId}/read`, { method: 'POST' });
}

export async function updateCompanionConversation(
  personaId: string,
  patch: { autoEnabled?: boolean; blocked?: boolean }
): Promise<{ autoEnabled: boolean; blocked: boolean }> {
  return api(`/ai-girls/conversations/${personaId}`, { method: 'PATCH', body: patch });
}

export async function deleteCompanionConversation(personaId: string): Promise<{ deleted: boolean }> {
  return api(`/ai-girls/conversations/${personaId}`, { method: 'DELETE' });
}
