import type { FastifyInstance } from 'fastify';
import { isSessionMode, type InputMode, type Participant, type SessionType } from '@voxora/contracts';
import {
  adminSessions,
  clearSessionTurnState,
  createUniqueJoinCode,
  endSessionLifecycle,
  expireSessionIfNeeded,
  findSessionById,
  findSessionByJoinCode,
  recordSessionHistory,
  removeSessionHistory,
  removeSessionParticipant,
  resetSessionTurnState,
  sessions,
  sessionTurnStates,
} from './store.js';
import { requireAdmin } from '../auth/routes.js';
import { getSessionWebOrigin } from './routes.js';
import type { AdminSession, CreateAdminSessionRequest, UpdateAdminSessionRequest, SessionMode, SessionStatus } from './store.js';
import { isTwoWaySession } from './store.js';

const SESSION_STATUSES = new Set<string>(['connecting', 'live', 'reconnecting', 'ended']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSessionStatus(value: unknown): value is SessionStatus {
  return typeof value === 'string' && SESSION_STATUSES.has(value);
}

function isSessionType(value: unknown): value is SessionType {
  return value === 'broadcast' || value === 'two_way';
}

function isInputMode(value: unknown): value is InputMode {
  return value === 'mix' || value === 'single';
}

function normalizedSessionType(body: Record<string, unknown>): SessionType {
  if (isSessionType(body.sessionType)) return body.sessionType;
  return body.mode === 'personal_two_way' ? 'two_way' : 'broadcast';
}

function normalizedLanguageMode(body: Record<string, unknown>): SessionMode {
  if (body.mode === 'sinhala' || body.mode === 'mix') return body.mode;
  return 'mix';
}

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
  const webOrigin = getSessionWebOrigin();

  // GET /api/admin/sessions – list all
  app.get('/api/admin/sessions', async (_request, reply) => {
    if (!requireAdmin(_request, reply)) return;
    for (const session of adminSessions.values()) expireSessionIfNeeded(session);
    return reply.send(Array.from(adminSessions.values()));
  });

  // GET /api/admin/sessions/:id – get single
  app.get<{ Params: { id: string } }>('/api/admin/sessions/:id', async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const session = adminSessions.get(request.params.id);
    if (!session) return reply.code(404).send({ code: 'SESSION_NOT_FOUND', message: 'Session not found' });
    expireSessionIfNeeded(session);
    return reply.send(session);
  });

  // POST /api/admin/sessions – create
  app.post<{ Body: CreateAdminSessionRequest }>('/api/admin/sessions', async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const body: unknown = request.body;
    if (!isRecord(body)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_REQUEST', message: 'A valid session request is required' });
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const participantLimit = body.participantLimit;
    const expiresInMinutes = body.expiresInMinutes === undefined ? 60 : body.expiresInMinutes;
    const sessionType = normalizedSessionType(body);
    const legacyMode = body.sessionType === undefined && (body.mode === 'personal_two_way' || body.mode === 'large_audience');
    const mode = legacyMode ? body.mode : body.sessionType === undefined && body.mode === undefined ? 'large_audience' : normalizedLanguageMode(body);
    if (!title) {
      return reply.code(400).send({ code: 'INVALID_SESSION_REQUEST', message: 'Session title is required' });
    }
    if (typeof participantLimit !== 'number' || !Number.isInteger(participantLimit) || participantLimit < 1) {
      return reply.code(400).send({ code: 'INVALID_PARTICIPANT_LIMIT', message: 'Participant limit must be a positive integer' });
    }
    if (body.mode !== undefined && !isSessionMode(body.mode)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_MODE', message: 'Session mode is not supported' });
    }
    if (!isSessionMode(mode)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_MODE', message: 'Session mode is not supported' });
    }
    if (body.sessionType !== undefined && !isSessionType(body.sessionType)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_TYPE', message: 'Session type is not supported' });
    }
    if (mode === 'personal_two_way' && participantLimit > 2) {
      return reply.code(400).send({ code: 'INVALID_PARTICIPANT_LIMIT', message: 'Legacy two-person sessions cannot exceed two participants' });
    }
    const communicatorLimit = body.communicatorLimit === undefined ? (sessionType === 'two_way' ? 2 : undefined) : body.communicatorLimit;
    if (communicatorLimit !== undefined
      && (typeof communicatorLimit !== 'number' || !Number.isInteger(communicatorLimit) || communicatorLimit < 2 || communicatorLimit > participantLimit)) {
      return reply.code(400).send({ code: 'INVALID_COMMUNICATOR_LIMIT', message: 'Active communicator limit must be between 2 and the participant limit' });
    }
    if (typeof expiresInMinutes !== 'number' || !Number.isFinite(expiresInMinutes) || expiresInMinutes <= 0) {
      return reply.code(400).send({ code: 'INVALID_EXPIRY', message: 'Session expiry must be a positive number of minutes' });
    }

    const id = crypto.randomUUID();
    const joinCode = createUniqueJoinCode();
    const qrUrl = `${webOrigin}/join?code=${joinCode}`;
    const now = new Date();
    const sourceLanguage = typeof body.sourceLanguage === 'string' && body.sourceLanguage.trim()
      ? body.sourceLanguage.trim()
      : 'en';
    const session: AdminSession = {
      id,
      title,
      joinCode,
      status: 'live',
      participantLimit,
      participants: [{
        id: `organizer-${id}`,
        displayName: 'Organizer',
        targetLanguage: sourceLanguage,
        isHost: true,
        role: 'organizer',
        inputMode: mode === 'sinhala' ? 'single' : 'mix',
        sourceLanguage,
      }],
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + expiresInMinutes * 60 * 1000).toISOString(),
      qrUrl,
      mode,
      sessionType,
      ...(communicatorLimit === undefined ? {} : { communicatorLimit }),
      sourceLanguage,
    };
    adminSessions.set(id, session);
    recordSessionHistory(session);
    return reply.code(201).send(session);
  });

  // PATCH /api/admin/sessions/:id – update
  app.patch<{ Params: { id: string }; Body: UpdateAdminSessionRequest }>('/api/admin/sessions/:id', async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const session = adminSessions.get(request.params.id);
    if (!session) return reply.code(404).send({ code: 'SESSION_NOT_FOUND', message: 'Session not found' });
    const expired = expireSessionIfNeeded(session);
    const body: unknown = request.body;
    if (!isRecord(body)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_REQUEST', message: 'A valid session update is required' });
    }

    const title = body.title;
    const participantLimit = body.participantLimit;
    const status = body.status;
    const mode = body.mode;
    const sessionType = body.sessionType;
    const communicatorLimit = body.communicatorLimit;
    if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
      return reply.code(400).send({ code: 'INVALID_SESSION_REQUEST', message: 'Session title must not be empty' });
    }
    if (participantLimit !== undefined
      && (typeof participantLimit !== 'number' || !Number.isInteger(participantLimit) || participantLimit < 1)) {
      return reply.code(400).send({ code: 'INVALID_PARTICIPANT_LIMIT', message: 'Participant limit must be a positive integer' });
    }
    if (status !== undefined && !isSessionStatus(status)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_STATUS', message: 'Session status is not supported' });
    }
    if (mode !== undefined && !isSessionMode(mode)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_MODE', message: 'Session mode is not supported' });
    }
    if (sessionType !== undefined && !isSessionType(sessionType)) {
      return reply.code(400).send({ code: 'INVALID_SESSION_TYPE', message: 'Session type is not supported' });
    }
    if (communicatorLimit !== undefined
      && (typeof communicatorLimit !== 'number' || !Number.isInteger(communicatorLimit) || communicatorLimit < 2 || communicatorLimit > session.participantLimit)) {
      return reply.code(400).send({ code: 'INVALID_COMMUNICATOR_LIMIT', message: 'Active communicator limit must be between 2 and the participant limit' });
    }

    const nextSessionType = sessionType === undefined
      ? (session.sessionType ?? (session.mode === 'personal_two_way' ? 'two_way' : 'broadcast'))
      : sessionType;
    const nextMode = mode === undefined ? (session.mode ?? 'large_audience') : mode;
    const nextLimit = participantLimit === undefined ? session.participantLimit : participantLimit;
    const nextCommunicatorLimit = communicatorLimit === undefined ? session.communicatorLimit : communicatorLimit;
    if (nextCommunicatorLimit !== undefined && nextCommunicatorLimit > nextLimit) {
      return reply.code(400).send({ code: 'INVALID_COMMUNICATOR_LIMIT', message: 'Active communicator limit cannot exceed the participant limit' });
    }
    if (session.participants.length > nextLimit) {
      return reply.code(409).send({ code: 'SESSION_CAPACITY_BELOW_CURRENT', message: 'Participant limit cannot be lower than the current participant count' });
    }
    if (expired && status !== undefined && status !== 'ended') {
      return reply.code(409).send({ code: 'SESSION_EXPIRED', message: 'Expired sessions cannot be reactivated' });
    }
    if (session.status === 'ended'
      && status !== undefined
      && status !== 'ended'
      && status !== 'live') {
      return reply.code(409).send({
        code: 'INVALID_SESSION_TRANSITION',
        message: 'Ended sessions may only be reactivated directly to live',
      });
    }

    if (title !== undefined) session.title = title;
    if (participantLimit !== undefined) session.participantLimit = participantLimit;
    const modeChanged = mode !== undefined && mode !== (session.mode ?? 'large_audience');
    const typeChanged = sessionType !== undefined && sessionType !== (session.sessionType ?? (session.mode === 'personal_two_way' ? 'two_way' : 'broadcast'));
    if (mode !== undefined) {
      session.mode = mode;
    }
    if (sessionType !== undefined) session.sessionType = sessionType;
    if (communicatorLimit !== undefined) session.communicatorLimit = communicatorLimit;
    if (modeChanged || typeChanged) {
      let speakers = 0;
      const maxSpeakers = session.communicatorLimit ?? 2;
      for (const participant of session.participants) {
        participant.role = participant.isHost
          ? 'organizer'
          : isTwoWaySession({ sessionType: nextSessionType, mode: nextMode }) && speakers < maxSpeakers - 1
            ? (speakers++, 'speaker')
            : 'attendee';
      }
    }
    if (status !== undefined) {
      const previousStatus = session.status;
      if (status === 'ended') {
        endSessionLifecycle(session);
      } else {
        if (status !== previousStatus) {
          if (status === 'live') resetSessionTurnState(session);
          else clearSessionTurnState(session.id);
        }
        session.status = status;
      }
    }
    if (modeChanged || typeChanged) {
      if (session.status === 'live') resetSessionTurnState(session);
      else clearSessionTurnState(session.id);
    }
    adminSessions.set(session.id, session);
    recordSessionHistory(session);
    return reply.send(session);
  });

  app.post<{ Params: { sessionId: string } }>(
    '/api/admin/sessions/:sessionId/end',
    async (request, reply) => {
      if (!requireAdmin(request, reply)) return;
      const session = findSessionById(request.params.sessionId);
      if (!session) {
        return reply.code(404).send({ code: 'SESSION_NOT_FOUND', message: 'Session not found' });
      }

      expireSessionIfNeeded(session);
      endSessionLifecycle(session);
      if ('title' in session) {
        adminSessions.set(session.id, session);
      } else {
        sessions.set(session.id, session);
      }
      recordSessionHistory(session);
      return reply.send(session);
    },
  );

  app.delete<{ Params: { sessionId: string; participantId: string } }>(
    '/api/admin/sessions/:sessionId/participants/:participantId',
    async (request, reply) => {
      if (!requireAdmin(request, reply)) return;

      const result = removeSessionParticipant(request.params.sessionId, request.params.participantId);
      if (!result.ok) {
        if (result.code === 'SESSION_NOT_FOUND') {
          return reply.code(404).send({ code: result.code, message: result.message });
        }
        if (result.code === 'PARTICIPANT_NOT_IN_SESSION') {
          return reply.code(404).send({ code: result.code, message: result.message });
        }
        return reply.code(409).send({ code: result.code, message: result.message });
      }

      return reply.send({ event: result.event });
    },
  );

  // DELETE /api/admin/sessions/:id – delete
  app.delete<{ Params: { id: string } }>('/api/admin/sessions/:id', async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    if (!adminSessions.has(request.params.id)) {
      return reply.code(404).send({ code: 'SESSION_NOT_FOUND', message: 'Session not found' });
    }
    adminSessions.delete(request.params.id);
    sessionTurnStates.delete(request.params.id);
    removeSessionHistory(request.params.id);
    return reply.code(204).send();
  });

  // POST /api/sessions/:joinCode/join – join by joinCode
  app.post<{ Params: { joinCode: string }; Body: { displayName: string; targetLanguage: string; inputMode?: InputMode; sourceLanguage?: string } }>(
    '/api/sessions/:joinCode/join',
    async (request, reply) => {
      const { joinCode } = request.params;
      if (!/^[A-Z0-9]{6}$/i.test(joinCode)) {
        return reply.code(400).send({ code: 'INVALID_SESSION_CODE', message: 'Session code must contain six letters or digits' });
      }

      const session = findSessionByJoinCode(joinCode);
      if (!session) return reply.code(404).send({ code: 'SESSION_NOT_FOUND', message: 'Session not found' });

      const expired = expireSessionIfNeeded(session);
      if (expired) {
        return reply.code(410).send({ code: 'SESSION_EXPIRED', message: 'Session has expired' });
      }
      if (session.status === 'ended') {
        return reply.code(410).send({ code: 'SESSION_ENDED', message: 'Session has ended' });
      }

      const body: unknown = request.body;
      if (!isRecord(body)) {
        return reply.code(400).send({ code: 'INVALID_PARTICIPANT', message: 'Participant details are required' });
      }
      const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
      const targetLanguage = typeof body.targetLanguage === 'string' ? body.targetLanguage.trim() : '';
      const inputMode = body.inputMode === undefined ? (session.mode === 'sinhala' ? 'single' : 'mix') : body.inputMode;
      const sourceLanguage = body.sourceLanguage === undefined
        ? (session.sourceLanguage ?? 'en')
        : typeof body.sourceLanguage === 'string' ? body.sourceLanguage.trim() : '';
      if (!displayName || displayName.length > 40 || !targetLanguage || !sourceLanguage || !isInputMode(inputMode)) {
        return reply.code(400).send({ code: 'INVALID_PARTICIPANT', message: 'Display name and target language are required' });
      }

      const duplicate = session.participants.some(participant =>
        participant.displayName.trim().toLowerCase() === displayName.toLowerCase()
        && participant.targetLanguage.trim().toLowerCase() === targetLanguage.toLowerCase(),
      );
      if (duplicate) {
        return reply.code(409).send({ code: 'PARTICIPANT_ALREADY_JOINED', message: 'This participant is already in the session' });
      }

      const participantLimit = session.participantLimit
        ?? (session.mode === 'large_audience' ? 500 : 2);
      const isAdminSession = 'title' in session;
      const audienceCount = session.participants.filter((participant) => !participant.isHost).length;
      const occupiedCapacity = !isAdminSession || isTwoWaySession(session)
        ? session.participants.length
        : audienceCount;
      if (occupiedCapacity >= participantLimit) {
        return reply.code(409).send({ code: 'SESSION_FULL', message: 'Session has reached its participant limit' });
      }

      const isHost = !('title' in session) && session.participants.length === 0;
      const isTwoWay = isTwoWaySession(session);
      const currentSpeakers = session.participants.filter((candidate) => candidate.role === 'speaker').length;
      const maxSpeakers = session.communicatorLimit ?? 2;
      const participant: Participant = {
        id: crypto.randomUUID(),
        displayName,
        targetLanguage,
        inputMode,
        sourceLanguage,
        isHost,
        role: isHost ? 'organizer' : isTwoWay && currentSpeakers < maxSpeakers - 1 ? 'speaker' : 'attendee',
      };
      session.participants.push(participant);
      if (session.status === 'connecting') session.status = 'live';
      if ('title' in session) {
        adminSessions.set(session.id, session);
      } else {
        sessions.set(session.id, session);
      }
      recordSessionHistory(session);

      return reply.send(session);
    },
  );
}
