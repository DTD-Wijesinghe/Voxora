import type { InputMode, LanguageCode, SessionMode, TranslationEvent, TranslationProvider } from '@voxora/contracts';

type ProviderSession = Awaited<ReturnType<TranslationProvider['start']>>;

export interface FanoutListener {
  id: string;
  language: LanguageCode;
  onEvent: (event: TranslationEvent) => void;
}

export interface LanguageFanoutOptions {
  sourceLanguage?: LanguageCode;
  sessionMode?: SessionMode;
  inputMode?: InputMode;
  onSourceEvent?: (event: Extract<TranslationEvent, { type: 'input_transcript' }>) => void;
}

export interface LanguageFanout {
  addListener(listener: FanoutListener): Promise<void>;
  removeListener(id: string): Promise<void>;
  sendAudio(pcm16: ArrayBuffer): Promise<void>;
  activeLanguages(): LanguageCode[];
  close(): Promise<void>;
}

interface LanguageEntry {
  language: LanguageCode;
  listeners: Map<string, FanoutListener>;
  ready: Promise<ProviderSession>;
}

/** Shares one translation provider session between all listeners of a language. */
export function createLanguageFanout(
  provider: TranslationProvider,
  options: LanguageFanoutOptions = {},
): LanguageFanout {
  const entries = new Map<LanguageCode, LanguageEntry>();
  const listenerLanguage = new Map<string, LanguageCode>();
  let closed = false;

  function deliver(listeners: Iterable<FanoutListener>, event: TranslationEvent): void {
    for (const listener of [...listeners]) {
      try {
        listener.onEvent(event);
      } catch {
        // An unavailable socket must not interrupt other listeners.
      }
    }
  }

  function route(entry: LanguageEntry, event: TranslationEvent): void {
    if (event.type === 'input_transcript') {
      // The source transcript is shared once by the oldest language session.
      if (entries.values().next().value === entry) options.onSourceEvent?.(event);
      deliver(entry.listeners.values(), event);
      return;
    }
    deliver(entry.listeners.values(), event);
  }

  async function closeEntry(entry: LanguageEntry): Promise<void> {
    try {
      await (await entry.ready).close();
    } catch {
      // A failed start is already closed from the fan-out's perspective.
    }
  }

  async function removeListener(id: string): Promise<void> {
    const language = listenerLanguage.get(id);
    if (language === undefined) return;
    listenerLanguage.delete(id);
    const entry = entries.get(language);
    if (!entry) return;
    entry.listeners.delete(id);
    if (entry.listeners.size === 0) {
      entries.delete(language);
      await closeEntry(entry);
    }
  }

  async function addListener(listener: FanoutListener): Promise<void> {
    if (closed) throw new Error('The language fan-out is closed.');
    if (listenerLanguage.has(listener.id)) await removeListener(listener.id);

    let entry = entries.get(listener.language);
    if (!entry) {
      const created = {
        language: listener.language,
        listeners: new Map<string, FanoutListener>(),
        ready: undefined as unknown as Promise<ProviderSession>,
      } satisfies LanguageEntry;
      entries.set(listener.language, created);
      created.ready = provider.start({
        targetLanguage: listener.language,
        sourceLanguage: options.sourceLanguage,
        sessionMode: options.sessionMode,
        inputMode: options.inputMode,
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
      if (entry.listeners.size === 0 && entries.get(listener.language) === entry) entries.delete(listener.language);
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
    const active = [...entries.values()];
    entries.clear();
    listenerLanguage.clear();
    await Promise.allSettled(active.map(closeEntry));
  }

  return { addListener, removeListener, sendAudio, activeLanguages: () => [...entries.keys()], close };
}
