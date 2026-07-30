import { apiJson } from './client';

export type SessionKeyStatus = {
  session_id: string | null;
  key_id: string | null;
  usage: number;
  limit: number;
  handoff_at: number;
  needs_handoff: boolean;
  usage_label: string | null;
};

export async function getSessionKeyStatus(): Promise<SessionKeyStatus> {
  return apiJson('/v1/session/key', { method: 'GET', session: true });
}

export async function resetSessionKey(): Promise<void> {
  await apiJson('/v1/session/key/reset', { method: 'POST', body: {}, session: true });
}
