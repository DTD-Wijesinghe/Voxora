import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCaptionSegmenter, isSentenceEnd } from './caption-segmenter.js';

describe('isSentenceEnd', () => {
  it.each(['Hello there.', 'Really?', 'Stop!', 'He said "go."', 'मैं ठीक हूँ।', 'كيف حالك؟'])(
    'treats "%s" as a sentence end',
    (text) => expect(isSentenceEnd(text)).toBe(true),
  );

  it.each(['hello there', 'I met Dr.', 'for example e.g.'])('does not end on "%s"', (text) =>
    expect(isSentenceEnd(text)).toBe(false),
  );
});

describe('createCaptionSegmenter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(silenceMs = 1000) {
    const events: Array<[string, boolean]> = [];
    const segmenter = createCaptionSegmenter({ emit: (t, f) => events.push([t, f]), silenceMs });
    return { events, segmenter };
  }

  it('keeps a line open until the sentence ends', () => {
    const { events, segmenter } = setup();
    segmenter.push('hello ');
    segmenter.push('world.');
    expect(events).toEqual([
      ['hello ', false],
      ['world.', true],
    ]);
  });

  it('respects the model saying a fragment is finished', () => {
    const { events, segmenter } = setup();
    segmenter.push('no punctuation', true);
    expect(events).toEqual([['no punctuation', true]]);
  });

  it('closes a line after silence when there is no punctuation', () => {
    const { events, segmenter } = setup(1000);
    segmenter.push('no punctuation here');
    vi.advanceTimersByTime(1000);
    expect(events).toEqual([
      ['no punctuation here', false],
      ['', true],
    ]);
  });

  it('restarts the silence timer when a new fragment arrives', () => {
    const { events, segmenter } = setup(1000);
    segmenter.push('one ');
    vi.advanceTimersByTime(800);
    segmenter.push('two');
    vi.advanceTimersByTime(800);
    expect(events.filter(([, final]) => final)).toHaveLength(0);
    vi.advanceTimersByTime(300);
    expect(events.filter(([, final]) => final)).toHaveLength(1);
  });

  it('does not emit an extra final after a sentence already closed the line', () => {
    const { events, segmenter } = setup(1000);
    segmenter.push('done.');
    vi.advanceTimersByTime(5000);
    expect(events).toEqual([['done.', true]]);
  });

  it('flush closes an open line once and only once', () => {
    const { events, segmenter } = setup();
    segmenter.push('half');
    segmenter.flush();
    segmenter.flush();
    expect(events).toEqual([
      ['half', false],
      ['', true],
    ]);
  });

  it('dispose cancels the timer without emitting', () => {
    const { events, segmenter } = setup(1000);
    segmenter.push('half');
    segmenter.dispose();
    vi.advanceTimersByTime(5000);
    expect(events).toEqual([['half', false]]);
  });
});
