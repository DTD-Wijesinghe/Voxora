import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Caption } from '../types';
import { CaptionsPanel } from './CaptionsPanel';

const captions: Caption[] = [
  {
    id: 'older',
    occurredAt: 100,
    speakerName: 'Alex',
    kind: 'single',
    language: 'English',
    text: 'An older original sentence.',
    final: true,
    direction: 'source',
  },
  {
    id: 'newer',
    occurredAt: 200,
    speakerName: 'Amaya',
    kind: 'paired',
    original: { language: 'English', text: 'A new sentence.' },
    translated: { language: 'Spanish', text: 'Una frase nueva.' },
  },
];
const pairedCaption: Caption = {
  id: 'newer',
  occurredAt: 200,
  speakerName: 'Amaya',
  kind: 'paired',
  original: { language: 'English', text: 'A new sentence.' },
  translated: { language: 'Spanish', text: 'Una frase nueva.' },
};

describe('CaptionsPanel', () => {
  it('renders the newest completed sentence first', () => {
    const { container } = render(<CaptionsPanel captions={captions} />);
    const entries = Array.from(container.querySelectorAll('.caption-list--completed .caption-entry'));

    expect(entries.map((entry) => entry.getAttribute('data-caption-id'))).toEqual(['newer', 'older']);
  });

  it('deduplicates repeated captions with stable IDs and keeps the latest revision', () => {
    const repeatedCaptions: Caption[] = [
      ...captions,
      {
        id: 'newer',
        occurredAt: 250,
        speakerName: 'Amaya',
        kind: 'paired',
        original: { language: 'English', text: 'A revised sentence.' },
        translated: { language: 'Spanish', text: 'Una frase revisada.' },
      },
    ];
    const { container } = render(<CaptionsPanel captions={repeatedCaptions} />);
    const repeatedEntries = container.querySelectorAll('[data-caption-id="newer"]');

    expect(repeatedEntries).toHaveLength(1);
    expect(screen.getByText('A revised sentence.')).toBeInTheDocument();
    expect(screen.queryByText('A new sentence.')).not.toBeInTheDocument();
  });

  it('renders explicitly paired original and translated text together', () => {
    render(<CaptionsPanel captions={[pairedCaption]} />);
    const entry = screen.getByText('A new sentence.').closest('.caption-entry');

    expect(entry).not.toBeNull();
    expect(screen.getByText('Original')).toBeInTheDocument();
    expect(screen.getByText('Translation')).toBeInTheDocument();
    expect(screen.getByText('Una frase nueva.')).toBeInTheDocument();
  });

  it('keeps interim text separate and out of completed captions', () => {
    const interimCaption: Caption = {
      id: 'live-1',
      occurredAt: 300,
      speakerName: 'Alex',
      kind: 'single',
      language: 'English',
      text: 'This sentence is still being spoken',
      final: false,
      direction: 'source',
    };
    const { container } = render(<CaptionsPanel captions={[...captions, interimCaption]} />);

    expect(screen.getAllByText('Live / Interim')).toHaveLength(2);
    expect(screen.getByText('This sentence is still being spoken')).toBeInTheDocument();
    expect(container.querySelector('.caption-list--completed [data-caption-id="live-1"]')).toBeNull();
  });

  it('preserves long text without truncating it and shows an empty state', () => {
    const longSentence = 'A very long sentence that should wrap naturally '.repeat(20);
    const longCaption: Caption = {
      id: 'long',
      occurredAt: 400,
      speakerName: 'Alex',
      kind: 'single',
      language: 'English',
      text: longSentence,
      final: true,
      direction: 'source',
    };
    const { container, rerender } = render(<CaptionsPanel captions={[longCaption]} />);

    expect(container.querySelector('.caption-line__text')?.textContent).toBe(longSentence);

    rerender(<CaptionsPanel captions={[]} />);
    expect(screen.getByText(/completed original and translated sentences will appear here/i)).toBeInTheDocument();
  });
});
