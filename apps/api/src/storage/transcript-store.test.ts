import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import {
  deleteExpiredTranscripts,
  deleteTranscriptsForSession,
  getTranscriptsForSession,
  saveTranscript,
} from './transcript-store.js';

describe('Transcript storage', () => {
  let testDirectory: string;
  let previousDataDirectory: string | undefined;
  let previousEncryptionKey: string | undefined;

  before(() => {
    previousDataDirectory = process.env.VOXORA_DATA_DIR;
    previousEncryptionKey =
      process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY;

    testDirectory = mkdtempSync(
      join(tmpdir(), 'voxora-transcript-test-'),
    );

    process.env.VOXORA_DATA_DIR = testDirectory;
    process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY =
      randomBytes(32).toString('base64');
  });

  after(() => {
    rmSync(testDirectory, { recursive: true, force: true });

    if (previousDataDirectory === undefined) {
      delete process.env.VOXORA_DATA_DIR;
    } else {
      process.env.VOXORA_DATA_DIR = previousDataDirectory;
    }

    if (previousEncryptionKey === undefined) {
      delete process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY;
    } else {
      process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY =
        previousEncryptionKey;
    }
  });

  it('should save and retrieve an encrypted transcript', () => {
    const text = 'Hello, this is a test transcript.';

    saveTranscript({
      sessionId: 'session-001',
      type: 'input_transcript',
      text,
      final: true,
    });

    const transcripts =
      getTranscriptsForSession('session-001');

    assert.equal(transcripts.length, 1);

    const transcript = transcripts[0];

    assert.ok(transcript, 'Expected a transcript to be returned');

    assert.equal(transcript.text, text);
    assert.equal(transcript.type, 'input_transcript');
    assert.equal(transcript.sessionId, 'session-001');
  });

  it('should not save unfinished transcripts', () => {
    const result = saveTranscript({
      sessionId: 'session-002',
      type: 'input_transcript',
      text: 'This transcript is not final.',
      final: false,
    });

    assert.equal(result, null);

    const transcripts =
      getTranscriptsForSession('session-002');

    assert.equal(transcripts.length, 0);
  });

  it('should keep transcripts separated by session', () => {
    saveTranscript({
      sessionId: 'session-003',
      type: 'input_transcript',
      text: 'First session transcript.',
      final: true,
    });

    saveTranscript({
      sessionId: 'session-004',
      type: 'output_transcript',
      text: 'Second session transcript.',
      final: true,
    });

    const firstSession =
      getTranscriptsForSession('session-003');

    const secondSession =
      getTranscriptsForSession('session-004');

    assert.equal(firstSession.length, 1);
    assert.equal(secondSession.length, 1);

    assert.equal(
      firstSession[0]?.text,
      'First session transcript.',
    );

    assert.equal(
      secondSession[0]?.text,
      'Second session transcript.',
    );
  });

  it('should delete transcripts belonging to a session', () => {
    saveTranscript({
      sessionId: 'session-005',
      type: 'input_transcript',
      text: 'Transcript to delete.',
      final: true,
    });

    const deletedCount =
      deleteTranscriptsForSession('session-005');

    assert.equal(deletedCount, 1);

    const transcripts =
      getTranscriptsForSession('session-005');

    assert.equal(transcripts.length, 0);
  });

  it('should reject an invalid retention period', () => {
    assert.throws(
      () => deleteExpiredTranscripts(0),
      /retention/i,
    );

    assert.throws(
      () => deleteExpiredTranscripts(-1),
      /retention/i,
    );
  });
});