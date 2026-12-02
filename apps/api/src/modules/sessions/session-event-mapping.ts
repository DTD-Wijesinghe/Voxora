/**
 * Session-event constructors validate membership, not caller identity, and
 * never correlate independent transcript fragments automatically.
 */
import {
  isParticipantRole,
  isValidVoxoraTimestamp,
  type CaptionFinalEvent,
  type CaptionInterimEvent,
  type ParticipantJoinedEvent,
  type ParticipantLeftEvent,
  type ParticipantRole,
  type SessionEndedEvent,
  type TranslationCompletedEvent,
} from '@voxora/contracts';
import { expireSessionIfNeeded, findSessionById, getSessionParticipantContext } from './store.js';

export interface SessionCaptionMappingInput {
  sessionId: string;
  participantId: string;
  role: ParticipantRole;
  captionId: string;
  language: string;
  text: string;
  timestamp: string;
}

export interface SessionParticipantMappingInput {
  sessionId: string;
  participantId: string;
  role: ParticipantRole;
  timestamp: string;
}

export interface SessionParticipantLeftMappingInput extends SessionParticipantMappingInput {
  reason?: 'left' | 'removed' | 'disconnected';
}

export interface SessionEndedMappingInput {
  sessionId: string;
  timestamp: string;
  endedByParticipantId: string | null;
  endedByRole: ParticipantRole | null;
  reason?: 'completed' | 'cancelled' | 'expired';
}

export interface SessionTranslationMappingInput {
  sessionId: string;
  participantId: string;
  role: ParticipantRole;
  captionId: string;
  sourceLanguage: string;
  targetLanguage: string;
  originalText: string;
  translatedText: string;
  timestamp: string;
}

export type SessionEventMappingErrorCode =
  | 'SESSION_NOT_FOUND'
  | 'SESSION_NOT_LIVE'
  | 'SESSION_EXPIRED'
  | 'PARTICIPANT_NOT_IN_SESSION'
  | 'INVALID_PARTICIPANT_ROLE'
  | 'PARTICIPANT_ROLE_MISMATCH'
  | 'MISSING_CORRELATION_INFORMATION'
  | 'SESSION_NOT_ENDED'
  | 'INVALID_EVENT_REASON'
  | 'INVALID_TEXT'
  | 'INVALID_LANGUAGE'
  | 'INVALID_TIMESTAMP';

export type SessionEventMappingResult<Event> =
  | { ok: true; event: Event }
  | { ok: false; error: { code: SessionEventMappingErrorCode; message: string } };

type SessionContextResult =
  | { ok: true; context: NonNullable<ReturnType<typeof getSessionParticipantContext>> }
  | { ok: false; error: { code: SessionEventMappingErrorCode; message: string } };

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function failure(
  code: SessionEventMappingErrorCode,
  message: string,
): { ok: false; error: { code: SessionEventMappingErrorCode; message: string } } {
  return { ok: false, error: { code, message } };
}

function validateSessionContext(input: {
  sessionId: unknown;
  participantId: unknown;
  role: unknown;
  timestamp: unknown;
}): SessionContextResult {
  if (!isNonEmptyString(input.sessionId)) {
    return failure('SESSION_NOT_FOUND', 'Session was not found');
  }
  const session = findSessionById(input.sessionId);
  if (!session) {
    return failure('SESSION_NOT_FOUND', 'Session was not found');
  }
  if (expireSessionIfNeeded(session)) {
    return failure('SESSION_EXPIRED', 'Session has expired');
  }

  const context = isNonEmptyString(input.participantId)
    ? getSessionParticipantContext(input.sessionId, input.participantId)
    : undefined;
  if (!context) {
    return failure('PARTICIPANT_NOT_IN_SESSION', 'Participant does not belong to this session');
  }

  if (session.status !== 'live') {
    return failure('SESSION_NOT_LIVE', 'Session must be live to map transcript events');
  }
  if (!isParticipantRole(input.role) || !isParticipantRole(context.role)) {
    return failure('INVALID_PARTICIPANT_ROLE', 'Participant role is not supported');
  }
  if (input.role !== context.role) {
    return failure('PARTICIPANT_ROLE_MISMATCH', 'Role does not match the participant in this session');
  }
  if (!isValidVoxoraTimestamp(input.timestamp)) {
    return failure('INVALID_TIMESTAMP', 'Timestamp must be a valid ISO 8601 timestamp');
  }

  return { ok: true, context };
}

function validateCaptionFields(input: SessionCaptionMappingInput):
  | { ok: true }
  | { ok: false; error: { code: SessionEventMappingErrorCode; message: string } } {
  if (!isNonEmptyString(input.captionId)) {
    return failure('MISSING_CORRELATION_INFORMATION', 'A caller-supplied captionId is required');
  }
  if (!isNonEmptyString(input.text)) {
    return failure('INVALID_TEXT', 'Caption text must not be empty');
  }
  if (!isNonEmptyString(input.language)) {
    return failure('INVALID_LANGUAGE', 'Caption language must not be empty');
  }
  return { ok: true };
}

function validateCaptionInput(input: SessionCaptionMappingInput): SessionContextResult {
  const contextResult = validateSessionContext(input);
  if (!contextResult.ok) return contextResult;
  const fieldsResult = validateCaptionFields(input);
  if (!fieldsResult.ok) return fieldsResult;
  return contextResult;
}

export function createParticipantJoinedEvent(
  input: SessionParticipantMappingInput,
): SessionEventMappingResult<ParticipantJoinedEvent> {
  const validation = validateSessionContext(input);
  if (!validation.ok) return validation;

  return {
    ok: true,
    event: {
      event: 'participant.joined',
      version: 1,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      payload: {
        participantId: input.participantId,
        role: validation.context.role,
        displayName: validation.context.participant.displayName,
        targetLanguage: validation.context.participant.targetLanguage,
      },
    },
  };
}

export function createParticipantLeftEvent(
  input: SessionParticipantLeftMappingInput,
): SessionEventMappingResult<ParticipantLeftEvent> {
  const validation = validateSessionContext(input);
  if (!validation.ok) return validation;
  if (input.reason !== undefined
    && !['left', 'removed', 'disconnected'].includes(input.reason)) {
    return failure('INVALID_EVENT_REASON', 'Participant departure reason is not supported');
  }

  return {
    ok: true,
    event: {
      event: 'participant.left',
      version: 1,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      payload: {
        participantId: input.participantId,
        role: validation.context.role,
        ...(input.reason === undefined ? {} : { reason: input.reason }),
      },
    },
  };
}

export function createSessionEndedEvent(
  input: SessionEndedMappingInput,
): SessionEventMappingResult<SessionEndedEvent> {
  if (!isNonEmptyString(input.sessionId)) {
    return failure('SESSION_NOT_FOUND', 'Session was not found');
  }
  if (!isValidVoxoraTimestamp(input.timestamp)) {
    return failure('INVALID_TIMESTAMP', 'Timestamp must be a valid ISO 8601 timestamp');
  }
  if (input.reason !== undefined
    && !['completed', 'cancelled', 'expired'].includes(input.reason)) {
    return failure('INVALID_EVENT_REASON', 'Session ending reason is not supported');
  }

  const hasNoActor = input.endedByParticipantId === null && input.endedByRole === null;
  let endedByParticipantId: string | null = null;
  let endedByRole: ParticipantRole | null = null;
  if (!hasNoActor) {
    if (!isNonEmptyString(input.endedByParticipantId)
      || input.endedByRole === null
      || input.endedByRole === undefined) {
      return failure('MISSING_CORRELATION_INFORMATION', 'Ending participant identity and role must be supplied together');
    }
    if (!isParticipantRole(input.endedByRole)) {
      return failure('INVALID_PARTICIPANT_ROLE', 'Ending participant role is not supported');
    }
    endedByParticipantId = input.endedByParticipantId;
    endedByRole = input.endedByRole;
  }

  const session = findSessionById(input.sessionId);
  if (!session) return failure('SESSION_NOT_FOUND', 'Session was not found');
  const expired = session.endedAt !== undefined && session.endedAt === session.expiresAt;
  if (endedByParticipantId !== null) {
    const context = getSessionParticipantContext(input.sessionId, endedByParticipantId);
    if (!context) {
      return failure('PARTICIPANT_NOT_IN_SESSION', 'Ending participant does not belong to this session');
    }
    if (context.role !== endedByRole) {
      return failure('PARTICIPANT_ROLE_MISMATCH', 'Ending role does not match the participant in this session');
    }
  }

  if (session.status !== 'ended') {
    return failure('SESSION_NOT_ENDED', 'Session must be ended to map a session-ended event');
  }
  if (expired && input.reason !== undefined && input.reason !== 'expired') {
    return failure('INVALID_EVENT_REASON', 'An expired session must use the expired reason');
  }
  const reason = input.reason ?? (expired ? 'expired' : undefined);

  return {
    ok: true,
    event: {
      event: 'session.ended',
      version: 1,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      payload: {
        lifecycle: 'ended',
        endedByParticipantId,
        endedByRole,
        ...(reason === undefined ? {} : { reason }),
      },
    },
  };
}

export function createCaptionInterimEvent(
  input: SessionCaptionMappingInput,
): SessionEventMappingResult<CaptionInterimEvent> {
  const validation = validateCaptionInput(input);
  if (!validation.ok) return validation;
  return {
    ok: true,
    event: {
      event: 'caption.interim',
      version: 1,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      payload: {
        participantId: input.participantId,
        role: validation.context.role,
        captionId: input.captionId,
        language: input.language,
        text: input.text,
      },
    },
  };
}

export function createCaptionFinalEvent(
  input: SessionCaptionMappingInput,
): SessionEventMappingResult<CaptionFinalEvent> {
  const validation = validateCaptionInput(input);
  if (!validation.ok) return validation;
  return {
    ok: true,
    event: {
      event: 'caption.final',
      version: 1,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      payload: {
        participantId: input.participantId,
        role: validation.context.role,
        captionId: input.captionId,
        language: input.language,
        text: input.text,
      },
    },
  };
}

export function createTranslationCompletedEvent(
  input: SessionTranslationMappingInput,
): SessionEventMappingResult<TranslationCompletedEvent> {
  const contextResult = validateSessionContext(input);
  if (!contextResult.ok) return contextResult;
  if (!isNonEmptyString(input.captionId)) {
    return failure('MISSING_CORRELATION_INFORMATION', 'A caller-supplied captionId is required');
  }
  if (!isNonEmptyString(input.sourceLanguage) || !isNonEmptyString(input.targetLanguage)) {
    return failure('INVALID_LANGUAGE', 'Source and target languages must not be empty');
  }
  if (!isNonEmptyString(input.originalText) || !isNonEmptyString(input.translatedText)) {
    return failure('INVALID_TEXT', 'Original and translated text must not be empty');
  }

  return {
    ok: true,
    event: {
      event: 'translation.completed',
      version: 1,
      sessionId: input.sessionId,
      timestamp: input.timestamp,
      payload: {
        participantId: input.participantId,
        role: contextResult.context.role,
        captionId: input.captionId,
        sourceLanguage: input.sourceLanguage,
        targetLanguage: input.targetLanguage,
        originalText: input.originalText,
        translatedText: input.translatedText,
      },
    },
  };
}
