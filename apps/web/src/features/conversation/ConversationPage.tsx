import { useEffect, useMemo, useRef, useState } from 'react';
import type { Session, SessionEndedEvent } from '@voxora/contracts';
import { BrandMark } from '../../components/BrandMark';
import { CaptionsPanel } from '../../components/CaptionsPanel';
import { QaFileUpload, type QaFileUploadProps } from '../../components/QaFileUpload';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ParticipantList } from '../../components/ParticipantList';
import { OrganizerVideoPanel, type OrganizerVideoSource } from '../../components/OrganizerVideoPanel';
import { SessionEndedScreen } from '../../components/SessionEndedScreen';
import { SessionStatus } from '../../components/SessionStatus';
import { TranscriptDownloadButtons, type TranscriptDownloadOptions } from '../../components/TranscriptDownloadButtons';
import { languageLabel } from '../../lib/languages';
import { leaveSession, updateLanguage } from '../../lib/api';
import { AudioSessionController, type AudioSessionDiagnostics } from '../audio/audio-session-controller';
import { createProposedAudioHandshake, encodeProposedInputAudio } from '../audio/audio-session-protocol-v1';
import { applyTranscriptUpdate } from './caption-utils';
import type { Caption, UiSessionStatus } from '../../types';

interface ConversationPageProps {
  session: Session;
  role?: 'organizer' | 'speaker' | 'attendee';
  onLeave: () => void;
  sessionTitle?: string;
  sessionEndedEvent?: SessionEndedEvent | null;
  transcriptDownloads?: TranscriptDownloadOptions;
  qaUpload?: QaFileUploadProps;
  organizerVideo?: OrganizerVideoSource;
  organizerDisplayName?: string;
}

const INITIAL_DIAGNOSTICS: AudioSessionDiagnostics['playback'] = {
  state: 'IDLE',
  queuedChunks: 0,
  droppedChunks: 0,
  playedChunks: 0,
  expectedSequence: null,
};

export function ConversationPage({
  session,
  role = 'attendee',
  onLeave,
  sessionTitle,
  sessionEndedEvent,
  transcriptDownloads,
  qaUpload,
  organizerVideo,
  organizerDisplayName,
}: ConversationPageProps) {
  const controller = useRef<AudioSessionController | null>(null);
  const [diagnostics, setDiagnostics] = useState<AudioSessionDiagnostics>({
    state: 'IDLE',
    connectionState: 'CLOSED',
    handshakeComplete: false,
    sentChunks: 0,
    receivedChunks: 0,
    droppedChunks: 0,
    playback: INITIAL_DIAGNOSTICS,
    error: null,
  });
  const hostParticipantId = `organizer-${session.id}`;
  const isHost = role === 'organizer';
  const isTwoWay = session.sessionType === 'two_way' || session.mode === 'personal_two_way';
  const canSpeak = isHost || role === 'speaker';
  const currentParticipant = isHost
    ? session.participants.find((participant) => participant.id === hostParticipantId)
    : session.participants.at(-1);
  const participantId = currentParticipant?.id ?? session.participants[0]?.id ?? session.id;
  const organizerName = organizerDisplayName
    ?? session.participants.find((participant) => participant.role === 'organizer')?.displayName
    ?? session.participants.find((participant) => participant.isHost)?.displayName;
  const [language, setLanguage] = useState(currentParticipant?.targetLanguage ?? 'en');
  const sessionMode = session.mode ?? 'mix';
  const audioSessionMode = sessionMode === 'sinhala' ? 'sinhala' : 'mix';
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [error, setError] = useState('');
  const sessionEnded = session.status === 'ended'
    || (sessionEndedEvent?.event === 'session.ended'
      && sessionEndedEvent.sessionId === session.id
      && sessionEndedEvent.payload.lifecycle === 'ended');
  const status: UiSessionStatus = diagnostics.state === 'ERROR'
    ? 'error'
    : diagnostics.state === 'CONNECTING' || diagnostics.state === 'AUTHENTICATING'
      ? 'reconnecting'
      : diagnostics.state === 'STOPPED' || diagnostics.state === 'IDLE'
        ? 'connecting'
        : diagnostics.state === 'MIC_MUTED'
          ? 'muted'
          : 'live';
  const listeningLanguage = isHost && !isTwoWay ? (session.sourceLanguage ?? 'si') : language;
  const websocketUrl = import.meta.env.VITE_AUDIO_WS_URL
    ?? `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/audio`;

  useEffect(() => {
    const nextController = new AudioSessionController({
      url: websocketUrl,
      encodeChunk: encodeProposedInputAudio,
      createHandshake: () => createProposedAudioHandshake({
        sessionId: session.id,
        participantId,
        targetLanguage: listeningLanguage,
        sourceLanguage: session.sourceLanguage ?? 'si',
        authentication: 'backend-required',
        sessionMode: audioSessionMode,
      }),
      playback: { sampleRate: 24_000, channelCount: 1, byteOrder: 'little-endian' },
      playbackEnabled: !isHost || isTwoWay,
      captureEnabled: canSpeak,
      onStateChange: setDiagnostics,
      onError: (audioError) => setError(audioError.message),
      onTranscript: (transcript) => setCaptions((current) => applyTranscriptUpdate(current, {
        ...transcript,
        speakerName: transcript.direction === 'translated' ? 'Translated voice' : (currentParticipant?.displayName ?? 'Speaker'),
        language: transcript.direction === 'translated' ? languageLabel(language) : 'Original',
      })),
    });
    controller.current = nextController;
    if (!canSpeak) void nextController.start().catch(() => undefined);
    return () => {
      nextController.stop();
      controller.current = null;
    };
  }, [session.id, participantId, websocketUrl, listeningLanguage, audioSessionMode, isHost, isTwoWay, canSpeak, language]);

  async function handleMicrophone() {
    if (!canSpeak) return;
    setError('');
    try {
      if (diagnostics.state === 'IDLE' || diagnostics.state === 'STOPPED' || diagnostics.state === 'ERROR') {
        await controller.current?.start();
      } else if (diagnostics.state === 'CAPTURING') {
        controller.current?.muteMicrophone();
      } else if (diagnostics.state === 'MIC_MUTED') {
        controller.current?.unmuteMicrophone();
      }
    } catch (audioError) {
      setError(audioError instanceof Error ? audioError.message : 'Unable to start live voice translation.');
    }
  }

  async function handleListening() {
    if (canSpeak) return;
    setError('');
    try {
      await controller.current?.start();
    } catch (audioError) {
      setError(audioError instanceof Error ? audioError.message : 'Unable to start live audio.');
    }
  }

  async function handleAttendeeAudio() {
    setError('');
    try {
      if (diagnostics.playback.state === 'MUTED') {
        controller.current?.unmuteSpeaker();
      } else if (diagnostics.state === 'LISTENING') {
        controller.current?.muteSpeaker();
      } else {
        await handleListening();
      }
    } catch (audioError) {
      setError(audioError instanceof Error ? audioError.message : 'Unable to change live audio.');
    }
  }

  async function handleLanguageChange(nextLanguage: string) {
    setLanguage(nextLanguage);
    await updateLanguage(session.id, nextLanguage);
  }

  async function handleLeave() {
    controller.current?.stop();
    if (!isHost) {
      try {
        await leaveSession(session.id, participantId);
      } catch {
        // The room may already be offline; still leave the UI.
      }
    }
    onLeave();
  }

  const micLabel = diagnostics.state === 'CAPTURING'
    ? 'Mute microphone'
    : diagnostics.state === 'MIC_MUTED'
      ? 'Unmute microphone'
      : 'Start live translation';
  const statusHeading = status === 'reconnecting'
    ? 'Connecting to live translation...'
    : status === 'error'
      ? 'Voice connection needs attention'
        : diagnostics.state === 'IDLE' || diagnostics.state === 'STOPPED'
        ? (canSpeak ? 'Ready to speak' : 'Ready to listen')
        : 'You’re live';
  const attendeeAudioOn = diagnostics.state === 'LISTENING' && diagnostics.playback.state !== 'MUTED';
  const attendeeAudioLabel = attendeeAudioOn ? 'Audio ON' : 'Audio OFF';
  const effectiveQaUpload = import.meta.env.DEV ? undefined : qaUpload;
  const effectiveTranscriptDownloads = useMemo<TranscriptDownloadOptions>(() => ({
    ...transcriptDownloads,
    txt: {
      status: 'available',
      onDownload: async () => {
        const finalCaptions = captions.filter((caption) => caption.kind === 'paired' || caption.final);
        const lines = [
          'BhashaX session transcript',
          `Session: ${session.joinCode}`,
          ...(sessionTitle ? [`Title: ${sessionTitle}`] : []),
          '',
        ];
        for (const caption of finalCaptions) {
          if (caption.kind === 'paired') {
            lines.push(`${caption.speakerName} | Original (${caption.original.language}): ${caption.original.text}`);
            lines.push(`${caption.speakerName} | Translation (${caption.translated.language}): ${caption.translated.text}`);
          } else {
            const label = caption.direction === 'source' ? 'Original' : 'Translation';
            lines.push(`${caption.speakerName} | ${label} (${caption.language}): ${caption.text}`);
          }
        }
        if (finalCaptions.length === 0) lines.push('No completed captions were recorded.');

        const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `bhashax-${session.joinCode.toLowerCase()}-transcript.txt`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      },
    },
  }), [captions, session.joinCode, sessionTitle, transcriptDownloads]);

  if (sessionEnded) {
    return (
      <SessionEndedScreen
        sessionTitle={sessionTitle}
        onReturnHome={onLeave}
        transcriptDownloads={effectiveTranscriptDownloads}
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
          <button type="button" onClick={() => navigator.clipboard?.writeText(session.joinCode)} aria-label="Copy session code">▣</button>
        </div>
        <div className="conversation-topbar__actions">
          <span className="mode-pill">{isTwoWay ? (canSpeak ? 'Two-way · speaker' : 'Two-way · listener') : isHost ? 'Organizer · input only' : sessionMode === 'sinhala' ? 'සිංහල input' : 'Mix / auto-detect'}</span>
          <SessionStatus status={status} />
          <button className="button button--danger button--small" type="button" onClick={() => void handleLeave()}>Leave</button>
        </div>
      </header>
      <main className="conversation-layout">
        <aside className="side-panel">
          <div className="side-panel__header">
            <span className="eyebrow">In this session</span>
            <h1>Conversation room</h1>
          </div>
          <ParticipantList participants={session.participants} />
          {isHost && !isTwoWay ? (
            <>
              <OrganizerVideoPanel displayName={organizerName} source={organizerVideo} />
              <div className="side-panel__tip">
                <span>✦</span>
                <p>Organizer mode sends your voice to attendees. Audio playback is disabled for this view.</p>
              </div>
            </>
          ) : (
            <>
              <div className="side-panel__section">
                <div className="section-heading"><h2>Your listening language</h2></div>
                <LanguageSelector value={language} onChange={handleLanguageChange} />
              </div>
              <div className="side-panel__tip">
                <span>✦</span>
                <p>{isTwoWay
                  ? 'Two-way mode lets approved communicators speak in turn. Your selected language controls the translated voice you hear.'
                  : sessionMode === 'sinhala'
                    ? 'Sinhala mode accepts Sinhala speech from the organizer. Your selected language controls the translated voice you hear.'
                    : 'Mix mode automatically detects the organizer’s spoken language and translates it into your selected language.'}</p>
              </div>
            </>
          )}
        </aside>
        <section className="conversation-main">
          <div className="conversation-main__header">
            <div>
              <span className="eyebrow">Live conversation</span>
              <h2>{statusHeading}</h2>
              <p className="audio-session-detail">{diagnostics.sentChunks} sent · {canSpeak ? (isTwoWay ? 'Two-way voice enabled' : 'Organizer input only') : `${diagnostics.receivedChunks} translated audio chunks`}</p>
            </div>
            {canSpeak ? (
              <div className="mic-control">
                <button className={`mic-button ${diagnostics.state === 'MIC_MUTED' ? 'mic-button--muted' : ''}`} type="button" onClick={() => void handleMicrophone()} aria-label={micLabel}>
                  {diagnostics.state === 'MIC_MUTED' ? '◌' : '⌁'}
                </button>
                <span>{diagnostics.state === 'CAPTURING' ? 'Microphone on' : diagnostics.state === 'MIC_MUTED' ? 'Microphone muted' : 'Start microphone'}</span>
              </div>
            ) : (
              <div className="mic-control audio-output-control">
                <span className="audio-output-icon" aria-hidden="true">◉</span>
                <span>{attendeeAudioOn ? 'Audio on · listening' : 'Audio off'}</span>
                <button className={`button button--ghost button--small audio-toggle ${attendeeAudioOn ? 'audio-toggle--on' : 'audio-toggle--off'}`} type="button" onClick={() => void handleAttendeeAudio()} aria-label={`Turn audio ${attendeeAudioOn ? 'off' : 'on'}`} aria-pressed={attendeeAudioOn}>
                  {attendeeAudioLabel}
                </button>
              </div>
            )}
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
              {!canSpeak && <button className="button button--ghost button--small" type="button" onClick={() => void handleAttendeeAudio()}>Retry live audio</button>}
            </p>
          )}
          <CaptionsPanel captions={captions} />
          <TranscriptDownloadButtons downloads={effectiveTranscriptDownloads} />
          <QaFileUpload {...(effectiveQaUpload ?? { canUpload: false })} />
          <div className="conversation-main__footer">
            {canSpeak
              ? <span className="audio-hint"><span className="audio-hint__dot" /> {isTwoWay ? 'Speak live · other participants receive your translation' : 'Voice input only · attendees receive translations'}</span>
              : <span className="audio-hint"><span className="audio-hint__dot" /> Listening in <strong>{languageLabel(language)}</strong></span>}
            <span className="privacy-note">Noise suppression and voice playback run in your browser. Audio is processed securely and not stored by default.</span>
          </div>
        </section>
      </main>
    </div>
  );
}
