import type { FastifyInstance } from 'fastify';
import { createTranslationProvider } from '../../providers/index.js';
import { createLanguageFanout, type LanguageFanout } from '../../providers/fanout.js';
import {
  endSpeakerTurn,
  findSessionById,
  getSessionTurnState,
  isTwoWaySession,
  startSpeakerTurn,
} from '../sessions/store.js';

interface AudioPeer { socket: any; participantId: string; isHost: boolean; twoWay?: boolean; provider?: Awaited<ReturnType<ReturnType<typeof createTranslationProvider>['start']>>; largeAudienceListener?: boolean; }
interface AudioHello { type: 'audio_session_hello'; protocol: 'voxora-audio-v1'; sessionId: string; participantId: string; targetLanguage: string; sourceLanguage?: string; sessionMode?: 'sinhala' | 'mix'; inputMode?: 'mix' | 'single'; }

interface AudioRoom { peers: Set<AudioPeer>; sourceCaptionPeerId?: string; fanout?: LanguageFanout; }

const rooms = new Map<string, AudioRoom>();
const MAGIC = [0x56, 0x4f, 0x58, 0x31];
const FRAME_HEADER_BYTES = 8;

function decodeInputFrame(data: Buffer | ArrayBuffer): { sequence: number; pcm16: ArrayBuffer } {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(new Uint8Array(data));
  if (bytes.length < FRAME_HEADER_BYTES || MAGIC.some((value, index) => bytes[index] !== value)) throw new Error('Invalid audio frame.');
  const payload = Uint8Array.from(bytes.subarray(FRAME_HEADER_BYTES));
  return { sequence: bytes.readUInt32LE(4), pcm16: payload.buffer };
}

function sendJson(socket: any, payload: unknown): void {
  if (socket.readyState === 1) socket.send(JSON.stringify(payload));
}

function toBase64(data: ArrayBuffer): string { return Buffer.from(data).toString('base64'); }

export async function registerAudioRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/audio', { websocket: true }, (socket) => {
    let roomId: string | null = null;
    let peer: AudioPeer | null = null;
    let closed = false;
    let messageQueue = Promise.resolve();

    const cleanup = async () => {
      if (closed) return;
      closed = true;
      if (roomId && peer) {
        const room = rooms.get(roomId);
        room?.peers.delete(peer);
        if (room?.sourceCaptionPeerId === peer.participantId) room.sourceCaptionPeerId = undefined;
        if (room?.fanout && peer.largeAudienceListener) await room.fanout.removeListener(peer.participantId);
        if (room && room.peers.size === 0) {
          await room.fanout?.close();
          rooms.delete(roomId);
        }
      }
      await peer?.provider?.close().catch(() => undefined);
    };

    async function handleMessage(raw: Buffer): Promise<void> {
      try {
        if (!peer) {
          const hello = JSON.parse(raw.toString()) as Partial<AudioHello>;
          if (hello.type !== 'audio_session_hello' || hello.protocol !== 'voxora-audio-v1' || !hello.sessionId || !hello.participantId || !hello.targetLanguage) throw new Error('Invalid audio handshake.');
           const session = findSessionById(hello.sessionId);
           const legacyAdminHost = Boolean(
             session
             && 'title' in session
             && (hello.participantId === session.id || hello.participantId === `organizer-${session.id}`),
           );
           if (!session || session.status === 'ended') throw new Error('Audio session is not authorized.');
           const participant = session.participants.find((candidate) => candidate.id === hello.participantId);
           if (!participant && !legacyAdminHost) throw new Error('Audio session participant is not authorized.');
          const participantIsHost = participant?.isHost ?? legacyAdminHost;
          const participantInputMode = participant?.inputMode ?? hello.inputMode ?? (session.mode === 'sinhala' ? 'single' : 'mix');
          const sourceLanguage = participant?.sourceLanguage ?? hello.sourceLanguage ?? session.sourceLanguage ?? 'si';
          const largeAudience = session.sessionType === 'broadcast'
            || (session.sessionType === undefined && session.mode === 'large_audience');
          const twoWay = isTwoWaySession(session);
          const languageMode = session.mode === 'sinhala' ? 'sinhala' : (hello.sessionMode ?? 'mix');
          const provider = largeAudience && !participantIsHost
            ? undefined
            : await createTranslationProvider().start({
              targetLanguage: hello.targetLanguage,
              sourceLanguage,
              sessionMode: languageMode,
              inputMode: participantInputMode,
              onEvent: (event) => {
              if (event.type === 'audio') sendJson(socket, { type: 'audio', sequence: event.sequence, sampleRate: event.sampleRate, pcm16: toBase64(event.pcm16) });
              else if (event.type === 'input_transcript') {
                const caption = { type: 'transcript', direction: 'source' as const, text: event.text, final: event.final };
                sendJson(socket, caption);
                // In two-way rooms every participant needs the original line too.
                // Broadcast rooms keep the original caption on the organizer view.
                 if (twoWay) {
                  const room = roomId ? rooms.get(roomId) : undefined;
                  if (room) for (const recipient of room.peers) {
                    if (recipient.participantId !== hello.participantId) sendJson(recipient.socket, caption);
                  }
                } else if (!participantIsHost) {
                  const room = roomId ? rooms.get(roomId) : undefined;
                  if (room && (!room.sourceCaptionPeerId || !Array.from(room.peers).some((candidate) => candidate.participantId === room.sourceCaptionPeerId))) {
                     room.sourceCaptionPeerId = hello.participantId;
                  }
                    if (room && room.sourceCaptionPeerId === hello.participantId) {
                     for (const organizer of room.peers) {
                      if (organizer.isHost) sendJson(organizer.socket, caption);
                    }
                  }
                }
              }
              else if (event.type === 'output_transcript') sendJson(socket, { type: 'transcript', direction: 'translated', text: event.text, final: event.final });
              else sendJson(socket, event);
              },
            });
           const currentRoomId = session.id;
           roomId = currentRoomId;
           const isHost = participant?.isHost ?? legacyAdminHost;
           const room = rooms.get(currentRoomId) ?? { peers: new Set<AudioPeer>() };
           if (largeAudience && !isHost) {
             if (!room.fanout) {
               room.fanout = createLanguageFanout(createTranslationProvider(), {
                 sourceLanguage,
                 sessionMode: languageMode,
                 inputMode: participantInputMode,
                 onSourceEvent: (sourceEvent) => {
                   const caption = { type: 'transcript', direction: 'source' as const, text: sourceEvent.text, final: sourceEvent.final };
                   for (const attendee of room.peers) if (attendee.isHost) sendJson(attendee.socket, caption);
                 },
               });
             }
             await room.fanout.addListener({
               id: hello.participantId,
               language: hello.targetLanguage,
               onEvent: (event) => {
                 if (event.type === 'audio') sendJson(socket, { type: 'audio', sequence: event.sequence, sampleRate: event.sampleRate, pcm16: toBase64(event.pcm16) });
                 else if (event.type === 'input_transcript') sendJson(socket, { type: 'transcript', direction: 'source', text: event.text, final: event.final });
                 else if (event.type === 'output_transcript') sendJson(socket, { type: 'transcript', direction: 'translated', text: event.text, final: event.final });
                 else sendJson(socket, event);
               },
             });
           }
           peer = {
             socket,
             participantId: hello.participantId,
             isHost,
             twoWay,
             provider: largeAudience && !isHost ? undefined : provider,
             largeAudienceListener: largeAudience && !isHost,
           };
           room.peers.add(peer);
           rooms.set(currentRoomId, room);
          sendJson(socket, { type: 'audio_session_ready', protocol: 'voxora-audio-v1' });
          if (twoWay) {
            const turnState = getSessionTurnState(currentRoomId);
            sendJson(socket, {
              type: 'speaker_turn_state',
              activeParticipantId: turnState?.activeTurn?.participantId ?? null,
              nextParticipantId: turnState?.nextParticipantId ?? null,
            });
          }
          return;
        }

        const room = roomId ? rooms.get(roomId) : undefined;
        if (room && peer && raw[0] === 0x7b) {
          const control = JSON.parse(raw.toString()) as { type?: string };
          if (control.type === 'speaker_turn_start' || control.type === 'speaker_turn_end') {
            if (!peer.twoWay || !roomId) {
              sendJson(socket, { type: 'speaker_turn_denied', code: 'TURN_NOT_AVAILABLE', message: 'Speaking turns are available only in two-way sessions.' });
              return;
            }
            const result = control.type === 'speaker_turn_start'
              ? startSpeakerTurn(roomId, peer.participantId)
              : endSpeakerTurn(roomId, peer.participantId);
            if (!result.ok) {
              sendJson(socket, { type: 'speaker_turn_denied', code: result.code, message: result.message });
              return;
            }
            for (const recipient of room.peers) {
              sendJson(recipient.socket, {
                type: control.type === 'speaker_turn_start' ? 'speaker_turn_started' : 'speaker_turn_ended',
                participantId: peer.participantId,
                nextParticipantId: result.state.nextParticipantId,
              });
            }
            return;
          }
        }
        if (room?.fanout && peer.isHost) {
          if (raw[0] === 0x7b) {
            const control = JSON.parse(raw.toString()) as { type?: string };
            if (control.type !== 'audio_stream_end') throw new Error('Invalid audio control message.');
            return;
          }
          const frame = decodeInputFrame(raw);
          await room.fanout.sendAudio(frame.pcm16);
          return;
        }
        const recipients = room ? Array.from(room.peers).filter((candidate) => candidate !== peer && candidate.provider) : [];
        if (peer?.twoWay) {
          const turnState = roomId ? getSessionTurnState(roomId) : undefined;
          if (turnState?.activeTurn?.participantId !== peer.participantId) return;
        }
        // In a one-person local test, loop the audio back so the complete path can be verified.
        const targets = recipients.length > 0 ? recipients : [peer];
        if (raw[0] === 0x7b) {
          const control = JSON.parse(raw.toString()) as { type?: string };
          if (control.type !== 'audio_stream_end') throw new Error('Invalid audio control message.');
          await Promise.all(targets.map((target) => target.provider?.endAudioStream?.()));
          return;
        }
        const frame = decodeInputFrame(raw);
        await Promise.all(targets.map((target) => target.provider!.sendAudio(frame.pcm16)));
      } catch (error) {
        app.log.warn({ err: error }, 'Audio WebSocket session closed after a protocol/provider error.');
        sendJson(socket, { type: 'error', code: 'AUDIO_SESSION_ERROR', message: error instanceof Error ? error.message : 'Audio session failed.' });
        await cleanup();
        socket.close();
      }
    }

    // Handshake/provider setup is asynchronous. Serialize frames so an early
    // audio chunk can never race the handshake and be parsed as JSON.
    socket.on('message', (raw: Buffer) => {
      messageQueue = messageQueue.then(() => handleMessage(raw)).catch(() => undefined);
    });
    socket.on('close', () => { void cleanup(); });
    socket.on('error', () => { void cleanup(); });
  });
}
