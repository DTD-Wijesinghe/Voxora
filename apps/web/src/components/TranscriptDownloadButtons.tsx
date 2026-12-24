import { useRef, useState } from 'react';

export type TranscriptDownloadFormat = 'txt' | 'pdf' | 'docx';

export type TranscriptDownloadOption =
  | { status: 'available'; onDownload: () => Promise<void> }
  | { status: 'unavailable'; reason: string };

export type TranscriptDownloadOptions = Partial<
  Record<TranscriptDownloadFormat, TranscriptDownloadOption>
>;

type DownloadFeedback =
  | { status: 'loading' }
  | { status: 'success' }
  | { status: 'error'; message: string };

interface TranscriptDownloadButtonsProps {
  downloads?: TranscriptDownloadOptions;
}

const formats: TranscriptDownloadFormat[] = ['txt', 'pdf', 'docx'];
const formatLabels: Record<TranscriptDownloadFormat, string> = {
  txt: 'Text',
  pdf: 'PDF',
  docx: 'DOCX',
};

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'The transcript could not be downloaded. Please try again.';
}

export function TranscriptDownloadButtons({
  downloads,
}: TranscriptDownloadButtonsProps) {
  const activeFormat = useRef<TranscriptDownloadFormat | null>(null);
  const [feedback, setFeedback] = useState<
    Partial<Record<TranscriptDownloadFormat, DownloadFeedback>>
  >({});
  const availableFormats = formats.filter((format) => downloads?.[format] !== undefined);

  async function download(format: TranscriptDownloadFormat) {
    const option = downloads?.[format];
    if (
      !option ||
      option.status !== 'available' ||
      activeFormat.current !== null
    ) {
      return;
    }

    activeFormat.current = format;
    setFeedback((previous) => ({ ...previous, [format]: { status: 'loading' } }));
    try {
      await option.onDownload();
      setFeedback((previous) => ({ ...previous, [format]: { status: 'success' } }));
    } catch (error: unknown) {
      setFeedback((previous) => ({
        ...previous,
        [format]: { status: 'error', message: errorMessage(error) },
      }));
    } finally {
      activeFormat.current = null;
    }
  }

  if (availableFormats.length === 0) {
    return (
      <section className="transcript-downloads" aria-label="Transcript downloads">
        <p className="transcript-downloads__unavailable" role="status">
          Transcript downloads are unavailable until protected download support is connected.
        </p>
      </section>
    );
  }

  return (
    <section className="transcript-downloads" aria-label="Transcript downloads">
      <h3>Download transcript</h3>
      <div className="transcript-downloads__actions">
        {availableFormats.map((format) => {
          const option = downloads?.[format];
          if (!option) return null;
          const currentFeedback = feedback[format];
          const isLoading = currentFeedback?.status === 'loading';
          const isUnavailable = option.status === 'unavailable';
          const disabled = isLoading || activeFormat.current !== null || isUnavailable;

          return (
            <div className="transcript-download-option" key={format}>
              <button
                className="button button--ghost button--small"
                type="button"
                disabled={disabled}
                aria-busy={isLoading}
                onClick={() => void download(format)}
              >
                {isLoading
                  ? `Downloading ${formatLabels[format]}…`
                  : `Download ${formatLabels[format]}`}
              </button>
              {isUnavailable ? (
                <p className="transcript-download-option__feedback" role="status">
                  {option.reason}
                </p>
              ) : currentFeedback?.status === 'success' ? (
                <p className="transcript-download-option__feedback" role="status">
                  {formatLabels[format]} transcript downloaded.
                </p>
              ) : currentFeedback?.status === 'error' ? (
                <p className="transcript-download-option__feedback" role="alert">
                  {currentFeedback.message}
                </p>
              ) : isLoading ? (
                <p className="transcript-download-option__feedback" role="status">
                  Preparing {formatLabels[format]} transcript…
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
