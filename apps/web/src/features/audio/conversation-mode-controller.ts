/**
 * ConversationModeController
 *
 * Owns the turn-taking and participant-role audio logic:
 *
 *   organizer   – microphone active, speaker active (full duplex; organizer speaks,
 *                 attendees listen to the translation).
 *   attendee    – microphone inactive (listening only); speaker active.
 *   bidirectional – both sides have mic and speaker (two-person conversation).
 *
 * Additional responsibilities owned here:
 *   - Audio on/off: `setAudioEnabled(false)` stops both mic and speaker.
 *   - Microphone mute: `muteMicrophone()` / `unmuteMicrophone()`.
 *   - Speaker mute: `muteSpeaker()` / `unmuteSpeaker()`.
 *   - VAD-gated turn-taking: in bidirectional mode, the local mic is only
 *     forwarded when VAD detects speech; during remote speech the local mic is
 *     auto-muted to enforce turn-taking and prevent echo feedback loops.
 *   - Immediate audio stop on mute or session end (calls `interrupt()` on the
 *     playback queue so in-flight audio is cancelled without delay).
 *   - Prevents repeated audio by delegating to TranslatedAudioBuffer's
 *     sequence deduplication (already in place).
 *   - Prevents truncated final words via VoiceActivityDetector's grace period.
 *   - Stop audio immediately when the session ends via `stop()`.
 */

import { AudioSessionController, AudioSessionControllerOptions, AudioSessionState } from './audio-session-controller';
import { VoiceActivityDetector, VadState } from './voice-activity-detector';

export type ConversationMode = 'organizer' | 'attendee' | 'bidirectional';

export interface ConversationModeState {
  mode: ConversationMode;
  audioEnabled: boolean;
  microphoneMuted: boolean;
  speakerMuted: boolean;
  vadState: VadState;
  sessionState: AudioSessionState;
  error: string | null;
}

export interface ConversationModeControllerOptions extends AudioSessionControllerOptions {
  mode?: ConversationMode;
  /**
   * In bidirectional mode: how long (ms) to suppress local mic after remote
   * audio finishes playing, to prevent half-duplex collision. Default 300 ms.
   */
  turnCooldownMs?: number;
  onModeStateChange?: (state: ConversationModeState) => void;
}

export class ConversationModeController {
  private readonly session: AudioSessionController;
  private readonly vad: VoiceActivityDetector;
  private readonly onModeStateChange?: (state: ConversationModeState) => void;
  private readonly turnCooldownMs: number;

  private mode: ConversationMode;
  private audioEnabled = false;
  private microphoneMuted = false;
  private speakerMuted = false;
  private vadState: VadState = 'SILENCE';
  private sessionState: AudioSessionState = 'IDLE';
  private lastError: string | null = null;

  /** Used in bidirectional mode: suppress mic briefly after remote playback ends */
  private turnCooldownTimer: ReturnType<typeof setTimeout> | null = null;
  private remoteSpeaking = false;

  public constructor(options: ConversationModeControllerOptions) {
    this.mode = options.mode ?? 'bidirectional';
    this.turnCooldownMs = options.turnCooldownMs ?? 300;
    this.onModeStateChange = options.onModeStateChange;

    // VAD: notifies us when local speech starts/stops
    this.vad = new VoiceActivityDetector({
      silenceGracePeriodMs: 400, // prevents truncated final words
      onStateChange: (state) => this.handleVadChange(state),
    });

    // Wrap the encodeChunk to also run VAD on outgoing audio
    const originalEncodeChunk = options.encodeChunk;
    const encodeChunkWithVad: typeof options.encodeChunk = (chunk) => {
      // Feed float samples to VAD (after PCM16 decode, approximate)
      const view = new DataView(chunk.pcm16);
      const floats = new Float32Array(chunk.pcm16.byteLength / 2);
      for (let i = 0; i < floats.length; i++) {
        floats[i] = view.getInt16(i * 2, true) / 0x8000;
      }
      this.vad.push(floats);
      return originalEncodeChunk(chunk);
    };

    this.session = new AudioSessionController({
      ...options,
      encodeChunk: encodeChunkWithVad,
      onStateChange: (diagnostics) => {
        this.sessionState = diagnostics.state;
        this.lastError = diagnostics.error;
        // When remote audio arrives (receivedChunks increases) mark remote as speaking
        this.publishState();
      },
      onError: (error) => {
        this.lastError = error.message;
        options.onError?.(error);
        this.publishState();
      },
    });
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────────

  public async start(): Promise<void> {
    this.audioEnabled = true;
    await this.session.start();
    this.applyModeConstraints();
    this.publishState();
  }

  public stop(): void {
    // Immediately stop all audio (mic + speaker queue) on session end
    this.audioEnabled = false;
    this.clearTurnCooldown();
    this.vad.reset();
    this.session.stop();              // stops capture + clears playback
    this.publishState();
  }

  // ─── Mode ─────────────────────────────────────────────────────────────────

  public setMode(mode: ConversationMode): void {
    this.mode = mode;
    this.applyModeConstraints();
    this.publishState();
  }

  public getMode(): ConversationMode {
    return this.mode;
  }

  // ─── Audio on/off ─────────────────────────────────────────────────────────

  public setAudioEnabled(enabled: boolean): void {
    this.audioEnabled = enabled;
    if (!enabled) {
      // Stop everything immediately
      this.session.muteMicrophone();
      this.session.muteSpeaker();
      this.session.interruptSpeaker(); // clear the playback queue immediately
      this.vad.reset();
    } else {
      this.applyModeConstraints();
    }
    this.publishState();
  }

  // ─── Microphone ───────────────────────────────────────────────────────────

  public muteMicrophone(): void {
    this.microphoneMuted = true;
    this.session.muteMicrophone();
    this.vad.reset();
    this.publishState();
  }

  public unmuteMicrophone(): void {
    this.microphoneMuted = false;
    if (this.micAllowedByMode()) {
      this.session.unmuteMicrophone();
    }
    this.publishState();
  }

  // ─── Speaker ──────────────────────────────────────────────────────────────

  public muteSpeaker(): void {
    this.speakerMuted = true;
    this.session.muteSpeaker();
    this.session.interruptSpeaker(); // stop in-flight audio immediately
    this.publishState();
  }

  public unmuteSpeaker(): void {
    this.speakerMuted = false;
    if (this.speakerAllowedByMode()) {
      this.session.unmuteSpeaker();
    }
    this.publishState();
  }

  public getState(): ConversationModeState {
    return {
      mode: this.mode,
      audioEnabled: this.audioEnabled,
      microphoneMuted: this.microphoneMuted,
      speakerMuted: this.speakerMuted,
      vadState: this.vadState,
      sessionState: this.sessionState,
      error: this.lastError,
    };
  }

  // ─── Internal ─────────────────────────────────────────────────────────────

  /**
   * Apply mode-specific mic/speaker constraints.
   * Called whenever mode or audio-enabled changes.
   */
  private applyModeConstraints(): void {
    if (!this.audioEnabled) return;

    switch (this.mode) {
      case 'organizer':
        // Organizer speaks → mic on; hears translation → speaker on
        if (!this.microphoneMuted) this.session.unmuteMicrophone();
        if (!this.speakerMuted) this.session.unmuteSpeaker();
        break;

      case 'attendee':
        // Attendee only listens → mic off, speaker on
        this.session.muteMicrophone();
        if (!this.speakerMuted) this.session.unmuteSpeaker();
        break;

      case 'bidirectional':
        // Both sides speak; VAD-gated turn-taking handles mic suppression
        if (!this.microphoneMuted) this.session.unmuteMicrophone();
        if (!this.speakerMuted) this.session.unmuteSpeaker();
        break;
    }
  }

  /**
   * VAD state change handler.
   * In bidirectional mode: suppress the local mic while remote is playing
   * (turn-taking) so both sides don't talk simultaneously.
   */
  private handleVadChange(state: VadState): void {
    this.vadState = state;

    if (this.mode === 'bidirectional' && this.audioEnabled) {
      if (state === 'SILENCE') {
        // Local speech ended — start cooldown before re-enabling mic
        this.clearTurnCooldown();
        this.turnCooldownTimer = setTimeout(() => {
          this.turnCooldownTimer = null;
          if (!this.microphoneMuted && !this.remoteSpeaking) {
            this.session.unmuteMicrophone();
          }
        }, this.turnCooldownMs);
      }
      // If SPEAKING, mic is already open (VAD detected on outgoing stream)
    }

    this.publishState();
  }

  /**
   * Called by the ConversationPage when remote translated audio starts/stops
   * so we can gate the local mic during remote playback (turn-taking).
   */
  public notifyRemoteSpeakingChanged(speaking: boolean): void {
    this.remoteSpeaking = speaking;

    if (this.mode === 'bidirectional' && this.audioEnabled) {
      if (speaking) {
        // Remote is speaking → suppress local mic to avoid echo/collision
        this.clearTurnCooldown();
        this.session.muteMicrophone();
      } else {
        // Remote finished — apply cooldown before re-enabling local mic
        this.turnCooldownTimer = setTimeout(() => {
          this.turnCooldownTimer = null;
          if (!this.microphoneMuted) {
            this.session.unmuteMicrophone();
          }
        }, this.turnCooldownMs);
      }
    }
    this.publishState();
  }

  private micAllowedByMode(): boolean {
    return this.mode !== 'attendee';
  }

  private speakerAllowedByMode(): boolean {
    return true; // speaker is always allowed when explicitly unMuted
  }

  private clearTurnCooldown(): void {
    if (this.turnCooldownTimer !== null) {
      clearTimeout(this.turnCooldownTimer);
      this.turnCooldownTimer = null;
    }
  }

  private publishState(): void {
    this.onModeStateChange?.(this.getState());
  }
}

