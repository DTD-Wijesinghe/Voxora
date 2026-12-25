import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isValidVoxoraTimestamp, type AdminSession, type Session } from '@voxora/contracts';
import { revokeToken, issueToken } from '../auth/store.js';
import { registerAdminRoutes } from './admin-routes.js';
import { registerSessionRoutes } from './routes.js';
import {
  createCaptionFinalEvent,
  createCaptionInterimEvent,
  createParticipantJoinedEvent,
  createParticipantLeftEvent,
  createSessionEndedEvent,
  createTranslationCompletedEvent,
} from './session-event-mapping.js';
import {
  adminSessions,
  clearSessionHistory,
  endSpeakerTurn,
  getSessionTurnState,
  getSessionHistory,
  listSessionHistory,
  leaveSessionParticipant,
  recordSessionHistory,
  removeSessionParticipant,
  sessions,
  sessionTurnStates,
  startSpeakerTurn,
} from './store.js';

describe('session lifecycle routes', () => {
  let app: FastifyInstance;
  let adminToken: string;
  let previousWebOrigin: string | undefined;

  beforeEach(async () => {
    sessions.clear();
    adminSessions.clear();
    sessionTurnStates.clear();
    clearSessionHistory();
    previousWebOrigin = process.env.WEB_ORIGIN;
    process.env.WEB_ORIGIN = 'https://voxora.test';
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
    if (previousWebOrigin === undefined) {
      delete process.env.WEB_ORIGIN;
    } else {
      process.env.WEB_ORIGIN = previousWebOrigin;
    }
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
    expect(isValidVoxoraTimestamp(result.body.createdAt)).toBe(true);
    expect(typeof result.body.joinCode).toBe('string');
    expect((result.body.joinCode as string)).toMatch(/^[A-F0-9]{6}$/);
  });

  it('creates valid ISO creation timestamps for regular and admin sessions', async () => {
    const regular = await createSession();
    const admin = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });

    expect(isValidVoxoraTimestamp(regular.body.createdAt)).toBe(true);
    expect(isValidVoxoraTimestamp((admin.json() as AdminSession).createdAt)).toBe(true);
  });

  it('generates compatible frontend join URLs with six-character codes', async () => {
    const regular = await createSession();
    const admin = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const regularJoinCode = regular.body.joinCode as string;
    const adminSession = admin.json() as AdminSession;

    expect(regularJoinCode).toMatch(/^[A-F0-9]{6}$/);
    expect(regular.body.qrUrl).toBe(`https://voxora.test/join?code=${regularJoinCode}`);
    expect(adminSession.joinCode).toMatch(/^[A-F0-9]{6}$/);
    expect(adminSession.qrUrl).toBe(`https://voxora.test/join?code=${adminSession.joinCode}`);
  });

  it('keeps generated join codes unique across regular and admin sessions', async () => {
    const regularOne = await createSession();
    const regularTwo = await createSession({ displayName: 'Host Two', targetLanguage: 'en' });
    const admin = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const codes = [
      regularOne.body.joinCode,
      regularTwo.body.joinCode,
      (admin.json() as AdminSession).joinCode,
    ];

    expect(new Set(codes).size).toBe(codes.length);
  });

  it('keeps new session metadata optional for legacy session objects', () => {
    const legacySession: Session = {
      id: 'legacy-session',
      joinCode: 'LEG123',
      status: 'connecting',
      participants: [{ id: 'legacy-host', displayName: 'Host', targetLanguage: 'en', isHost: true }],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };

    expect(legacySession.createdAt).toBeUndefined();
    expect(legacySession.endedAt).toBeUndefined();
    expect(getSessionHistory(legacySession.id)).toBeUndefined();
  });

  it('records a session history snapshot and preserves participant metadata', async () => {
    const created = await createSession();
    const session = created.body as unknown as Session;
    const history = getSessionHistory(session.id);

    expect(history).toMatchObject({
      sessionId: session.id,
      sessionType: 'regular',
      status: 'connecting',
      mode: 'personal_two_way',
      createdAt: session.createdAt,
      participants: [{
        id: session.participants[0]?.id,
        displayName: 'Host',
        targetLanguage: 'en',
        isHost: true,
        role: 'organizer',
      }],
    });

    await join(session.joinCode, 'Guest', 'si');
    const updatedHistory = getSessionHistory(session.id);
    expect(updatedHistory?.status).toBe('live');
    expect(updatedHistory?.participants).toHaveLength(2);
    expect(updatedHistory?.participants[1]).toMatchObject({
      displayName: 'Guest',
      targetLanguage: 'si',
      isHost: false,
      role: 'speaker',
    });
    expect(listSessionHistory()).toHaveLength(1);
  });

  it('maps participant joined and left events from current session membership', async () => {
    const session = await createLiveSession();
    const participant = session.participants[1]!;
    const timestamp = new Date().toISOString();
    const input = {
      sessionId: session.id,
      participantId: participant.id,
      role: 'speaker' as const,
      timestamp,
    };

    expect(createParticipantJoinedEvent(input)).toEqual({
      ok: true,
      event: {
        event: 'participant.joined',
        version: 1,
        sessionId: session.id,
        timestamp,
        payload: {
          participantId: participant.id,
          role: 'speaker',
          displayName: participant.displayName,
          targetLanguage: participant.targetLanguage,
        },
      },
    });
    expect(createParticipantLeftEvent({ ...input, reason: 'left' })).toEqual({
      ok: true,
      event: {
        event: 'participant.left',
        version: 1,
        sessionId: session.id,
        timestamp,
        payload: { participantId: participant.id, role: 'speaker', reason: 'left' },
      },
    });
  });

  it('validates participant event membership, roles, timestamps, and departure reasons', async () => {
    const session = await createLiveSession();
    const participant = session.participants[1]!;
    const input = {
      sessionId: session.id,
      participantId: participant.id,
      role: 'speaker' as const,
      timestamp: new Date().toISOString(),
    };

    expect(createParticipantJoinedEvent({ ...input, participantId: 'unknown' })).toMatchObject({
      ok: false,
      error: { code: 'PARTICIPANT_NOT_IN_SESSION' },
    });
    expect(createParticipantJoinedEvent({ ...input, role: 'organizer' })).toMatchObject({
      ok: false,
      error: { code: 'PARTICIPANT_ROLE_MISMATCH' },
    });
    expect(createParticipantLeftEvent({ ...input, timestamp: 'invalid' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_TIMESTAMP' },
    });
    expect(createParticipantLeftEvent({ ...input, reason: 'unknown' as never })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_EVENT_REASON' },
    });
  });

  it('maps session-ended events only after an authorized lifecycle transition', async () => {
    const regular = (await createSession()).body as unknown as Session;
    expect(createSessionEndedEvent({
      sessionId: regular.id,
      timestamp: new Date().toISOString(),
      endedByParticipantId: null,
      endedByRole: null,
    })).toMatchObject({ ok: false, error: { code: 'SESSION_NOT_ENDED' } });

    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const joined = await join((created.json() as AdminSession).joinCode, 'Organizer');
    const session = joined.json() as AdminSession;
    const organizer = session.participants[0]!;
    const ended = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });
    const endedSession = ended.json() as AdminSession;

    expect(createSessionEndedEvent({
      sessionId: session.id,
      timestamp: endedSession.endedAt!,
      endedByParticipantId: organizer.id,
      endedByRole: 'organizer',
      reason: 'completed',
    })).toMatchObject({
      ok: true,
      event: {
        event: 'session.ended',
        sessionId: session.id,
        timestamp: endedSession.endedAt,
        payload: {
          lifecycle: 'ended',
          endedByParticipantId: organizer.id,
          endedByRole: 'organizer',
          reason: 'completed',
        },
      },
    });
    expect(createSessionEndedEvent({
      sessionId: session.id,
      timestamp: endedSession.endedAt!,
      endedByParticipantId: organizer.id,
      endedByRole: 'speaker',
    })).toMatchObject({ ok: false, error: { code: 'PARTICIPANT_ROLE_MISMATCH' } });
  });

  it('keeps expired event mapping side-effect free until a normal operation expires the session', async () => {
    const session = await createLiveSession();
    const host = session.participants[0]!;
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);
    const expiredAt = new Date(Date.now() - 1_000).toISOString();
    const stored = sessions.get(session.id)!;
    stored.expiresAt = expiredAt;
    const historyBefore = getSessionHistory(session.id);
    const turnStateBefore = { ...sessionTurnStates.get(session.id)! };

    const invalidTimestamp = createSessionEndedEvent({
      sessionId: session.id,
      timestamp: 'invalid',
      endedByParticipantId: null,
      endedByRole: null,
      reason: 'expired',
    });
    expect(invalidTimestamp).toMatchObject({ ok: false, error: { code: 'INVALID_TIMESTAMP' } });

    const invalidReason = createSessionEndedEvent({
      sessionId: session.id,
      timestamp: expiredAt,
      endedByParticipantId: null,
      endedByRole: null,
      reason: 'unknown' as never,
    });
    expect(invalidReason).toMatchObject({ ok: false, error: { code: 'INVALID_EVENT_REASON' } });

    const invalidActor = createSessionEndedEvent({
      sessionId: session.id,
      timestamp: expiredAt,
      endedByParticipantId: 'missing-participant',
      endedByRole: 'speaker',
      reason: 'expired',
    });
    expect(invalidActor).toMatchObject({ ok: false, error: { code: 'PARTICIPANT_NOT_IN_SESSION' } });

    for (const result of [invalidTimestamp, invalidReason, invalidActor]) {
      expect(result.ok).toBe(false);
      expect(stored.status).toBe('live');
      expect(stored.endedAt).toBeUndefined();
      expect(sessionTurnStates.get(session.id)).toEqual(turnStateBefore);
      expect(getSessionHistory(session.id)).toEqual(historyBefore);
    }

    expect(createSessionEndedEvent({
      sessionId: session.id,
      timestamp: expiredAt,
      endedByParticipantId: null,
      endedByRole: null,
      reason: 'expired',
    })).toMatchObject({ ok: false, error: { code: 'SESSION_NOT_ENDED' } });
    expect(stored.status).toBe('live');
    expect(stored.endedAt).toBeUndefined();
    expect(sessionTurnStates.get(session.id)).toEqual(turnStateBefore);
    expect(getSessionHistory(session.id)).toEqual(historyBefore);

    expect(startSpeakerTurn(session.id, host.id)).toMatchObject({
      ok: false,
      code: 'SESSION_EXPIRED',
    });
    expect(stored.status).toBe('ended');
    expect(stored.endedAt).toBe(expiredAt);
    expect(getSessionHistory(session.id)).toMatchObject({ status: 'ended', endedAt: expiredAt });

    expect(createSessionEndedEvent({
      sessionId: session.id,
      timestamp: expiredAt,
      endedByParticipantId: null,
      endedByRole: null,
    })).toMatchObject({
      ok: true,
      event: {
        event: 'session.ended',
        timestamp: expiredAt,
        payload: { lifecycle: 'ended', reason: 'expired' },
      },
    });
  });

  it('maps a live participant transcript to an interim caption without changing its text', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;
    const timestamp = new Date().toISOString();
    const result = createCaptionInterimEvent({
      sessionId: session.id,
      participantId: participant.id,
      role: 'organizer',
      captionId: 'caption-1',
      language: 'en',
      text: '  Hello there  ',
      timestamp,
    });

    expect(result).toEqual({
      ok: true,
      event: {
        event: 'caption.interim',
        version: 1,
        sessionId: session.id,
        timestamp,
        payload: {
          participantId: participant.id,
          role: 'organizer',
          captionId: 'caption-1',
          language: 'en',
          text: '  Hello there  ',
        },
      },
    });
  });

  it('maps a final caption for a live session participant', async () => {
    const session = await createLiveSession();
    const participant = session.participants[1]!;
    const result = createCaptionFinalEvent({
      sessionId: session.id,
      participantId: participant.id,
      role: 'speaker',
      captionId: 'caption-2',
      language: 'si',
      text: 'Ayubowan.',
      timestamp: new Date().toISOString(),
    });

    expect(result).toMatchObject({
      ok: true,
      event: {
        event: 'caption.final',
        sessionId: session.id,
        payload: { participantId: participant.id, role: 'speaker', captionId: 'caption-2' },
      },
    });
  });

  it('rejects unknown, non-live, and expired sessions for transcript mapping', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;
    const input = {
      sessionId: session.id,
      participantId: participant.id,
      role: 'organizer' as const,
      captionId: 'caption-1',
      language: 'en',
      text: 'Hello',
      timestamp: new Date().toISOString(),
    };

    expect(createCaptionInterimEvent({ ...input, sessionId: 'unknown-session' })).toMatchObject({
      ok: false,
      error: { code: 'SESSION_NOT_FOUND' },
    });

    const stored = sessions.get(session.id)!;
    stored.status = 'connecting';
    expect(createCaptionInterimEvent(input)).toMatchObject({
      ok: false,
      error: { code: 'SESSION_NOT_LIVE' },
    });

    stored.status = 'live';
    stored.expiresAt = new Date(Date.now() - 1_000).toISOString();
    expect(createCaptionInterimEvent(input)).toMatchObject({
      ok: false,
      error: { code: 'SESSION_EXPIRED' },
    });
    expect(stored.status).toBe('ended');
    expect(stored.endedAt).toBe(stored.expiresAt);
    expect(getSessionHistory(session.id)).toMatchObject({ status: 'ended', endedAt: stored.expiresAt });
  });

  it('rejects unknown participants and participants from a different session', async () => {
    const session = await createLiveSession('First');
    const otherSession = await createLiveSession('Second');
    const input = {
      sessionId: session.id,
      participantId: 'unknown-participant',
      role: 'organizer' as const,
      captionId: 'caption-1',
      language: 'en',
      text: 'Hello',
      timestamp: new Date().toISOString(),
    };

    expect(createCaptionInterimEvent(input)).toMatchObject({
      ok: false,
      error: { code: 'PARTICIPANT_NOT_IN_SESSION' },
    });
    expect(createCaptionInterimEvent({
      ...input,
      participantId: otherSession.participants[0]!.id,
    })).toMatchObject({
      ok: false,
      error: { code: 'PARTICIPANT_NOT_IN_SESSION' },
    });
  });

  it('rejects invalid and mismatched participant roles', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;
    const input = {
      sessionId: session.id,
      participantId: participant.id,
      role: 'organizer' as const,
      captionId: 'caption-1',
      language: 'en',
      text: 'Hello',
      timestamp: new Date().toISOString(),
    };

    expect(createCaptionInterimEvent({ ...input, role: 'moderator' as never })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_PARTICIPANT_ROLE' },
    });
    expect(createCaptionInterimEvent({ ...input, role: 'speaker' })).toMatchObject({
      ok: false,
      error: { code: 'PARTICIPANT_ROLE_MISMATCH' },
    });
  });

  it('rejects empty caption text and language and invalid timestamps', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;
    const input = {
      sessionId: session.id,
      participantId: participant.id,
      role: 'organizer' as const,
      captionId: 'caption-1',
      language: 'en',
      text: 'Hello',
      timestamp: new Date().toISOString(),
    };

    expect(createCaptionInterimEvent({ ...input, text: '  ' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_TEXT' },
    });
    expect(createCaptionInterimEvent({ ...input, language: '' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_LANGUAGE' },
    });
    expect(createCaptionInterimEvent({ ...input, timestamp: 'invalid' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_TIMESTAMP' },
    });
  });

  it('maps only a complete caller-correlated translation pair', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;
    const timestamp = new Date().toISOString();
    const input = {
      sessionId: session.id,
      participantId: participant.id,
      role: 'organizer' as const,
      captionId: 'caption-pair-1',
      sourceLanguage: 'en',
      targetLanguage: 'si',
      originalText: 'Good morning.',
      translatedText: 'Good morning (translated).',
      timestamp,
    };

    expect(createTranslationCompletedEvent(input)).toEqual({
      ok: true,
      event: {
        event: 'translation.completed',
        version: 1,
        sessionId: session.id,
        timestamp,
        payload: {
          participantId: participant.id,
          role: 'organizer',
          captionId: 'caption-pair-1',
          sourceLanguage: 'en',
          targetLanguage: 'si',
          originalText: 'Good morning.',
          translatedText: 'Good morning (translated).',
        },
      },
    });
  });

  it('rejects translation mappings with missing correlation or required pair fields', async () => {
    const session = await createLiveSession();
    const participant = session.participants[0]!;
    const input = {
      sessionId: session.id,
      participantId: participant.id,
      role: 'organizer' as const,
      captionId: 'caption-pair-1',
      sourceLanguage: 'en',
      targetLanguage: 'si',
      originalText: 'Good morning.',
      translatedText: 'Good morning (translated).',
      timestamp: new Date().toISOString(),
    };

    expect(createTranslationCompletedEvent({ ...input, captionId: '' })).toMatchObject({
      ok: false,
      error: { code: 'MISSING_CORRELATION_INFORMATION' },
    });
    expect(createTranslationCompletedEvent({ ...input, originalText: '' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_TEXT' },
    });
    expect(createTranslationCompletedEvent({ ...input, sourceLanguage: '' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_LANGUAGE' },
    });
  });

  it('updates one history entry across repeated session snapshots', async () => {
    const created = await createSession();
    const session = created.body as unknown as Session;

    recordSessionHistory(session);
    recordSessionHistory(session);

    expect(listSessionHistory()).toHaveLength(1);
    expect(getSessionHistory(session.id)?.participants).toHaveLength(1);
  });

  it('retrieves history by session ID and returns undefined for unknown IDs', async () => {
    const created = await createSession();
    const session = created.body as unknown as Session;

    expect(getSessionHistory(session.id)?.sessionId).toBe(session.id);
    expect(getSessionHistory('unknown-session')).toBeUndefined();
  });

  it('returns multiple history entries newest first with deterministic ties', async () => {
    const older = (await createSession({ displayName: 'Older', targetLanguage: 'en' })).body as unknown as Session;
    const tiedRegular = (await createSession({ displayName: 'Tied', targetLanguage: 'en' })).body as unknown as Session;
    const tiedAdmin = (await createAdminSession({ title: 'Tied Admin', participantLimit: 25 })).json() as AdminSession;

    recordSessionHistory({ ...older, createdAt: '2026-01-01T00:00:00.000Z' });
    recordSessionHistory({ ...tiedRegular, createdAt: '2026-02-01T00:00:00.000Z' });
    recordSessionHistory({ ...tiedAdmin, createdAt: '2026-02-01T00:00:00.000Z' });

    const expectedTiedOrder = [tiedRegular.id, tiedAdmin.id].sort();
    expect(listSessionHistory().map(entry => entry.sessionId)).toEqual([
      ...expectedTiedOrder,
      older.id,
    ]);
  });

  it('filters history by status and session type without mixing regular and admin sessions', async () => {
    const regular = (await createSession()).body as unknown as Session;
    const admin = (await createAdminSession({ title: 'Town Hall', participantLimit: 25 })).json() as AdminSession;

    const joinedRegular = await join(regular.joinCode, 'Guest');
    expect(joinedRegular.statusCode).toBe(200);
    const endedAdmin = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${admin.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });
    expect(endedAdmin.statusCode).toBe(200);

    expect(listSessionHistory({ status: 'live' }).map(entry => entry.sessionId)).toEqual([regular.id]);
    expect(listSessionHistory({ status: 'ended' }).map(entry => entry.sessionId)).toEqual([admin.id]);
    expect(listSessionHistory({ sessionType: 'regular' }).map(entry => entry.sessionType)).toEqual(['regular']);
    expect(listSessionHistory({ sessionType: 'admin' }).map(entry => entry.sessionType)).toEqual(['admin']);
    expect(listSessionHistory({ status: 'live', sessionType: 'admin' })).toEqual([]);
  });

  it('returns copied history snapshots that cannot mutate internal entries', async () => {
    const regular = (await createSession()).body as unknown as Session;
    const byId = getSessionHistory(regular.id)!;
    byId.status = 'ended';
    byId.participants[0]!.displayName = 'Mutated by ID';

    const fromList = listSessionHistory()[0]!;
    fromList.participants[0]!.targetLanguage = 'mutated';

    expect(getSessionHistory(regular.id)).toMatchObject({
      status: 'connecting',
      participants: [{ displayName: 'Host', targetLanguage: 'en' }],
    });
    expect(listSessionHistory()[0]?.participants[0]?.targetLanguage).toBe('en');
  });

  it('preserves history timestamps when a later snapshot omits optional timestamps', async () => {
    const regular = (await createSession()).body as unknown as Session;
    const originalCreatedAt = getSessionHistory(regular.id)?.createdAt;
    const legacySnapshot = { ...regular };
    delete legacySnapshot.createdAt;
    recordSessionHistory(legacySnapshot);

    expect(getSessionHistory(regular.id)?.createdAt).toBe(originalCreatedAt);
    expect(getSessionHistory(regular.id)?.endedAt).toBeUndefined();

    const admin = (await createAdminSession({ title: 'Town Hall', participantLimit: 25 })).json() as AdminSession;
    const ended = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${admin.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });
    const endedSession = ended.json() as AdminSession;
    const adminSnapshot = { ...endedSession };
    delete adminSnapshot.endedAt;
    recordSessionHistory(adminSnapshot);

    expect(getSessionHistory(admin.id)?.endedAt).toBe(endedSession.endedAt);
  });

  it('records admin status transitions and preserves optional endedAt compatibility', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const session = created.json() as AdminSession;
    const ended = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended', title: 'Updated Town Hall', participantLimit: 30 },
    });
    const updated = ended.json() as AdminSession;

    expect(ended.statusCode).toBe(200);
    expect(isValidVoxoraTimestamp(updated.endedAt)).toBe(true);
    expect(getSessionHistory(session.id)).toMatchObject({
      sessionType: 'admin',
      title: 'Updated Town Hall',
      status: 'ended',
      participantLimit: 30,
      createdAt: session.createdAt,
      endedAt: updated.endedAt,
      participants: [{ id: `organizer-${session.id}`, role: 'organizer' }],
    });

    const legacyAdminSession: AdminSession = {
      id: 'legacy-admin',
      title: 'Legacy Town Hall',
      joinCode: 'LEG999',
      status: 'connecting',
      participantLimit: 25,
      participants: [],
      createdAt: updated.createdAt,
      expiresAt: updated.expiresAt,
      qrUrl: updated.qrUrl,
    };
    expect(legacyAdminSession.endedAt).toBeUndefined();
  });

  it('clears an active turn and keeps history consistent when an admin ends a session', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const session = created.json() as AdminSession;
    const participant = session.participants[0]!;
    const startedAt = new Date().toISOString();
    expect(startSpeakerTurn(session.id, participant.id, startedAt).ok).toBe(true);

    const ended = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });

    expect(ended.statusCode).toBe(200);
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });
    expect(startSpeakerTurn(session.id, participant.id)).toMatchObject({
      ok: false,
      code: 'SESSION_NOT_LIVE',
    });
    expect(endSpeakerTurn(session.id, participant.id)).toMatchObject({
      ok: false,
      code: 'SESSION_NOT_LIVE',
    });
    expect(getSessionHistory(session.id)).toMatchObject({
      status: 'ended',
      endedAt: (ended.json() as AdminSession).endedAt,
      participants: [{ id: participant.id, role: 'organizer' }],
    });
  });

  it('allows an admin to end a regular session and cleans up its turn and history', async () => {
    const session = await createLiveSession();
    const host = session.participants[0]!;
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);

    const ended = await app.inject({
      method: 'POST',
      url: `/api/admin/sessions/${session.id}/end`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const endedSession = ended.json() as Session;

    expect(ended.statusCode).toBe(200);
    expect(endedSession.status).toBe('ended');
    expect(isValidVoxoraTimestamp(endedSession.endedAt)).toBe(true);
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });
    expect(getSessionHistory(session.id)).toMatchObject({
      status: 'ended',
      endedAt: endedSession.endedAt,
      participants: session.participants,
    });
    expect(startSpeakerTurn(session.id, host.id)).toMatchObject({
      ok: false,
      code: 'SESSION_NOT_LIVE',
    });
    expect(endSpeakerTurn(session.id, host.id)).toMatchObject({
      ok: false,
      code: 'SESSION_NOT_LIVE',
    });
    const joinAfterEnd = await join(session.joinCode, 'Late participant');
    expect(joinAfterEnd.statusCode).toBe(410);
    expect(joinAfterEnd.json()).toMatchObject({ code: 'SESSION_ENDED' });
  });

  it('requires admin authorization to end a regular session', async () => {
    const session = await createLiveSession();

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/sessions/${session.id}/end`,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    expect(sessions.get(session.id)?.status).toBe('live');
    expect(sessions.get(session.id)?.endedAt).toBeUndefined();
    expect(getSessionHistory(session.id)?.status).toBe('live');
  });

  it('returns not found when an admin tries to end an unknown session', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/sessions/unknown-session/end',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  it('handles repeated regular-session ending without changing endedAt', async () => {
    const session = await createLiveSession();
    const url = `/api/admin/sessions/${session.id}/end`;
    const headers = { authorization: `Bearer ${adminToken}` };

    const firstEnd = await app.inject({ method: 'POST', url, headers });
    const firstEndedAt = (firstEnd.json() as Session).endedAt;
    const repeatedEnd = await app.inject({ method: 'POST', url, headers });

    expect(firstEnd.statusCode).toBe(200);
    expect(repeatedEnd.statusCode).toBe(200);
    expect((repeatedEnd.json() as Session).endedAt).toBe(firstEndedAt);
    expect(getSessionHistory(session.id)).toMatchObject({
      status: 'ended',
      endedAt: firstEndedAt,
    });
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });
  });

  it('clears turn ownership when ending a session that has no active turn', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const adminSession = created.json() as AdminSession;
    const joined = await join(adminSession.joinCode, 'Organizer');
    const session = joined.json() as AdminSession;
    const participant = session.participants[0]!;

    expect(getSessionTurnState(session.id)).toMatchObject({
      activeTurn: null,
      nextParticipantId: participant.id,
    });
    const ended = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });

    expect(ended.statusCode).toBe(200);
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });
  });

  it('handles repeated session ending without changing the original end timestamp', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const adminSession = created.json() as AdminSession;
    const joined = await join(adminSession.joinCode, 'Organizer');
    const session = joined.json() as AdminSession;
    const participant = session.participants[0]!;
    expect(startSpeakerTurn(session.id, participant.id).ok).toBe(true);

    const firstEnd = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });
    const firstEndedAt = (firstEnd.json() as AdminSession).endedAt;
    const repeatedEnd = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });

    expect(firstEnd.statusCode).toBe(200);
    expect(repeatedEnd.statusCode).toBe(200);
    expect((repeatedEnd.json() as AdminSession).endedAt).toBe(firstEndedAt);
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });
    expect(getSessionHistory(session.id)?.endedAt).toBe(firstEndedAt);
  });

  it('reactivates an ended session with reset turn order and preserved endedAt', async () => {
    const created = await createAdminSession({
      title: 'Two-way session',
      participantLimit: 2,
      mode: 'personal_two_way',
    });
    const initialSession = created.json() as AdminSession;
    const speakerJoin = await join(initialSession.joinCode, 'Speaker', 'es');
    const session = speakerJoin.json() as AdminSession;
    const organizer = initialSession.participants[0]!;
    const speaker = session.participants[1]!;

    expect(startSpeakerTurn(session.id, organizer.id, new Date(Date.now() - 1_000).toISOString()).ok).toBe(true);
    expect(endSpeakerTurn(session.id, organizer.id, new Date().toISOString()).ok).toBe(true);
    expect(getSessionTurnState(session.id)?.nextParticipantId).toBe(speaker.id);

    const ended = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });
    const endedAt = (ended.json() as AdminSession).endedAt;
    expect(ended.statusCode).toBe(200);
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });

    const reactivated = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'live' },
    });
    const activeSession = reactivated.json() as AdminSession;

    expect(reactivated.statusCode).toBe(200);
    expect(activeSession.status).toBe('live');
    expect(activeSession.endedAt).toBe(endedAt);
    expect(getSessionTurnState(session.id)).toEqual({
      activeTurn: null,
      nextParticipantId: organizer.id,
    });
    expect(getSessionHistory(session.id)).toMatchObject({ status: 'live', endedAt });

    const resumedStart = new Date().toISOString();
    expect(startSpeakerTurn(session.id, organizer.id, resumedStart).ok).toBe(true);
    expect(endSpeakerTurn(session.id, organizer.id, new Date(Date.now() + 1_000).toISOString()).ok).toBe(true);
    expect(startSpeakerTurn(session.id, speaker.id, new Date(Date.now() + 1_000).toISOString()).ok).toBe(true);
  });

  it('rejects invalid ended-session transitions and expired-session reactivation', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const session = created.json() as AdminSession;
    const ended = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ended' },
    });
    const endedAt = (ended.json() as AdminSession).endedAt;

    const invalidTransition = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'reconnecting' },
    });
    expect(invalidTransition.statusCode).toBe(409);
    expect(invalidTransition.json()).toMatchObject({ code: 'INVALID_SESSION_TRANSITION' });
    expect(adminSessions.get(session.id)?.status).toBe('ended');
    expect(adminSessions.get(session.id)?.endedAt).toBe(endedAt);

    const expiredSession = adminSessions.get(session.id)!;
    expiredSession.expiresAt = new Date(Date.now() - 1_000).toISOString();
    const expiredReactivation = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'live' },
    });
    expect(expiredReactivation.statusCode).toBe(409);
    expect(expiredReactivation.json()).toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(expiredSession.status).toBe('ended');
    expect(expiredSession.endedAt).toBe(endedAt);
    expect(getSessionHistory(session.id)).toMatchObject({ status: 'ended', endedAt });
  });

  it('clears active turns when an admin moves a live session out of live status', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const session = (await join((created.json() as AdminSession).joinCode, 'Organizer')).json() as AdminSession;
    const organizer = session.participants[0]!;
    expect(startSpeakerTurn(session.id, organizer.id).ok).toBe(true);

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'reconnecting' },
    });

    expect(response.statusCode).toBe(200);
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });
    expect(getSessionHistory(session.id)?.status).toBe('reconnecting');
  });

  it('updates participant roles and turn eligibility when an admin changes session mode', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 2 });
    const createdSession = created.json() as AdminSession;
    const joined = (await join(createdSession.joinCode, 'Guest')).json() as AdminSession;
    const session = joined;
    const guest = joined.participants[1]!;

    const changedToTwoWay = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { mode: 'personal_two_way' },
    });
    expect(changedToTwoWay.statusCode).toBe(200);
    expect(adminSessions.get(session.id)?.participants.map(participant => participant.role))
      .toEqual(['organizer', 'speaker']);
    expect(getSessionTurnState(session.id)?.nextParticipantId).toBe(session.participants[0]?.id);
    expect(startSpeakerTurn(session.id, guest.id)).toMatchObject({
      ok: false,
      code: 'TURN_OUT_OF_ORDER',
    });

    const changedToAudience = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { mode: 'large_audience' },
    });
    expect(changedToAudience.statusCode).toBe(200);
    expect(adminSessions.get(session.id)?.participants.map(participant => participant.role))
      .toEqual(['organizer', 'attendee']);
    expect(startSpeakerTurn(session.id, guest.id)).toMatchObject({
      ok: false,
      code: 'PARTICIPANT_CANNOT_SPEAK',
    });
    expect(getSessionHistory(session.id)?.participants.map(participant => participant.role))
      .toEqual(['organizer', 'attendee']);
  });

  it('removes admin history when the existing admin delete operation removes a session', async () => {
    const created = await createAdminSession({ title: 'Town Hall', participantLimit: 25 });
    const session = (await join((created.json() as AdminSession).joinCode, 'Organizer')).json() as AdminSession;
    expect(startSpeakerTurn(session.id, session.participants[0]!.id).ok).toBe(true);
    expect(getSessionHistory(session.id)).toBeDefined();

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/admin/sessions/${session.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(deleted.statusCode).toBe(204);
    expect(adminSessions.has(session.id)).toBe(false);
    expect(sessionTurnStates.has(session.id)).toBe(false);
    expect(getSessionHistory(session.id)).toBeUndefined();
    expect(listSessionHistory()).toHaveLength(0);
  });

  it('lets an admin remove a non-host participant only from the addressed session and refreshes history', async () => {
    const firstSession = await createLiveSession('First');
    const secondSession = await createLiveSession('Second');
    const removedParticipant = firstSession.participants[1]!;
    const otherSessionParticipant = secondSession.participants[1]!;

    const wrongSession = await app.inject({
      method: 'DELETE',
      url: `/api/admin/sessions/${secondSession.id}/participants/${removedParticipant.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(wrongSession.statusCode).toBe(404);
    expect(wrongSession.json()).toMatchObject({ code: 'PARTICIPANT_NOT_IN_SESSION' });

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/admin/sessions/${firstSession.id}/participants/${removedParticipant.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toMatchObject({
      event: {
        event: 'participant.left',
        version: 1,
        sessionId: firstSession.id,
        payload: {
          participantId: removedParticipant.id,
          role: 'speaker',
          reason: 'removed',
        },
      },
    });
    expect(isValidVoxoraTimestamp(removed.json().event.timestamp)).toBe(true);

    expect(sessions.get(firstSession.id)?.participants.map(participant => participant.id))
      .toEqual([firstSession.participants[0]!.id]);
    expect(sessions.get(secondSession.id)?.participants.map(participant => participant.id))
      .toContain(otherSessionParticipant.id);
    expect(getSessionHistory(firstSession.id)?.participants.map(participant => participant.id))
      .toEqual([firstSession.participants[0]!.id]);
    expect(getSessionHistory(secondSession.id)?.participants.map(participant => participant.id))
      .toContain(otherSessionParticipant.id);
  });

  it('returns consistent not-found errors for unknown sessions and participants', async () => {
    const unknownSession = await app.inject({
      method: 'DELETE',
      url: '/api/admin/sessions/missing-session/participants/missing-participant',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(unknownSession.statusCode).toBe(404);
    expect(unknownSession.json()).toMatchObject({ code: 'SESSION_NOT_FOUND' });

    const session = await createLiveSession();
    const unknownParticipant = await app.inject({
      method: 'DELETE',
      url: `/api/admin/sessions/${session.id}/participants/missing-participant`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(unknownParticipant.statusCode).toBe(404);
    expect(unknownParticipant.json()).toMatchObject({ code: 'PARTICIPANT_NOT_IN_SESSION' });
    expect(sessions.get(session.id)?.participants).toHaveLength(2);
  });

  it('rejects removal of the session host without changing the session', async () => {
    const session = await createLiveSession();
    const host = session.participants.find(participant => participant.isHost)!;

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/admin/sessions/${session.id}/participants/${host.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'HOST_CANNOT_BE_REMOVED' });
    expect(sessions.get(session.id)?.participants.map(participant => participant.id))
      .toEqual(session.participants.map(participant => participant.id));
    expect(getSessionHistory(session.id)?.participants).toHaveLength(2);
  });

  it('handles repeated participant removal without further mutation', async () => {
    const session = await createLiveSession();
    const participant = session.participants[1]!;
    const url = `/api/admin/sessions/${session.id}/participants/${participant.id}`;
    const headers = { authorization: `Bearer ${adminToken}` };

    const firstRemoval = await app.inject({ method: 'DELETE', url, headers });
    const repeatedRemoval = await app.inject({ method: 'DELETE', url, headers });

    expect(firstRemoval.statusCode).toBe(200);
    expect(repeatedRemoval.statusCode).toBe(404);
    expect(repeatedRemoval.json()).toMatchObject({ code: 'PARTICIPANT_NOT_IN_SESSION' });
    expect(sessions.get(session.id)?.participants.map(candidate => candidate.id))
      .toEqual([session.participants[0]!.id]);
    expect(getSessionHistory(session.id)?.participants.map(candidate => candidate.id))
      .toEqual([session.participants[0]!.id]);
  });

  it('requires admin authorization before removing a participant', async () => {
    const session = await createLiveSession();
    const participant = session.participants[1]!;

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/admin/sessions/${session.id}/participants/${participant.id}`,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    expect(sessions.get(session.id)?.participants).toHaveLength(2);
  });

  it('does not treat a regular user token or participant ID as admin authorization', async () => {
    const session = await createLiveSession();
    const participant = session.participants[1]!;
    const userToken = issueToken({
      role: 'user',
      email: 'session-user@example.test',
      displayName: 'Session User',
    }).token;

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/admin/sessions/${session.id}/participants/${participant.id}`,
      headers: { authorization: `Bearer ${userToken}` },
    });
    revokeToken(userToken);

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    expect(sessions.get(session.id)?.participants).toHaveLength(2);
  });

  it('supports internal non-host leave with scoped turn and history cleanup', async () => {
    const session = await createLiveSession('Leaving');
    const otherSession = await createLiveSession('Unchanged');
    const host = session.participants[0]!;
    const guest = session.participants[1]!;
    const otherGuest = otherSession.participants[1]!;
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);
    expect(endSpeakerTurn(session.id, host.id).ok).toBe(true);
    expect(startSpeakerTurn(session.id, guest.id).ok).toBe(true);

    const result = leaveSessionParticipant(session.id, guest.id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.payload).toMatchObject({
      participantId: guest.id,
      role: 'speaker',
      reason: 'left',
    });
    expect(result.state).toEqual({ activeTurn: null, nextParticipantId: host.id });
    expect(sessions.get(session.id)?.participants.map(participant => participant.id)).toEqual([host.id]);
    expect(sessions.get(otherSession.id)?.participants.map(participant => participant.id)).toContain(otherGuest.id);
    expect(getSessionHistory(session.id)?.participants.map(participant => participant.id)).toEqual([host.id]);
    expect(getSessionHistory(otherSession.id)?.participants.map(participant => participant.id)).toContain(otherGuest.id);
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);

    expect(leaveSessionParticipant(session.id, guest.id)).toMatchObject({
      ok: false,
      code: 'PARTICIPANT_NOT_IN_SESSION',
    });
  });

  it('keeps host departure blocked until its lifecycle policy is defined', async () => {
    const session = await createLiveSession();
    const host = session.participants[0]!;

    expect(leaveSessionParticipant(session.id, host.id)).toMatchObject({
      ok: false,
      code: 'HOST_DEPARTURE_POLICY_UNDEFINED',
    });
    expect(sessions.get(session.id)?.participants).toHaveLength(2);
    expect(getSessionHistory(session.id)?.participants).toHaveLength(2);
  });

  it('clears an active speaker turn and advances order when that speaker is removed', async () => {
    const session = await createLiveSession();
    const host = session.participants[0]!;
    const speaker = session.participants[1]!;
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);
    expect(endSpeakerTurn(session.id, host.id).ok).toBe(true);
    expect(startSpeakerTurn(session.id, speaker.id).ok).toBe(true);

    const result = removeSessionParticipant(session.id, speaker.id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.payload).toMatchObject({
      participantId: speaker.id,
      role: 'speaker',
      reason: 'removed',
    });
    expect(result.state).toEqual({ activeTurn: null, nextParticipantId: host.id });
    expect(getSessionTurnState(session.id)).toEqual(result.state);
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);
  });

  it('recalculates turn order when the next eligible speaker is removed', async () => {
    const session = await createLiveSession();
    const host = session.participants[0]!;
    const nextSpeaker = session.participants[1]!;
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);
    expect(endSpeakerTurn(session.id, host.id).ok).toBe(true);
    expect(getSessionTurnState(session.id)?.nextParticipantId).toBe(nextSpeaker.id);

    const result = removeSessionParticipant(session.id, nextSpeaker.id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state).toEqual({ activeTurn: null, nextParticipantId: host.id });
    expect(startSpeakerTurn(session.id, host.id).ok).toBe(true);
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
    expect(adminSessions.get(session.id)?.participants).toHaveLength(3);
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

  it('creates a multi-speaker room and assigns only the configured communicator slots', async () => {
    const created = await createAdminSession({
      title: 'Interpreted town hall',
      participantLimit: 8,
      sessionType: 'two_way',
      mode: 'mix',
      communicatorLimit: 3,
    });
    expect(created.statusCode).toBe(201);
    const session = created.json() as AdminSession;
    expect(session).toMatchObject({ sessionType: 'two_way', mode: 'mix', communicatorLimit: 3 });

    expect((await join(session.joinCode, 'Speaker One')).statusCode).toBe(200);
    expect((await join(session.joinCode, 'Speaker Two')).statusCode).toBe(200);
    const third = await join(session.joinCode, 'Listener Three');
    expect(third.statusCode).toBe(200);
    const participants = (third.json() as AdminSession).participants;
    expect(participants.filter(participant => participant.role === 'organizer' || participant.role === 'speaker')).toHaveLength(3);
    expect(participants.at(-1)).toMatchObject({ displayName: 'Listener Three', role: 'attendee' });
  });

  it('allows any configured two-way communicator to request the free microphone', async () => {
    const created = await createAdminSession({ title: 'Open-floor meeting', participantLimit: 5, sessionType: 'two_way', communicatorLimit: 5, mode: 'mix' });
    const session = created.json() as AdminSession;
    await join(session.joinCode, 'Speaker One');
    const joined = await join(session.joinCode, 'Speaker Two');
    const current = joined.json() as AdminSession;
    const secondSpeaker = current.participants.find((participant) => participant.displayName === 'Speaker Two')!;

    expect(startSpeakerTurn(session.id, secondSpeaker.id).ok).toBe(true);
    expect(startSpeakerTurn(session.id, current.participants[1]!.id)).toMatchObject({ ok: false, code: 'TURN_IN_PROGRESS' });
  });

  it('persists live speaking/listening preferences and removes a leaver from the shared room', async () => {
    const created = await createAdminSession({ title: 'Language preferences', participantLimit: 5, sessionType: 'two_way', communicatorLimit: 5, mode: 'mix' });
    const session = created.json() as AdminSession;
    const joined = await app.inject({
      method: 'POST',
      url: `/api/sessions/${session.joinCode}/join`,
      payload: { displayName: 'Language Speaker', targetLanguage: 'en', inputMode: 'single', sourceLanguage: 'si' },
    });
    const joinedSession = joined.json() as AdminSession;
    const participant = joinedSession.participants.find((candidate) => candidate.displayName === 'Language Speaker')!;

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/sessions/${session.id}/participants/${participant.id}`,
      payload: { targetLanguage: 'ta', inputMode: 'mix', sourceLanguage: 'en' },
    });
    expect(updated.statusCode).toBe(200);
    expect((updated.json() as AdminSession).participants.find((candidate) => candidate.id === participant.id)).toMatchObject({
      targetLanguage: 'ta',
      inputMode: 'mix',
      sourceLanguage: 'en',
    });

    const left = await app.inject({ method: 'DELETE', url: `/api/sessions/${session.id}/participants/${participant.id}` });
    expect(left.statusCode).toBe(200);
    expect(adminSessions.get(session.id)?.participants.some((candidate) => candidate.id === participant.id)).toBe(false);
  });

  it('rejects invalid join-code formats and unknown codes', async () => {
    const invalidFormat = await join('short', 'Guest');
    expect(invalidFormat.statusCode).toBe(400);
    expect(invalidFormat.json()).toMatchObject({ code: 'INVALID_SESSION_CODE' });

    const unknownCode = await join('ABC123', 'Guest');
    expect(unknownCode.statusCode).toBe(404);
    expect(unknownCode.json()).toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  it('rejects joining expired regular and admin sessions and ended sessions', async () => {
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
    expect(sessions.get(baseSession.id)).toMatchObject({
      status: 'ended',
      endedAt: past,
    });
    expect(getSessionHistory(baseSession.id)).toMatchObject({
      status: 'ended',
      endedAt: past,
    });

    const endedSession = { ...baseSession, id: 'ended-session', joinCode: 'END123', status: 'ended' as const, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    sessions.set(endedSession.id, endedSession);
    const ended = await join(endedSession.joinCode, 'Guest');
    expect(ended.statusCode).toBe(410);
    expect(ended.json()).toMatchObject({ code: 'SESSION_ENDED' });

    const adminCreated = await createAdminSession({ title: 'Expiring Town Hall', participantLimit: 25 });
    const adminSession = adminSessions.get((adminCreated.json() as AdminSession).id)!;
    adminSession.expiresAt = past;
    const expiredAdmin = await join(adminSession.joinCode, 'Admin guest');
    expect(expiredAdmin.statusCode).toBe(410);
    expect(expiredAdmin.json()).toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(adminSession.status).toBe('ended');
    expect(adminSession.endedAt).toBe(past);
    expect(getSessionHistory(adminSession.id)).toMatchObject({
      status: 'ended',
      endedAt: past,
    });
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
    const participant = session.participants[0]!;
    expect(startSpeakerTurn(session.id, participant.id).ok).toBe(true);
    stored.expiresAt = new Date(Date.now() - 1000).toISOString();

    expect(startSpeakerTurn(session.id, session.participants[1]!.id)).toMatchObject({
      ok: false,
      code: 'SESSION_EXPIRED',
    });
    expect(endSpeakerTurn(session.id, participant.id)).toMatchObject({
      ok: false,
      code: 'SESSION_EXPIRED',
    });
    expect(stored.status).toBe('ended');
    expect(stored.endedAt).toBe(stored.expiresAt);
    expect(getSessionTurnState(session.id)).toEqual({ activeTurn: null, nextParticipantId: null });
    expect(getSessionHistory(session.id)).toMatchObject({
      status: 'ended',
      endedAt: stored.expiresAt,
      participants: session.participants,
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
