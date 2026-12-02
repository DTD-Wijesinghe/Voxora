import { FormEvent, useState } from 'react';
import type { Session } from '@voxora/contracts';
import { BrandMark } from '../components/BrandMark';
import { LanguageSelector } from '../components/LanguageSelector';
import { joinSession } from '../lib/api';

interface JoinSessionPageProps { onBack: () => void; onJoined: (session: Session) => void; prefillCode?: string; }

export function JoinSessionPage({ onBack, onJoined, prefillCode }: JoinSessionPageProps) {
  const [joinCode, setJoinCode] = useState(prefillCode ?? '');
  const [displayName, setDisplayName] = useState('');
  const [language, setLanguage] = useState('en');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!displayName.trim()) { setError('Enter a display name to continue.'); return; }
    if (joinCode.trim().length < 4) { setError('Enter the session code shared by your organizer.'); return; }
    setIsSubmitting(true);
    try {
      const result = await joinSession({ joinCode: joinCode.trim(), displayName: displayName.trim(), targetLanguage: language });
      onJoined(result.session);
    } catch { setError('We could not connect to that session. Check the code and try again.'); } finally { setIsSubmitting(false); }
  }

  return <div className="form-shell"><header className="topbar"><button className="back-button" type="button" onClick={onBack} aria-label="Back to home">←</button><BrandMark /><span className="topbar__tag">Join a conversation</span></header><main className="join-layout"><div className="join-intro"><span className="eyebrow">Your next conversation</span><h1>Bring your voice.<br /><em>We'll bridge the rest.</em></h1><p>Enter the session code shared by your organizer, then choose the language you want to hear.</p><div className="join-steps"><span><b>01</b> Enter the session code</span><span><b>02</b> Add your details</span><span><b>03</b> Listen to live translation</span></div></div><form className="join-card" onSubmit={handleSubmit} noValidate><div className="join-card__header"><span className="card-icon">✦</span><div><h2>Join session</h2><p>Choose your listening language before entering.</p></div></div><label className="field"><span className="field__label">Session code</span><input className="field__control" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="e.g. 6E175D" autoComplete="off" required /></label><label className="field"><span className="field__label">Display name</span><input className="field__control" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="How should others see you?" maxLength={40} required /></label><LanguageSelector value={language} onChange={setLanguage} disabled={isSubmitting} label="Listening language" />{error && <p className="form-error" role="alert">{error}</p>}<button className="button button--primary button--full" type="submit" disabled={isSubmitting}>{isSubmitting ? 'Joining...' : 'Join session'}<span aria-hidden="true">→</span></button><p className="form-footnote">By continuing, you agree to use BhashaX respectfully.</p></form></main></div>;
}
