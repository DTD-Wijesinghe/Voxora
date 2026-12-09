import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OrganizerVideoPanel, type OrganizerVideoSource } from './OrganizerVideoPanel';

const attachedStreams = new WeakMap<HTMLMediaElement, MediaProvider | null>();
const srcObjectDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject');

beforeEach(() => {
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    configurable: true,
    get(this: HTMLMediaElement) {
      return attachedStreams.get(this) ?? null;
    },
    set(this: HTMLMediaElement, stream: MediaProvider | null) {
      attachedStreams.set(this, stream);
    },
  });
});

afterEach(() => {
  if (srcObjectDescriptor) {
    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', srcObjectDescriptor);
  } else {
    Reflect.deleteProperty(HTMLMediaElement.prototype, 'srcObject');
  }
});

function createStream() {
  const listeners = new Set<EventListenerOrEventListenerObject>();
  const track = {
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => listeners.add(listener),
    removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => listeners.delete(listener),
  } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
  } as unknown as MediaStream;
  return {
    stream,
    endTrack: () => {
      for (const listener of listeners) {
        if (typeof listener === 'function') listener(new Event('ended'));
        else listener.handleEvent(new Event('ended'));
      }
    },
  };
}

describe('OrganizerVideoPanel', () => {
  it('shows the unavailable placeholder when no source is supplied', () => {
    render(<OrganizerVideoPanel />);

    expect(screen.getByRole('status')).toHaveTextContent('Organizer video is not available.');
    expect(document.querySelector('video')).toBeNull();
  });

  it('shows a loading state while the supplied video stream is starting', () => {
    const { stream } = createStream();
    const source: OrganizerVideoSource = { status: 'loading', stream };
    render(<OrganizerVideoPanel source={source} />);

    expect(screen.getByRole('status')).toHaveTextContent('Organizer video is loading');
    expect(document.querySelector('video')).not.toBeNull();
  });

  it('attaches the supplied stream and displays the organizer name when active', () => {
    const { stream } = createStream();
    const source: OrganizerVideoSource = { status: 'active', stream };
    const { container, rerender } = render(
      <OrganizerVideoPanel displayName="Amaya" source={source} />,
    );
    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video?.srcObject).toBe(stream);
    expect(screen.getByRole('heading', { name: 'Amaya' })).toBeInTheDocument();

    fireEvent.playing(video as HTMLVideoElement);

    expect(screen.queryByText('Organizer video is loading…')).not.toBeInTheDocument();
    expect(video).toHaveAttribute('aria-label', 'Amaya video');

    rerender(<OrganizerVideoPanel displayName="Amaya" />);
    expect(video?.srcObject).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Organizer video is not available.');
  });

  it('shows supplied errors accessibly', () => {
    render(
      <OrganizerVideoPanel source={{ status: 'error', message: 'Video source failed.' }} />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Video source failed.');
  });

  it('returns to unavailable if the supplied stream ends', () => {
    const { stream, endTrack } = createStream();
    render(<OrganizerVideoPanel source={{ status: 'active', stream }} />);

    act(() => endTrack());

    expect(screen.getByRole('status')).toHaveTextContent('Organizer video is not available.');
  });
});
