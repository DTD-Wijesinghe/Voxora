export type LanguageCode = string;

export interface AdminSession {
  id: string;
  title: string;
  joinCode: string;
  status: SessionStatus;
  participantLimit: number;
  participants: Participant[];
  createdAt: string;
  endedAt?: string;
  expiresAt: string;
  qrUrl: string;
  mode?: SessionMode;
  sessionType?: SessionType;
  communicatorLimit?: number;
  sourceLanguage?: LanguageCode;
}

export interface CreateAdminSessionRequest {
  title: string;
  participantLimit: number;
  expiresInMinutes?: number;
  mode?: SessionMode;
  sessionType?: SessionType;
  communicatorLimit?: number;
  sourceLanguage?: LanguageCode;
}

export interface UpdateAdminSessionRequest {
  title?: string;
  participantLimit?: number;
  status?: SessionStatus;
  mode?: SessionMode;
  sessionType?: SessionType;
  communicatorLimit?: number;
  sourceLanguage?: LanguageCode;
}

export type SessionStatus = 'connecting' | 'live' | 'reconnecting' | 'ended';
export type SessionMode = 'personal_two_way' | 'large_audience' | 'sinhala' | 'mix';
export type SessionType = 'broadcast' | 'two_way';
export type ParticipantRole = 'organizer' | 'speaker' | 'attendee';
export type InputMode = 'mix' | 'single';
export type SessionLifecycle = 'created' | 'active' | 'ended';
export const SESSION_LIFECYCLE_VALUES: readonly SessionLifecycle[] = ['created', 'active', 'ended'];

export interface Participant {
  id: string;
  displayName: string;
  targetLanguage: LanguageCode;
  isHost: boolean;
  role?: ParticipantRole;
  inputMode?: InputMode;
  sourceLanguage?: LanguageCode;
}

export interface Session {
  id: string;
  joinCode: string;
  status: SessionStatus;
  participants: Participant[];
  expiresAt: string;
  createdAt?: string;
  endedAt?: string;
  qrUrl?: string;
  mode?: SessionMode;
  sessionType?: SessionType;
  communicatorLimit?: number;
  sourceLanguage?: LanguageCode;
  participantLimit?: number;
}

export interface SessionHistoryEntry {
  sessionId: string;
  sessionType: 'regular' | 'admin';
  title?: string;
  status: SessionStatus;
  mode?: SessionMode;
  participantLimit?: number;
  inputMode?: InputMode;
  sourceLanguage?: LanguageCode;
  createdAt?: string;
  endedAt?: string;
  expiresAt: string;
  participants: Participant[];
}

export interface CreateSessionRequest {
  displayName: string;
  targetLanguage: LanguageCode;
  mode?: SessionMode;
  participantLimit?: number;
  inputMode?: InputMode;
  sourceLanguage?: LanguageCode;
}

export type VoxoraEventVersion = 1;

export interface VoxoraEventEnvelope<
  EventName extends VoxoraEventName = VoxoraEventName,
  Payload = unknown,
> {
  event: EventName;
  version: VoxoraEventVersion;
  sessionId: string;
  timestamp: string;
  payload: Payload;
}

export interface SessionModeSelectedPayload {
  mode: SessionMode;
  selectedByParticipantId: string;
  selectedByRole: ParticipantRole;
}

export interface ParticipantJoinedPayload {
  participantId: string;
  role: ParticipantRole;
  displayName: string;
  targetLanguage: LanguageCode;
}

export interface ParticipantLeftPayload {
  participantId: string;
  role: ParticipantRole;
  reason?: 'left' | 'removed' | 'disconnected';
}

export interface SpeakerTurnStartedPayload {
  participantId: string;
  role: ParticipantRole;
  startedAt: string;
}

export interface SpeakerTurnEndedPayload {
  participantId: string;
  role: ParticipantRole;
  endedAt: string;
  reason?: 'completed' | 'replaced' | 'left';
}

export interface CaptionInterimPayload {
  participantId: string;
  role: ParticipantRole;
  captionId: string;
  language: LanguageCode;
  text: string;
}

export interface CaptionFinalPayload {
  participantId: string;
  role: ParticipantRole;
  captionId: string;
  language: LanguageCode;
  text: string;
}

export interface TranslationCompletedPayload {
  participantId: string;
  role: ParticipantRole;
  captionId: string;
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  originalText: string;
  translatedText: string;
}

export interface SessionEndedPayload {
  lifecycle: 'ended';
  endedByParticipantId: string | null;
  endedByRole: ParticipantRole | null;
  reason?: 'completed' | 'cancelled' | 'expired';
}

export type VoxoraEventName =
  | 'session.mode.selected'
  | 'participant.joined'
  | 'participant.left'
  | 'speaker.turn.started'
  | 'speaker.turn.ended'
  | 'caption.interim'
  | 'caption.final'
  | 'translation.completed'
  | 'session.ended';

export type SessionModeSelectedEvent =
  VoxoraEventEnvelope<'session.mode.selected', SessionModeSelectedPayload>;
export type ParticipantJoinedEvent =
  VoxoraEventEnvelope<'participant.joined', ParticipantJoinedPayload>;
export type ParticipantLeftEvent =
  VoxoraEventEnvelope<'participant.left', ParticipantLeftPayload>;
export type SpeakerTurnStartedEvent =
  VoxoraEventEnvelope<'speaker.turn.started', SpeakerTurnStartedPayload>;
export type SpeakerTurnEndedEvent =
  VoxoraEventEnvelope<'speaker.turn.ended', SpeakerTurnEndedPayload>;
export type CaptionInterimEvent =
  VoxoraEventEnvelope<'caption.interim', CaptionInterimPayload>;
export type CaptionFinalEvent =
  VoxoraEventEnvelope<'caption.final', CaptionFinalPayload>;
export type TranslationCompletedEvent =
  VoxoraEventEnvelope<'translation.completed', TranslationCompletedPayload>;
export type SessionEndedEvent =
  VoxoraEventEnvelope<'session.ended', SessionEndedPayload>;

export type VoxoraSessionEvent =
  | SessionModeSelectedEvent
  | ParticipantJoinedEvent
  | ParticipantLeftEvent
  | SpeakerTurnStartedEvent
  | SpeakerTurnEndedEvent
  | CaptionInterimEvent
  | CaptionFinalEvent
  | TranslationCompletedEvent
  | SessionEndedEvent;

export const VOXORA_EVENT_NAMES: readonly VoxoraEventName[] = [
  'session.mode.selected',
  'participant.joined',
  'participant.left',
  'speaker.turn.started',
  'speaker.turn.ended',
  'caption.interim',
  'caption.final',
  'translation.completed',
  'session.ended',
];

export const VOXORA_EVENT_VERSIONS: readonly VoxoraEventVersion[] = [1];

export type VoxoraEventValidationResult =
  | { valid: true; event: VoxoraSessionEvent }
  | { valid: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidVoxoraTimestamp(value: unknown): value is string {
  if (!isNonEmptyString(value)) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})(?::(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?(Z|([+-])(\d{2})(?::?(\d{2}))?)?$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = match[5] === undefined ? 0 : Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  const offsetHour = match[10] === undefined ? 0 : Number(match[10]);
  const offsetMinute = match[11] === undefined ? 0 : Number(match[11]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return false;

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= (daysInMonth[month - 1] ?? 0);
}

export function isSessionMode(value: unknown): value is SessionMode {
  return value === 'personal_two_way'
    || value === 'large_audience'
    || value === 'sinhala'
    || value === 'mix';
}

export function isParticipantRole(value: unknown): value is ParticipantRole {
  return value === 'organizer' || value === 'speaker' || value === 'attendee';
}

export function isSessionLifecycle(value: unknown): value is SessionLifecycle {
  return SESSION_LIFECYCLE_VALUES.includes(value as SessionLifecycle);
}

function hasPayloadString(payload: Record<string, unknown>, field: string): boolean {
  return isNonEmptyString(payload[field]);
}

function hasOptionalEnum(
  payload: Record<string, unknown>,
  field: string,
  allowedValues: readonly string[],
): boolean {
  return !(field in payload) || allowedValues.includes(payload[field] as string);
}

function hasParticipantIdentity(payload: Record<string, unknown>): boolean {
  return hasPayloadString(payload, 'participantId') && isParticipantRole(payload.role);
}

function validateEventPayload(
  eventName: VoxoraEventName,
  payload: Record<string, unknown>,
): string | null {
  switch (eventName) {
    case 'session.mode.selected':
      return isSessionMode(payload.mode)
        && hasPayloadString(payload, 'selectedByParticipantId')
        && isParticipantRole(payload.selectedByRole)
        ? null
        : 'session.mode.selected requires mode, selectedByParticipantId, and selectedByRole';
    case 'participant.joined':
      return hasParticipantIdentity(payload)
        && hasPayloadString(payload, 'displayName')
        && hasPayloadString(payload, 'targetLanguage')
        ? null
        : 'participant.joined requires participantId, role, displayName, and targetLanguage';
    case 'participant.left':
      return hasParticipantIdentity(payload)
        && hasOptionalEnum(payload, 'reason', ['left', 'removed', 'disconnected'])
        ? null
        : 'participant.left requires participantId and role, with a valid optional reason';
    case 'speaker.turn.started':
      return hasParticipantIdentity(payload) && isValidVoxoraTimestamp(payload.startedAt)
        ? null
        : 'speaker.turn.started requires participantId, role, and a valid startedAt timestamp';
    case 'speaker.turn.ended':
      return hasParticipantIdentity(payload)
        && isValidVoxoraTimestamp(payload.endedAt)
        && hasOptionalEnum(payload, 'reason', ['completed', 'replaced', 'left'])
        ? null
        : 'speaker.turn.ended requires participantId, role, a valid endedAt timestamp, and a valid optional reason';
    case 'caption.interim':
      return hasParticipantIdentity(payload)
        && hasPayloadString(payload, 'captionId')
        && hasPayloadString(payload, 'language')
        && hasPayloadString(payload, 'text')
        ? null
        : 'caption.interim requires participantId, role, captionId, language, and text';
    case 'caption.final':
      return hasParticipantIdentity(payload)
        && hasPayloadString(payload, 'captionId')
        && hasPayloadString(payload, 'language')
        && hasPayloadString(payload, 'text')
        ? null
        : 'caption.final requires participantId, role, captionId, language, and text';
    case 'translation.completed':
      return hasParticipantIdentity(payload)
        && hasPayloadString(payload, 'captionId')
        && hasPayloadString(payload, 'sourceLanguage')
        && hasPayloadString(payload, 'targetLanguage')
        && hasPayloadString(payload, 'originalText')
        && hasPayloadString(payload, 'translatedText')
        ? null
        : 'translation.completed requires participantId, role, captionId, sourceLanguage, targetLanguage, originalText, and translatedText';
    case 'session.ended':
      return isSessionLifecycle(payload.lifecycle)
        && payload.lifecycle === 'ended'
        && ((payload.endedByParticipantId === null && payload.endedByRole === null)
          || (hasPayloadString(payload, 'endedByParticipantId') && isParticipantRole(payload.endedByRole)))
        && hasOptionalEnum(payload, 'reason', ['completed', 'cancelled', 'expired'])
        ? null
        : 'session.ended requires lifecycle ended, matching nullable ending identity fields, and a valid optional reason';
  }
}

export function validateVoxoraSessionEvent(
  input: unknown,
): VoxoraEventValidationResult {
  if (!isRecord(input)) {
    return { valid: false, error: 'Event envelope must be an object' };
  }

  if (!isNonEmptyString(input.event)
    || !VOXORA_EVENT_NAMES.includes(input.event as VoxoraEventName)) {
    return { valid: false, error: 'Unsupported or missing event name' };
  }

  if (input.version !== 1) {
    return { valid: false, error: 'Unsupported event version' };
  }

  if (!isNonEmptyString(input.sessionId)) {
    return { valid: false, error: 'sessionId is required' };
  }

  if (!isValidVoxoraTimestamp(input.timestamp)) {
    return { valid: false, error: 'timestamp must be a valid ISO 8601 timestamp' };
  }

  if (!isRecord(input.payload)) {
    return { valid: false, error: 'payload must be an object' };
  }

  const eventName = input.event as VoxoraEventName;
  const payloadError = validateEventPayload(eventName, input.payload);
  if (payloadError) return { valid: false, error: payloadError };

  return { valid: true, event: input as unknown as VoxoraSessionEvent };
}

export interface TranslationProvider {
  start(input: {
    targetLanguage: LanguageCode;
    sourceLanguage?: LanguageCode;
    sessionMode?: SessionMode;
    inputMode?: InputMode;
    onEvent: (event: TranslationEvent) => void;
  }): Promise<{ sendAudio: (pcm16: ArrayBuffer) => Promise<void>; endAudioStream?: () => Promise<void>; close: () => Promise<void> }>;
}

/**
 * Transcript events are fragments: append them to the current caption line and
 * start a new line after a fragment with `final: true`.
 */
export type TranslationEvent =
  | { type: 'input_transcript'; text: string; final: boolean }
  | { type: 'output_transcript'; text: string; final: boolean }
  /** Translated speech: PCM16 mono little-endian, variable length, at `sampleRate` Hz (Gemini: 24000). */
  | { type: 'audio'; pcm16: ArrayBuffer; sequence: number; sampleRate: number }
  | { type: 'status'; status: SessionStatus }
  | { type: 'error'; code: string; message: string };

