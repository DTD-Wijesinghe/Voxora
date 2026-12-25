import {
  isValidVoxoraTimestamp,
  type AdminSession,
  type Participant,
  type ParticipantLeftEvent,
  type ParticipantRole,
  type Session,
  type SessionHistoryEntry,
  type SpeakerTurnEndedEvent,
  type SpeakerTurnStartedEvent,
} from '@voxora/contracts';
export type { AdminSession };
export type { CreateAdminSessionRequest, UpdateAdminSessionRequest, SessionStatus, SessionMode } from '@voxora/contracts';

export function isTwoWaySession(session: Pick<Session | AdminSession, 'sessionType' | 'mode'>): boolean {
  return session.sessionType === 'two_way' || session.mode === 'personal_two_way';
}

export const sessions = new Map<string, Session>();
export const adminSessions = new Map<string, AdminSession>();

function ensureAdminOrganizer(session: AdminSession): AdminSession {
  if (session.participants.some((participant) => participant.isHost)) return session;
  session.participants.unshift({
    id: `organizer-${session.id}`,
    displayName: 'Organizer',
    targetLanguage: session.sourceLanguage ?? 'en',
    isHost: true,
    role: 'organizer',
  });
  adminSessions.set(session.id, session);
  return session;
}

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

export type ParticipantRemovalErrorCode =
  | 'SESSION_NOT_FOUND'
  | 'PARTICIPANT_NOT_IN_SESSION'
  | 'HOST_CANNOT_BE_REMOVED'
  | 'HOST_DEPARTURE_POLICY_UNDEFINED';

export type ParticipantRemovalResult =
  | { ok: true; event: ParticipantLeftEvent; state: SessionTurnState }
  | { ok: false; code: ParticipantRemovalErrorCode; message: string };

export const sessionTurnStates = new Map<string, SessionTurnState>();

export function clearSessionTurnState(sessionId: string): void {
  sessionTurnStates.set(sessionId, { activeTurn: null, nextParticipantId: null });
}

export function endSessionLifecycle(session: Session | AdminSession, endedAt = new Date().toISOString()): void {
  if (session.status !== 'ended') session.endedAt = endedAt;
  session.status = 'ended';
  clearSessionTurnState(session.id);
}

function persistSession(session: Session | AdminSession): void {
  if ('title' in session) {
    adminSessions.set(session.id, session);
  } else {
    sessions.set(session.id, session);
  }
}

/**
 * Expiration is enforced lazily at operation boundaries; there is no timer or
 * background worker. Returns true whenever the expiry deadline has passed.
 */
export function expireSessionIfNeeded(session: Session | AdminSession, now = Date.now()): boolean {
  const validExpiry = isValidVoxoraTimestamp(session.expiresAt);
  const expiresAt = validExpiry ? Date.parse(session.expiresAt) : Number.NaN;
  if (Number.isFinite(expiresAt) && expiresAt > now) return false;

  if (session.status !== 'ended') {
    endSessionLifecycle(session, validExpiry ? session.expiresAt : new Date(now).toISOString());
  } else {
    clearSessionTurnState(session.id);
  }
  persistSession(session);
  recordSessionHistory(session);
  return true;
}

export function findSessionById(sessionId: string): Session | AdminSession | undefined {
  const session = sessions.get(sessionId);
  if (session) return session;
  const adminSession = adminSessions.get(sessionId);
  return adminSession ? ensureAdminOrganizer(adminSession) : undefined;
}

function roleForParticipant(participant: Participant, session: Session | AdminSession): ParticipantRole {
  if (participant.role) return participant.role;
  if (participant.isHost) return 'organizer';
  return isTwoWaySession(session) ? 'speaker' : 'attendee';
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

function nextSpeakerAfterRemoval(
  speakersBeforeRemoval: Participant[],
  removedParticipantId: string,
  remainingSpeakers: Participant[],
): string | null {
  if (remainingSpeakers.length === 0) return null;
  const removedIndex = speakersBeforeRemoval.findIndex(participant => participant.id === removedParticipantId);
  if (removedIndex < 0) return remainingSpeakers[0]!.id;

  for (let offset = 1; offset < speakersBeforeRemoval.length; offset += 1) {
    const candidate = speakersBeforeRemoval[(removedIndex + offset) % speakersBeforeRemoval.length]!;
    if (remainingSpeakers.some(participant => participant.id === candidate.id)) return candidate.id;
  }
  return remainingSpeakers[0]!.id;
}

function departSessionParticipant(
  sessionId: string,
  participantId: string,
  reason: 'left' | 'removed',
  hostErrorCode: 'HOST_CANNOT_BE_REMOVED' | 'HOST_DEPARTURE_POLICY_UNDEFINED',
): ParticipantRemovalResult {
  const session = findSessionById(sessionId);
  if (!session) {
    return { ok: false, code: 'SESSION_NOT_FOUND', message: 'Session was not found' };
  }
  expireSessionIfNeeded(session);

  const participantIndex = session.participants.findIndex(candidate => candidate.id === participantId);
  if (participantIndex < 0) {
    return {
      ok: false,
      code: 'PARTICIPANT_NOT_IN_SESSION',
      message: 'Participant does not belong to this session',
    };
  }

  const participant = session.participants[participantIndex]!;
  if (participant.isHost) {
    const message = hostErrorCode === 'HOST_CANNOT_BE_REMOVED'
      ? 'The session host cannot be removed'
      : 'Session host departure behavior has not been defined';
    return { ok: false, code: hostErrorCode, message };
  }

  const role = roleForParticipant(participant, session);
  const speakersBeforeRemoval = speakingParticipants(session);
  const currentTurnState = cloneTurnState(sessionTurnStates.get(sessionId) ?? {
    activeTurn: null,
    nextParticipantId: speakersBeforeRemoval[0]?.id ?? null,
  });
  const event: ParticipantLeftEvent = {
    event: 'participant.left',
    version: 1,
    sessionId,
    timestamp: new Date().toISOString(),
    payload: { participantId, role, reason },
  };

  session.participants.splice(participantIndex, 1);
  const remainingSpeakers = speakingParticipants(session);
  const remainingSpeakerIds = new Set(remainingSpeakers.map(speaker => speaker.id));
  const activeTurnWasRemoved = currentTurnState.activeTurn?.participantId === participantId;
  const activeTurn = currentTurnState.activeTurn
    && remainingSpeakerIds.has(currentTurnState.activeTurn.participantId)
    ? currentTurnState.activeTurn
    : null;
  let nextParticipantId = currentTurnState.nextParticipantId;

  if (activeTurnWasRemoved || nextParticipantId === participantId) {
    nextParticipantId = nextSpeakerAfterRemoval(speakersBeforeRemoval, participantId, remainingSpeakers);
  } else if (nextParticipantId !== null && !remainingSpeakerIds.has(nextParticipantId)) {
    nextParticipantId = remainingSpeakers[0]?.id ?? null;
  }

  const state = { activeTurn, nextParticipantId };
  sessionTurnStates.set(sessionId, state);
  if ('title' in session) {
    adminSessions.set(sessionId, session);
  } else {
    sessions.set(sessionId, session);
  }
  recordSessionHistory(session);

  return { ok: true, event, state: cloneTurnState(state) };
}

export function removeSessionParticipant(
  sessionId: string,
  participantId: string,
): ParticipantRemovalResult {
  return departSessionParticipant(sessionId, participantId, 'removed', 'HOST_CANNOT_BE_REMOVED');
}

/**
 * Internal operation only; callers must authenticate participant identity separately.
 */
export function leaveSessionParticipant(
  sessionId: string,
  participantId: string,
): ParticipantRemovalResult {
  return departSessionParticipant(sessionId, participantId, 'left', 'HOST_DEPARTURE_POLICY_UNDEFINED');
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
  if (expireSessionIfNeeded(session)) {
    return { ok: false, code: 'SESSION_EXPIRED', message: 'Session has expired' };
  }
  if (session.status !== 'live') {
    return { ok: false, code: 'SESSION_NOT_LIVE', message: 'Session must be live to manage speaking turns' };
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
  expireSessionIfNeeded(session);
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

  // New two-way rooms use a request-to-speak model: any configured
  // communicator may take the next free turn. Legacy sessions retain their
  // deterministic round-robin behavior for compatibility.
  if (session.sessionType !== 'two_way' && state.nextParticipantId !== participantId) {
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
  const regularSession = [...sessions.values()].find(session => session.joinCode === normalizedJoinCode);
  if (regularSession) return regularSession;
  const adminSession = [...adminSessions.values()].find(session => session.joinCode === normalizedJoinCode);
  return adminSession ? ensureAdminOrganizer(adminSession) : undefined;
}
