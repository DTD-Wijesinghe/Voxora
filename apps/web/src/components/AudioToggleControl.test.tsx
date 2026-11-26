import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AudioToggleControl } from './AudioToggleControl';

describe('AudioToggleControl', () => {
  it('reports enabled and muted states and invokes independent callbacks', () => {
    const onMicrophoneToggle = vi.fn();
    const onSpeakerToggle = vi.fn();
    render(
      <>
        <AudioToggleControl
          kind="microphone"
          control={{ status: 'enabled', onToggle: onMicrophoneToggle }}
        />
        <AudioToggleControl
          kind="speaker"
          control={{ status: 'muted', onToggle: onSpeakerToggle }}
        />
      </>,
    );

    const microphone = screen.getByRole('button', { name: 'Turn off microphone' });
    const speaker = screen.getByRole('button', { name: 'Turn on speaker audio' });
    expect(microphone).toHaveAttribute('aria-pressed', 'true');
    expect(speaker).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(microphone);
    expect(onMicrophoneToggle).toHaveBeenCalledOnce();
    expect(onSpeakerToggle).not.toHaveBeenCalled();

    fireEvent.click(speaker);
    expect(onSpeakerToggle).toHaveBeenCalledOnce();
    expect(onMicrophoneToggle).toHaveBeenCalledOnce();
  });

  it.each([
    ['unavailable', 'Unavailable'],
    ['connecting', 'Connecting'],
    ['error', 'Error'],
  ] as const)('disables controls in the %s state', (status, label) => {
    const onToggle = vi.fn();
    render(<AudioToggleControl kind="microphone" control={{ status, onToggle }} />);

    expect(screen.getByRole('button', { name: `Microphone ${label.toLowerCase()}` })).toBeDisabled();
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('does not present a control as enabled without a callback', () => {
    render(<AudioToggleControl kind="speaker" control={{ status: 'enabled' }} />);

    expect(screen.getByRole('button', { name: 'Speaker audio unavailable' })).toBeDisabled();
    expect(screen.getByText('Audio connection not available yet.')).toBeInTheDocument();
  });
});
