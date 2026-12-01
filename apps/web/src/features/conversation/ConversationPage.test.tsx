import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Session, SessionEndedEvent } from '@voxora/contracts';
import { ConversationPage } from './ConversationPage';

const session: Session = {
  id: 'session-1',
  joinCode: 'VOXORA',
  status: 'live',
  participants: [],
  expiresAt: '2026-12-01T00:00:00.000Z',
};

describe('ConversationPage audio bindings', () => {
  it('does not let the development role preview enable audio controls', () => {
    const onMicrophoneToggle = vi.fn();
    const onSpeakerToggle = vi.fn();
    render(
      <ConversationPage
        session={session}
        onLeave={vi.fn()}
        audioControls={{
          microphone: { status: 'enabled', onToggle: onMicrophoneToggle },
          speaker: { status: 'enabled', onToggle: onSpeakerToggle },
        }}
      />,
    );

    expect(screen.getByRole('button', { name: 'Microphone unavailable' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Speaker audio unavailable' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/development-only role preview/i), {
      target: { value: 'attendee' },
    });
    expect(screen.getByRole('button', { name: 'Microphone unavailable' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Microphone unavailable' }));
    fireEvent.click(screen.getByRole('button', { name: 'Speaker audio unavailable' }));
    expect(onMicrophoneToggle).not.toHaveBeenCalled();
    expect(onSpeakerToggle).not.toHaveBeenCalled();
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
