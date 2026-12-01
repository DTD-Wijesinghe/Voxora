import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const originalUploadDir = process.env.VOXORA_UPLOAD_DIR;

let storage: typeof import('./file-storage.js');
let temporaryDirectory = '';

const PDF_MIME = 'application/pdf';

const PDF_CONTENT = Buffer.from(
  '%PDF-1.4\nTest PDF document\n%%EOF',
);

describe('File Storage', () => {
  before(async () => {
    temporaryDirectory = await mkdtemp(
      join(tmpdir(), 'voxora-storage-test-'),
    );

    process.env.VOXORA_UPLOAD_DIR = temporaryDirectory;

    storage = await import('./file-storage.js');
  });

  after(async () => {
    await rm(temporaryDirectory, {
      recursive: true,
      force: true,
    });

    if (originalUploadDir === undefined) {
      delete process.env.VOXORA_UPLOAD_DIR;
    } else {
      process.env.VOXORA_UPLOAD_DIR = originalUploadDir;
    }
  });

  it('saves a valid PDF successfully', async () => {
    const result = await storage.saveUploadedFile(
      'document.pdf',
      PDF_MIME,
      PDF_CONTENT,
    );

    assert.ok(result.id);
    assert.equal(result.originalName, 'document.pdf');
    assert.equal(result.mimeType, PDF_MIME);
    assert.equal(result.size, PDF_CONTENT.length);
    assert.equal(result.storageName, `${result.id}.pdf`);
  });

  it('retrieves a previously stored PDF', async () => {
    const savedFile = await storage.saveUploadedFile(
      'document.pdf',
      PDF_MIME,
      PDF_CONTENT,
    );

    const retrievedFile = await storage.getStoredFile(
      savedFile.storageName,
    );

    assert.deepEqual(retrievedFile, PDF_CONTENT);
  });

  it('deletes a stored PDF successfully', async () => {
    const savedFile = await storage.saveUploadedFile(
      'document.pdf',
      PDF_MIME,
      PDF_CONTENT,
    );

    await storage.deleteStoredFile(savedFile.storageName);

    await assert.rejects(
      storage.getStoredFile(savedFile.storageName),
    );
  });

  it('rejects unsupported file types', async () => {
    await assert.rejects(
      storage.saveUploadedFile(
        'malware.exe',
        'application/octet-stream',
        Buffer.from('test executable'),
      ),
      /INVALID_FILE/,
    );
  });

  it('rejects invalid PDF signatures', async () => {
    await assert.rejects(
      storage.saveUploadedFile(
        'fake.pdf',
        PDF_MIME,
        Buffer.from('Not a PDF file'),
      ),
      /INVALID_FILE_SIGNATURE/,
    );
  });

  it('rejects invalid storage filenames', async () => {
    await assert.rejects(
      storage.getStoredFile('../document.pdf'),
      /INVALID_STORAGE_NAME/,
    );
  });

  it('rejects invalid filenames when deleting files', async () => {
    await assert.rejects(
      storage.deleteStoredFile('../document.pdf'),
      /INVALID_STORAGE_NAME/,
    );
  });
});