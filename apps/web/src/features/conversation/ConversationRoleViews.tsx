import type { Session } from '@voxora/contracts';
import { AudioToggleControl, type AudioControlBinding } from '../../components/AudioToggleControl';
import { CaptionsPanel } from '../../components/CaptionsPanel';
import { LanguageSelector } from '../../components/LanguageSelector';
import { OrganizerVideoPanel, type OrganizerVideoSource } from '../../components/OrganizerVideoPanel';
import { ParticipantList } from '../../components/ParticipantList';
import { QaFileUpload, type QaFileUploadProps } from '../../components/QaFileUpload';
import {
  TranscriptDownloadButtons,
  type TranscriptDownloadOptions,
} from '../../components/TranscriptDownloadButtons';
import { languageLabel } from '../../lib/languages';
import type { Caption, UiSessionStatus } from '../../types';

interface SharedRoleViewProps {
  session: Session;
  captions: Caption[];
  language: string;
  onLanguageChange: (language: string) => void;
  transcriptDownloads?: TranscriptDownloadOptions;
  qaUpload?: QaFileUploadProps;
  microphoneControl?: AudioControlBinding;
  speakerControl?: AudioControlBinding;
  organizerVideo?: OrganizerVideoSource;
  organizerDisplayName?: string;
}

interface SpeakerRoleViewProps extends SharedRoleViewProps {
  status: UiSessionStatus;
}

function SessionDetails({ session }: { session: Session }) {
  return (
    <section className="side-panel__section" aria-labelledby="role-session-title">
      <div className="section-heading">
        <h2 id="role-session-title">Session information</h2>
      </div>
      <p className="role-session-code">Join code: <strong>{session.joinCode}</strong></p>
      <p className="role-session-status">Session status: {session.status}</p>
    </section>
  );
}

function LanguagePreference({
  language,
  onLanguageChange,
}: Pick<SharedRoleViewProps, 'language' | 'onLanguageChange'>) {
  return (
    <div className="side-panel__section">
      <LanguageSelector value={language} onChange={onLanguageChange} />
    </div>
  );
}

export function OrganizerConversationView({
  session,
  captions,
  transcriptDownloads,
  qaUpload,
  microphoneControl,
  speakerControl,
  organizerVideo,
  organizerDisplayName,
}: SharedRoleViewProps) {
  return (
    <main className="conversation-layout conversation-role-layout">
      <aside className="side-panel" aria-label="Organizer session panel">
        <div className="side-panel__header">
          <span className="eyebrow">Organizer preview</span>
          <h1>Session overview</h1>
        </div>
        <SessionDetails session={session} />
        <ParticipantList participants={session.participants} />
        <OrganizerVideoPanel
          displayName={organizerDisplayName ?? session.participants.find((participant) => participant.role === 'organizer')?.displayName}
          source={organizerVideo}
        />
        <section className="side-panel__section" aria-labelledby="organizer-controls-title">
          <div className="section-heading">
            <h2 id="organizer-controls-title">Organizer controls</h2>
          </div>
          <p className="role-placeholder-note">Controls are previews only; session permissions and management are not connected.</p>
          <div className="audio-control-list" aria-label="Organizer audio controls">
            <AudioToggleControl kind="microphone" control={microphoneControl} />
            <AudioToggleControl kind="speaker" control={speakerControl} />
          </div>
          <div className="role-placeholder-actions">
            <button className="button button--ghost button--small" type="button" disabled>
              Manage participants
            </button>
            <button className="button button--danger button--small" type="button" disabled>
              End session
            </button>
          </div>
        </section>
      </aside>
      <section className="conversation-main" aria-label="Organizer captions">
        <div className="conversation-main__header">
          <div>
            <span className="eyebrow">Organizer view</span>
            <h2>Session captions</h2>
          </div>
        </div>
        <CaptionsPanel captions={captions} />
        <TranscriptDownloadButtons downloads={transcriptDownloads} />
        <QaFileUpload {...(qaUpload ?? { canUpload: false })} />
      </section>
    </main>
  );
}

export function SpeakerConversationView({
  session,
  captions,
  language,
  onLanguageChange,
  status,
  transcriptDownloads,
  qaUpload,
  microphoneControl,
  speakerControl,
}: SpeakerRoleViewProps) {
  return (
    <main className="conversation-layout conversation-role-layout">
      <aside className="side-panel" aria-label="Speaker preferences">
        <div className="side-panel__header">
          <span className="eyebrow">Live conversation</span>
          <h1>Your conversation</h1>
        </div>
        <ParticipantList participants={session.participants} />
        <LanguagePreference language={language} onLanguageChange={onLanguageChange} />
        <div className="side-panel__tip">
          <span aria-hidden="true">✦</span>
          <p>Choose the language you want to hear in this UI preview.</p>
        </div>
      </aside>
      <section className="conversation-main" aria-label="Speaker conversation">
        <div className="conversation-main__header">
          <div>
            <span className="eyebrow">Speaking status</span>
            <h2>{status === 'reconnecting' ? 'Restoring your connection...' : 'Ready to speak'}</h2>
          </div>
          <div className="audio-control-list" aria-label="Speaker audio controls">
            <AudioToggleControl kind="microphone" control={microphoneControl} />
            <AudioToggleControl kind="speaker" control={speakerControl} />
          </div>
        </div>
        <p className="role-preview-notice">Controls are unavailable until an audio session is connected.</p>
        <CaptionsPanel captions={captions} />
        <TranscriptDownloadButtons downloads={transcriptDownloads} />
        <QaFileUpload {...(qaUpload ?? { canUpload: false })} />
        <div className="conversation-main__footer">
          <span>Language preference: <strong>{languageLabel(language)}</strong></span>
          <span className="privacy-note">Audio controls require audio-session integration.</span>
        </div>
      </section>
    </main>
  );
}

export function AttendeeConversationView({
  captions,
  language,
  onLanguageChange,
  status,
  transcriptDownloads,
  qaUpload,
  microphoneControl,
  speakerControl,
  microphoneAuthorized = false,
}: SharedRoleViewProps & { status: UiSessionStatus; microphoneAuthorized?: boolean }) {
  return (
    <main className="conversation-layout conversation-role-layout">
      <aside className="side-panel" aria-label="Attendee listening preferences">
        <div className="side-panel__header">
          <span className="eyebrow">Attendee preview</span>
          <h1>Listening preferences</h1>
        </div>
        <LanguagePreference language={language} onLanguageChange={onLanguageChange} />
        <div className="side-panel__tip">
          <span aria-hidden="true">✦</span>
          <p>Choose your preferred language for translated captions.</p>
        </div>
      </aside>
      <section className="conversation-main" aria-label="Attendee conversation">
        <div className="conversation-main__header">
          <div>
            <span className="eyebrow">Listening status</span>
            <h2>{status === 'reconnecting' ? 'Restoring your connection...' : 'Listening to the session'}</h2>
          </div>
          <div className="audio-control-list" aria-label="Attendee audio controls">
            <AudioToggleControl
              kind="microphone"
              control={microphoneAuthorized ? microphoneControl : undefined}
            />
            <AudioToggleControl kind="speaker" control={speakerControl} />
          </div>
        </div>
        <p className="role-preview-notice">
          Microphone access requires an authorized speaking state. Controls remain unavailable until connected.
        </p>
        <CaptionsPanel captions={captions} />
        <TranscriptDownloadButtons downloads={transcriptDownloads} />
        <QaFileUpload {...(qaUpload ?? { canUpload: false })} />
        <div className="conversation-main__footer">
          <span>Preferred language: <strong>{languageLabel(language)}</strong></span>
          <span className="privacy-note">This preview does not change session permissions.</span>
        </div>
      </section>
    </main>
  );
}
