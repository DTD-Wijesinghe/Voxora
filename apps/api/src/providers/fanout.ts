import type { LanguageCode, TranslationEvent, TranslationProvider } from '@voxora/contracts';

type ProviderSession = Awaited<ReturnType<TranslationProvider['start']>>;

export interface FanoutListener {
  /** Unique per participant. */
  id: string;
  /** The language this participant wants to read and hear. */
  language: LanguageCode;
  onEvent: (event: TranslationEvent) => void;
}

export interface LanguageFanout {
  /** Starts a translation session for the listener's language if none exists yet. */
  addListener(listener: FanoutListener): Promise<void>;
  /** Closes that language's session when its last listener leaves. */
  removeListener(id: string): Promise<void>;
  /** Sends one speaker's audio to every active language session. */
  sendAudio(pcm16: ArrayBuffer): Promise<void>;
  /** Languages that currently have a translation session. */
  activeLanguages(): LanguageCode[];
  close(): Promise<void>;
}

interface LanguageEntry {
  language: LanguageCode;
  listeners: Map<string, FanoutListener>;
  ready: Promise<ProviderSession>;
}

/**
 * One speaker, many listeners, many languages.
 *
 * A provider session translates one speaker's audio into ONE language, so a large
 * session needs one provider session per distinct language, not one per listener.
 * Listeners who chose the same language share a session.
 *
 * Every language session also reports the original-language transcript. To avoid
 * showing it once per language, only the oldest active session forwards it, and
 * it goes to every listener.
 */
export function createLanguageFanout(provider: TranslationProvider): LanguageFanout {
  const entries = new Map<LanguageCode, LanguageEntry>(); // insertion order = age
  const listenerLanguage = new Map<string, LanguageCode>();
  let closed = false;

  function deliver(listeners: Iterable<FanoutListener>, event: TranslationEvent): void {
    for (const listener of [...listeners]) {
      try {
        listener.onEvent(event);
      } catch {
        // One broken listener must not stop the others.
      }
    }
  }

  function allListeners(): FanoutListener[] {
    return [...entries.values()].flatMap((entry) => [...entry.listeners.values()]);
  }

  function route(entry: LanguageEntry, event: TranslationEvent): void {
    if (event.type === 'input_transcript') {
      const oldest = entries.values().next().value;
      if (oldest === entry) deliver(allListeners(), event);
      return;
    }
    deliver(entry.listeners.values(), event);
  }

  async function closeEntry(entry: LanguageEntry): Promise<void> {
    try {
      await (await entry.ready).close();
    } catch {
      // The session never started or is already closed.
    }
  }

  async function removeListener(id: string): Promise<void> {
    const language = listenerLanguage.get(id);
    if (language === undefined) return;
    listenerLanguage.delete(id);
    const entry = entries.get(language);
    if (!entry) return;
    entry.listeners.delete(id);
    if (entry.listeners.size > 0) return;
    entries.delete(language);
    await closeEntry(entry);
  }

  async function addListener(listener: FanoutListener): Promise<void> {
    if (closed) throw new Error('The fan-out is closed.');
    // A participant who changes language leaves the old one first.
    if (listenerLanguage.has(listener.id)) await removeListener(listener.id);

    let entry = entries.get(listener.language);
    if (!entry) {
      const created: LanguageEntry = {
        language: listener.language,
        listeners: new Map(),
        ready: undefined as unknown as Promise<ProviderSession>,
      };
      entries.set(listener.language, created); // registered before start so early events route
      created.ready = provider.start({
        targetLanguage: listener.language,
        onEvent: (event) => route(created, event),
      });
      entry = created;
    }

    entry.listeners.set(listener.id, listener);
    listenerLanguage.set(listener.id, listener.language);
    try {
      await entry.ready;
    } catch (error) {
      listenerLanguage.delete(listener.id);
      entry.listeners.delete(listener.id);
      if (entry.listeners.size === 0 && entries.get(listener.language) === entry) {
        entries.delete(listener.language); // a later add may try again
      }
      throw error;
    }
  }

  async function sendAudio(pcm16: ArrayBuffer): Promise<void> {
    if (closed) return;
    await Promise.allSettled(
      [...entries.values()].map(async (entry) => (await entry.ready).sendAudio(pcm16.slice(0))),
    );
  }

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    const all = [...entries.values()];
    entries.clear();
    listenerLanguage.clear();
    await Promise.allSettled(all.map(closeEntry));
  }

  return { addListener, removeListener, sendAudio, activeLanguages: () => [...entries.keys()], close };
}