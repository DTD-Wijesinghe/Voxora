import { describe, expect, it } from 'vitest';
import {
  isParticipantRole,
  isSessionLifecycle,
  isSessionMode,
  isValidVoxoraTimestamp,
  SESSION_LIFECYCLE_VALUES,
  validateVoxoraSessionEvent,
  VOXORA_EVENT_NAMES,
  VOXORA_EVENT_VERSIONS,
  type VoxoraEventName,
} from './index.js';

const timestamp = '2026-11-30T20:20:02.676Z';

interface EventCase {
  event: VoxoraEventName;
  payload: Record<string, unknown>;
  requiredFields: string[];
}

function envelope(
  event: unknown,
  payload: unknown,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    event,
    version: 1,
    sessionId: 'session-1',
    timestamp,
    payload,
    ...overrides,
  };
}

const eventCases: EventCase[] = [
  {
    event: 'session.mode.selected',
    payload: {
      mode: 'personal_two_way',
      selectedByParticipantId: 'participant-1',
      selectedByRole: 'organizer',
    },
    requiredFields: ['mode', 'selectedByParticipantId', 'selectedByRole'],
  },
  {
    event: 'participant.joined',
    payload: {
      participantId: 'participant-2',
      role: 'attendee',
      displayName: 'Amaya',
      targetLanguage: 'en',
    },
    requiredFields: ['participantId', 'role', 'displayName', 'targetLanguage'],
  },
  {
    event: 'participant.left',
    payload: { participantId: 'participant-2', role: 'attendee', reason: 'left' },
    requiredFields: ['participantId', 'role'],
  },
  {
    event: 'speaker.turn.started',
    payload: { participantId: 'participant-2', role: 'speaker', startedAt: timestamp },
    requiredFields: ['participantId', 'role', 'startedAt'],
  },
  {
    event: 'speaker.turn.ended',
    payload: {
      participantId: 'participant-2',
      role: 'speaker',
      endedAt: timestamp,
      reason: 'completed',
    },
    requiredFields: ['participantId', 'role', 'endedAt'],
  },
  {
    event: 'caption.interim',
    payload: {
      participantId: 'participant-2',
      role: 'speaker',
      captionId: 'caption-1',
      language: 'en',
      text: 'Hello',
    },
    requiredFields: ['participantId', 'role', 'captionId', 'language', 'text'],
  },
  {
    event: 'caption.final',
    payload: {
      participantId: 'participant-2',
      role: 'speaker',
      captionId: 'caption-1',
      language: 'en',
      text: 'Hello everyone.',
    },
    requiredFields: ['participantId', 'role', 'captionId', 'language', 'text'],
  },
  {
    event: 'translation.completed',
    payload: {
      participantId: 'participant-2',
      role: 'speaker',
      captionId: 'caption-1',
      sourceLanguage: 'en',
      targetLanguage: 'si',
      originalText: 'Hello everyone.',
      translatedText: 'Ayubowan.',
    },
    requiredFields: [
      'participantId',
      'role',
      'captionId',
      'sourceLanguage',
      'targetLanguage',
      'originalText',
      'translatedText',
    ],
  },
  {
    event: 'session.ended',
    payload: {
      lifecycle: 'ended',
      endedByParticipantId: 'participant-1',
      endedByRole: 'organizer',
      reason: 'completed',
    },
    requiredFields: ['lifecycle', 'endedByParticipantId', 'endedByRole'],
  },
];

describe('Voxora shared session contracts', () => {
  it('supports both session modes and rejects unknown values', () => {
    expect(isSessionMode('personal_two_way')).toBe(true);
    expect(isSessionMode('large_audience')).toBe(true);
    expect(isSessionMode('other')).toBe(false);
    expect(isSessionMode(null)).toBe(false);
  });

  it('supports participant roles and rejects unknown values', () => {
    expect(isParticipantRole('organizer')).toBe(true);
    expect(isParticipantRole('speaker')).toBe(true);
    expect(isParticipantRole('attendee')).toBe(true);
    expect(isParticipantRole('host')).toBe(false);
    expect(isParticipantRole(1)).toBe(false);
  });

  it('provides runtime SessionLifecycle values and validation', () => {
    expect(SESSION_LIFECYCLE_VALUES).toEqual(['created', 'active', 'ended']);
    expect(SESSION_LIFECYCLE_VALUES.every(isSessionLifecycle)).toBe(true);
    expect(isSessionLifecycle('unknown')).toBe(false);
    expect(isSessionLifecycle(null)).toBe(false);
  });

  it('exports all nine event names and supported version', () => {
    expect(VOXORA_EVENT_NAMES).toHaveLength(9);
    expect(VOXORA_EVENT_VERSIONS).toEqual([1]);
  });

  it.each(eventCases)('accepts a valid $event event', ({ event, payload }) => {
    const input = envelope(event, payload);
    expect(validateVoxoraSessionEvent(input)).toEqual({ valid: true, event: input });
  });

  it.each(eventCases.flatMap((testCase) => testCase.requiredFields.map((field) => ({
    event: testCase.event,
    payload: testCase.payload,
    field,
  }))))('rejects missing $field from $event', ({ event, payload, field }) => {
    const incompletePayload = { ...payload };
    delete incompletePayload[field];
    expect(validateVoxoraSessionEvent(envelope(event, incompletePayload)).valid).toBe(false);
  });

  it('rejects invalid event names and invalid envelope field types', () => {
    expect(validateVoxoraSessionEvent(envelope('participant.unknown', {})).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope(4, {})).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', {}, { version: '1' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', {}, { timestamp: 42 })).valid).toBe(false);
  });

  it.each([
    undefined,
    null,
    42,
    [],
    '',
    ' ',
  ])('rejects invalid session ID %s', (sessionId) => {
    expect(validateVoxoraSessionEvent(
      envelope('participant.joined', eventCases[1]!.payload, { sessionId }),
    ).valid).toBe(false);
  });

  it('rejects missing timestamps and payloads and non-object payloads', () => {
    const missingTimestamp = envelope('participant.joined', eventCases[1]!.payload);
    delete missingTimestamp.timestamp;
    expect(validateVoxoraSessionEvent(missingTimestamp).valid).toBe(false);

    const missingSessionId = envelope('participant.joined', eventCases[1]!.payload);
    delete missingSessionId.sessionId;
    expect(validateVoxoraSessionEvent(missingSessionId).valid).toBe(false);

    const missingPayload = envelope('participant.joined', eventCases[1]!.payload);
    delete missingPayload.payload;
    expect(validateVoxoraSessionEvent(missingPayload).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', null)).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', 42)).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', [])).valid).toBe(false);
  });

  it.each([
    'not-a-date',
    '',
    ' ',
    '2026-02-29T12:00:00Z',
    '2024-02-30T12:00:00Z',
    '2026-13-01T12:00:00Z',
    '2026-00-01T12:00:00Z',
    '2026-01-01T24:00:00Z',
    '2026-01-01T12:60:00Z',
    '2026-01-01T12:00:60Z',
    '2026-01-01T12:00:00+14:01',
    '2026-01-01T12:00:00+15',
    '2026-01-01 12:00:00Z',
    '2026-1-01T12:00:00Z',
    '2026-01-01T1Z',
  ])('rejects malformed or impossible timestamp %s', (value) => {
    expect(isValidVoxoraTimestamp(value)).toBe(false);
    expect(validateVoxoraSessionEvent(
      envelope('participant.joined', eventCases[1]!.payload, { timestamp: value }),
    ).valid).toBe(false);
  });

  it.each([
    '2024-02-29T23:59:59Z',
    '2026-11-30T20:20:02.676Z',
    '2026-11-30T20:20:02+05:30',
    '2026-11-30T20:20:02-0400',
    '2026-11-30T20:20:02.1+14:00',
    '2026-11-30T20:20:02,1+05:30',
    '2026-11-30T20:20:02+14',
    '2026-11-30T20Z',
    '2026-11-30T20',
    '2026-11-30T20:20Z',
    '2026-11-30T20:20:02',
    '2026-11-30T20:20',
  ])('accepts valid ISO 8601 timestamp %s', (value) => {
    expect(isValidVoxoraTimestamp(value)).toBe(true);
  });

  it('rejects invalid session mode and mode-selector identity fields', () => {
    const payload = { ...eventCases[0]!.payload };
    expect(validateVoxoraSessionEvent(envelope('session.mode.selected', { ...payload, mode: 'invalid' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('session.mode.selected', { ...payload, selectedByParticipantId: '' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('session.mode.selected', { ...payload, selectedByRole: 'host' })).valid).toBe(false);
  });

  it('rejects invalid participant roles and empty joined identity fields', () => {
    const payload = eventCases[1]!.payload;
    expect(validateVoxoraSessionEvent(envelope('participant.joined', { ...payload, role: 'host' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', { ...payload, participantId: ' ' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', { ...payload, displayName: '' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.joined', { ...payload, targetLanguage: '' })).valid).toBe(false);
  });

  it.each(['speaker.turn.started', 'speaker.turn.ended'] as const)(
    'rejects invalid turn timestamp for %s',
    (event) => {
      const payload = eventCases.find((item) => item.event === event)!.payload;
      const timestampField = event === 'speaker.turn.started' ? 'startedAt' : 'endedAt';
      expect(validateVoxoraSessionEvent(envelope(event, { ...payload, [timestampField]: '2026-02-30T10:00:00Z' })).valid).toBe(false);
    },
  );

  it.each(['caption.interim', 'caption.final'] as const)(
    'rejects invalid caption language and text for %s',
    (event) => {
      const payload = eventCases.find((item) => item.event === event)!.payload;
      expect(validateVoxoraSessionEvent(envelope(event, { ...payload, language: '' })).valid).toBe(false);
      expect(validateVoxoraSessionEvent(envelope(event, { ...payload, text: 10 })).valid).toBe(false);
    },
  );

  it('rejects invalid translation language and text fields', () => {
    const payload = eventCases.find((item) => item.event === 'translation.completed')!.payload;
    expect(validateVoxoraSessionEvent(envelope('translation.completed', { ...payload, sourceLanguage: '' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('translation.completed', { ...payload, targetLanguage: null })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('translation.completed', { ...payload, originalText: '' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('translation.completed', { ...payload, translatedText: false })).valid).toBe(false);
  });

  it('rejects invalid optional reason enums while accepting omitted reasons', () => {
    expect(validateVoxoraSessionEvent(envelope('participant.left', {
      participantId: 'participant-1',
      role: 'attendee',
      reason: 'unknown',
    })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('speaker.turn.ended', {
      participantId: 'participant-1',
      role: 'speaker',
      endedAt: timestamp,
      reason: 'unknown',
    })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('session.ended', {
      lifecycle: 'ended',
      endedByParticipantId: null,
      endedByRole: null,
      reason: 'unknown',
    })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('participant.left', {
      participantId: 'participant-1',
      role: 'attendee',
    })).valid).toBe(true);
    expect(validateVoxoraSessionEvent(envelope('speaker.turn.ended', {
      participantId: 'participant-1',
      role: 'speaker',
      endedAt: timestamp,
    })).valid).toBe(true);
  });

  it('requires a valid and consistent session-ended lifecycle and ending identity', () => {
    const payload = eventCases.find((item) => item.event === 'session.ended')!.payload;
    expect(validateVoxoraSessionEvent(envelope('session.ended', { ...payload, lifecycle: 'active' })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('session.ended', {
      ...payload,
      endedByParticipantId: null,
    })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('session.ended', {
      ...payload,
      endedByRole: null,
    })).valid).toBe(false);
    expect(validateVoxoraSessionEvent(envelope('session.ended', {
      lifecycle: 'ended',
      endedByParticipantId: null,
      endedByRole: null,
    })).valid).toBe(true);
  });
});
