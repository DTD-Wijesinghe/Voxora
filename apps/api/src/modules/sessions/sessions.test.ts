import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminSession, Session } from '@voxora/contracts';
import { revokeToken, issueToken } from '../auth/store.js';
import { registerAdminRoutes } from './admin-routes.js';
import { registerSessionRoutes } from './routes.js';
import {
  adminSessions,
  endSpeakerTurn,
  getSessionTurnState,
  sessions,
  sessionTurnStates,
  startSpeakerTurn,
} from './store.js';

describe('session lifecycle routes', () => {
  let app: FastifyInstance;
  let adminToken: string;

  beforeEach(async () => {
    sessions.clear();
    adminSessions.clear();
    sessionTurnStates.clear();
    app = Fastify({ logger: false });
    await registerSessionRoutes(app);
    await registerAdminRoutes(app);
    adminToken = issueToken({
      role: 'admin',
      email: 'session-tests@example.test',
      displayName: 'Session Test Admin',
    }).token;
  });

  afterEach(async () => {
    revokeToken(adminToken);
    await app.close();
  });

  async function createSession(payload: Record<string, unknown> = {
    displayName: 'Host',
    targetLanguage: 'en',
  }): Promise<{ statusCode: number; body: Record<string, unknown> }> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      payload,
    });
    return { statusCode: response.statusCode, body: response.json() as Record<string, unknown> };
  }

  async function join(joinCode: string, displayName: string, targetLanguage = 'es') {
    return app.inject({
      method: 'POST',
      url: `/api/sessions/${encodeURIComponent(joinCode)}/join`,
      payload: { displayName, targetLanguage },
    });
  }

  async function createAdminSession(payload: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/api/admin/sessions',
      headers: { authorization: `Bearer ${adminToken}` },
      payload,
    });
  }

  async function createLiveSession(hostName = 'Host'): Promise<Session> {
    const created = await createSession({ displayName: hostName, targetLanguage: 'en' });
    const session = created.body as unknown as Session;
    const joined = await join(session.joinCode, `${hostName} Guest`);
    expect(joined.statusCode).toBe(200);
    return joined.json() as Session;
  }

  it('defaults legacy regular-session requests to two-person mode', async () => {
    const result = await createSession();
    expect(result.statusCode).toBe(201);
    expect(result.body).toMatchObject({
      mode: 'personal_two_way',
      participantLimit: 2,
      status: 'connecting',
      participants: [{ displayName: 'Host', targetLanguage: 'en', isHost: true, role: 'organizer' }],
    });
    expect(typeof result.body.joinCode).toBe('string');
    expect((result.body.joinCode as string)).toMatch(/^[A-F0-9]{6}$/);
  });

  it('accepts supported regular session modes and configured audience capacity', async () => {
    const result = await createSession({
      displayName: 'Host',
      targetLanguage: 'en',
      mode: 'large_audience',
      participantLimit: 3,
    });
    expect(result.statusCode).toBe(201);
    expect(result.body).toMatchObject({ mode: 'large_audience', participantLimit: 3 });
  });

  it('rejects unsupported modes and invalid two-person capacity', async () => {
    const invalidMode = await createSession({
      displayName: 'Host',
      targetLanguage: 'en',
      mode: 'unsupported',
    });
    expect(invalidMode.statusCode).toBe(400);
    expect(invalidMode.body).toMatchObject({ code: 'INVALID_SESSION_MODE' });

    const invalidLimit = await createSession({
      displayName: 'Host',
      targetLanguage: 'en',
      mode: 'personal_two_way',
      participantLimit: 3,
    });
    expect(invalidLimit.statusCode).toBe(400);
    expect(invalidLimit.body).toMatchObject({ code: 'INVALID_PARTICIPANT_LIMIT' });
  });

  it('rejects invalid limits for large-audience sessions', async () => {
    const result = await createSession({
      displayName: 'Host',
      targetLanguage: 'en',
      mode: 'large_audience',
      participantLimit: 1.5,
    });
    expect(result.statusCode).toBe(400);
    expect(result.body).toMatchObject({ code: 'INVALID_PARTICIPANT_LIMIT' });
  });

  it('joins a regular session and updates status, participant role, preferences, and count', async () => {
    const created = await createSession();
    const session = created.body as unknown as Session;

    const response = await join(session.joinCode.toLowerCase(), 'Guest', 'si');
    expect(response.statusCode).toBe(200);
    const joined = response.json() as Session;
    expect(joined.status).toBe('live');
    expect(joined.participants).toHaveLength(2);
    expect(joined.participants[1]).toMatchObject({
      displayName: 'Guest',
      targetLanguage: 'si',
      isHost: false,
      role: 'speaker',
    });
  });

  it('enforces two-person capacity including the host', async () => {
    const created = await createSession();
    const session = created.body as unknown as Session;

    expect((await join(session.joinCode, 'Guest')).statusCode).toBe(200);
    const full = await join(session.joinCode, 'Third');
    expect(full.statusCode).toBe(409);
    expect(full.json()).toMatchObject({ code: 'SESSION_FULL' });
    expect(sessions.get(session.id)?.participants).toHaveLength(2);
  });

  it('enforces the configured large-audience capacity and tracks counts accurately', async () => {
    const created = await createSession({
      displayName: 'Host',
      targetLanguage: 'en',
      mode: 'large_audience',
      participantLimit: 3,
    });
    const session = created.body as unknown as Session;

    expect((await join(session.joinCode, 'Guest One')).statusCode).toBe(200);
    const second = await join(session.joinCode, 'Guest Two');
    expect(second.statusCode).toBe(200);
    expect((second.json() as Session).participants).toHaveLength(3);

    const full = await join(session.joinCode, 'Guest Three');
    expect(full.statusCode).toBe(409);
    expect(sessions.get(session.id)?.participants).toHaveLength(3);
    expect(sessions.get(session.id)?.participants[2]).toMatchObject({ role: 'attendee', isHost: false });
  });

  it('preserves admin-configured capacity for audience sessions', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 2 });
    expect(created.statusCode).toBe(201);
    const session = created.json() as AdminSession;
    expect(session.mode).toBe('large_audience');

    expect((await join(session.joinCode, 'Attendee One')).statusCode).toBe(200);
    expect((await join(session.joinCode, 'Attendee Two')).statusCode).toBe(200);
    const full = await join(session.joinCode, 'Attendee Three');
    expect(full.statusCode).toBe(409);
    expect(adminSessions.get(session.id)?.participants).toHaveLength(2);
  });

  it('validates modes and two-person limits when creating admin sessions', async () => {
    const invalidMode = await createAdminSession({
      title: 'Invalid mode',
      participantLimit: 2,
      mode: 'invalid',
    });
    expect(invalidMode.statusCode).toBe(400);
    expect(invalidMode.json()).toMatchObject({ code: 'INVALID_SESSION_MODE' });

    const invalidLimit = await createAdminSession({
      title: 'Too many for two-way',
      participantLimit: 3,
      mode: 'personal_two_way',
    });
    expect(invalidLimit.statusCode).toBe(400);
    expect(invalidLimit.json()).toMatchObject({ code: 'INVALID_PARTICIPANT_LIMIT' });
  });

  it('rejects invalid join-code formats and unknown codes', async () => {
    const invalidFormat = await join('short', 'Guest');
    expect(invalidFormat.statusCode).toBe(400);
    expect(invalidFormat.json()).toMatchObject({ code: 'INVALID_SESSION_CODE' });

    const unknownCode = await join('ABC123', 'Guest');
    expect(unknownCode.statusCode).toBe(404);
    expect(unknownCode.json()).toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  it('rejects joining expired and ended regular sessions', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const baseSession: Session = {
      id: 'expired-session',
      joinCode: 'EXP123',
      status: 'connecting',
      participants: [{ id: 'host-1', displayName: 'Host', targetLanguage: 'en', isHost: true }],
      expiresAt: past,
      mode: 'personal_two_way',
      participantLimit: 2,
    };
    sessions.set(baseSession.id, baseSession);
    const expired = await join(baseSession.joinCode, 'Guest');
    expect(expired.statusCode).toBe(410);
    expect(expired.json()).toMatchObject({ code: 'SESSION_EXPIRED' });

    const endedSession = { ...baseSession, id: 'ended-session', joinCode: 'END123', status: 'ended' as const, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    sessions.set(endedSession.id, endedSession);
    const ended = await join(endedSession.joinCode, 'Guest');
    expect(ended.statusCode).toBe(410);
    expect(ended.json()).toMatchObject({ code: 'SESSION_ENDED' });
  });

  it('rejects a duplicate display-name and language pair without inflating the count', async () => {
    const created = await createSession();
    const session = created.body as unknown as Session;
    const first = await join(session.joinCode, 'Guest', 'es');
    expect(first.statusCode).toBe(200);

    const duplicate = await join(session.joinCode, ' guest ', 'ES');
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'PARTICIPANT_ALREADY_JOINED' });
    expect(sessions.get(session.id)?.participants).toHaveLength(2);
  });

  it('starts a turn for a session participant and returns the shared started event', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;
    const startedAt = '2026-11-30T20:45:00.000Z';

    const result = startSpeakerTurn(session.id, participant.id, startedAt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event).toMatchObject({
      event: 'speaker.turn.started',
      version: 1,
      sessionId: session.id,
      timestamp: startedAt,
      payload: { participantId: participant.id, role: 'organizer', startedAt },
    });
    expect(result.state).toMatchObject({
      activeTurn: { participantId: participant.id, role: 'organizer', startedAt },
    });
  });

  it('ends an active turn explicitly and advances the next participant in order', async () => {
    const session = await createLiveSession();
    const current = session.participants[0]!;
    const next = session.participants[1]!;
    const startedAt = '2026-11-30T20:45:00.000Z';
    const endedAt = '2026-11-30T20:45:01.000Z';
    expect(startSpeakerTurn(session.id, current.id, startedAt).ok).toBe(true);

    const result = endSpeakerTurn(session.id, current.id, endedAt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event).toMatchObject({
      event: 'speaker.turn.ended',
      version: 1,
      sessionId: session.id,
      timestamp: endedAt,
      payload: { participantId: current.id, role: 'organizer', endedAt },
    });
    expect(result.state).toEqual({ activeTurn: null, nextParticipantId: next.id });
    expect(getSessionTurnState(session.id)).toEqual(result.state);

    const nextTurn = startSpeakerTurn(session.id, next.id, endedAt);
    expect(nextTurn.ok).toBe(true);
    if (nextTurn.ok) {
      expect(nextTurn.event.payload.role).toBe('speaker');
      expect(nextTurn.state.activeTurn?.participantId).toBe(next.id);
    }
  });

  it('rejects unknown participants and participants from a different session', async () => {
    const session = await createLiveSession('First');
    const otherSession = await createLiveSession('Second');
    const otherParticipant = otherSession.participants[0]!;

    expect(startSpeakerTurn(session.id, 'unknown-participant').ok).toBe(false);
    expect(startSpeakerTurn(session.id, otherParticipant.id)).toMatchObject({
      ok: false,
      code: 'PARTICIPANT_NOT_IN_SESSION',
    });
    expect(endSpeakerTurn(session.id, otherParticipant.id)).toMatchObject({
      ok: false,
      code: 'PARTICIPANT_NOT_IN_SESSION',
    });
  });

  it('does not grant speaking turns to large-audience attendees', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 3 });
    const adminSession = created.json() as AdminSession;
    const firstJoin = await join(adminSession.joinCode, 'Organizer');
    const joined = firstJoin.json() as AdminSession;
    const secondJoin = await join(adminSession.joinCode, 'Attendee');
    const session = secondJoin.json() as AdminSession;

    expect(joined.participants[0]?.role).toBe('organizer');
    expect(session.participants[1]?.role).toBe('attendee');
    expect(startSpeakerTurn(session.id, session.participants[1]!.id)).toMatchObject({
      ok: false,
      code: 'PARTICIPANT_CANNOT_SPEAK',
    });
    expect(startSpeakerTurn(session.id, session.participants[0]!.id).ok).toBe(true);
  });

  it('rejects overlapping and duplicate starts without changing the active owner', async () => {
    const session = await createLiveSession();
    const current = session.participants[0]!;
    const other = session.participants[1]!;
    const startedAt = '2026-11-30T20:45:00.000Z';
    expect(startSpeakerTurn(session.id, current.id, startedAt).ok).toBe(true);

    expect(startSpeakerTurn(session.id, current.id, startedAt)).toMatchObject({
      ok: false,
      code: 'TURN_ALREADY_ACTIVE',
    });
    expect(startSpeakerTurn(session.id, other.id, startedAt)).toMatchObject({
      ok: false,
      code: 'TURN_IN_PROGRESS',
    });
    expect(getSessionTurnState(session.id)?.activeTurn?.participantId).toBe(current.id);
  });

  it('rejects ending a turn when none is active or when the caller is not its owner', async () => {
    const session = await createLiveSession();
    const current = session.participants[0]!;
    const other = session.participants[1]!;

    expect(endSpeakerTurn(session.id, current.id)).toMatchObject({ ok: false, code: 'NO_ACTIVE_TURN' });
    expect(getSessionTurnState(session.id)).toEqual({
      activeTurn: null,
      nextParticipantId: current.id,
    });
    expect(startSpeakerTurn(session.id, current.id, '2026-11-30T20:45:00.000Z').ok).toBe(true);
    expect(endSpeakerTurn(session.id, other.id)).toMatchObject({ ok: false, code: 'TURN_NOT_OWNED' });
    expect(getSessionTurnState(session.id)?.activeTurn?.participantId).toBe(current.id);
  });

  it.each(['connecting', 'reconnecting', 'ended'] as const)(
    'rejects starting a turn when the session status is %s',
    async (status) => {
      const session = await createLiveSession();
      const stored = sessions.get(session.id)!;
      stored.status = status;
      const participant = session.participants[0]!;

      expect(startSpeakerTurn(session.id, participant.id)).toMatchObject({
        ok: false,
        code: 'SESSION_NOT_LIVE',
      });
    },
  );

  it('rejects invalid timestamps and end times before the active turn started', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;

    expect(startSpeakerTurn(session.id, participant.id, 'not-a-timestamp')).toMatchObject({
      ok: false,
      code: 'INVALID_TURN_TIMESTAMP',
    });
    expect(sessionTurnStates.has(session.id)).toBe(false);

    expect(startSpeakerTurn(session.id, participant.id, '2026-11-30T20:45:01.000Z').ok).toBe(true);
    expect(endSpeakerTurn(session.id, participant.id, '2026-11-30T20:45:00.000Z')).toMatchObject({
      ok: false,
      code: 'TURN_END_PRECEDES_START',
    });
    expect(getSessionTurnState(session.id)?.activeTurn?.participantId).toBe(participant.id);
  });

  it('rejects turns for expired sessions', async () => {
    const session = await createLiveSession();
    const stored = sessions.get(session.id)!;
    stored.expiresAt = new Date(Date.now() - 1000).toISOString();

    expect(startSpeakerTurn(session.id, session.participants[0]!.id)).toMatchObject({
      ok: false,
      code: 'SESSION_EXPIRED',
    });
  });

  it('enforces sequential order after the current turn explicitly ends', async () => {
    const session = await createLiveSession();
    const first = session.participants[0]!;
    const second = session.participants[1]!;
    const startedAt = '2026-11-30T20:45:00.000Z';
    const endedAt = '2026-11-30T20:45:01.000Z';

    expect(startSpeakerTurn(session.id, first.id, startedAt).ok).toBe(true);
    expect(startSpeakerTurn(session.id, second.id, endedAt)).toMatchObject({
      ok: false,
      code: 'TURN_IN_PROGRESS',
    });
    expect(endSpeakerTurn(session.id, first.id, endedAt).ok).toBe(true);
    expect(startSpeakerTurn(session.id, second.id, endedAt).ok).toBe(true);
    expect(getSessionTurnState(session.id)).toMatchObject({
      activeTurn: { participantId: second.id },
    });
    expect(endSpeakerTurn(session.id, second.id, endedAt).ok).toBe(true);
    expect(getSessionTurnState(session.id)).toEqual({
      activeTurn: null,
      nextParticipantId: first.id,
    });
  });
});
