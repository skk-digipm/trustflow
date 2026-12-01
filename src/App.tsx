import { Fragment, useEffect, useState } from 'react';
import './App.css';

type ControlKey = 'UPI' | 'IMPS' | 'NEFT' | 'RTGS' | 'Debit card' | 'Credit card';
type ControlSettings = Record<ControlKey, boolean>;
type CardSettingKey = 'ATM' | 'POS' | 'Online' | 'Contactless' | 'Domestic' | 'International';
type CardSettings = Record<CardSettingKey, boolean>;
const initialControls: ControlSettings = { UPI: true, IMPS: true, NEFT: true, RTGS: true, 'Debit card': true, 'Credit card': true };
const initialCardSettings: CardSettings = { ATM: true, POS: true, Online: true, Contactless: true, Domestic: true, International: false };

const activities = [
  { title: 'Payment channel enabled', detail: 'UPI channel · Customer settings', time: 'Today, 10:42 AM', status: 'Completed' },
  { title: 'Trusted Person registration', detail: 'Primary Trusted Person', time: 'Yesterday, 04:15 PM', status: 'Pending' },
  { title: 'Debit card controls updated', detail: 'Online transactions · Domestic', time: 'Yesterday, 11:20 AM', status: 'Completed' },
];

function App() {
  const [stopSwitchActive, setStopSwitchActive] = useState(false);
  const [stopDialogOpen, setStopDialogOpen] = useState(false);
  const [confirmationChecked, setConfirmationChecked] = useState(false);
  const [auditEvents, setAuditEvents] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [controls, setControls] = useState<ControlSettings>(initialControls);
  const [cardSettings, setCardSettings] = useState<{ debit: CardSettings; credit: CardSettings }>({ debit: { ...initialCardSettings }, credit: { ...initialCardSettings } });
  const [manageGroup, setManageGroup] = useState<'channels' | 'debit' | 'credit' | null>(null);
  const [testResult, setTestResult] = useState('');
  const [testCount, setTestCount] = useState(0);
  type TrustedPerson = { id: number; name: string; phone: string; relationship: string; role: 'Primary' | 'Alternate'; status: 'Pending acceptance' | 'Registered' };
  const [trustedPersons, setTrustedPersons] = useState<TrustedPerson[]>([]);
  const [tpmEnabled, setTpmEnabled] = useState(false);
  const [tpmThreshold, setTpmThreshold] = useState('');
  const [tpmChannels, setTpmChannels] = useState<string[]>(['UPI', 'IMPS', 'NEFT', 'RTGS']);
  const [tpmModalOpen, setTpmModalOpen] = useState(false);
  const [tpName, setTpName] = useState('');
  const [tpPhone, setTpPhone] = useState('');
  const [tpRelationship, setTpRelationship] = useState('Family member');
  const [tpRole, setTpRole] = useState<'Primary' | 'Alternate'>('Primary');
  const [editingTpId, setEditingTpId] = useState<number | null>(null);
  const [tpPhoneError, setTpPhoneError] = useState('');
  const [tpmMessage, setTpmMessage] = useState('');
  type PaymentRequest = { id: number; channel: string; amount: number; beneficiary: string; narration: string; trustedPersonId: number; status: 'Pending approval' | 'Approved' | 'Rejected' | 'Cancelled' | 'Expired'; createdAt: string; expiresAt: number };
  const [paymentChannel, setPaymentChannel] = useState('UPI');
  const [paymentAmount, setPaymentAmount] = useState('30000');
  const [paymentBeneficiary, setPaymentBeneficiary] = useState('');
  const [paymentNarration, setPaymentNarration] = useState('');
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [clockNow, setClockNow] = useState(Date.now());
  const [activeRole, setActiveRole] = useState<'Customer' | 'Trusted Person'>('Customer');

  useEffect(() => { const timer = window.setInterval(() => setClockNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    const expiredIds = paymentRequests.filter((request) => request.status === 'Pending approval' && request.expiresAt <= clockNow).map((request) => request.id);
    if (!expiredIds.length) return;
    setPaymentRequests((items) => items.map((request) => expiredIds.includes(request.id) && request.status === 'Pending approval' ? { ...request, status: 'Expired' } : request));
    setPaymentMessage((message) => message.startsWith('PENDING:') ? 'EXPIRED: The Trusted Person approval window expired. The payment was not executed.' : message);
    setAuditEvents((events) => ['TPM approval expired — request ' + expiredIds.join(', ') + '; payment not executed', ...events]);
  }, [clockNow, paymentRequests]);

  const controlGroups: Record<'channels' | 'debit' | 'credit', ControlKey[]> = { channels: ['UPI', 'IMPS', 'NEFT', 'RTGS'], debit: ['Debit card'], credit: ['Credit card'] };
  const toggleCardSetting = (card: 'debit' | 'credit', key: CardSettingKey) => {
    if (stopSwitchActive || !controls[card === 'debit' ? 'Debit card' : 'Credit card']) return;
    setCardSettings((current) => ({ ...current, [card]: { ...current[card], [key]: !current[card][key] } }));
    setAuditEvents((events) => [card + ' card ' + key + ' ' + (cardSettings[card][key] ? 'disabled' : 'enabled') + ' by customer', ...events]);
  };
  const toggleControl = (key: ControlKey) => {
    if (stopSwitchActive) return;
    setControls((current) => ({ ...current, [key]: !current[key] }));
    setAuditEvents((events) => [key + (controls[key] ? ' disabled by customer' : ' enabled by customer'), ...events]);
  };
  type TestScenario = ControlKey | 'New payment mandate' | 'New UPI registration' | 'Debit card POS purchase' | 'Credit card online purchase';
  const runPaymentTest = (scenario: TestScenario) => {
    let allowed = false;
    let reason = '';
    if (stopSwitchActive) {
      reason = 'Stop Switch is ACTIVE and overrides the saved payment preferences';
    } else if (scenario === 'New payment mandate' || scenario === 'New UPI registration') {
      allowed = true;
      reason = scenario === 'New payment mandate'
        ? 'Stop Switch is OFF; new mandate creation is available in this demo'
        : 'Stop Switch is OFF; new UPI registration is available in this demo';
    } else if (scenario === 'Debit card POS purchase' || scenario === 'Credit card online purchase') {
      const card = scenario.startsWith('Debit') ? 'debit' : 'credit';
      const masterKey: ControlKey = card === 'debit' ? 'Debit card' : 'Credit card';
      const channelSetting: CardSettingKey = card === 'debit' ? 'POS' : 'Online';
      if (!controls[masterKey]) reason = masterKey + ' is disabled in Payment Controls';
      else if (!cardSettings[card][channelSetting]) reason = channelSetting + ' transactions are disabled for the ' + card + ' card';
      else if (!cardSettings[card].Domestic) reason = 'Domestic card transactions are disabled for the ' + card + ' card';
      else { allowed = true; reason = masterKey + ', ' + channelSetting + ' and Domestic permissions are enabled'; }
    } else {
      allowed = controls[scenario];
      reason = allowed ? scenario + ' is enabled in Payment Controls' : scenario + ' is disabled in Payment Controls';
    }
    setTestCount((count) => count + 1);
    setTestResult((allowed ? 'APPROVED IN DEMO: ' : 'BLOCKED IN DEMO: ') + scenario + '. ' + reason + '. No real payment was made.');
    setAuditEvents((events) => ['Simulated ' + scenario + ' ' + (allowed ? 'allowed' : 'blocked') + ' — ' + reason, ...events]);
  };


  const initiateTpmPayment = () => {
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) { setPaymentMessage('Enter a valid payment amount greater than ₹0.'); return; }
    if (!paymentBeneficiary.trim()) { setPaymentMessage('Enter the beneficiary name or account identifier.'); return; }
    if (stopSwitchActive) { setPaymentMessage('BLOCKED: Stop Switch is active. This eligible outgoing payment cannot proceed.'); setAuditEvents((events) => ['Payment blocked by active Stop Switch — ' + paymentChannel + ' ₹' + amount, ...events]); return; }
    if (!controls[paymentChannel as ControlKey]) { setPaymentMessage('BLOCKED: ' + paymentChannel + ' is disabled in Payment Controls.'); return; }
    // Evaluate TPM from the saved configuration at the point of payment.
    // A matching channel and an amount strictly above the threshold must never
    // fall through to the ordinary "approved" path.
    const configuredThreshold = Number(tpmThreshold);
    const channelRequiresTpm = tpmChannels.some((channel) => channel.trim().toUpperCase() === paymentChannel.trim().toUpperCase());
    const needsApproval = tpmEnabled && Number.isFinite(configuredThreshold) && configuredThreshold > 0 && channelRequiresTpm && amount > configuredThreshold;
    if (needsApproval) {
      const primary = trustedPersons.find((person) => person.role === 'Primary' && person.status === 'Registered');
      if (!primary) { setPaymentMessage('BLOCKED: TPM applies to this payment, but no accepted Primary Trusted Person is available. The payment has not been executed.'); setAuditEvents((events) => ['Payment blocked — TPM rule matched but no accepted Primary Trusted Person was available', ...events]); return; }
      const request: PaymentRequest = { id: Date.now(), channel: paymentChannel, amount, beneficiary: paymentBeneficiary.trim(), narration: paymentNarration.trim(), trustedPersonId: primary.id, status: 'Pending approval', createdAt: new Date().toLocaleString(), expiresAt: Date.now() + 90_000 };
      setPaymentRequests((items) => [request, ...items]);
      setPaymentMessage('PENDING: This payment is held for Trusted Person approval. It has not been executed. Approval window: 90 seconds.');
      setAuditEvents((events) => ['TPM approval requested — ' + paymentChannel + ' ₹' + amount + ' to ' + request.beneficiary + ' · 90-second demo deadline', ...events]);
    } else {
      setPaymentMessage('APPROVED IN DEMO: The payment passed the configured controls. No real payment was made.');
      setAuditEvents((events) => ['Simulated payment passed controls — ' + paymentChannel + ' ₹' + amount + ' to ' + paymentBeneficiary.trim(), ...events]);
    }
  };
  const decidePaymentRequest = (id: number, decision: 'Approved' | 'Rejected') => {
    const request = paymentRequests.find((item) => item.id === id);
    if (!request || request.status !== 'Pending approval') return;
    if (decision === 'Approved' && stopSwitchActive) {
      setPaymentRequests((items) => items.map((item) => item.id === id ? { ...item, status: 'Rejected' } : item));
      setPaymentMessage('Stop Switch is active. The pending payment was blocked despite the approval response.');
      setAuditEvents((events) => ['Pending TPM request blocked because Stop Switch was activated — request ' + id, ...events]);
      return;
    }
    setPaymentRequests((items) => items.map((item) => item.id === id ? { ...item, status: decision } : item));
    setAuditEvents((events) => ['Trusted Person ' + decision.toLowerCase() + ' request ' + id + ' — ₹' + request.amount + ' to ' + request.beneficiary, ...events]);
    setPaymentMessage(decision === 'Approved' ? 'Trusted Person approved the request. Demo payment completed after approval; no real money moved.' : 'Trusted Person rejected the request. The demo payment was not executed.');
  };
  const cancelPaymentRequest = (id: number) => {
    const request = paymentRequests.find((item) => item.id === id);
    if (!request || request.status !== 'Pending approval') return;
    setPaymentRequests((items) => items.map((item) => item.id === id ? { ...item, status: 'Cancelled' } : item));
    setAuditEvents((events) => ['Customer cancelled pending TPM request ' + id, ...events]);
    setPaymentMessage('Pending request cancelled. A later response to this request will not change its status.');
  };

  const saveTrustedPerson = () => {
    const normalizedPhone = tpPhone.replace(/[\s-]/g, '');
    const digitsOnly = normalizedPhone.replace(/^\+/, '');
    if (!tpName.trim()) { setTpmMessage('Enter the Trusted Person name.'); return; }
    if (!/^[0-9]{10,15}$/.test(digitsOnly)) {
      setTpPhoneError('Enter a valid mobile number with 10–15 digits.');
      setTpmMessage('Mobile number is invalid. Please enter at least 10 digits (maximum 15).');
      return;
    }
    setTpPhoneError('');
    if (tpName.trim().toLowerCase() === 'demo customer') {
      setTpmMessage('The account holder cannot be registered as their own Trusted Person. Use a separate person and mobile number.');
      return;
    }
    if (editingTpId === null && trustedPersons.length >= 3) {
      setTpmMessage('You can register up to three Trusted Persons in this demo.');
      return;
    }
    if (trustedPersons.some((person) => person.phone === normalizedPhone && person.id !== editingTpId)) {
      setTpmMessage('This phone number is already registered.');
      return;
    }
    if (tpRole === 'Primary' && trustedPersons.some((person) => person.role === 'Primary' && person.id !== editingTpId)) {
      setTpmMessage('A Primary Trusted Person is already registered. Choose Alternate or edit the existing Primary.');
      return;
    }
    const existing = editingTpId === null ? undefined : trustedPersons.find((item) => item.id === editingTpId);
    const person: TrustedPerson = { id: existing?.id ?? Date.now(), name: tpName.trim(), phone: normalizedPhone, relationship: tpRelationship, role: tpRole, status: existing && existing.phone === normalizedPhone ? existing.status : 'Pending acceptance' };
    setTrustedPersons((current) => editingTpId === null ? [...current, person] : current.map((item) => item.id === editingTpId ? person : item));
    setAuditEvents((events) => [(editingTpId === null ? 'Trusted Person added: ' : 'Trusted Person updated: ') + person.name + ' (' + person.role + ')', ...events]);
    setTpmMessage(editingTpId === null ? 'Invitation created in this demo. The Trusted Person must accept before becoming active.' : 'Trusted Person details updated. If the mobile number changed, the person must accept the new invitation.');
    setEditingTpId(null);
    setTpName('');
    setTpPhone('');
    setTpPhoneError('');
    setTpRelationship('Family member');
    setTpRole(trustedPersons.some((p) => p.role === 'Primary' && p.id !== editingTpId) ? 'Alternate' : 'Primary');
  };
  const simulateTpAcceptance = (id: number) => {
    setTrustedPersons((current) => current.map((person) => person.id === id ? { ...person, status: 'Registered' } : person));
    const person = trustedPersons.find((item) => item.id === id);
    if (person) setAuditEvents((events) => ['Trusted Person accepted invitation: ' + person.name, ...events]);
  };
  const removeTrustedPerson = (id: number) => {
    const person = trustedPersons.find((item) => item.id === id);
    setTrustedPersons((current) => current.filter((item) => item.id !== id));
    if (person?.role === 'Primary') {
      setTpmEnabled(false);
      setPaymentRequests((current) => current.map((request) => request.trustedPersonId === id && request.status === 'Pending approval' ? { ...request, status: 'Cancelled' } : request));
      setTpmMessage('The Primary Trusted Person was removed. TPM has been disabled until a new Primary accepts the invitation and configuration is saved.');
    }
    if (person) setAuditEvents((events) => ['Trusted Person removed: ' + person.name, ...events]);
  };
  const saveTpmPreferences = () => {
    const threshold = Number(tpmThreshold);
    if (!Number.isFinite(threshold) || threshold <= 0) {
      setTpmMessage('Enter a transaction threshold greater than ₹0.');
      return;
    }
    if (!tpmChannels.length) {
      setTpmMessage('Select at least one payment channel for TPM.');
      return;
    }
    if (!trustedPersons.some((person) => person.role === 'Primary' && person.status === 'Registered')) {
      setTpmMessage('A Primary Trusted Person must accept the invitation before TPM can be enabled.');
      return;
    }
    setAuditEvents((events) => ['TPM configuration saved — threshold ₹' + threshold.toLocaleString('en-IN') + '; channels: ' + tpmChannels.join(', '), ...events]);
    setTpmMessage('Configuration saved. TPM remains OFF until you explicitly switch it ON from the dashboard.');
  };

  const confirmStopSwitch = () => {
    const nextState = !stopSwitchActive;
    setStopSwitchActive(nextState);
    setAuditEvents((events) => [
      nextState ? 'Stop Switch activated — eligible outgoing payments blocked' : 'Stop Switch deactivated — saved payment settings restored',
      ...events,
    ]);
    setNotice(nextState
      ? 'Stop Switch is ACTIVE. Eligible outgoing payments are blocked in this demo.'
      : 'Stop Switch is OFF. Your saved payment settings are restored in this demo.');
    setConfirmationChecked(false);
    setStopDialogOpen(false);
  };

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">T</div><div><h2>TrustFlow</h2><span>AI Payment Protection</span></div></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="navigation">
          <a className="nav-item active" href="#dashboard"><span>▦</span> Dashboard</a>
          <a className="nav-item" href="#protection"><span>◉</span> Stop Switch</a>
          <a className="nav-item" href="#channels"><span>⇄</span> Payment Controls</a>
          <a className="nav-item" href="#trusted-person"><span>♧</span> Trusted Persons</a>
          <a className="nav-item" href="#notifications"><span>♧</span> Notifications</a>
          <a className="nav-item" href="#activity"><span>◷</span> Activity &amp; Audit</a>
        </nav>
        <div className="sidebar-footer"><div className="user-avatar">SK</div><div><strong>Demo Customer</strong><span>Customer account</span></div></div>
      </aside>

      <main className="main-content" id="dashboard">
        <header className="topbar">
          <div><div className="breadcrumb">Workspace / Dashboard</div><h1>Dashboard</h1></div>
          <div className="topbar-right"><span className="demo-badge">● DEMO ENVIRONMENT</span><button className="notification-button" aria-label="Notifications">♧</button><div className="user-avatar">SK</div></div>
        </header>

        <section className="welcome-section">
          <div><h2>Welcome back!</h2><p>Manage your payment security from one place.</p></div>
          <span className={stopSwitchActive ? "account-status account-status-active" : "account-status account-status-inactive"}><span aria-hidden="true">●</span> {stopSwitchActive ? "Emergency protection active" : "Emergency protection inactive"}</span>
        </section>

        <section className="stats-grid">
          <article className="stat-card"><span className="stat-label">Payment channels</span><strong>{controlGroups.channels.filter((key) => controls[key]).length} <small>/ 4</small></strong><span className="stat-note">Channels currently enabled</span></article>
          <article className="stat-card"><span className="stat-label">Card controls</span><strong>{controlGroups.debit.concat(controlGroups.credit).filter((key) => controls[key]).length} <small>/ 2</small></strong><span className="stat-note">Cards currently enabled</span></article>
          <article className="stat-card"><span className="stat-label">Trusted Persons</span><strong>{trustedPersons.filter((person) => person.status === "Registered").length} <small>/ 3</small></strong><span className="stat-note">Accepted contacts</span></article>
          <article className="stat-card"><span className="stat-label">Stop Switch</span><strong className={stopSwitchActive ? "blocked-text" : "safe-text"}>{stopSwitchActive ? "ACTIVE" : "OFF"}</strong><span className="stat-note">{stopSwitchActive ? "Eligible outgoing payments blocked" : "Normal payment operations"}</span></article>
        </section>

        <section className="protection-card" id="protection">
          <div className="protection-icon">!</div>
          <div className="protection-copy"><span className="eyebrow">EMERGENCY PROTECTION</span><h2>Stop all eligible outgoing payments</h2><p>Use the Stop Switch if you suspect fraud, lose your device, or need to secure your payment channels immediately.</p></div>
          <button type="button" className={stopSwitchActive ? "panic-button panic-button-active" : "panic-button"} aria-label={stopSwitchActive ? "Deactivate Stop Switch" : "Activate Stop Switch"} onClick={() => setStopDialogOpen(true)}><span aria-hidden="true" className="panic-icon">{stopSwitchActive ? '!' : '⏻'}</span><span className="panic-label">{stopSwitchActive ? 'STOP ACTIVE' : 'ACTIVATE'}</span><span className="panic-caption">{stopSwitchActive ? 'Tap to deactivate' : 'STOP SWITCH'}</span></button>
        </section>

        {notice && !stopSwitchActive && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">×</button></div>}
        {stopSwitchActive && <div className="active-stop-banner"><strong>STOP SWITCH ACTIVE</strong><span>New eligible outgoing payments and new card purchases are blocked. Incoming credits and existing recurring payments, such as registered subscriptions and EMI instalments, remain unaffected.</span></div>}
        <section className="content-grid">
          <article className="panel" id="channels">
            <div className="panel-heading"><div><h3>Payment protection</h3><p>Your payment security at a glance</p></div>{stopSwitchActive ? <span className="stop-active-pill">Stop Switch ACTIVE</span> : <span className="panel-icon">⌁</span>}</div>
            <div className="control-row"><div className="control-icon">{stopSwitchActive ? '♢' : '⇄'}</div><div className="control-info"><strong>Digital payment channels</strong><span>UPI, IMPS, NEFT and RTGS</span></div><div className="control-actions">{stopSwitchActive && <span className="blocked-pill">Blocked</span>}{stopSwitchActive ? <button type="button" className="view-settings-button" title="View saved settings" aria-label="View saved settings" onClick={() => setManageGroup("channels")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12s3.5-6.5 9.8-6.5 9.8 6.5 9.8 6.5-3.5 6.5-9.8 6.5S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button> : <button className="status-pill manage-link" onClick={() => setManageGroup("channels")}>Manage</button>}</div></div>
            <div className="control-row"><div className="control-icon">{stopSwitchActive ? '♢' : '▣'}</div><div className="control-info"><strong>Debit card controls</strong><span>ATM, POS, online and contactless</span></div><div className="control-actions">{stopSwitchActive && <span className="blocked-pill">Blocked</span>}{stopSwitchActive ? <button type="button" className="view-settings-button" title="View saved settings" aria-label="View saved settings" onClick={() => setManageGroup("debit")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12s3.5-6.5 9.8-6.5 9.8 6.5 9.8 6.5-3.5 6.5-9.8 6.5S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button> : <button className="status-pill manage-link" onClick={() => setManageGroup("debit")}>Manage</button>}</div></div>
            <div className="control-row"><div className="control-icon">{stopSwitchActive ? '♢' : '▣'}</div><div className="control-info"><strong>Credit card controls</strong><span>Spending and transaction permissions</span></div><div className="control-actions">{stopSwitchActive && <span className="blocked-pill">Blocked</span>}{stopSwitchActive ? <button type="button" className="view-settings-button" title="View saved settings" aria-label="View saved settings" onClick={() => setManageGroup("credit")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12s3.5-6.5 9.8-6.5 9.8 6.5 9.8 6.5-3.5 6.5-9.8 6.5S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button> : <button className="status-pill manage-link" onClick={() => setManageGroup("credit")}>Manage</button>}</div></div>
          </article>
          <article className="panel" id="trusted-person">
            <div className="panel-heading"><div><h3>Trusted Person Mechanism</h3><p>Additional authentication for eligible transfers</p></div><span className="panel-icon">♧</span></div>
            <div className="tpm-summary"><div className="tpm-avatar">TP</div><div><strong>{trustedPersons.length} of 3 Trusted Persons</strong><span>{trustedPersons.filter((person) => person.status === 'Registered').length} accepted · {trustedPersons.filter((person) => person.status === 'Pending acceptance').length} awaiting acceptance</span></div></div>
            {trustedPersons.slice().sort((a, b) => a.role === 'Primary' ? -1 : b.role === 'Primary' ? 1 : 0).map((person) => <div className="primary-tp-summary" key={person.id}><strong>{person.role}: {person.name}</strong><span>{person.phone.replace(/^(.{2}).*(.{4})$/, '$1••••••$2')} · {person.status}</span></div>)}
            <div className="threshold-box"><div className="tpm-toggle-row"><span>Configured transaction threshold</span><label className="tpm-enable-control"><span>{tpmEnabled ? 'ON' : 'OFF'}</span><input type="checkbox" role="switch" checked={tpmEnabled} onChange={(event) => { if (event.target.checked) { const primaryReady = trustedPersons.some((p) => p.role === 'Primary' && p.status === 'Registered'); if (!(Number(tpmThreshold) > 0)) { setTpmMessage('Please set a transaction threshold under Configure TPM before enabling TPM.'); return; } if (!primaryReady) { setTpmMessage('Please register a Primary Trusted Person and complete acceptance before enabling TPM.'); return; } if (!tpmChannels.length) { setTpmMessage('Please select at least one eligible channel under Configure TPM.'); return; } } setTpmEnabled(event.target.checked); if (!event.target.checked) { setPaymentRequests((items) => items.map((request) => request.status === 'Pending approval' ? { ...request, status: 'Cancelled' } : request)); setPaymentMessage('TPM switched OFF. Any pending demo approval requests have been cancelled; no payment will be executed from them.'); } setAuditEvents((events) => ['TPM switched ' + (event.target.checked ? 'ON' : 'OFF') + ' by customer' + (!event.target.checked ? ' · pending requests cancelled' : ''), ...events]); }} /></label></div><strong>{Number(tpmThreshold) > 0 ? '₹' + Number(tpmThreshold).toLocaleString('en-IN') : 'Not configured'}</strong><small className={tpmEnabled ? 'tpm-status-enabled' : 'tpm-status-off'}>{tpmEnabled ? 'TPM enabled in demo' : 'TPM OFF'}</small>{tpmChannels.length > 0 && <small>Channels: {tpmChannels.join(', ')}</small>}{tpmMessage && <small className="field-error">{tpmMessage}</small>}</div>
            <button className="secondary-button tpm-configure-button" onClick={() => { setTpmModalOpen(true); setTpmMessage(''); }}>Configure TPM</button>
          </article>
        </section>


        <section className="panel simulator-panel">
          <div className="panel-heading"><div><h3>Try a simulated payment</h3><p>Test how payment controls and Stop Switch affect a transaction</p></div><span className="panel-icon">⇄</span></div>
          <div className="role-switch" aria-label="Choose demo view"><button className={activeRole === 'Customer' ? 'role-active' : ''} onClick={() => setActiveRole('Customer')}>Customer view</button><button className={activeRole === 'Trusted Person' ? 'role-active' : ''} onClick={() => setActiveRole('Trusted Person')}>Trusted Person view</button></div>
          {activeRole === 'Customer' ? <div className="payment-demo-form">
            <h4>Initiate a simulated payment</h4><p>Payments above your saved TPM threshold on selected channels require approval before they can proceed.</p>
            <div className="tpm-rule-indicator" role="status">{tpmEnabled ? 'TPM is ON · Approval required above ₹' + Number(tpmThreshold).toLocaleString('en-IN') + ' for: ' + tpmChannels.join(', ') : 'TPM is OFF · Payments will not require Trusted Person approval'}</div>
            <div className="payment-demo-grid">
              <label>Payment channel<select value={paymentChannel} onChange={(event) => setPaymentChannel(event.target.value)}><option>UPI</option><option>IMPS</option><option>NEFT</option><option>RTGS</option></select></label>
              <label>Amount (INR)<input type="number" min="1" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>
              <label>Beneficiary name / ID<input value={paymentBeneficiary} onChange={(event) => setPaymentBeneficiary(event.target.value)} placeholder="e.g. ABC Services" /></label>
              <label>Narration (optional)<input value={paymentNarration} onChange={(event) => setPaymentNarration(event.target.value)} placeholder="Payment description" /></label>
            </div>
            <button className="tpm-save-button payment-submit" onClick={initiateTpmPayment}>Submit simulated payment</button>
            {paymentMessage && <div className="tpm-message" role="status">{paymentMessage}</div>}
          </div> : <div className="payment-demo-form">
            <h4>Trusted Person approval inbox</h4><p>Demo view for the currently registered Trusted Person. Opening a request is not approval; choose a decision for each transaction.</p>
            {paymentRequests.filter((request) => trustedPersons.some((person) => person.id === request.trustedPersonId && person.status === 'Registered')).length === 0 ? <p className="empty-requests">No approval requests at the moment.</p> : paymentRequests.filter((request) => trustedPersons.some((person) => person.id === request.trustedPersonId && person.status === 'Registered')).map((request) => <div className="approval-request" key={request.id}>
              <div className="approval-request-heading"><strong>{request.channel} transfer · ₹{request.amount.toLocaleString('en-IN')}</strong><span className={request.status === 'Pending approval' ? 'tp-pending' : request.status === 'Approved' ? 'tp-accepted' : 'effective-blocked'}>{request.status}</span></div>
              <div className="tp-request-details"><p><b>Notification:</b> TrustFlow · Payment approval request</p><p><b>Customer:</b> Demo Customer · ID DEMO-001</p><p><b>Amount:</b> ₹{request.amount.toLocaleString('en-IN')}</p><p><b>Payment channel:</b> {request.channel}</p><p><b>Beneficiary:</b> {request.beneficiary}</p><p><b>Narration:</b> {request.narration || 'Not provided'}</p><p><b>Request reference:</b> TF-{request.id}</p><p><b>Received:</b> {request.createdAt}</p><p><b>Respond by:</b> {new Date(request.expiresAt).toLocaleTimeString()}</p></div>
              {request.status === 'Pending approval' && <div className="request-countdown">Time remaining: {Math.max(0, Math.ceil((request.expiresAt - clockNow) / 1000))} seconds</div>}
              {request.status === 'Pending approval' && <div className="tp-row-actions"><button className="tpm-add-button" onClick={() => decidePaymentRequest(request.id, 'Approved')}>Approve this payment</button><button className="cancel-button" onClick={() => decidePaymentRequest(request.id, 'Rejected')}>Reject payment</button></div>}
              {request.status === 'Expired' && <small className="request-expired-note">Approval window expired. The payment was not executed.</small>}
            </div>)}
          </div>}
          {activeRole === 'Customer' && paymentRequests.length > 0 && <div className="payment-demo-form"><h4>Payment request history</h4>{paymentRequests.map((request) => <div className="approval-request" key={request.id}><div className="approval-request-heading"><strong>{request.channel} · ₹{request.amount.toLocaleString('en-IN')} · {request.beneficiary}</strong><span>{request.status}</span></div>{request.status === 'Pending approval' && <><div className="request-countdown">Time remaining: {Math.max(0, Math.ceil((request.expiresAt - clockNow) / 1000))} seconds</div><button className="text-action danger-action" onClick={() => cancelPaymentRequest(request.id)}>Cancel request</button></>}{request.status === 'Expired' && <small className="request-expired-note">Approval window expired. Payment was not executed.</small>}</div>)}</div>}
          <div className="simulator-buttons">{(['UPI','IMPS','NEFT','RTGS'] as ControlKey[]).map((key) => <button key={key} className="simulator-button" onClick={() => runPaymentTest(key)}>Test {key}</button>)}<button className="simulator-button" onClick={() => runPaymentTest('Debit card POS purchase')}>Test debit card POS purchase</button><button className="simulator-button" onClick={() => runPaymentTest('Credit card online purchase')}>Test credit card online purchase</button><button className="simulator-button" onClick={() => runPaymentTest('New payment mandate')}>Test new payment mandate</button><button className="simulator-button" onClick={() => runPaymentTest('New UPI registration')}>Test new UPI registration</button></div>
          {testResult && <div className={testResult.startsWith('APPROVED') ? 'test-result test-approved' : 'test-result test-blocked'} role="status">{testResult}</div>}
          <span className="simulator-footnote">Demo test attempts: {testCount} · Transactions are simulated; no money moves.</span>
        </section>

        <section className="panel activity-panel" id="activity">
          <div className="panel-heading"><div><h3>Recent activity</h3><p>Illustrative activity for the demo environment</p></div><span className="view-all">View all</span></div>
          {auditEvents.map((event, index) => <div className="activity-row" key={`audit-${index}`}><div className="activity-dot" /><div className="activity-info"><strong>{event}</strong><span>TrustFlow demo · Audit event</span></div><span className="activity-time">Just now</span><span className="activity-status">Recorded</span></div>)}
          {activities.map((activity) => <div className="activity-row" key={`${activity.title}-${activity.time}`}>
            <div className="activity-dot" /><div className="activity-info"><strong>{activity.title}</strong><span>{activity.detail}</span></div>
            <span className="activity-time">{activity.time}</span>
            <span className={activity.status === 'Pending' ? 'activity-status pending' : 'activity-status'}>{activity.status}</span>
          </div>)}
        </section>

        {manageGroup && <div className="modal-backdrop" role="presentation"><section className="stop-modal controls-modal" role="dialog" aria-modal="true" aria-labelledby="controls-dialog-title"><button type="button" className="modal-close" aria-label="Close payment controls" onClick={() => setManageGroup(null)}>×</button><span className="eyebrow">PAYMENT CONTROLS</span><h2 id="controls-dialog-title">{manageGroup === 'channels' ? 'Digital payment channels' : manageGroup === 'debit' ? 'Debit card controls' : 'Credit card controls'}</h2><p>{stopSwitchActive ? 'Stop Switch is active. Your saved settings are shown but cannot be changed until Stop Switch is deactivated.' : 'Turn individual payment methods on or off. These saved preferences apply when Stop Switch is inactive.'}</p>{controlGroups[manageGroup].map((key) => <Fragment key={key}><label className="setting-row" key={key}><span><strong>{key}</strong><small>{stopSwitchActive ? 'Saved preference · Overridden by Stop Switch' : 'Master permission · Customer preference'}</small></span><input className="toggle-input" type="checkbox" role="switch" checked={controls[key]} disabled={stopSwitchActive} onChange={() => toggleControl(key)} /><b className={stopSwitchActive ? 'effective-blocked' : controls[key] ? 'effective-on' : 'effective-off'}>{stopSwitchActive ? 'Blocked' : controls[key] ? 'ON' : 'OFF'}</b></label>{(manageGroup === 'debit' || manageGroup === 'credit') && <div className="card-subsettings"><p>Transaction permissions</p>{(['ATM','POS','Online','Contactless','Domestic','International'] as CardSettingKey[]).map((setting) => <label className="setting-row subsetting-row" key={setting}><span><strong>{setting}</strong><small>{stopSwitchActive ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span><input className="toggle-input" type="checkbox" role="switch" checked={cardSettings[manageGroup][setting]} disabled={stopSwitchActive || !controls[key]} onChange={() => toggleCardSetting(manageGroup, setting)} /><b className={stopSwitchActive ? 'effective-blocked' : !controls[key] || !cardSettings[manageGroup][setting] ? 'effective-off' : 'effective-on'}>{stopSwitchActive ? 'Blocked' : !controls[key] || !cardSettings[manageGroup][setting] ? 'OFF' : 'ON'}</b></label>)}</div>}</Fragment>)}{manageGroup === 'channels' && <div className="additional-protections"><h3>Additional protections</h3><p>{stopSwitchActive ? 'These activities are blocked while Stop Switch is active.' : 'These activities are permitted while Stop Switch is inactive.'}</p><div className="restriction-row"><span><strong>New payment mandates &amp; standing instructions</strong><small>Creating new recurring payment instructions</small></span><b className={stopSwitchActive ? 'restriction-blocked' : 'restriction-available'}>{stopSwitchActive ? 'Blocked' : 'Available'}</b></div><div className="restriction-row"><span><strong>New UPI registration on third-party apps</strong><small>Registering this bank account on another UPI app</small></span><b className={stopSwitchActive ? 'restriction-blocked' : 'restriction-available'}>{stopSwitchActive ? 'Blocked' : 'Available'}</b></div></div>}<div className="modal-actions"><button className="cancel-button" onClick={() => setManageGroup(null)}>Done</button></div><small>Prototype only · Changes apply immediately and are stored in page state until refresh.</small></section></div>}
        {tpmModalOpen && <div className="modal-backdrop" role="presentation"><section className="stop-modal controls-modal tpm-modal" role="dialog" aria-modal="true" aria-labelledby="tpm-dialog-title"><button type="button" className="modal-close" aria-label="Close TPM configuration" onClick={() => setTpmModalOpen(false)}>×</button><span className="eyebrow">TRUSTED PERSON MECHANISM</span><h2 id="tpm-dialog-title">Configure TPM</h2><p>Add people you trust to provide transaction-specific approval for eligible transfers above your chosen threshold. A Trusted Person does not get access to your account or balance.</p>
          <div className="tpm-form-section"><h3>1. Register Trusted Persons</h3><p>You can add up to three people: one Primary and up to two Alternates.</p>
            {trustedPersons.map((person) => <div className="tp-person-row" key={person.id}><div><strong>{person.role}: {person.name}</strong><small>{person.relationship} · {person.phone}</small><small className={person.status === 'Registered' ? 'tp-accepted' : 'tp-pending'}>{person.status}</small></div><div className="tp-row-actions"><button className="text-action" onClick={() => { setEditingTpId(person.id); setTpName(person.name); setTpPhone(person.phone); setTpRelationship(person.relationship); setTpRole(person.role); setTpPhoneError(''); setTpmMessage(''); }}>Edit</button>{person.status === 'Pending acceptance' && <button className="text-action" onClick={() => simulateTpAcceptance(person.id)}>Simulate acceptance</button>}<button className="text-action danger-action" onClick={() => removeTrustedPerson(person.id)}>Remove</button></div></div>)}
            {(trustedPersons.length < 3 || editingTpId !== null) && <div className="tpm-fields"><label>Full name<input value={tpName} onChange={(event) => setTpName(event.target.value)} placeholder="Trusted Person's name" /></label><label>Mobile number<input value={tpPhone} onChange={(event) => { setTpPhone(event.target.value); setTpPhoneError(''); }} onBlur={() => { const digits = tpPhone.replace(/[^0-9]/g, ''); setTpPhoneError(tpPhone && (digits.length < 10 || digits.length > 15) ? 'Enter a valid mobile number with 10–15 digits.' : ''); }} aria-invalid={!!tpPhoneError} placeholder="10–15 digits, include country code if needed" />{tpPhoneError && <small className="field-error" role="alert">{tpPhoneError}</small>}</label><div className="tpm-field-pair"><label>Relationship<select value={tpRelationship} onChange={(event) => setTpRelationship(event.target.value)}><option>Family member</option><option>Friend</option><option>Other</option></select></label><label>Role<select value={tpRole} onChange={(event) => setTpRole(event.target.value as 'Primary' | 'Alternate')}><option>Primary</option><option>Alternate</option></select></label></div><div className="tp-row-actions form-actions"><button className="tpm-add-button" onClick={saveTrustedPerson}>{editingTpId === null ? "Add Trusted Person" : "Save changes"}</button>{editingTpId !== null && <button className="cancel-button" onClick={() => { setEditingTpId(null); setTpName(""); setTpPhone(""); setTpPhoneError(""); setTpmMessage(""); }}>Cancel edit</button>}</div></div>}
          </div>
          <div className="tpm-form-section"><h3>2. Set transaction threshold</h3><label className="tpm-threshold-field">Request Trusted Person approval for transfers above (INR)<input type="number" min="1" value={tpmThreshold} onChange={(event) => setTpmThreshold(event.target.value)} placeholder="e.g. 25000" /></label><h3 className="tpm-channel-heading">3. Select eligible payment channels</h3><div className="tpm-channel-list">{['UPI','IMPS','NEFT','RTGS'].map((channel) => <label key={channel}><input type="checkbox" checked={tpmChannels.includes(channel)} onChange={() => setTpmChannels((current) => current.includes(channel) ? current.filter((item) => item !== channel) : [...current, channel])} />{channel}</label>)}</div><button className="tpm-save-button" onClick={saveTpmPreferences}>Save TPM configuration</button></div>
          {tpmMessage && <div className={`tpm-message ${/Enter |valid|must |already |Select |cannot|up to three/i.test(tpmMessage) ? 'tpm-message-error' : 'tpm-message-success'}`} role="status">{tpmMessage}</div>}<div className="modal-actions"><button className="cancel-button" onClick={() => setTpmModalOpen(false)}>Done</button></div><small>Prototype only · Invitations and acceptance are simulated. Production requires secure identity verification, authentication and the applicable cooling period.</small></section></div>}
        {stopDialogOpen && <div className="modal-backdrop" role="presentation"><section className="stop-modal" role="dialog" aria-modal="true" aria-labelledby="stop-dialog-title"><div className="modal-symbol">!</div><span className="eyebrow">EMERGENCY PROTECTION</span><h2 id="stop-dialog-title">{stopSwitchActive ? 'Deactivate Stop Switch?' : 'Activate Stop Switch?'}</h2><p>{stopSwitchActive ? 'This demo will restore the payment settings that were in place before activation.' : 'This demo will block eligible customer-initiated outgoing payments across supported channels and new debit/credit card spend authorisations. Incoming credits remain available.'}</p><label className="confirm-check"><input type="checkbox" checked={confirmationChecked} onChange={(event) => setConfirmationChecked(event.target.checked)} /><span>{stopSwitchActive ? 'I understand payment controls will be restored.' : 'I understand eligible outgoing payments will be blocked.'}</span></label><div className="modal-actions"><button className="cancel-button" onClick={() => { setStopDialogOpen(false); setConfirmationChecked(false); }}>Cancel</button><button className={stopSwitchActive ? 'modal-confirm deactivate-button' : 'modal-confirm'} disabled={!confirmationChecked} onClick={confirmStopSwitch}>{stopSwitchActive ? 'Confirm deactivation' : 'Confirm activation'}</button></div><small>Prototype only · No real bank account or payment rail is changed.</small></section></div>}
        <footer className="footer"><span>TrustFlow AI · MVP 1.0 · Prototype environment</span><span>Simulated banking experience — no real payments</span></footer>
      </main>
    </div>
  );
}

export default App;
