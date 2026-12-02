import { describe, expect, it, vi } from 'vitest';
import type { TranslationEvent, TranslationProvider } from '@voxora/contracts';
import { createLanguageFanout } from './fanout.js';

/** Fake provider: every start() opens a fake translation session we can drive from the test. */
function fakeProvider() {
  const sessions: {
    language: string;
    emit: (event: TranslationEvent) => void;
    sendAudio: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  }[] = [];
  const start = vi.fn(async ({ targetLanguage, onEvent }: Parameters<TranslationProvider['start']>[0]) => {
    const session = {
      language: targetLanguage,
      emit: onEvent,
      sendAudio: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    };
    sessions.push(session);
    return { sendAudio: session.sendAudio, close: session.close };
  });
  const provider: TranslationProvider = { start };
  const session = (language: string) => {
    const found = sessions.find((s) => s.language === language);
    if (!found) throw new Error(`no session for ${language}`);
    return found;
  };
  return { provider, start, sessions, session };
}

function listener(id: string, language: string) {
  const events: TranslationEvent[] = [];
  return { id, language, events, onEvent: (e: TranslationEvent) => events.push(e) };
}

const audio = (sequence: number): TranslationEvent => ({ type: 'audio', pcm16: new ArrayBuffer(2), sequence, sampleRate: 24_000 });

describe('createLanguageFanout', () => {
  it('starts one session per distinct language, not per listener', async () => {
    const { provider, start } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await fanout.addListener(listener('a', 'en'));
    await fanout.addListener(listener('b', 'en'));
    await fanout.addListener(listener('c', 'ta'));
    expect(start).toHaveBeenCalledTimes(2);
    expect(fanout.activeLanguages()).toEqual(['en', 'ta']);
  });

  it('shares one start when two listeners of a new language join at the same time', async () => {
    const { provider, start } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await Promise.all([fanout.addListener(listener('a', 'en')), fanout.addListener(listener('b', 'en'))]);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('sends the speaker audio to every language session', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await fanout.addListener(listener('a', 'en'));
    await fanout.addListener(listener('c', 'ta'));
    await fanout.sendAudio(new Uint8Array([1, 2, 3, 4]).buffer);
    expect(session('en').sendAudio).toHaveBeenCalledTimes(1);
    expect(session('ta').sendAudio).toHaveBeenCalledTimes(1);
  });

  it('delivers translated captions and voice only to listeners of that language', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    const en = listener('a', 'en');
    const ta = listener('c', 'ta');
    await fanout.addListener(en);
    await fanout.addListener(ta);
    session('en').emit({ type: 'output_transcript', text: 'Hello', final: true });
    session('en').emit(audio(0));
    session('ta').emit({ type: 'output_transcript', text: 'வணக்கம்', final: true });
    expect(en.events.map((e) => e.type)).toEqual(['output_transcript', 'audio']);
    expect(ta.events).toEqual([{ type: 'output_transcript', text: 'வணக்கம்', final: true }]);
  });

  it('shows the original-language transcript once to everyone', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    const en = listener('a', 'en');
    const ta = listener('c', 'ta');
    await fanout.addListener(en);
    await fanout.addListener(ta);
    const original: TranslationEvent = { type: 'input_transcript', text: 'ආයුබෝවන්', final: true };
    session('en').emit(original);
    session('ta').emit(original);
    expect(en.events).toEqual([original]);
    expect(ta.events).toEqual([original]);
  });

  it('closes a language session only when its last listener leaves', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await fanout.addListener(listener('a', 'en'));
    await fanout.addListener(listener('b', 'en'));
    await fanout.removeListener('a');
    expect(session('en').close).not.toHaveBeenCalled();
    await fanout.removeListener('b');
    expect(session('en').close).toHaveBeenCalledTimes(1);
    expect(fanout.activeLanguages()).toEqual([]);
  });

  it('keeps forwarding the original transcript after the oldest session closes', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    const ta = listener('c', 'ta');
    await fanout.addListener(listener('a', 'en'));
    await fanout.addListener(ta);
    await fanout.removeListener('a');
    const original: TranslationEvent = { type: 'input_transcript', text: 'Hi', final: true };
    session('ta').emit(original);
    expect(ta.events).toEqual([original]);
  });

  it('moves a participant who changes language', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    const first = listener('a', 'en');
    await fanout.addListener(first);
    const second = listener('a', 'ta');
    await fanout.addListener(second);
    expect(session('en').close).toHaveBeenCalled();
    expect(fanout.activeLanguages()).toEqual(['ta']);
    session('ta').emit(audio(0));
    expect(second.events).toHaveLength(1);
  });

  it('rejects when a session cannot start, and a later join tries again', async () => {
    const { provider, start } = fakeProvider();
    start.mockRejectedValueOnce(new Error('unavailable'));
    const fanout = createLanguageFanout(provider);
    await expect(fanout.addListener(listener('a', 'en'))).rejects.toThrow('unavailable');
    expect(fanout.activeLanguages()).toEqual([]);
    await fanout.addListener(listener('a', 'en'));
    expect(start).toHaveBeenCalledTimes(2);
    expect(fanout.activeLanguages()).toEqual(['en']);
  });

  it('keeps other languages working when one language session rejects audio', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await fanout.addListener(listener('a', 'en'));
    await fanout.addListener(listener('c', 'ta'));
    session('en').sendAudio.mockRejectedValueOnce(new Error('closed'));
    await expect(fanout.sendAudio(new ArrayBuffer(4))).resolves.toBeUndefined();
    expect(session('ta').sendAudio).toHaveBeenCalledTimes(1);
  });

  it('keeps delivering to others when one listener throws', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    const healthy = listener('b', 'en');
    await fanout.addListener({ id: 'a', language: 'en', onEvent: () => { throw new Error('boom'); } });
    await fanout.addListener(healthy);
    session('en').emit(audio(0));
    expect(healthy.events).toHaveLength(1);
  });

  it('closes every session and refuses new listeners after close', async () => {
    const { provider, session } = fakeProvider();
    const fanout = createLanguageFanout(provider);
    await fanout.addListener(listener('a', 'en'));
    await fanout.addListener(listener('c', 'ta'));
    await fanout.close();
    expect(session('en').close).toHaveBeenCalled();
    expect(session('ta').close).toHaveBeenCalled();
    await expect(fanout.addListener(listener('d', 'en'))).rejects.toThrow();
  });
});