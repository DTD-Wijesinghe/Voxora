import {
  isValidVoxoraTimestamp,
  type AdminSession,
  type Participant,
  type ParticipantRole,
  type Session,
  type SessionHistoryEntry,
  type SpeakerTurnEndedEvent,
  type SpeakerTurnStartedEvent,
} from '@voxora/contracts';
export type { AdminSession };
export type { CreateAdminSessionRequest, UpdateAdminSessionRequest, SessionStatus, SessionMode } from '@voxora/contracts';

export const sessions = new Map<string, Session>();
export const adminSessions = new Map<string, AdminSession>();

export interface SessionHistoryFilters {
  status?: SessionHistoryEntry['status'];
  sessionType?: SessionHistoryEntry['sessionType'];
}

const sessionHistory = new Map<string, SessionHistoryEntry>();

function cloneSessionHistoryEntry(entry: SessionHistoryEntry): SessionHistoryEntry {
  return {
    ...entry,
    participants: entry.participants.map(participant => ({ ...participant })),
  };
}

/**
 * Keeps process-local snapshots only; this history is lost on restart and is
 * not a durable event log.
 */
export function recordSessionHistory(session: Session | AdminSession): void {
  const previous = sessionHistory.get(session.id);
  const isAdminSession = 'title' in session;
  const createdAt = session.createdAt ?? previous?.createdAt;
  const endedAt = session.endedAt ?? previous?.endedAt;
  const entry: SessionHistoryEntry = {
    sessionId: session.id,
    sessionType: isAdminSession ? 'admin' : 'regular',
    ...(isAdminSession ? { title: session.title } : {}),
    status: session.status,
    ...(session.mode === undefined ? {} : { mode: session.mode }),
    ...(session.participantLimit === undefined ? {} : { participantLimit: session.participantLimit }),
    ...(createdAt === undefined ? {} : { createdAt }),
    ...(endedAt === undefined ? {} : { endedAt }),
    expiresAt: session.expiresAt,
    participants: session.participants.map(participant => ({ ...participant })),
  };
  sessionHistory.set(session.id, entry);
}

export function getSessionHistory(sessionId: string): SessionHistoryEntry | undefined {
  const entry = sessionHistory.get(sessionId);
  return entry ? cloneSessionHistoryEntry(entry) : undefined;
}

function createdAtOrder(entry: SessionHistoryEntry): number {
  return entry.createdAt && isValidVoxoraTimestamp(entry.createdAt)
    ? Date.parse(entry.createdAt)
    : Number.NEGATIVE_INFINITY;
}

export function listSessionHistory(filters: SessionHistoryFilters = {}): SessionHistoryEntry[] {
  return Array.from(sessionHistory.values())
    .filter(entry =>
      (filters.status === undefined || entry.status === filters.status)
      && (filters.sessionType === undefined || entry.sessionType === filters.sessionType),
    )
    .sort((left, right) => {
      const leftCreatedAt = createdAtOrder(left);
      const rightCreatedAt = createdAtOrder(right);
      if (leftCreatedAt !== rightCreatedAt) return leftCreatedAt > rightCreatedAt ? -1 : 1;
      if (left.sessionId < right.sessionId) return -1;
      if (left.sessionId > right.sessionId) return 1;
      return 0;
    })
    .map(cloneSessionHistoryEntry);
}

export function removeSessionHistory(sessionId: string): void {
  sessionHistory.delete(sessionId);
}

export function clearSessionHistory(): void {
  sessionHistory.clear();
}

export interface ActiveSpeakerTurn {
  participantId: string;
  role: ParticipantRole;
  startedAt: string;
}

export interface SessionTurnState {
  activeTurn: ActiveSpeakerTurn | null;
  nextParticipantId: string | null;
}

export type TurnOperationErrorCode =
  | 'SESSION_NOT_FOUND'
  | 'SESSION_NOT_LIVE'
  | 'SESSION_EXPIRED'
  | 'PARTICIPANT_NOT_IN_SESSION'
  | 'PARTICIPANT_CANNOT_SPEAK'
  | 'INVALID_TURN_TIMESTAMP'
  | 'TURN_ALREADY_ACTIVE'
  | 'TURN_IN_PROGRESS'
  | 'TURN_OUT_OF_ORDER'
  | 'NO_ACTIVE_TURN'
  | 'TURN_NOT_OWNED'
  | 'TURN_END_PRECEDES_START';

export type TurnOperationResult<Event> =
  | { ok: true; event: Event; state: SessionTurnState }
  | { ok: false; code: TurnOperationErrorCode; message: string };

export const sessionTurnStates = new Map<string, SessionTurnState>();

export function clearSessionTurnState(sessionId: string): void {
  sessionTurnStates.set(sessionId, { activeTurn: null, nextParticipantId: null });
}

export function findSessionById(sessionId: string): Session | AdminSession | undefined {
  return sessions.get(sessionId) ?? adminSessions.get(sessionId);
}

function roleForParticipant(participant: Participant, session: Session | AdminSession): ParticipantRole {
  if (participant.role) return participant.role;
  if (participant.isHost) return 'organizer';
  return session.mode === 'personal_two_way' ? 'speaker' : 'attendee';
}

export interface SessionParticipantContext {
  session: Session | AdminSession;
  participant: Participant;
  role: ParticipantRole;
}

export function getSessionParticipantContext(
  sessionId: string,
  participantId: string,
): SessionParticipantContext | undefined {
  const session = findSessionById(sessionId);
  if (!session) return undefined;
  const participant = session.participants.find(candidate => candidate.id === participantId);
  if (!participant) return undefined;
  return { session, participant, role: roleForParticipant(participant, session) };
}

function speakingParticipants(session: Session | AdminSession): Participant[] {
  return session.participants.filter(participant => roleForParticipant(participant, session) !== 'attendee');
}

export function resetSessionTurnState(session: Session | AdminSession): void {
  sessionTurnStates.set(session.id, {
    activeTurn: null,
    nextParticipantId: speakingParticipants(session)[0]?.id ?? null,
  });
}

function cloneTurnState(state: SessionTurnState): SessionTurnState {
  return {
    activeTurn: state.activeTurn ? { ...state.activeTurn } : null,
    nextParticipantId: state.nextParticipantId,
  };
}

function turnStateFor(session: Session | AdminSession): SessionTurnState {
  return sessionTurnStates.get(session.id) ?? {
    activeTurn: null,
    nextParticipantId: speakingParticipants(session)[0]?.id ?? null,
  };
}

function validateTurnSession(
  session: Session | AdminSession,
): { ok: true } | { ok: false; code: 'SESSION_NOT_LIVE' | 'SESSION_EXPIRED'; message: string } {
  if (session.status !== 'live') {
    return { ok: false, code: 'SESSION_NOT_LIVE', message: 'Session must be live to manage speaking turns' };
  }
  const expiresAt = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return { ok: false, code: 'SESSION_EXPIRED', message: 'Session has expired' };
  }
  return { ok: true };
}

function validateTurnTimestamp(timestamp: string): boolean {
  return isValidVoxoraTimestamp(timestamp);
}

export function getSessionTurnState(sessionId: string): SessionTurnState | undefined {
  const session = findSessionById(sessionId);
  if (!session) {
    sessionTurnStates.delete(sessionId);
    return undefined;
  }
  return cloneTurnState(turnStateFor(session));
}

export function startSpeakerTurn(
  sessionId: string,
  participantId: string,
  timestamp = new Date().toISOString(),
): TurnOperationResult<SpeakerTurnStartedEvent> {
  const session = findSessionById(sessionId);
  if (!session) {
    sessionTurnStates.delete(sessionId);
    return { ok: false, code: 'SESSION_NOT_FOUND', message: 'Session was not found' };
  }

  const sessionValidation = validateTurnSession(session);
  if (!sessionValidation.ok) return sessionValidation;

  const participant = session.participants.find(candidate => candidate.id === participantId);
  if (!participant) {
    return { ok: false, code: 'PARTICIPANT_NOT_IN_SESSION', message: 'Participant does not belong to this session' };
  }
  const role = roleForParticipant(participant, session);
  if (role === 'attendee') {
    return { ok: false, code: 'PARTICIPANT_CANNOT_SPEAK', message: 'Attendees cannot start speaking turns' };
  }

  if (!validateTurnTimestamp(timestamp)) {
    return { ok: false, code: 'INVALID_TURN_TIMESTAMP', message: 'Turn timestamp must be a valid ISO 8601 timestamp' };
  }

  const state = turnStateFor(session);
  if (state.activeTurn) {
    return {
      ok: false,
      code: state.activeTurn.participantId === participantId ? 'TURN_ALREADY_ACTIVE' : 'TURN_IN_PROGRESS',
      message: state.activeTurn.participantId === participantId
        ? 'Participant already owns the active turn'
        : 'Another participant currently owns the active turn',
    };
  }

  if (state.nextParticipantId !== participantId) {
    return { ok: false, code: 'TURN_OUT_OF_ORDER', message: 'Participant is not next in the speaking order' };
  }

  const event: SpeakerTurnStartedEvent = {
    event: 'speaker.turn.started',
    version: 1,
    sessionId,
    timestamp,
    payload: { participantId, role, startedAt: timestamp },
  };
  state.activeTurn = { participantId, role, startedAt: timestamp };
  sessionTurnStates.set(sessionId, state);

  return { ok: true, event, state: cloneTurnState(state) };
}

export function endSpeakerTurn(
  sessionId: string,
  participantId: string,
  timestamp = new Date().toISOString(),
): TurnOperationResult<SpeakerTurnEndedEvent> {
  const session = findSessionById(sessionId);
  if (!session) {
    sessionTurnStates.delete(sessionId);
    return { ok: false, code: 'SESSION_NOT_FOUND', message: 'Session was not found' };
  }

  const sessionValidation = validateTurnSession(session);
  if (!sessionValidation.ok) return sessionValidation;

  const participant = session.participants.find(candidate => candidate.id === participantId);
  if (!participant) {
    return { ok: false, code: 'PARTICIPANT_NOT_IN_SESSION', message: 'Participant does not belong to this session' };
  }

  if (!validateTurnTimestamp(timestamp)) {
    return { ok: false, code: 'INVALID_TURN_TIMESTAMP', message: 'Turn timestamp must be a valid ISO 8601 timestamp' };
  }

  const state = turnStateFor(session);
  if (!state.activeTurn) {
    return { ok: false, code: 'NO_ACTIVE_TURN', message: 'There is no active speaking turn to end' };
  }
  if (state.activeTurn.participantId !== participantId) {
    return { ok: false, code: 'TURN_NOT_OWNED', message: 'Only the current turn owner can end this turn' };
  }
  if (Date.parse(timestamp) < Date.parse(state.activeTurn.startedAt)) {
    return { ok: false, code: 'TURN_END_PRECEDES_START', message: 'Turn end timestamp cannot precede its start timestamp' };
  }

  const event: SpeakerTurnEndedEvent = {
    event: 'speaker.turn.ended',
    version: 1,
    sessionId,
    timestamp,
    payload: { participantId, role: state.activeTurn.role, endedAt: timestamp },
  };
  const orderedSpeakers = speakingParticipants(session);
  const participantIndex = orderedSpeakers.findIndex(candidate => candidate.id === participantId);
  const nextParticipant = orderedSpeakers[(participantIndex + 1) % orderedSpeakers.length];
  state.activeTurn = null;
  state.nextParticipantId = nextParticipant?.id ?? null;
  sessionTurnStates.set(sessionId, state);

  return { ok: true, event, state: cloneTurnState(state) };
}

export function createUniqueJoinCode(): string {
  let joinCode: string;
  do {
    joinCode = crypto.randomUUID().slice(0, 6).toUpperCase();
  } while (
    [...sessions.values(), ...adminSessions.values()].some(session => session.joinCode === joinCode)
  );
  return joinCode;
}

export function findSessionByJoinCode(joinCode: string): Session | AdminSession | undefined {
  const normalizedJoinCode = joinCode.toUpperCase();
  return [...sessions.values(), ...adminSessions.values()].find(
    session => session.joinCode === normalizedJoinCode,
  );
}
