/**
 * Turns Gemini's small transcript fragments into caption lines.
 *
 * Rules (see docs/contracts): fragments are appended to the current line, and
 * `final: true` closes it. Gemini never marks finality itself, so we decide:
 *   1. the model says `finished`            -> final
 *   2. the fragment ends a sentence         -> final (unless it is an abbreviation)
 *   3. nothing arrives for `silenceMs`      -> close the line with an empty final
 *      fragment, so a speaker who never uses punctuation still gets finished lines.
 */

// Latin, CJK, Devanagari danda (Hindi), Arabic/Urdu question mark and full stop, ellipsis.
const SENTENCE_END = /[.!?…。？！।॥؟۔]["'”’)\]]?\s*$/u;
// "Mr." or "e.g." followed by a name is not the end of a sentence.
const ABBREVIATION = /\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e)\.\s*$/i;

export interface SegmenterOptions {
  /** Forward a fragment. `final` closes the current caption line. */
  emit: (text: string, final: boolean) => void;
  /** Close an open line after this much silence. 0 disables. Default 1500. */
  silenceMs?: number;
}

export interface CaptionSegmenter {
  push(text: string, finished?: boolean): void;
  /** Close any open line now (call when the session ends). */
  flush(): void;
  /** Cancel timers without emitting anything. */
  dispose(): void;
}

export function isSentenceEnd(text: string): boolean {
  return SENTENCE_END.test(text) && !ABBREVIATION.test(text);
}

export function createCaptionSegmenter(options: SegmenterOptions): CaptionSegmenter {
  const silenceMs = options.silenceMs ?? 1500;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lineOpen = false;

  function cancelTimer(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
  }

  function closeLine(): void {
    cancelTimer();
    if (!lineOpen) return;
    lineOpen = false;
    options.emit('', true);
  }

  return {
    push(text, finished) {
      cancelTimer();
      const final = finished ?? isSentenceEnd(text);
      options.emit(text, final);
      lineOpen = !final;
      if (lineOpen && silenceMs > 0) timer = setTimeout(closeLine, silenceMs);
    },
    flush: closeLine,
    dispose() {
      cancelTimer();
      lineOpen = false;
    },
  };
}