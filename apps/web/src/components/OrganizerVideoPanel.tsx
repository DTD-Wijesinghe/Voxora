import { useEffect, useRef, useState } from 'react';

export type OrganizerVideoSource =
  | { status: 'loading' | 'active'; stream: MediaStream }
  | { status: 'error'; message: string };

interface OrganizerVideoPanelProps {
  displayName?: string;
  source?: OrganizerVideoSource;
}

type VideoPresentationState = 'loading' | 'active' | 'unavailable' | 'error';

function initialState(source: OrganizerVideoSource | undefined): VideoPresentationState {
  if (!source) return 'unavailable';
  return source.status === 'error' ? 'error' : 'loading';
}

export function OrganizerVideoPanel({
  displayName,
  source,
}: OrganizerVideoPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<VideoPresentationState>(() => initialState(source));
  const sourceStatus = source?.status;
  const sourceStream = source && source.status !== 'error' ? source.stream : undefined;
  const sourceError = source?.status === 'error' ? source.message : undefined;

  useEffect(() => {
    setState(sourceStatus === 'error' ? 'error' : sourceStream ? 'loading' : 'unavailable');
    const video = videoRef.current;
    if (!video) return;

    if (!sourceStream) {
      video.srcObject = null;
      return;
    }

    const stream = sourceStream;
    const handleTrackEnded = () => {
      video.srcObject = null;
      setState('unavailable');
    };
    video.srcObject = stream;
    const tracks = stream.getTracks();
    tracks.forEach((track) => track.addEventListener('ended', handleTrackEnded));

    return () => {
      tracks.forEach((track) => track.removeEventListener('ended', handleTrackEnded));
      if (video.srcObject === stream) video.srcObject = null;
    };
  }, [sourceStatus, sourceStream]);

  const errorMessage = sourceError
    ? sourceError
    : 'Organizer video could not be displayed.';

  return (
    <section className="organizer-video-panel" aria-labelledby="organizer-video-title">
      <div className="organizer-video-panel__header">
        <div>
          <span className="eyebrow">Organizer</span>
          <h2 id="organizer-video-title">{displayName || 'Organizer video'}</h2>
        </div>
      </div>
      <div className="organizer-video-panel__frame">
        {source && source.status !== 'error' && (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label={displayName ? `${displayName} video` : 'Organizer video'}
            onPlaying={() => setState('active')}
            onError={() => setState('error')}
          />
        )}
        {state === 'loading' && (
          <p className="organizer-video-panel__message" role="status">
            Organizer video is loading…
          </p>
        )}
        {state === 'unavailable' && (
          <p className="organizer-video-panel__message" role="status">
            Organizer video is not available.
          </p>
        )}
        {state === 'error' && (
          <p className="organizer-video-panel__message" role="alert">
            {errorMessage}
          </p>
        )}
      </div>
    </section>
  );
}
