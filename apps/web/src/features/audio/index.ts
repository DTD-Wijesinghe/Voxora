// Core audio primitives
export { MicrophoneManager, MicrophoneError } from './microphone';
export type { MicrophoneErrorCode } from './microphone';

export { MicrophoneAudioCapture, AudioCaptureError } from './audio-capture';
export type { AudioCaptureErrorCode, AudioCaptureDiagnostics } from './audio-capture';

export { StreamingResampler, PcmChunker, float32ToPcm16, OUTPUT_SAMPLE_RATE, CHUNK_SAMPLE_COUNT } from './pcm';
export type { AudioChunk, AudioChunkCallback } from './pcm';

export { TranslatedAudioBuffer } from './translated-audio-buffer';
export type { TranslatedAudioBufferOptions, TranslatedAudioBufferDiagnostics, BufferPushResult } from './translated-audio-buffer';

export { TranslatedAudioPlayback } from './translated-audio-playback';
export type {
  TranslatedAudioPlaybackOptions,
  TranslatedAudioPlaybackDiagnostics,
  TranslatedAudioPlaybackState,
  TranslatedAudioByteOrder,
} from './translated-audio-playback';

// Transport
export { WebSocketAudioTransport } from './websocket-audio-transport';
export type {
  WebSocketAudioState,
  WebSocketAudioTransportDiagnostics,
  AudioChunkEncoder,
  WebSocketFactory,
  AudioTransportMessage,
} from './websocket-audio-transport';

// Session orchestration
export { AudioStreamingController } from './audio-streaming-controller';
export type { AudioStreamingControllerOptions, AudioStreamingDiagnostics, AudioStreamingCaptureState } from './audio-streaming-controller';

export { AudioSessionController } from './audio-session-controller';
export type {
  AudioSessionControllerOptions,
  AudioSessionDiagnostics,
  AudioSessionState,
} from './audio-session-controller';

// Role/mode + VAD
export { VoiceActivityDetector } from './voice-activity-detector';
export type { VadOptions, VadState } from './voice-activity-detector';

export { ConversationModeController } from './conversation-mode-controller';
export type {
  ConversationMode,
  ConversationModeState,
  ConversationModeControllerOptions,
} from './conversation-mode-controller';

