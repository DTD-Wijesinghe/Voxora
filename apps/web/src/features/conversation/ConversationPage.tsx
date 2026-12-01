import { useState } from 'react';
import type { Session, SessionEndedEvent } from '@voxora/contracts';
import type { AudioControlBinding } from '../../components/AudioToggleControl';
import { BrandMark } from '../../components/BrandMark';
import type { QaFileUploadProps } from '../../components/QaFileUpload';
import { SessionEndedScreen } from '../../components/SessionEndedScreen';
import { SessionStatus } from '../../components/SessionStatus';
import type { TranscriptDownloadOptions } from '../../components/TranscriptDownloadButtons';
import { updateLanguage } from '../../lib/api';
import type { Caption, UiSessionStatus } from '../../types';
import {
  AttendeeConversationView,
  OrganizerConversationView,
  SpeakerConversationView,
} from './ConversationRoleViews';

interface ConversationPageProps {
  session: Session;
  onLeave: () => void;
  sessionTitle?: string;
  sessionEndedEvent?: SessionEndedEvent | null;
  transcriptDownloads?: TranscriptDownloadOptions;
  qaUpload?: QaFileUploadProps;
  audioControls?: {
    microphone?: AudioControlBinding;
    speaker?: AudioControlBinding;
  };
}

type ConversationPreviewRole = 'organizer' | 'speaker' | 'attendee';

function isConversationPreviewRole(value: string): value is ConversationPreviewRole {
  return value === 'organizer' || value === 'speaker' || value === 'attendee';
}

const noCaptions: Caption[] = [];

export function ConversationPage({
  session,
  onLeave,
  sessionTitle,
  sessionEndedEvent,
  transcriptDownloads,
  qaUpload,
  audioControls,
}: ConversationPageProps) {
  const [status, setStatus] = useState<UiSessionStatus>('live');
  const [language, setLanguage] = useState(session.participants[0]?.targetLanguage ?? 'en');
  const [previewRole, setPreviewRole] = useState<ConversationPreviewRole>('speaker');
  const activeAudioControls = import.meta.env.DEV ? undefined : audioControls;
  const activeQaUpload = import.meta.env.DEV ? undefined : qaUpload;
  const sessionEnded = session.status === 'ended' || (
    sessionEndedEvent?.event === 'session.ended' &&
    sessionEndedEvent.sessionId === session.id &&
    sessionEndedEvent.payload.lifecycle === 'ended'
  );

  async function handleLanguageChange(nextLanguage: string) {
    setLanguage(nextLanguage);
    await updateLanguage(session.id, nextLanguage);
  }

  if (sessionEnded) {
    return (
      <SessionEndedScreen
        sessionTitle={sessionTitle}
        onReturnHome={onLeave}
        transcriptDownloads={transcriptDownloads}
      />
    );
  }

  return (
    <div className="conversation-shell">
      <header className="conversation-topbar">
        <BrandMark />
        <div className="session-chip">
          <span>Session</span>
          <strong>{session.joinCode}</strong>
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(session.joinCode)}
            aria-label="Copy session code"
          >
            ▣
          </button>
        </div>
        <div className="conversation-topbar__actions">
          <SessionStatus status={status} />
          <button
            className="button button--ghost button--small"
            type="button"
            onClick={() => setStatus(status === 'reconnecting' ? 'live' : 'reconnecting')}
          >
            {status === 'reconnecting' ? 'Retry connection' : 'Simulate reconnect'}
          </button>
          <button
            className="button button--danger button--small"
            type="button"
            onClick={onLeave}
          >
            Leave
          </button>
        </div>
      </header>

      {import.meta.env.DEV && (
        <section className="conversation-role-preview" aria-label="Development role preview">
          <label htmlFor="conversation-role-preview">
            Development-only role preview
            <select
              id="conversation-role-preview"
              value={previewRole}
              onChange={(event) => {
                if (isConversationPreviewRole(event.target.value)) {
                  setPreviewRole(event.target.value);
                }
              }}
            >
              <option value="organizer">Organizer</option>
              <option value="speaker">Speaker</option>
              <option value="attendee">Attendee</option>
            </select>
          </label>
          <p>Preview only. This does not identify your actual role or grant permissions.</p>
          <p>Captions shown here are empty until real transcript events are integrated.</p>
        </section>
      )}

      {import.meta.env.DEV && previewRole === 'organizer' ? (
        <OrganizerConversationView
          session={session}
          captions={noCaptions}
          language={language}
          onLanguageChange={handleLanguageChange}
          transcriptDownloads={transcriptDownloads}
          qaUpload={activeQaUpload}
        />
      ) : import.meta.env.DEV && previewRole === 'attendee' ? (
        <AttendeeConversationView
          session={session}
          captions={noCaptions}
          language={language}
          onLanguageChange={handleLanguageChange}
          status={status}
          transcriptDownloads={transcriptDownloads}
          qaUpload={activeQaUpload}
        />
      ) : (
        <SpeakerConversationView
          session={session}
          captions={noCaptions}
          language={language}
          onLanguageChange={handleLanguageChange}
          status={status}
          transcriptDownloads={transcriptDownloads}
          qaUpload={activeQaUpload}
          microphoneControl={activeAudioControls?.microphone}
          speakerControl={activeAudioControls?.speaker}
        />
      )}
    </div>
  );
}
