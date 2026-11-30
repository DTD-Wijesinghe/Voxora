
import type { FastifyInstance } from 'fastify';

import {
  getUserFromToken,
} from '../auth/store.js';

import {
  saveUploadedFile,
} from '../../storage/file-storage.js';

import {
  appendAudit,
} from '../../storage/persistent-store.js';

import {
  MAX_FILE_SIZE,
} from '../../security/validation.js';

// Extract the authentication token from the request.
function getBearerToken(
  authorization: string | undefined,
): string | undefined {
  if (!authorization?.startsWith('Bearer ')) {
    return undefined;
  }

  return authorization.slice(7);
}

export async function registerUploadRoutes(
  app: FastifyInstance,
): Promise<void> {

  app.post('/api/uploads', async (request, reply) => {

    // 1. Check authentication.
    const token = getBearerToken(
      request.headers.authorization,
    );

    const user = getUserFromToken(token);

    if (!user) {
      return reply.code(401).send({
        error: 'Unauthorized',
        message: 'Please log in to upload files.',
      });
    }

    // 2. Check user role.
    if (
      user.role !== 'organizer' &&
      user.role !== 'admin'
    ) {
      return reply.code(403).send({
        error: 'Forbidden',
        message: 'You do not have permission to upload files.',
      });
    }

    // 3. Receive the uploaded file.
    try {
      const file = await request.file({
        limits: {
          fileSize: MAX_FILE_SIZE,
          files: 1,
          fields: 0,
          parts: 1,
        },
      });

      if (!file) {
        return reply.code(400).send({
          error: 'No file uploaded.',
        });
      }

      // 4. Read the uploaded file.
      const fileBuffer = await file.toBuffer();

      if (file.file.truncated) {
        return reply.code(413).send({
          error: 'File is too large.',
          message: 'Maximum file size is 10 MB.',
        });
      }

      // 5. Validate and save the file.
      const savedFile = await saveUploadedFile(
        file.filename,
        file.mimetype,
        fileBuffer,
      );

      // 6. Record the upload in the audit log.
      appendAudit({
        action: 'FILE_UPLOADED',
        email: user.email,
        metadata: {
          fileId: savedFile.id,
          fileName: savedFile.originalName,
          fileSize: savedFile.size,
          mimeType: savedFile.mimeType,
        },
      });

      // 7. Return file information.
      return reply.code(201).send({
        message: 'File uploaded successfully.',
        file: {
          id: savedFile.id,
          originalName: savedFile.originalName,
          mimeType: savedFile.mimeType,
          size: savedFile.size,
          createdAt: savedFile.createdAt,
        },
      });

    } catch (error) {

      // Handle oversized files.
      if (
        error instanceof Error &&
        (
          error.message.toLowerCase().includes('too large') ||
          error.name === 'RequestFileTooLargeError'
        )
      ) {
        return reply.code(413).send({
          error: 'File is too large.',
          message: 'Maximum file size is 10 MB.',
        });
      }

      // Handle invalid files.
      if (
        error instanceof Error &&
        error.message.startsWith('INVALID')
      ) {
        return reply.code(400).send({
          error: 'Invalid file.',
          message: error.message,
        });
      }

      // Log unexpected errors without exposing internal details.
      request.log.error(
        { err: error },
        'File upload failed',
      );

      return reply.code(500).send({
        error: 'File upload failed.',
      });
    }
  });
}
