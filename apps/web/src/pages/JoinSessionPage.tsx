import { FormEvent, useEffect, useState } from 'react';
import type { Session } from '@voxora/contracts';
import { BrandMark } from '../components/BrandMark';
import { LanguageSelector } from '../components/LanguageSelector';
import { getSession, joinSession } from '../lib/api';

interface JoinSessionPageProps { onBack: () => void; onJoined: (session: Session, participantId?: string) => void; prefillCode?: string; }

export function JoinSessionPage({ onBack, onJoined, prefillCode }: JoinSessionPageProps) {
  const [joinCode, setJoinCode] = useState(prefillCode ?? '');
  const [displayName, setDisplayName] = useState('');
  const [language, setLanguage] = useState('en');
  const [inputMode, setInputMode] = useState<'mix' | 'single'>('mix');
  const [sourceLanguage, setSourceLanguage] = useState('en');
  const [sessionType, setSessionType] = useState<Session['sessionType']>();
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (joinCode.trim().length !== 6) {
      setSessionType(undefined);
      return;
    }
    let cancelled = false;
    void getSession(joinCode.trim()).then((session) => {
      if (!cancelled) setSessionType(session.sessionType ?? (session.mode === 'personal_two_way' ? 'two_way' : 'broadcast'));
    }).catch(() => { if (!cancelled) setSessionType(undefined); });
    return () => { cancelled = true; };
  }, [joinCode]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!displayName.trim()) { setError('Enter a display name to continue.'); return; }
    if (joinCode.trim().length < 4) { setError('Enter the session code shared by your organizer.'); return; }
    setIsSubmitting(true);
    try {
      const result = await joinSession({
        joinCode: joinCode.trim(),
        displayName: displayName.trim(),
        targetLanguage: language,
        ...(sessionType === 'two_way' ? { inputMode, sourceLanguage } : {}),
      });
      onJoined(result.session, result.session.participants.at(-1)?.id);
    } catch { setError('We could not connect to that session. Check the code and try again.'); } finally { setIsSubmitting(false); }
  }

 return <div className="form-shell"><header className="topbar"><button className="back-button" type="button" onClick={onBack} aria-label="Back to home">←</button><BrandMark /><span className="topbar__tag">Join a conversation</span></header><main className="join-layout"><div className="join-intro"><span className="eyebrow">Your next conversation</span><h1>Bring your voice.<br /><em>We'll bridge the rest.</em></h1><p>Enter the session code, choose the language you want to hear, and configure your speaking language when the room supports two-way conversation.</p><div className="join-steps"><span><b>01</b> Enter the session code</span><span><b>02</b> Choose your languages</span><span><b>03</b> Join the live conversation</span></div></div><form className="join-card" onSubmit={handleSubmit} noValidate><div className="join-card__header"><span className="card-icon">✦</span><div><h2>Join session</h2><p>Choose your listening language before entering.</p></div></div><label className="field"><span className="field__label">Session code</span><input className="field__control" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="e.g. 6E175D" autoComplete="off" required /></label><label className="field"><span className="field__label">Display name</span><input className="field__control" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="How should others see you?" maxLength={40} required /></label><LanguageSelector value={language} onChange={setLanguage} disabled={isSubmitting} label="Listening language" />{sessionType === 'two_way' && <><label className="field"><span className="field__label">Your speaking mode</span><select className="field__control" value={inputMode} onChange={(event) => setInputMode(event.target.value as 'mix' | 'single')} disabled={isSubmitting}><option value="mix">Mix mode — detect the spoken language</option><option value="single">Single language — speak one language</option></select></label>{inputMode === 'mix' && <><LanguageSelector value={sourceLanguage} onChange={setSourceLanguage} disabled={isSubmitting} label="Most-spoken language (optional hint)" /><span className="field__help">Other languages are still accepted and detected automatically.</span></>}{inputMode === 'single' && <LanguageSelector value={sourceLanguage} onChange={setSourceLanguage} disabled={isSubmitting} label="Your speaking language" />}</>}{error && <p className="form-error" role="alert">{error}</p>}<button className="button button--primary button--full" type="submit" disabled={isSubmitting}>{isSubmitting ? 'Joining...' : 'Join session'}<span aria-hidden="true">→</span></button><p className="form-footnote">By continuing, you agree to use BhashaX respectfully.</p></form></main></div>;
}
