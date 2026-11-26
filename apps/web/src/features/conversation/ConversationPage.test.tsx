import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Session } from '@voxora/contracts';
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
});
