import type { FastifyInstance } from 'fastify';
import { networkInterfaces } from 'os';
import { isSessionMode, type CreateSessionRequest, type InputMode, type Session } from '@voxora/contracts';
import {
  adminSessions,
  createUniqueJoinCode,
  expireSessionIfNeeded,
  leaveSessionParticipant,
  recordSessionHistory,
  sessions,
} from './store.js';

const DEFAULT_LARGE_AUDIENCE_LIMIT = 500;

/** Returns the active Wi-Fi or LAN IPv4 address, prioritizing real Wi-Fi/Ethernet subnets over virtual adapters (e.g. VirtualBox 192.168.56.x). */
function getLocalIp(): string {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const interfaces = networkInterfaces();

  // Prioritize active Wi-Fi interfaces
  for (const [name, ifaces] of Object.entries(interfaces)) {
    if (/wi-?fi|wlan/i.test(name)) {
      const match = ifaces?.find(i => i.family === 'IPv4' && !i.internal);
      if (match) return match.address;
    }
  }

  // Fallback: search non-internal IPv4 skipping typical host-only/virtual adapter subnets (192.168.56.x)
  for (const ifaces of Object.values(interfaces)) {
    for (const iface of ifaces ?? []) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('192.168.56.')) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

export function getSessionWebOrigin(): string {
  const webPort = process.env.WEB_PORT ?? '5173';
  return process.env.WEB_ORIGIN?.includes('localhost')
    ? `http://${getLocalIp()}:${webPort}`
    : (process.env.WEB_ORIGIN ?? `http://${getLocalIp()}:${webPort}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInputMode(value: unknown): value is InputMode {
  return value === 'mix' || value === 'single';
}

export async function registerSessionRoutes(app: FastifyInstance): Promise<void> {
  const webOrigin = getSessionWebOrigin();
  app.post<{ Body: CreateSessionRequest }>('/api/sessions', async (request, reply) => {
    const body: unknown = request.body;
    if (!isRecord(body)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_REQUEST', message: 'A valid session request is required' });
    }

    const mode = body.mode === undefined ? 'personal_two_way' : body.mode;
    if (!isSessionMode(mode)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_MODE', message: 'Session mode is not supported' });
    }

    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const targetLanguage = typeof body.targetLanguage === 'string' ? body.targetLanguage.trim() : '';
    if (!displayName || displayName.length > 40 || !targetLanguage) {
      return reply.code(400).send({ code: 'INVALID_SESSION_REQUEST', message: 'Display name and target language are required' });
    }

    const requestedLimit = body.participantLimit;
    if (requestedLimit !== undefined
      && (typeof requestedLimit !== 'number' || !Number.isInteger(requestedLimit) || requestedLimit < 1)) {
      return reply.code(400).send({ code: 'INVALID_PARTICIPANT_LIMIT', message: 'Participant limit must be a positive integer' });
    }

    if (mode === 'personal_two_way' && typeof requestedLimit === 'number' && requestedLimit > 2) {
      return reply.code(400).send({ code: 'INVALID_PARTICIPANT_LIMIT', message: 'Two-person sessions cannot exceed two participants' });
    }

    const participantLimit = mode === 'personal_two_way'
      ? requestedLimit ?? 2
      : requestedLimit ?? DEFAULT_LARGE_AUDIENCE_LIMIT;
    const id = crypto.randomUUID();
    const joinCode = createUniqueJoinCode();
    const now = new Date();
    const session: Session = {
      id,
      joinCode,
      status: 'connecting',
      participants: [{
        id: crypto.randomUUID(),
        displayName,
        targetLanguage,
        isHost: true,
        role: 'organizer',
        inputMode: body.inputMode === 'single' ? 'single' : 'mix',
        sourceLanguage: typeof body.sourceLanguage === 'string' && body.sourceLanguage.trim()
          ? body.sourceLanguage.trim()
          : targetLanguage,
      }],
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
      qrUrl: `${webOrigin}/join?code=${joinCode}`,
      mode,
      participantLimit,
    };
    sessions.set(id, session);
    recordSessionHistory(session);
    return reply.code(201).send(session);
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id', async (request, reply) => {
    const lookup = request.params.id.toUpperCase();
    const session = sessions.get(request.params.id)
      ?? Array.from(sessions.values()).find(candidate => candidate.joinCode === lookup);
    if (session) {
      expireSessionIfNeeded(session);
      return session;
    }

    // Fall back to looking up by joinCode across admin sessions
    const adminSession = Array.from(adminSessions.values()).find(
      s => s.id === request.params.id || s.joinCode === lookup,
    );
    if (adminSession) {
      expireSessionIfNeeded(adminSession);
      return adminSession;
    }

    return reply.code(404).send({ code: 'SESSION_NOT_FOUND', message: 'Session was not found' });
  });

  app.delete<{ Params: { sessionId: string; participantId: string } }>(
    '/api/sessions/:sessionId/participants/:participantId',
    async (request, reply) => {
      const result = leaveSessionParticipant(request.params.sessionId, request.params.participantId);
      if (!result.ok) {
        if (result.code === 'SESSION_NOT_FOUND' || result.code === 'PARTICIPANT_NOT_IN_SESSION') {
          return reply.code(404).send({ code: result.code, message: result.message });
        }
        return reply.code(409).send({ code: result.code, message: result.message });
      }
      return reply.send({ event: result.event });
    },
  );

  app.patch<{ Params: { sessionId: string; participantId: string }; Body: { targetLanguage?: string; inputMode?: InputMode; sourceLanguage?: string } }>(
    '/api/sessions/:sessionId/participants/:participantId',
    async (request, reply) => {
      const session = sessions.get(request.params.sessionId) ?? adminSessions.get(request.params.sessionId);
      if (!session) return reply.code(404).send({ code: 'SESSION_NOT_FOUND', message: 'Session was not found' });
      if (expireSessionIfNeeded(session) || session.status === 'ended') {
        return reply.code(410).send({ code: 'SESSION_ENDED', message: 'Session has ended' });
      }
      const participant = session.participants.find(candidate => candidate.id === request.params.participantId);
      if (!participant) return reply.code(404).send({ code: 'PARTICIPANT_NOT_IN_SESSION', message: 'Participant does not belong to this session' });
      const body: unknown = request.body;
      if (!isRecord(body)) return reply.code(400).send({ code: 'INVALID_PARTICIPANT', message: 'Participant preferences are required' });
      if (body.targetLanguage !== undefined && (typeof body.targetLanguage !== 'string' || !body.targetLanguage.trim())) {
        return reply.code(400).send({ code: 'INVALID_LANGUAGE', message: 'Listening language must not be empty' });
      }
      if (body.inputMode !== undefined && !isInputMode(body.inputMode)) {
        return reply.code(400).send({ code: 'INVALID_INPUT_MODE', message: 'Speaking mode must be mix or single' });
      }
      if (body.sourceLanguage !== undefined && (typeof body.sourceLanguage !== 'string' || !body.sourceLanguage.trim())) {
        return reply.code(400).send({ code: 'INVALID_LANGUAGE', message: 'Speaking language must not be empty' });
      }
      if (body.targetLanguage !== undefined) participant.targetLanguage = body.targetLanguage.trim();
      if (body.inputMode !== undefined) participant.inputMode = body.inputMode;
      if (body.sourceLanguage !== undefined) participant.sourceLanguage = body.sourceLanguage.trim();
      if (participant.isHost && body.sourceLanguage !== undefined) session.sourceLanguage = participant.sourceLanguage;
      const adminSession = adminSessions.get(session.id);
      if (adminSession) {
        adminSessions.set(session.id, adminSession);
        recordSessionHistory(adminSession);
      } else {
        sessions.set(session.id, session);
        recordSessionHistory(session);
      }
      return reply.send(session);
    },
  );
}
