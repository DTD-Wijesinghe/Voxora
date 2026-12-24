import type { Caption } from '../../types';

export interface TranscriptUpdate {
  direction: 'source' | 'translated';
  text: string;
  final: boolean;
  speakerName: string;
  language: string;
}

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function mergeText(previous: string, next: string): string {
  const oldText = previous.trim();
  const newText = next.trim();
  if (!oldText) return newText;
  if (!newText) return oldText;
  if (newText.startsWith(oldText)) return newText;
  if (oldText.startsWith(newText)) return oldText;
  return `${oldText} ${newText}`.replace(/\s+/g, ' ');
}

function splitSentences(text: string): string[] {
  return text.match(/[^.!?。？！]+[.!?。？！]+|[^.!?。？！]+$/g)?.map((part) => part.trim()).filter(Boolean) ?? [];
}

/** Keeps interim provider fragments on one line and ignores duplicate final fragments. */
export function applyTranscriptUpdate(captions: Caption[], update: TranscriptUpdate): Caption[] {
  const text = update.text.trim();
  if (!text) return captions;
  const last = captions.at(-1);
  const lastSingle = last?.kind === 'single' ? last : undefined;
  if (lastSingle?.direction === update.direction) {
    if (lastSingle.final && update.final && normalize(lastSingle.text) === normalize(text)) return captions;
  }

  // Source and translated events can be interleaved. Do not require the
  // pending caption to be the global last item, otherwise a translated
  // interim card leaves the original interim card behind when its final text
  // arrives.
  const pendingIndex = captions.reduce((found, caption, index) =>
    caption.kind === 'single' && !caption.final && caption.direction === update.direction
      ? index
      : found,
  -1);
  if (pendingIndex >= 0) {
    const pending = captions[pendingIndex];
    if (!pending || pending.kind !== 'single') return captions;
    const merged: Caption = {
      ...pending,
        speakerName: update.speakerName,
        language: update.language,
        text: mergeText(pending.text, text),
        final: update.final,
    };
    return captions
      .filter((caption, index) =>
        !(caption.kind === 'single' && !caption.final && caption.direction === update.direction && index !== pendingIndex),
      )
      .map((caption, index) => (caption === pending ? merged : caption));
  }

  const parts = update.final ? splitSentences(text) : [text];
  const next = parts.map((part, index) => ({
    id: crypto.randomUUID(),
    occurredAt: Date.now() + index,
    kind: 'single' as const,
    speakerName: update.speakerName,
    language: update.language,
    text: part,
    final: update.final,
    direction: update.direction,
  }));
  return [...captions.slice(-19), ...next];
}
