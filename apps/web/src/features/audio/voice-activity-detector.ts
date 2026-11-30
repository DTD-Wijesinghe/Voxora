/**
 * Voice Activity Detector (VAD)
 *
 * Uses RMS energy over short analysis windows to decide whether the microphone
 * signal contains speech.  Applies a simple hysteresis: once speech starts the
 * state stays SPEAKING until the signal drops below the threshold for at least
 * `silenceGracePeriodMs` milliseconds (prevents cutting off the last syllable /
 * trailing sibilants).
 *
 * Responsibilities owned by this module:
 *   - Noise suppression awareness (honours the hardware AEC/NS that is already
 *     enabled on the MediaStream – we just need a threshold that works on the
 *     already-cleaned signal).
 *   - Prevent truncated final words via the silence grace period.
 *   - Echo cancellation is handled by the browser hardware constraint; this
 *     class does not duplicate that work.
 */

export type VadState = 'SILENCE' | 'SPEAKING';

export interface VadOptions {
  /** RMS threshold below which audio is considered silence. 0–1, default 0.01 */
  threshold?: number;
  /** How long (ms) silence must persist before switching from SPEAKING → SILENCE. Default 400 ms */
  silenceGracePeriodMs?: number;
  /** Sample rate of the incoming Float32 audio. Default 16 000 Hz */
  sampleRate?: number;
  /** Analysis window in samples. Default 160 (10 ms at 16 kHz) */
  windowSize?: number;
  onStateChange?: (state: VadState) => void;
}

const DEFAULT_THRESHOLD = 0.01;
const DEFAULT_GRACE_MS = 400;
const DEFAULT_SAMPLE_RATE = 16_000;
const DEFAULT_WINDOW = 160;

export class VoiceActivityDetector {
  private readonly threshold: number;
  private readonly gracePeriodMs: number;
  private readonly sampleRate: number;
  private readonly windowSize: number;
  private readonly onStateChange?: (state: VadState) => void;

  private state: VadState = 'SILENCE';
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private residual = new Float32Array(0);

  public constructor(options: VadOptions = {}) {
    this.threshold = options.threshold ?? DEFAULT_THRESHOLD;
    this.gracePeriodMs = options.silenceGracePeriodMs ?? DEFAULT_GRACE_MS;
    this.sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
    this.windowSize = options.windowSize ?? DEFAULT_WINDOW;
    this.onStateChange = options.onStateChange;
  }

  /** Feed raw PCM samples (Float32, any length). Call after resampling to 16 kHz. */
  public push(samples: Float32Array): void {
    // Prepend any leftover samples from last call
    const combined = new Float32Array(this.residual.length + samples.length);
    combined.set(this.residual);
    combined.set(samples, this.residual.length);

    let offset = 0;
    while (offset + this.windowSize <= combined.length) {
      const window = combined.subarray(offset, offset + this.windowSize);
      const rms = this.computeRms(window);
      this.processRms(rms);
      offset += this.windowSize;
    }

    // Keep leftover
    this.residual = combined.slice(offset);
  }

  public getState(): VadState {
    return this.state;
  }

  public isSpeaking(): boolean {
    return this.state === 'SPEAKING';
  }

  public reset(): void {
    this.clearGraceTimer();
    this.residual = new Float32Array(0);
    if (this.state !== 'SILENCE') {
      this.state = 'SILENCE';
      this.onStateChange?.('SILENCE');
    }
  }

  private computeRms(window: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < window.length; i++) {
      const s = window[i] ?? 0;
      sum += s * s;
    }
    return Math.sqrt(sum / window.length);
  }

  private processRms(rms: number): void {
    if (rms >= this.threshold) {
      // Active speech detected
      this.clearGraceTimer();
      if (this.state === 'SILENCE') {
        this.state = 'SPEAKING';
        this.onStateChange?.('SPEAKING');
      }
    } else {
      // Below threshold — start (or extend) the grace period before marking silence
      if (this.state === 'SPEAKING' && this.silenceTimer === null) {
        this.silenceTimer = setTimeout(() => {
          this.silenceTimer = null;
          this.state = 'SILENCE';
          this.onStateChange?.('SILENCE');
        }, this.gracePeriodMs);
      }
    }
  }

  private clearGraceTimer(): void {
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }
}

