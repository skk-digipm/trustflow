import { useState, type FormEvent } from 'react';
import './AuthScreen.css';

export type DemoUser = { id: string; name: string; email: string; demoOnly: true; guest?: boolean };
type Props = { onAuthenticated: (session: { token: string; user: DemoUser }) => void; message?: string; initialMode?: 'signup' | 'login'; onBack?: () => void; onTryDemo: () => void; demoBusy?: boolean };
const API_BASE = import.meta.env.DEV ? 'http://127.0.0.1:4179' : '';

export default function AuthScreen({ onAuthenticated, message = '', initialMode = 'signup', onBack, onTryDemo, demoBusy = false }: Props) {
  const [mode, setMode] = useState<'signup' | 'login'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(message);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch(API_BASE + '/api/auth/' + mode, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'We could not sign you in. Please try again.');
      onAuthenticated(data);
    } catch (requestError) {
      setError(requestError instanceof Error && requestError.message !== 'Failed to fetch'
        ? requestError.message
        : 'TrustFlow’s local demo backend is unavailable. Start the app and try again.');
    } finally { setBusy(false); }
  };

  return <main className="auth-page">
    {onBack && <button className="auth-back" type="button" onClick={onBack}>← Back to TrustFlow</button>}
    <section className="auth-card" aria-labelledby="auth-title">
      <div className="auth-brand"><span className="experience-mark">T</span><span><b>TrustFlow</b><small>Payment security demo</small></span></div>
      <span className="auth-eyebrow">BUILDATHON · INTERACTIVE PREVIEW</span>
      <h1 id="auth-title">{mode === 'signup' ? 'Create your demo account' : 'Welcome back'}</h1>
      <p className="auth-intro">{mode === 'signup' ? 'Sign up to explore the experience and share feedback. Your demo settings and activity will be saved to your own test account.' : 'Sign in to continue with your saved demo settings and activity.'}</p>
      <div className="auth-tabs" role="tablist" aria-label="Account access">
        <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'selected' : ''} onClick={() => { setMode('signup'); setError(''); }}>Sign up</button>
        <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'selected' : ''} onClick={() => { setMode('login'); setError(''); }}>Log in</button>
      </div>
      <form className="auth-form" onSubmit={submit}>
        {mode === 'signup' && <label>Your name<input autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Asha Sharma" /></label>}
        <label>Email address<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
        <label>Password<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={8} maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'} /></label>
        {mode === 'signup' && <small className="password-hint">Use at least 8 characters. This password is only for this local demo account.</small>}
        {(error || message) && <p className="auth-error" role="alert">{error || message}</p>}
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create demo account' : 'Log in to TrustFlow'}</button>
      </form>
      <button className="auth-demo-launch" type="button" onClick={onTryDemo} disabled={demoBusy}>{demoBusy ? 'Opening demo…' : 'Try a demo without signing in'}</button>
      <p className="auth-demo-note"><b>Demo account only</b><br />Use synthetic information. This prototype does not create a bank account or process real payments. Your TrustFlow demo data is saved to your individual demo account.</p>
    </section>
  </main>;
}
