import { render, screen } from '@testing-library/react';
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
});
