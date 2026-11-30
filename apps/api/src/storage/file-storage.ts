
import {
  mkdir,
  readFile,
  writeFile,
  unlink,
} from 'node:fs/promises';

import {
  randomUUID,
} from 'node:crypto';

import {
  extname,
  resolve,
  basename,
} from 'node:path';

import {
  isValidFile,
  hasValidFileSignature,
  MAX_FILE_SIZE,
} from '../security/validation.js';

const STORAGE_DIRECTORY = resolve(
  process.env.VOXORA_UPLOAD_DIR ?? '.data/uploads',
);

export interface StoredFile {
  id: string;
  originalName: string;
  storageName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export async function saveUploadedFile(
  originalName: string,
  mimeType: string,
  fileBuffer: Buffer,
): Promise<StoredFile> {

  if (
    !isValidFile(
      originalName,
      mimeType,
      fileBuffer.length,
    )
  ) {
    throw new Error('INVALID_FILE');
  }

  if (fileBuffer.length > MAX_FILE_SIZE) {
    throw new Error('FILE_TOO_LARGE');
  }

  if (!hasValidFileSignature(originalName, fileBuffer)) {
    throw new Error('INVALID_FILE_SIGNATURE');
  }

  await mkdir(STORAGE_DIRECTORY, {
    recursive: true,
    mode: 0o700,
  });

  const fileId = randomUUID();
  const extension = extname(originalName).toLowerCase();

  const storageName = `${fileId}${extension}`;

  const filePath = resolve(
    STORAGE_DIRECTORY,
    storageName,
  );

  await writeFile(filePath, fileBuffer, {
    flag: 'wx',
    mode: 0o600,
  });

  return {
    id: fileId,
    originalName: basename(originalName),
    storageName,
    mimeType,
    size: fileBuffer.length,
    createdAt: new Date().toISOString(),
  };
}

export async function getStoredFile(
  storageName: string,
): Promise<Buffer> {

  if (
    !/^[0-9a-f-]{36}\.(pdf|docx)$/i.test(storageName)
  ) {
    throw new Error('INVALID_STORAGE_NAME');
  }

  const filePath = resolve(
    STORAGE_DIRECTORY,
    storageName,
  );

  const expectedDirectory = resolve(STORAGE_DIRECTORY);

  if (!filePath.startsWith(`${expectedDirectory}\\`) &&
      !filePath.startsWith(`${expectedDirectory}/`)) {
    throw new Error('INVALID_FILE_PATH');
  }

  return readFile(filePath);
}

export async function deleteStoredFile(
  storageName: string,
): Promise<void> {

  if (
    !/^[0-9a-f-]{36}\.(pdf|docx)$/i.test(storageName)
  ) {
    throw new Error('INVALID_STORAGE_NAME');
  }

  const filePath = resolve(
    STORAGE_DIRECTORY,
    storageName,
  );

  await unlink(filePath);
}
