// Email validation
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Password validation
export function isValidPassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128;
}

// Display name validation
export function isValidDisplayName(name: string): boolean {
  const trimmedName = name.trim();

  return (
    trimmedName.length >= 1 &&
    trimmedName.length <= 40 &&
    /^[\p{L}\p{N} .'-]+$/u.test(trimmedName)
  );
}

// Session ID validation
export function isValidSessionId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

// Allowed document types
const allowedFileTypes = new Map<string, string>([
  ['.pdf', 'application/pdf'],
  [
    '.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
]);

// Maximum upload size: 10 MB
export const MAX_FILE_SIZE = 10 * 1024 * 1024;

// File validation
export function isValidFile(
  filename: string,
  mimeType: string,
  fileSize: number,
): boolean {
  const safeFilename = filename.trim();

  // Reject empty filenames and path traversal
  if (
    !safeFilename ||
    safeFilename.includes('/') ||
    safeFilename.includes('\\') ||
    safeFilename.includes('..')
  ) {
    return false;
  }

  // Check file size
  if (
    !Number.isSafeInteger(fileSize) ||
    fileSize <= 0 ||
    fileSize > MAX_FILE_SIZE
  ) {
    return false;
  }

  // Check extension and MIME type
  const extension = safeFilename
    .slice(safeFilename.lastIndexOf('.'))
    .toLowerCase();

  return allowedFileTypes.get(extension) === mimeType;
}