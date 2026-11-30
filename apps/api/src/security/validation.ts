// =====================================
// EMAIL VALIDATION
// =====================================

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// =====================================
// PASSWORD VALIDATION
// =====================================

export function isValidPassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128;
}

// =====================================
// DISPLAY NAME VALIDATION
// =====================================

export function isValidDisplayName(name: string): boolean {
  const trimmedName = name.trim();

  return (
    trimmedName.length >= 1 &&
    trimmedName.length <= 40 &&
    /^[\p{L}\p{N} .'-]+$/u.test(trimmedName)
  );
}

// =====================================
// SESSION ID VALIDATION
// =====================================

export function isValidSessionId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

// =====================================
// FILE CONFIGURATION
// =====================================

export const MAX_FILE_SIZE = 10 * 1024 * 1024;

const allowedFileTypes = new Map<
  string,
  { mimeType: string; signature: Buffer }
>([
  [
    '.pdf',
    {
      mimeType: 'application/pdf',
      signature: Buffer.from('%PDF-', 'ascii'),
    },
  ],
  [
    '.docx',
    {
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      signature: Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    },
  ],
]);

// =====================================
// FILENAME VALIDATION
// =====================================

export function isValidFilename(filename: string): boolean {
  const safeFilename = filename.trim();

  return (
    safeFilename.length > 0 &&
    safeFilename.length <= 255 &&
    !safeFilename.includes('/') &&
    !safeFilename.includes('\\') &&
    !safeFilename.includes('..') &&
    /^[\p{L}\p{N} ._()-]+$/u.test(safeFilename)
  );
}

// =====================================
// BASIC FILE VALIDATION
// =====================================

export function isValidFile(
  filename: string,
  mimeType: string,
  fileSize: number,
): boolean {
  if (!isValidFilename(filename)) {
    return false;
  }

  if (
    !Number.isSafeInteger(fileSize) ||
    fileSize <= 0 ||
    fileSize > MAX_FILE_SIZE
  ) {
    return false;
  }

  const extension = filename
    .slice(filename.lastIndexOf('.'))
    .toLowerCase();

  const fileType = allowedFileTypes.get(extension);

  return fileType?.mimeType === mimeType;
}

// =====================================
// FILE SIGNATURE VALIDATION
// =====================================

export function hasValidFileSignature(
  filename: string,
  fileBuffer: Buffer,
): boolean {
  if (!isValidFilename(filename)) {
    return false;
  }

  if (
    fileBuffer.length === 0 ||
    fileBuffer.length > MAX_FILE_SIZE
  ) {
    return false;
  }

  const extension = filename
    .slice(filename.lastIndexOf('.'))
    .toLowerCase();

  const fileType = allowedFileTypes.get(extension);

  if (!fileType) {
    return false;
  }

  return fileBuffer
    .subarray(0, fileType.signature.length)
    .equals(fileType.signature);
}