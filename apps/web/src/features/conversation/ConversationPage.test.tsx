import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Session, SessionEndedEvent } from '@voxora/contracts';
import { ConversationPage } from './ConversationPage';

vi.mock('../audio/audio-session-controller', () => ({
  AudioSessionController: class {
    start() {
      return Promise.resolve();
    }

    stop() {}
  },
}));

const session: Session = {
  id: 'session-1',
  joinCode: 'VOXORA',
  status: 'live',
  participants: [],
  expiresAt: '2026-12-01T00:00:00.000Z',
};

describe('ConversationPage roles', () => {
  it('renders organizer input-only mode without attendee microphone controls', () => {
    render(
      <ConversationPage
        session={session}
        role="organizer"
        onLeave={vi.fn()}
      />,
    );

    expect(screen.getByText('Organizer · input only')).toBeInTheDocument();
    expect(screen.getByText(/Voice input only/i)).toBeInTheDocument();
  });

  it('does not expose organizer video media in the attendee interface', () => {
    const stream = { getTracks: () => [] } as unknown as MediaStream;
    render(
      <ConversationPage
        session={session}
        role="attendee"
        organizerVideo={{ status: 'active', stream }}
        onLeave={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText('Organizer video')).not.toBeInTheDocument();
    expect(screen.queryByText('Organizer video is not available.')).not.toBeInTheDocument();
  });

  it('does not expose upload permission through the development role preview', () => {
    const onUpload = vi.fn().mockResolvedValue(undefined);
    render(
      <ConversationPage
        session={session}
        onLeave={vi.fn()}
        qaUpload={{ canUpload: true, onUpload }}
      />,
    );

    expect(screen.getByLabelText('Select a Q&A file')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeDisabled();
    expect(onUpload).not.toHaveBeenCalled();
  });
});

describe('ConversationPage session lifecycle', () => {
  const endedEvent: SessionEndedEvent = {
    event: 'session.ended',
    version: 1,
    sessionId: 'session-1',
    timestamp: '2026-12-01T00:00:00.000Z',
    payload: {
      lifecycle: 'ended',
      endedByParticipantId: null,
      endedByRole: null,
      reason: 'completed',
    },
  };

  it('shows one accessible ended notification for repeated ended updates', () => {
    const onLeave = vi.fn();
    const { rerender } = render(
      <ConversationPage
        session={session}
        sessionTitle="Community town hall"
        sessionEndedEvent={endedEvent}
        onLeave={onLeave}
      />,
    );
    rerender(
      <ConversationPage
        session={session}
        sessionTitle="Community town hall"
        sessionEndedEvent={{ ...endedEvent }}
        onLeave={onLeave}
      />,
    );

    expect(screen.getByRole('heading', { name: 'This session has ended.' })).toBeInTheDocument();
    expect(screen.getByText('The session is no longer active.')).toHaveAttribute('role', 'status');
    fireEvent.click(screen.getByRole('button', { name: 'Return to Home' }));
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it('ignores a session-ended event for a different session', () => {
    render(
      <ConversationPage
        session={session}
        sessionEndedEvent={{ ...endedEvent, sessionId: 'another-session' }}
        onLeave={vi.fn()}
      />,
    );

    expect(screen.queryByRole('heading', { name: 'This session has ended.' })).not.toBeInTheDocument();
  });
});
