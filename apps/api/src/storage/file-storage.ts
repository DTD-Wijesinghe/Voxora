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

  // Step 1: Check file size first.
  if (fileBuffer.length > MAX_FILE_SIZE) {
    throw new Error('FILE_TOO_LARGE');
  }

  // Step 2: Validate file name, extension, MIME type and other rules.
  if (
    !isValidFile(
      originalName,
      mimeType,
      fileBuffer.length,
    )
  ) {
    throw new Error('INVALID_FILE');
  }

  // Step 3: Verify the actual file signature.
  if (!hasValidFileSignature(originalName, fileBuffer)) {
    throw new Error('INVALID_FILE_SIGNATURE');
  }

  // Step 4: Create the storage directory.
  await mkdir(STORAGE_DIRECTORY, {
    recursive: true,
    mode: 0o700,
  });

  // Step 5: Generate a random storage filename.
  const fileId = randomUUID();
  const extension = extname(originalName).toLowerCase();

  const storageName = `${fileId}${extension}`;

  const filePath = resolve(
    STORAGE_DIRECTORY,
    storageName,
  );

  // Step 6: Save the file securely.
  await writeFile(filePath, fileBuffer, {
    flag: 'wx',
    mode: 0o600,
  });

  // Step 7: Return file information.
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

  // Validate the storage filename.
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

  // Prevent access outside the storage directory.
  if (
    !filePath.startsWith(`${expectedDirectory}\\`) &&
    !filePath.startsWith(`${expectedDirectory}/`)
  ) {
    throw new Error('INVALID_FILE_PATH');
  }

  return readFile(filePath);
}

export async function deleteStoredFile(
  storageName: string,
): Promise<void> {

  // Validate the storage filename.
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