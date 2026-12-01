import type { FastifyInstance } from 'fastify';

import {
  getUserFromToken,
} from '../auth/store.js';

import {
  saveUploadedFile,
  deleteStoredFile,
  getStoredFile,
} from '../../storage/file-storage.js';

import {
  appendAudit,
  saveFileMetadata,
  getFileMetadata,
} from '../../storage/persistent-store.js';

import {
  MAX_FILE_SIZE,
} from '../../security/validation.js';

// Extract the authentication token.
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

  // ==========================================
  // FILE UPLOAD
  // ==========================================

  app.post('/api/uploads', async (request, reply) => {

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

    if (
      user.role !== 'organizer' &&
      user.role !== 'admin'
    ) {
      return reply.code(403).send({
        error: 'Forbidden',
        message: 'You do not have permission to upload files.',
      });
    }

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

      const fileBuffer = await file.toBuffer();

      if (file.file.truncated) {
        return reply.code(413).send({
          error: 'File is too large.',
          message: 'Maximum file size is 10 MB.',
        });
      }

      const savedFile = await saveUploadedFile(
        file.filename,
        file.mimetype,
        fileBuffer,
      );

      try {
        saveFileMetadata({
          id: savedFile.id,
          originalName: savedFile.originalName,
          storageName: savedFile.storageName,
          mimeType: savedFile.mimeType,
          size: savedFile.size,
          uploadedBy: user.email,
        });
      } catch (metadataError) {
        try {
          await deleteStoredFile(savedFile.storageName);
        } catch (cleanupError) {
          request.log.error(
            { err: cleanupError },
            'Failed to clean up uploaded file',
          );
        }

        throw metadataError;
      }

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

      if (
        error instanceof Error &&
        error.message.startsWith('INVALID')
      ) {
        return reply.code(400).send({
          error: 'Invalid file.',
          message: error.message,
        });
      }

      request.log.error(
        { err: error },
        'File upload failed',
      );

      return reply.code(500).send({
        error: 'File upload failed.',
      });
    }
  });

  // ==========================================
  // PROTECTED FILE DOWNLOAD
  // ==========================================

  app.get<{ Params: { fileId: string } }>(
    '/api/uploads/:fileId/download',
    async (request, reply) => {

      // 1. Authenticate the user.
      const token = getBearerToken(
        request.headers.authorization,
      );

      const user = getUserFromToken(token);

      if (!user) {
        return reply.code(401).send({
          error: 'Unauthorized',
          message: 'Please log in to download files.',
        });
      }

      try {
        // 2. Find the file metadata.
        const metadata = getFileMetadata(
          request.params.fileId,
        );

        if (!metadata) {
          return reply.code(404).send({
            error: 'File not found.',
          });
        }

        // 3. Check file ownership or administrator access.
        if (
          user.role !== 'admin' &&
          metadata.uploadedBy !== user.email
        ) {
          return reply.code(404).send({
            error: 'File not found.',
          });
        }

        // 4. Retrieve the physical file.
        const fileBuffer = await getStoredFile(
          metadata.storageName,
        );

        // 5. Record the download.
        appendAudit({
          action: 'FILE_DOWNLOADED',
          email: user.email,
          metadata: {
            fileId: metadata.id,
            fileName: metadata.originalName,
          },
        });

        // 6. Prepare a safe download filename.
        const safeFilename = metadata.originalName
          .replace(/["\\\r\n]/g, '_');

        // 7. Return the file.
        return reply
          .header('Content-Type', metadata.mimeType)
          .header(
            'Content-Disposition',
            `attachment; filename="${safeFilename}"`,
          )
          .header('X-Content-Type-Options', 'nosniff')
          .header('Cache-Control', 'private, no-store')
          .send(fileBuffer);

      } catch (error) {
        request.log.error(
          { err: error },
          'File download failed',
        );

        return reply.code(500).send({
          error: 'File download failed.',
        });
      }
    },
  );
}