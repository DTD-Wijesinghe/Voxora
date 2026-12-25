import type { CreateSessionRequest, InputMode, Session } from '@voxora/contracts';
import type { JoinResult } from '../types';

export interface AuthSession { token: string; user: { role: 'admin' | 'user'; email: string; displayName: string; expiresAt: number }; }

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? window.location.origin;

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  public constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function login(input: { email: string; password: string; displayName?: string }): Promise<AuthSession> {
  return request<AuthSession>('/api/auth/login', { method: 'POST', body: JSON.stringify(input) });
}

export async function register(input: { email: string; password: string; displayName: string }): Promise<AuthSession> {
  return request<AuthSession>('/api/auth/register', { method: 'POST', body: JSON.stringify(input) });
}

export async function logout(token: string): Promise<void> {
  await request<void>('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers,
  });
  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    let code: string | undefined;
    try {
      const body = await response.json() as { message?: string; code?: string };
      message = body.message ?? message;
      code = body.code;
    } catch { /* Keep the status message for non-JSON responses. */ }
    throw new ApiError(response.status, message, code);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function createMockSession(input: CreateSessionRequest, joinCode = 'VOXORA'): Session {
  return {
    id: crypto.randomUUID(),
    joinCode,
    status: 'live',
    participants: [{ id: crypto.randomUUID(), displayName: input.displayName, targetLanguage: input.targetLanguage, isHost: true }],
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
}

export async function createSession(input: CreateSessionRequest): Promise<JoinResult> {
  try {
    return { session: await request<Session>('/api/sessions', { method: 'POST', body: JSON.stringify(input) }), isMock: false };
  } catch {
    return { session: createMockSession(input), isMock: true };
  }
}

export async function joinSession(input: CreateSessionRequest & { joinCode: string }): Promise<JoinResult> {
  // Joining is a server-authorized action. Never create a local fallback here:
  // an unknown code must remain an error instead of opening a fake room.
  const session = await request<Session>(`/api/sessions/${encodeURIComponent(input.joinCode)}/join`, {
    method: 'POST',
    body: JSON.stringify({
      displayName: input.displayName,
      targetLanguage: input.targetLanguage,
      ...(input.inputMode === undefined ? {} : { inputMode: input.inputMode }),
      ...(input.sourceLanguage === undefined ? {} : { sourceLanguage: input.sourceLanguage }),
    }),
  });
  return { session, isMock: false };
}

export async function leaveSession(sessionId: string, participantId: string): Promise<void> {
  await request<void>(`/api/sessions/${encodeURIComponent(sessionId)}/participants/${encodeURIComponent(participantId)}`, { method: 'DELETE' });
}

export async function getSession(sessionId: string): Promise<Session> {
  return request<Session>(`/api/sessions/${encodeURIComponent(sessionId)}`);
}

export async function updateParticipantPreferences(
  sessionId: string,
  participantId: string,
  preferences: { targetLanguage?: string; inputMode?: InputMode; sourceLanguage?: string },
): Promise<Session> {
  return request<Session>(`/api/sessions/${encodeURIComponent(sessionId)}/participants/${encodeURIComponent(participantId)}`, {
    method: 'PATCH',
    body: JSON.stringify(preferences),
  });
}

// Provisional until the backend exposes a participant-preference endpoint.
export async function updateLanguage(_sessionId: string, _language: string): Promise<void> {
  return Promise.resolve();
}

