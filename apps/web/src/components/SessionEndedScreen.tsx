import {
  TranscriptDownloadButtons,
  type TranscriptDownloadOptions,
} from './TranscriptDownloadButtons';

interface SessionEndedScreenProps {
  sessionTitle?: string;
  onReturnHome: () => void;
  transcriptDownloads?: TranscriptDownloadOptions;
}

export function SessionEndedScreen({
  sessionTitle,
  onReturnHome,
  transcriptDownloads,
}: SessionEndedScreenProps) {
  return (
    <main className="session-ended-screen">
      <section className="session-ended-card" aria-labelledby="session-ended-title">
        <span className="session-ended-mark" aria-hidden="true">✓</span>
        <p className="eyebrow">Session complete</p>
        <h1 id="session-ended-title">This session has ended.</h1>
        {sessionTitle && <p className="session-ended-title">{sessionTitle}</p>}
        <p className="session-ended-message" role="status" aria-live="polite">
          The session is no longer active.
        </p>
        <TranscriptDownloadButtons downloads={transcriptDownloads} />
        <button className="button button--primary" type="button" onClick={onReturnHome}>
          Return to Home
        </button>
      </section>
    </main>
  );
}
