import { useRef, useState } from 'react';

export interface QaFileUploadRestrictions {
  acceptedTypes?: readonly string[];
  maxFileSizeBytes?: number;
}

export interface QaFileUploadProps {
  canUpload: boolean;
  onUpload?: (file: File, reportProgress: (percentage: number) => void) => Promise<void>;
  restrictions?: QaFileUploadRestrictions;
  unavailableReason?: string;
}

type UploadState =
  | { status: 'idle' | 'selected' }
  | { status: 'uploading'; progress: number | null }
  | { status: 'success' }
  | { status: 'error'; message: string };

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function matchesAcceptedType(file: File, acceptedTypes: readonly string[]): boolean {
  const fileName = file.name.toLowerCase();
  return acceptedTypes.some((acceptedType) => {
    const accepted = acceptedType.toLowerCase();
    if (accepted.startsWith('.')) return fileName.endsWith(accepted);
    if (accepted.endsWith('/*')) return file.type.startsWith(accepted.slice(0, -1));
    return file.type === accepted;
  });
}

function validateFile(
  file: File,
  restrictions: QaFileUploadRestrictions | undefined,
): string | null {
  if (
    restrictions?.maxFileSizeBytes !== undefined &&
    file.size > restrictions.maxFileSizeBytes
  ) {
    return `File exceeds the ${formatFileSize(restrictions.maxFileSizeBytes)} size limit.`;
  }
  if (
    restrictions?.acceptedTypes &&
    restrictions.acceptedTypes.length > 0 &&
    !matchesAcceptedType(file, restrictions.acceptedTypes)
  ) {
    return 'This file type is not allowed.';
  }
  return null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'The file could not be uploaded. Please try again.';
}

export function QaFileUpload({
  canUpload,
  onUpload,
  restrictions,
  unavailableReason,
}: QaFileUploadProps) {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<UploadState>({ status: 'idle' });
  const uploading = useRef(false);
  const uploadAvailable = canUpload && onUpload !== undefined;
  const busy = state.status === 'uploading';
  const validationError = file ? validateFile(file, restrictions) : null;
  const acceptedTypes = restrictions?.acceptedTypes?.join(',');

  function selectFile(nextFile: File | null) {
    setFile(nextFile);
    const error = nextFile ? validateFile(nextFile, restrictions) : null;
    setState(error ? { status: 'error', message: error } : nextFile ? { status: 'selected' } : { status: 'idle' });
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    selectFile(event.currentTarget.files?.[0] ?? null);
    event.currentTarget.value = '';
  }

  async function handleUpload() {
    const upload = onUpload;
    if (!canUpload || !upload || !file || validationError || uploading.current) return;

    uploading.current = true;
    setState({ status: 'uploading', progress: null });
    try {
      await upload(file, (percentage) => {
        if (
          uploading.current &&
          Number.isFinite(percentage) &&
          percentage >= 0 &&
          percentage <= 100
        ) {
          setState({ status: 'uploading', progress: percentage });
        }
      });
      setState({ status: 'success' });
    } catch (error: unknown) {
      setState({ status: 'error', message: errorMessage(error) });
    } finally {
      uploading.current = false;
    }
  }

  return (
    <section className="qa-upload" aria-labelledby="qa-upload-title">
      <div className="qa-upload__header">
        <div>
          <span className="eyebrow">Session resources</span>
          <h2 id="qa-upload-title">Q&amp;A file upload</h2>
        </div>
      </div>
      {!uploadAvailable && (
        <p className="qa-upload__unavailable" role="status">
          {unavailableReason ?? 'File upload is unavailable until an authorized upload service is connected.'}
        </p>
      )}
      {restrictions?.acceptedTypes && restrictions.acceptedTypes.length > 0 && (
        <p className="qa-upload__restrictions">
          Accepted types: {restrictions.acceptedTypes.join(', ')}
          {restrictions.maxFileSizeBytes !== undefined &&
            ` · Maximum size: ${formatFileSize(restrictions.maxFileSizeBytes)}`}
        </p>
      )}
      {restrictions?.maxFileSizeBytes !== undefined &&
        (!restrictions.acceptedTypes || restrictions.acceptedTypes.length === 0) && (
          <p className="qa-upload__restrictions">
            Maximum size: {formatFileSize(restrictions.maxFileSizeBytes)}
          </p>
        )}
      <div className="qa-upload__picker">
        <label className="qa-upload__file-label" htmlFor="qa-upload-file">
          Select a Q&amp;A file
        </label>
        <input
          accept={acceptedTypes}
          aria-describedby="qa-upload-help"
          className="qa-upload__file-input"
          disabled={!uploadAvailable || busy}
          id="qa-upload-file"
          onChange={handleFileChange}
          type="file"
        />
        <p className="qa-upload__help" id="qa-upload-help">
          Select a file to make it available for the session Q&amp;A.
        </p>
      </div>
      {file && (
        <div className="qa-upload__selected-file">
          <p>
            <strong>Selected file:</strong> <span>{file.name}</span>
          </p>
          <p>Size: {formatFileSize(file.size)}</p>
          {uploadAvailable && !busy && (
            <button
              className="button button--ghost button--small"
              onClick={() => selectFile(null)}
              type="button"
            >
              Remove file
            </button>
          )}
        </div>
      )}
      <div className="qa-upload__actions">
        <button
          className="button button--primary"
          disabled={!uploadAvailable || !file || Boolean(validationError) || busy}
          onClick={() => void handleUpload()}
          type="button"
        >
          {busy ? 'Uploading…' : 'Upload file'}
        </button>
      </div>
      {busy && (
        <div className="qa-upload__progress">
          <progress
            aria-label="Q&A file upload progress"
            max={100}
            value={state.status === 'uploading' ? state.progress ?? undefined : undefined}
          />
          <p role="status">
            {state.status === 'uploading' && state.progress !== null
              ? `Uploading: ${Math.round(state.progress)}%`
              : 'Upload in progress…'}
          </p>
        </div>
      )}
      {state.status === 'success' && (
        <p className="qa-upload__feedback" role="status">
          File uploaded successfully.
        </p>
      )}
      {state.status === 'error' && !validationError && (
        <p className="qa-upload__feedback" role="alert">
          {state.message}
        </p>
      )}
      {validationError && (
        <p className="qa-upload__feedback" role="alert">
          {validationError}
        </p>
      )}
      <p className="qa-upload__security-note">
        File restrictions shown here are for feedback only. The upload service must validate files
        securely.
      </p>
    </section>
  );
}
