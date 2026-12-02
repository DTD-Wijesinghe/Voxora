import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Session } from '@voxora/contracts';
import {
  AttendeeConversationView,
  OrganizerConversationView,
  SpeakerConversationView,
} from './ConversationRoleViews';

const session: Session = {
  id: 'session-1',
  joinCode: 'VOXORA',
  status: 'live',
  participants: [
    {
      id: 'participant-1',
      displayName: 'Alex',
      targetLanguage: 'en',
      isHost: true,
    },
  ],
  expiresAt: '2026-12-01T00:00:00.000Z',
};

const sharedProps = {
  session,
  captions: [],
  language: 'en',
  onLanguageChange: vi.fn(),
};

describe('conversation role previews', () => {
  it('shows organizer session information, participants, captions, and disabled placeholders', () => {
    render(<OrganizerConversationView {...sharedProps} />);

    expect(screen.getByText('VOXORA')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Participants' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Live captions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage participants' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'End session' })).toBeDisabled();
  });

  it('keeps the speaker microphone control unavailable without an audio binding', () => {
    render(
      <SpeakerConversationView
        {...sharedProps}
        status="live"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Microphone unavailable' }));

    expect(screen.getByRole('heading', { name: 'Live captions' })).toBeInTheDocument();
    expect(screen.getAllByText('Audio connection not available yet.')).toHaveLength(2);
  });

  it('marks attendee speaker audio controls as unavailable', () => {
    render(<AttendeeConversationView {...sharedProps} status="live" />);

    expect(screen.getByText('Listening status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Microphone unavailable' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Speaker audio unavailable' })).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'Live captions' })).toBeInTheDocument();
  });

  it('requires explicit authorized speaking state to expose the attendee microphone callback', () => {
    const onToggleMicrophone = vi.fn();
    render(
      <AttendeeConversationView
        {...sharedProps}
        status="live"
        microphoneAuthorized
        microphoneControl={{ status: 'muted', onToggle: onToggleMicrophone }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    expect(onToggleMicrophone).toHaveBeenCalledOnce();
  });

  it('accepts explicit parent upload permission in a role view', () => {
    const onUpload = vi.fn().mockResolvedValue(undefined);
    render(
      <OrganizerConversationView
        {...sharedProps}
        qaUpload={{ canUpload: true, onUpload }}
      />,
    );

    expect(screen.getByLabelText('Select a Q&A file')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Upload file' })).toBeDisabled();
  });
});
