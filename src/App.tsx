import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import ProductionDashboard from './ProductionDashboard';
import AuthScreen, { type DemoUser } from './AuthScreen';
import LandingPage from './LandingPage';
import { captureDemoEvent, isPostHogConfigured } from './analytics';
import posthog, { DisplaySurveyType } from './posthog';
import './ExperienceShell.css';

type AuthSession = { token: string; user: DemoUser };
const TOKEN_KEY = 'trustflow-demo-auth-token';
const API_BASE = import.meta.env.DEV ? 'http://127.0.0.1:4179' : '';

function FeedbackButton({ view, onClick }: { view: 'web' | 'mobile'; onClick: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; left: number; top: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const storageKey = 'trustflow-feedback-position-' + view;
  const [position, setPosition] = useState<{ left: number; top: number } | null>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      return Number.isFinite(parsed.left) && Number.isFinite(parsed.top) ? { left: parsed.left, top: parsed.top } : null;
    } catch { return null; }
  });
  const positionRef = useRef(position);
  positionRef.current = position;
  const bounds = () => {
    const parent = buttonRef.current?.parentElement;
    if (view === 'mobile' && parent) {
      const rect = parent.getBoundingClientRect();
      return { left: 6, top: 70, width: Math.max(0, rect.width - 12), height: Math.max(0, rect.height - 155) };
    }
    return { left: 8, top: 48, width: Math.max(0, window.innerWidth - 16), height: Math.max(0, window.innerHeight - 56) };
  };
  const clampPosition = (next: { left: number; top: number }) => {
    const area = bounds();
    const button = buttonRef.current;
    const width = button?.offsetWidth || 120;
    const height = button?.offsetHeight || 42;
    return {
      left: Math.max(area.left, Math.min(next.left, area.left + area.width - width)),
      top: Math.max(area.top, Math.min(next.top, area.top + area.height - height)),
    };
  };
  const snapToNearestSide = (next: { left: number; top: number }) => {
    const clamped = clampPosition(next);
    const area = bounds();
    const maxLeft = area.left + area.width - (buttonRef.current?.offsetWidth || 120);
    return { ...clamped, left: clamped.left - area.left <= maxLeft - clamped.left ? area.left : maxLeft };
  };
  const savePosition = (next: { left: number; top: number }) => {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep dragging usable if storage is unavailable. */ }
  };
  useEffect(() => {
    const keepOnScreen = () => {
      const current = positionRef.current;
      if (!current) return;
      const clamped = clampPosition(current);
      positionRef.current = clamped;
      setPosition(clamped);
      savePosition(clamped);
    };
    window.addEventListener('resize', keepOnScreen);
    keepOnScreen();
    return () => window.removeEventListener('resize', keepOnScreen);
  }, [view, storageKey]);
  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const button = event.currentTarget;
    const rect = button.getBoundingClientRect();
    const parentRect = view === 'mobile' ? button.parentElement?.getBoundingClientRect() : null;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left - (parentRect?.left || 0),
      top: rect.top - (parentRect?.top || 0),
      moved: false,
    };
    button.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 5) return;
    drag.moved = true;
    event.preventDefault();
    const next = clampPosition({ left: drag.left + deltaX, top: drag.top + deltaY });
    positionRef.current = next;
    setPosition(next);
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) {
      const next = snapToNearestSide(positionRef.current || { left: drag.left, top: drag.top });
      positionRef.current = next;
      setPosition(next);
      savePosition(next);
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    }
  };
  return <button
    ref={buttonRef}
    className={'experience-feedback-button experience-feedback-fab' + (view === 'mobile' ? ' experience-feedback-fab-mobile' : '') + (dragRef.current?.moved ? ' is-dragging' : '')}
    type="button"
    onClick={(event) => { if (suppressClickRef.current) { event.preventDefault(); event.stopPropagation(); return; } onClick(); }}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={onPointerUp}
    onPointerCancel={onPointerUp}
    style={position ? { left: position.left, top: position.top, right: 'auto', bottom: 'auto' } : undefined}
    aria-label="Feedback"
    title="Drag to move · Click to give feedback"
  >
    <svg aria-hidden="true" viewBox="0 0 32 32" focusable="false"><path d="M4 4.5h14.5L23 9v5M23 14v2M4 4.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h5l3.5 4 3.5-4h2"/><path d="M7 10h10M7 13h8"/><path d="m17 10 8-8 3 3-8 8-4 1zM16 14l-1 4 4-1"/><path d="M18 21h3v7h-3zM21 21l3-4a1.8 1.8 0 0 1 3 1.8L26 21h2.5a1.8 1.8 0 0 1 1.7 2.4l-.4 1.2a2 2 0 0 1-1.9 1.4H21"/></svg>
    <span>Feedback</span>
  </button>;
}

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionMessage, setSessionMessage] = useState('');
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<'signup' | 'login'>('signup');
  const [guestDemoBusy, setGuestDemoBusy] = useState(false);
  const [view, setView] = useState<'web' | 'mobile'>('web');
  const [deviceTime, setDeviceTime] = useState(() => new Date());
  const [mobilePhoneScreen, setMobilePhoneScreen] = useState<HTMLDivElement | null>(null);
  const [mobileTpCount, setMobileTpCount] = useState(0);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState('5');
  const [feedbackArea, setFeedbackArea] = useState('stop-switch');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackStatus, setFeedbackStatus] = useState('');
  useEffect(() => { const timer = window.setInterval(() => setDeviceTime(new Date()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (!session) return;
    captureDemoEvent('demo_view_opened', { surface: view });
  }, [session?.user.id, view]);

  useEffect(() => {
    if (!session) return;
    const trackControlClick = (event: MouseEvent) => {
      const clicked = event.target instanceof Element ? event.target.closest('button,a,input,select,textarea,[role="button"],[role="switch"],[role="tab"]') : null;
      if (!(clicked instanceof HTMLElement)) return;
      if (clicked.closest('[aria-label="Trusted Person virtual phone"],.customer-phone-fab,.mapp-phone-overlay,.mobile-tp-launcher')) return;
      const area = clicked.closest('[aria-label="Mobile banking navigation"]') ? 'mobile_navigation'
        : clicked.closest('[aria-label="Main navigation"]') ? 'web_navigation'
        : clicked.closest('[aria-labelledby="simulate-payment-title"]') ? 'payment_simulator'
        : clicked.closest('[aria-labelledby="channels-title"]') ? 'channel_settings'
        : clicked.closest('[aria-labelledby="card-title"]') ? 'card_settings'
        : clicked.closest('[aria-label="Trusted Person virtual phone"]') ? 'tp_phone'
        : clicked.closest('[aria-labelledby="transaction-history-title"]') ? 'transaction_history'
        : clicked.closest('.tpm-config-modal') ? 'tpm_configuration'
        : clicked.closest('.panic-button,.emergency-copy') ? 'stop_switch'
        : clicked.closest('#trusted') ? 'trusted_person'
        : 'dashboard';
      const controlType = clicked.matches('input[type="checkbox"],[role="switch"]') ? 'toggle'
        : clicked.matches('input,select,textarea') ? 'form_control'
        : clicked.matches('a') ? 'link' : 'button';
      captureDemoEvent('demo_control_clicked', { surface: view, area, control_type: controlType });
    };
    document.addEventListener('click', trackControlClick, true);
    return () => document.removeEventListener('click', trackControlClick, true);
  }, [session?.user.id, view]);
  useEffect(() => {
    const updateCount = (event: Event) => setMobileTpCount(Math.max(0, Number((event as CustomEvent<number>).detail) || 0));
    window.addEventListener('trustflow-mobile-tp-count', updateCount);
    return () => window.removeEventListener('trustflow-mobile-tp-count', updateCount);
  }, []);

  useEffect(() => {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (!token) { setCheckingSession(false); return; }
    let active = true;
    fetch(API_BASE + '/api/auth/me', { headers: { authorization: 'Bearer ' + token } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Your demo session expired. Please sign in again.');
        const data = await response.json();
        if (active) setSession({ token, user: data.user });
      })
      .catch((error: unknown) => {
        sessionStorage.removeItem(TOKEN_KEY);
        if (active) setSessionMessage(error instanceof Error ? error.message : 'Please sign in to continue.');
      })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, []);


  const signedIn = (next: AuthSession) => {
    sessionStorage.setItem(TOKEN_KEY, next.token);
    setSessionMessage('');
    setSession(next);
  };

  const startGuestDemo = async () => {
    if (guestDemoBusy) return;
    setGuestDemoBusy(true);
    setSessionMessage('');
    try {
      const response = await fetch(API_BASE + '/api/auth/demo', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The demo could not be opened. Please try again.');
      signedIn(data as AuthSession);
    } catch (error) {
      setSessionMessage(error instanceof Error && error.message !== 'Failed to fetch'
        ? error.message
        : 'The demo is temporarily unavailable. Please try again shortly.');
    } finally {
      setGuestDemoBusy(false);
    }
  };

  const signOut = async () => {
    if (session) await fetch(API_BASE + '/api/auth/logout', { method: 'POST', headers: { authorization: 'Bearer ' + session.token } }).catch(() => undefined);
    if (isPostHogConfigured()) posthog.reset();
    sessionStorage.removeItem(TOKEN_KEY);
    setSession(null);
  };

  const submitFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session) return;
    setFeedbackStatus('Submitting…');
    try {
      const response = await fetch(API_BASE + '/api/feedback', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + session.token, 'content-type': 'application/json' },
        body: JSON.stringify({ rating: Number(feedbackRating), area: feedbackArea, view, message: feedbackMessage }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Feedback could not be saved.');
      captureDemoEvent('feedback_submitted', { feedback_area: feedbackArea, rating: Number(feedbackRating) });
      setFeedbackStatus('Thank you. Your feedback has been saved to your demo account.');
      setFeedbackMessage('');
    } catch (error) {
      setFeedbackStatus(error instanceof Error ? error.message : 'Feedback could not be saved.');
    }
  };

  const openFeedback = () => {
    setFeedbackStatus('');
    if (!isPostHogConfigured()) {
      setFeedbackOpen(true);
      return;
    }
    let resolved = false;
    const openFallback = () => {
      if (resolved) return;
      resolved = true;
      setFeedbackOpen(true);
    };
    const fallbackTimer = window.setTimeout(openFallback, 3000);
    posthog.getActiveMatchingSurveys((surveys) => {
      if (resolved) return;
      resolved = true;
      window.clearTimeout(fallbackTimer);
      const survey = surveys[0];
      if (survey) {
        captureDemoEvent('feedback_survey_opened', { survey_id: survey.id });
        posthog.displaySurvey(survey.id, { displayType: DisplaySurveyType.Popover, ignoreConditions: false, ignoreDelay: true });
      } else {
        setFeedbackOpen(true);
      }
    }, true);
  };

  if (checkingSession) return <div className="auth-loading" role="status">Opening your TrustFlow demo…</div>;
  if (!session) return showAuth
    ? <AuthScreen initialMode={authMode} onBack={() => setShowAuth(false)} onAuthenticated={signedIn} message={sessionMessage} onTryDemo={() => void startGuestDemo()} demoBusy={guestDemoBusy} />
    : <LandingPage onGetStarted={() => { setAuthMode('signup'); setSessionMessage(''); setShowAuth(true); }} onSignIn={() => { setAuthMode('login'); setSessionMessage(''); setShowAuth(true); }} onTryDemo={() => void startGuestDemo()} demoBusy={guestDemoBusy} demoError={sessionMessage} />;

  const initials = session.user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return <div className="experience-root" data-active-view={view}>
    <header className="experience-switcher">
      <div className="mobile-demo-banner" aria-label="Demo environment: no real money moves"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 19 6v5c0 4.7-2.8 8-7 10-4.2-2-7-5.3-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/></svg><span><b>Demo environment:</b> no real money moves</span></div>
      <div className="experience-brand"><span className="experience-mark">T</span><span><b>TrustFlow</b><small>Prototype</small></span></div>
      <div className="experience-view-switch" role="group" aria-label="Choose dashboard layout"><button type="button" className={view === 'web' ? 'selected' : ''} onClick={() => setView('web')}>Web</button><button type="button" className={view === 'mobile' ? 'selected' : ''} onClick={() => setView('mobile')}>Mobile</button></div>
      <span className="experience-mode">INTERACTIVE DEMO · {session.user.name}{isPostHogConfigured() && <small className="analytics-notice">Usage analytics active · Stop Switch &amp; TPM</small>}</span>
      <button className="experience-signout" type="button" onClick={() => void signOut()}><span>{initials}</span> {session.user.guest ? 'Exit demo' : 'Sign out'}</button>
    </header>
    <main className={'experience-content experience-' + view}>{view === 'mobile' ? <div className="mobile-preview-stage"><div className="mobile-preview-caption">INTERACTIVE MOBILE PREVIEW</div><div className="iphone-device"><div className="iphone-screen" ref={setMobilePhoneScreen}><div className="iphone-status"><b>{deviceTime.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</b><span>●●● ◉ ▰</span></div><div className="iphone-notch"/><div className="iphone-app-viewport"><ProductionDashboard authToken={session.token} userId={session.user.id} userName={session.user.name} mobileMode mobileChrome={mobilePhoneScreen} onSwitchView={() => setView('web')} onSignOut={() => void signOut()} /></div><FeedbackButton key="mobile" view="mobile" onClick={openFeedback} /><div className="iphone-home-indicator"/></div></div><button className="mobile-tp-launcher" type="button" onClick={() => window.dispatchEvent(new Event('trustflow-open-tp-phone'))}><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.2"/><path d="M10 18.5h4"/></svg><span>TP phone</span>{mobileTpCount > 0 && <i aria-label={`${mobileTpCount} TP notifications`}>{mobileTpCount}</i>}</button></div> : <ProductionDashboard authToken={session.token} userId={session.user.id} userName={session.user.name} onSignOut={() => void signOut()} />}</main>
    {view === 'web' && <FeedbackButton key="web" view="web" onClick={openFeedback} />}
    {feedbackOpen && <div className="feedback-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setFeedbackOpen(false); }}><form className="feedback-dialog" onSubmit={(event) => void submitFeedback(event)} aria-labelledby="feedback-title"><button className="feedback-close" type="button" aria-label="Close feedback" onClick={() => setFeedbackOpen(false)}>×</button><small>TRUSTFLOW · DEMO VALIDATION</small><h2 id="feedback-title">Share your feedback</h2><p>Tell us what worked well or what was confusing about Stop Switch or Trusted Person Mechanism.</p><label>Rating<select value={feedbackRating} onChange={(event) => setFeedbackRating(event.target.value)}><option value="5">5 · Excellent</option><option value="4">4 · Good</option><option value="3">3 · Okay</option><option value="2">2 · Difficult</option><option value="1">1 · Poor</option></select></label><label>Area<select value={feedbackArea} onChange={(event) => setFeedbackArea(event.target.value)}><option value="stop-switch">Stop Switch</option><option value="trusted-person-mechanism">Trusted Person Mechanism</option></select></label><label>Your feedback<textarea required minLength={3} maxLength={1000} rows={4} value={feedbackMessage} onChange={(event) => setFeedbackMessage(event.target.value)} placeholder="What should we improve?" /></label><small className="feedback-privacy">Please do not include account, card, payment, or Trusted Person contact details.</small>{feedbackStatus && <div className="feedback-status" role="status">{feedbackStatus}</div>}<button className="feedback-submit" type="submit" disabled={feedbackStatus.startsWith('Thank you') || feedbackStatus === 'Submitting…'}>Submit feedback</button></form></div>}
  </div>;
}
