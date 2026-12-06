import { randomUUID } from 'node:crypto';

import {
  readPersistent,
  writePersistent,
  appendAudit,
} from './persistent-store.js';

import {
  encryptTranscript,
  decryptTranscript,
  type EncryptedTranscript,
} from './transcript-encryption.js';

export type TranscriptType =
  | 'input_transcript'
  | 'output_transcript';

export interface TranscriptRecord {
  id: string;
  sessionId: string;
  type: TranscriptType;
  timestamp: string;
  encryptedContent: EncryptedTranscript;
}

export interface TranscriptInput {
  sessionId: string;
  type: TranscriptType;
  text: string;
  final: boolean;
}

export interface DecryptedTranscript {
  id: string;
  sessionId: string;
  type: TranscriptType;
  timestamp: string;
  text: string;
}

const TRANSCRIPT_FILE = 'transcripts.json';
const DEFAULT_RETENTION_DAYS = 30;
const MAX_TRANSCRIPT_LENGTH = 20_000;

function validateSessionId(sessionId: string): void {
  if (
    typeof sessionId !== 'string' ||
    sessionId.trim().length === 0 ||
    sessionId.length > 100
  ) {
    throw new Error('Invalid session ID');
  }
}

export function saveTranscript(
  input: TranscriptInput,
): string | null {
  validateSessionId(input.sessionId);

  if (
    input.type !== 'input_transcript' &&
    input.type !== 'output_transcript'
  ) {
    throw new Error('Invalid transcript type');
  }

  if (typeof input.text !== 'string') {
    throw new Error('Transcript must be a string');
  }

  if (input.text.length > MAX_TRANSCRIPT_LENGTH) {
    throw new Error('Transcript exceeds the maximum length');
  }

  // Store only completed transcript events.
  if (!input.final) {
    return null;
  }

  const record: TranscriptRecord = {
    id: randomUUID(),
    sessionId: input.sessionId,
    type: input.type,
    timestamp: new Date().toISOString(),
    encryptedContent: encryptTranscript(input.text),
  };

  const records = readPersistent<TranscriptRecord[]>(
    TRANSCRIPT_FILE,
    [],
  );

  records.push(record);

  writePersistent(TRANSCRIPT_FILE, records);

  appendAudit({
    action: 'TRANSCRIPT_SAVED',
    sessionId: input.sessionId,
    metadata: {
      transcriptId: record.id,
      type: input.type,
    },
  });

  return record.id;
}

export function getTranscriptsForSession(
  sessionId: string,
): DecryptedTranscript[] {
  validateSessionId(sessionId);

  const records = readPersistent<TranscriptRecord[]>(
    TRANSCRIPT_FILE,
    [],
  );

  return records
    .filter((record) => record.sessionId === sessionId)
    .map((record) => ({
      id: record.id,
      sessionId: record.sessionId,
      type: record.type,
      timestamp: record.timestamp,
      text: decryptTranscript(record.encryptedContent),
    }));
}

export function deleteTranscriptsForSession(
  sessionId: string,
): number {
  validateSessionId(sessionId);

  const records = readPersistent<TranscriptRecord[]>(
    TRANSCRIPT_FILE,
    [],
  );

  const remaining = records.filter(
    (record) => record.sessionId !== sessionId,
  );

  const deletedCount = records.length - remaining.length;

  writePersistent(TRANSCRIPT_FILE, remaining);

  if (deletedCount > 0) {
    appendAudit({
      action: 'TRANSCRIPTS_DELETED',
      sessionId,
      metadata: {
        deletedCount,
      },
    });
  }

  return deletedCount;
}

export function deleteExpiredTranscripts(
  retentionDays = DEFAULT_RETENTION_DAYS,
): number {
  if (
    !Number.isInteger(retentionDays) ||
    retentionDays < 1 ||
    retentionDays > 3650
  ) {
    throw new Error('Invalid transcript retention period');
  }

  const records = readPersistent<TranscriptRecord[]>(
    TRANSCRIPT_FILE,
    [],
  );

  const expirationTime =
    Date.now() - retentionDays * 24 * 60 * 60 * 1000;

  const remaining = records.filter((record) => {
    const timestamp = Date.parse(record.timestamp);

    // Keep records with invalid timestamps for manual investigation.
    if (!Number.isFinite(timestamp)) {
      return true;
    }

    return timestamp >= expirationTime;
  });

  const deletedCount = records.length - remaining.length;

  if (deletedCount > 0) {
    writePersistent(TRANSCRIPT_FILE, remaining);

    appendAudit({
      action: 'EXPIRED_TRANSCRIPTS_DELETED',
      metadata: {
        deletedCount,
        retentionDays,
      },
    });
  }

  return deletedCount;
}