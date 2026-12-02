import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SessionEndedScreen } from './SessionEndedScreen';

describe('SessionEndedScreen', () => {
  it('shows the ended notice, optional title, and return action', () => {
    const onReturnHome = vi.fn();
    render(
      <SessionEndedScreen
        sessionTitle="Community town hall"
        onReturnHome={onReturnHome}
      />,
    );

    expect(screen.getByRole('heading', { name: 'This session has ended.' })).toBeInTheDocument();
    expect(screen.getByText('Community town hall')).toBeInTheDocument();
    expect(screen.getByText('The session is no longer active.')).toHaveAttribute('role', 'status');
    expect(screen.getByText(/transcript downloads are unavailable/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Return to Home' }));
    expect(onReturnHome).toHaveBeenCalledOnce();
  });
});
