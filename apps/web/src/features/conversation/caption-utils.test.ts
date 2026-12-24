import { describe, expect, it } from 'vitest';
import { applyTranscriptUpdate } from './caption-utils';

describe('applyTranscriptUpdate', () => {
  it('keeps interim source fragments on one line and finalizes that line', () => {
    let captions = applyTranscriptUpdate([], { direction: 'source', text: 'Good', final: false, speakerName: 'Organizer', language: 'Original' });
    captions = applyTranscriptUpdate(captions, { direction: 'source', text: 'Good morning everyone', final: false, speakerName: 'Organizer', language: 'Original' });
    captions = applyTranscriptUpdate(captions, { direction: 'source', text: 'Good morning everyone.', final: true, speakerName: 'Organizer', language: 'Original' });
    expect(captions).toHaveLength(1);
    expect(captions[0]).toMatchObject({ text: 'Good morning everyone.', final: true });
  });

  it('promotes an interleaved original interim caption instead of duplicating it', () => {
    let captions = applyTranscriptUpdate([], {
      direction: 'source',
      text: 'ආයුබෝවන්',
      final: false,
      speakerName: 'Organizer',
      language: 'Original',
    });
    captions = applyTranscriptUpdate(captions, {
      direction: 'translated',
      text: 'Hello',
      final: false,
      speakerName: 'Translated voice',
      language: 'English',
    });
    captions = applyTranscriptUpdate(captions, {
      direction: 'source',
      text: 'ආයුබෝවන් සියලු දෙනාටම.',
      final: true,
      speakerName: 'Organizer',
      language: 'Original',
    });

    const sourceCaptions = captions.filter((caption) => caption.kind === 'single' && caption.direction === 'source');
    expect(sourceCaptions).toHaveLength(1);
    expect(sourceCaptions[0]).toMatchObject({
      text: 'ආයුබෝවන් සියලු දෙනාටම.',
      final: true,
    });
  });

  it('does not add a duplicate final line', () => {
    let captions = applyTranscriptUpdate([], { direction: 'source', text: 'Hello.', final: true, speakerName: 'Organizer', language: 'Original' });
    captions = applyTranscriptUpdate(captions, { direction: 'source', text: 'Hello.', final: true, speakerName: 'Organizer', language: 'Original' });
    expect(captions).toHaveLength(1);
  });

  it('starts a new line for a new sentence', () => {
    let captions = applyTranscriptUpdate([], { direction: 'source', text: 'First sentence.', final: true, speakerName: 'Organizer', language: 'Original' });
    captions = applyTranscriptUpdate(captions, { direction: 'source', text: 'Second sentence.', final: true, speakerName: 'Organizer', language: 'Original' });
    expect(captions.filter((caption) => caption.kind === 'single').map((caption) => caption.text)).toEqual(['First sentence.', 'Second sentence.']);
  });

  it('splits multiple completed sentences into separate lines', () => {
    const captions = applyTranscriptUpdate([], {
      direction: 'source',
      text: 'First sentence. Second sentence? Third sentence!',
      final: true,
      speakerName: 'Organizer',
      language: 'Original',
    });
    expect(captions.filter((caption) => caption.kind === 'single').map((caption) => caption.text)).toEqual([
      'First sentence.',
      'Second sentence?',
      'Third sentence!',
    ]);
  });
});
