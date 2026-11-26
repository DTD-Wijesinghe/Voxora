import type { Session, SessionStatus } from '@voxora/contracts';

export type AppPage = 'home' | 'join' | 'conversation' | 'admin' | 'login' | 'user';
export type UiSessionStatus = SessionStatus | 'muted' | 'error';

export interface CaptionText {
  language: string;
  text: string;
}

/**
 * Presentation-ready captions. Paired entries must be correlated upstream;
 * single entries remain separate rather than guessing a translation match.
 */
export type Caption =
  | {
      id?: string;
      occurredAt: number;
      speakerName: string;
      kind: 'paired';
      original: CaptionText;
      translated: CaptionText;
    }
  | {
      id?: string;
      occurredAt: number;
      speakerName: string;
      kind: 'single';
      language: string;
      text: string;
      final: boolean;
      direction: 'source' | 'translated';
    };

export interface JoinResult {
  session: Session;
  isMock: boolean;
}
