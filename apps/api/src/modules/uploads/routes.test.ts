import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';

import { registerUploadRoutes } from './routes.js';
import { issueToken } from '../auth/store.js';

import {
  deleteStoredFile,
} from '../../storage/file-storage.js';

import {
  deleteFileMetadata,
} from '../../storage/persistent-store.js';

const PDF_MIME = 'application/pdf';

const PDF_CONTENT = Buffer.from(
  '%PDF-1.4\nTest PDF document\n%%EOF',
);

const boundary = '----VoxoraTestBoundary';

function createMultipartPayload(
  filename: string,
  mimeType: string,
  content: Buffer,
): Buffer {
  const header = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`,
  );

  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);

  return Buffer.concat([header, content, footer]);
}

describe('File Upload and Download API', () => {
  const app = Fastify();

  let organizerToken = '';
  let attendeeToken = '';
  let otherOrganizerToken = '';
  let adminToken = '';

  let uploadedFileId = '';

  const uploadedFileIds: string[] = [];

  before(async () => {
    await app.register(multipart);

    await registerUploadRoutes(app);

    // Organizer authentication token.
    organizerToken = issueToken({
      role: 'organizer',
      email: 'organizer@example.com',
      displayName: 'Test Organizer',
    }).token;

    // Attendee authentication token.
    attendeeToken = issueToken({
      role: 'attendee',
      email: 'attendee@example.com',
      displayName: 'Test Attendee',
    }).token;

    // Another organizer's authentication token.
    otherOrganizerToken = issueToken({
      role: 'organizer',
      email: 'other-organizer@example.com',
      displayName: 'Other Organizer',
    }).token;

    // Admin authentication token.
    adminToken = issueToken({
      role: 'admin',
      email: 'admin@example.com',
      displayName: 'Test Admin',
    }).token;
  });

  after(async () => {
    // Remove uploaded physical files and metadata.
    for (const id of uploadedFileIds) {
      try {
        await deleteStoredFile(`${id}.pdf`);
      } catch {
        // Ignore files that were not created.
      }

      deleteFileMetadata(id);
    }

    await app.close();
  });

  // ==========================================
  // FILE UPLOAD TESTS
  // ==========================================

  it('rejects uploads without authentication', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: createMultipartPayload(
        'document.pdf',
        PDF_MIME,
        PDF_CONTENT,
      ),
    });

    assert.equal(response.statusCode, 401);
  });

  it('rejects uploads from attendees', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: {
        authorization: `Bearer ${attendeeToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: createMultipartPayload(
        'document.pdf',
        PDF_MIME,
        PDF_CONTENT,
      ),
    });

    assert.equal(response.statusCode, 403);
  });

  it('accepts a valid PDF from an organizer', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: {
        authorization: `Bearer ${organizerToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: createMultipartPayload(
        'document.pdf',
        PDF_MIME,
        PDF_CONTENT,
      ),
    });

    assert.equal(response.statusCode, 201);

    const result = response.json();

    assert.equal(
      result.message,
      'File uploaded successfully.',
    );

    assert.equal(result.file.originalName, 'document.pdf');
    assert.equal(result.file.mimeType, PDF_MIME);

    // Save the ID for download tests.
    uploadedFileId = result.file.id;
    uploadedFileIds.push(result.file.id);
  });

  it('rejects an unsupported file extension', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: {
        authorization: `Bearer ${organizerToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: createMultipartPayload(
        'malware.exe',
        'application/octet-stream',
        Buffer.from('test executable'),
      ),
    });

    assert.equal(response.statusCode, 400);
  });

  it('rejects a PDF with an invalid file signature', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: {
        authorization: `Bearer ${organizerToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: createMultipartPayload(
        'fake.pdf',
        PDF_MIME,
        Buffer.from('This is not a PDF document'),
      ),
    });

    assert.equal(response.statusCode, 400);
  });

  it('safely handles a filename containing path traversal', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/uploads',
      headers: {
        authorization: `Bearer ${organizerToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: createMultipartPayload(
        '../document.pdf',
        PDF_MIME,
        PDF_CONTENT,
      ),
    });

    assert.equal(response.statusCode, 201);

    const result = response.json();

    assert.equal(result.file.originalName, 'document.pdf');
    assert.equal(result.file.originalName.includes('..'), false);

    uploadedFileIds.push(result.file.id);
  });

  // ==========================================
  // PROTECTED DOWNLOAD TESTS
  // ==========================================

  it('rejects downloads without authentication', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/uploads/${uploadedFileId}/download`,
    });

    assert.equal(response.statusCode, 401);
  });

  it('allows the file owner to download their file', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/uploads/${uploadedFileId}/download`,
      headers: {
        authorization: `Bearer ${organizerToken}`,
      },
    });

    assert.equal(response.statusCode, 200);

    assert.equal(
      response.headers['content-type'],
      PDF_MIME,
    );

    assert.equal(
      response.headers['content-disposition'],
      'attachment; filename="document.pdf"',
    );

    assert.deepEqual(
      response.rawPayload,
      PDF_CONTENT,
    );
  });

  it('allows an admin to download a file', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/uploads/${uploadedFileId}/download`,
      headers: {
        authorization: `Bearer ${adminToken}`,
      },
    });

    assert.equal(response.statusCode, 200);

    assert.deepEqual(
      response.rawPayload,
      PDF_CONTENT,
    );
  });

  it('prevents another organizer from downloading the file', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/uploads/${uploadedFileId}/download`,
      headers: {
        authorization: `Bearer ${otherOrganizerToken}`,
      },
    });

    assert.equal(response.statusCode, 404);
  });

  it('prevents attendees from downloading the restricted file', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/uploads/${uploadedFileId}/download`,
      headers: {
        authorization: `Bearer ${attendeeToken}`,
      },
    });

    assert.equal(response.statusCode, 404);
  });

  it('returns 404 for a nonexistent file', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/uploads/00000000-0000-4000-8000-000000000000/download',
      headers: {
        authorization: `Bearer ${organizerToken}`,
      },
    });

    assert.equal(response.statusCode, 404);
  });
});