import { describe, expect, it, vi } from 'vitest';
import type { TranslationEvent, TranslationProvider } from '@voxora/contracts';
import { createLanguageFanout } from './fanout.js';

function fakeProvider() {
  const sessions: Array<{ language: string; emit: (event: TranslationEvent) => void; sendAudio: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }> = [];
  const provider: TranslationProvider = {
    start: vi.fn(async ({ targetLanguage, onEvent }) => {
      const session = { language: targetLanguage, emit: onEvent, sendAudio: vi.fn(async () => {}), close: vi.fn(async () => {}) };
      sessions.push(session);
      return session;
    }),
  };
  return { provider, sessions };
}

describe('createLanguageFanout', () => {
  it('shares providers by language and sends audio to each language', async () => {
    const { provider, sessions } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await Promise.all([
      fanout.addListener({ id: 'one', language: 'en', onEvent: () => {} }),
      fanout.addListener({ id: 'two', language: 'en', onEvent: () => {} }),
      fanout.addListener({ id: 'three', language: 'ta', onEvent: () => {} }),
    ]);
    expect(sessions).toHaveLength(2);
    await fanout.sendAudio(new ArrayBuffer(4));
    for (const session of sessions) expect(session.sendAudio).toHaveBeenCalledTimes(1);
  });

  it('routes translated events to one language and source text once', async () => {
    const { provider, sessions } = fakeProvider();
    const source = vi.fn();
    const english = vi.fn();
    const tamil = vi.fn();
    const fanout = createLanguageFanout(provider, { onSourceEvent: source });
    await fanout.addListener({ id: 'en', language: 'en', onEvent: english });
    await fanout.addListener({ id: 'ta', language: 'ta', onEvent: tamil });
    const original: TranslationEvent = { type: 'input_transcript', text: 'Hello', final: true };
    sessions[0]!.emit(original);
    sessions[1]!.emit({ type: 'output_transcript', text: 'வணக்கம்', final: true });
    expect(source).toHaveBeenCalledTimes(1);
    expect(english).toHaveBeenCalledWith(original);
    expect(tamil).toHaveBeenCalledWith(expect.objectContaining({ type: 'output_transcript' }));
    expect(english).not.toHaveBeenCalledWith(expect.objectContaining({ text: 'வணக்கம்' }));
  });

  it('closes a language session after its last listener leaves', async () => {
    const { provider, sessions } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await fanout.addListener({ id: 'one', language: 'en', onEvent: () => {} });
    await fanout.addListener({ id: 'two', language: 'en', onEvent: () => {} });
    await fanout.removeListener('one');
    expect(sessions[0]!.close).not.toHaveBeenCalled();
    await fanout.removeListener('two');
    expect(sessions[0]!.close).toHaveBeenCalledTimes(1);
  });
});
