import { Fragment, useEffect, useRef, useState } from 'react';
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

function DemoApp() {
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
  const [tpmActivationState, setTpmActivationState] = useState('OFF');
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
  const [tpPhonePage, setTpPhonePage] = useState<'notifications' | 'secure-link'>('notifications');
  const [tpPhoneChannel, setTpPhoneChannel] = useState<'SMS' | 'Email' | 'WhatsApp'>('SMS');
  const [tpPhoneRequestId, setTpPhoneRequestId] = useState<number | null>(null);
  const [tpPhoneOverlayOpen, setTpPhoneOverlayOpen] = useState(false);
  const [activationNoticePending, setActivationNoticePending] = useState(false);
  const [readPhoneNotices, setReadPhoneNotices] = useState<string[]>(() => { try { return JSON.parse(sessionStorage.getItem('trustflow-read-tp-notices') || '[]'); } catch { return []; } });
  useEffect(() => { sessionStorage.setItem('trustflow-read-tp-notices', JSON.stringify(readPhoneNotices)); }, [readPhoneNotices]);
  const openPhoneRequest = (id: number) => { setReadPhoneNotices((current) => [...new Set([...current, 'request-' + id])]); setTpPhoneRequestId(id); setTpPhonePage('secure-link'); };
  const openPhoneInvitation = (id: number) => { setReadPhoneNotices((current) => [...new Set([...current, 'invitation-' + id])]); setTpPhoneRequestId(null); setTpPhonePage('secure-link'); };
  const [approvalWindowSeconds, setApprovalWindowSeconds] = useState<60 | 90>(60);
  const [backendLoaded, setBackendLoaded] = useState(false);
  const lastAuditCount = useRef(0);
  const previousActivationState = useRef<string | null>(null);
  const applyingRemote = useRef(false);
  const lastRemoteUpdate = useRef(0);
  const backendClientId = useRef('');
  if (!backendClientId.current) {
    backendClientId.current = sessionStorage.getItem('trustflow-demo-client-id') || ('demo-tab-' + Math.random().toString(36).slice(2));
    sessionStorage.setItem('trustflow-demo-client-id', backendClientId.current);
  }

  useEffect(() => {
    const newEvents = auditEvents.slice(0, Math.max(0, auditEvents.length - lastAuditCount.current));
    lastAuditCount.current = auditEvents.length;
    for (const event of newEvents) {
      void fetch('http://127.0.0.1:4179/api/audit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event, actor: activeRole }) }).catch(() => undefined);
    }
  }, [auditEvents, activeRole]);

  useEffect(() => {
    let active = true;
    const applySession = (data: any, initial = false) => {
      applyingRemote.current = true;
      const nextActivation = data.activationState || (data.tpmEnabled ? 'Active' : 'OFF');
      if (!initial && previousActivationState.current && previousActivationState.current !== 'Active' && nextActivation === 'Active') setActivationNoticePending(true);
      previousActivationState.current = nextActivation;
      setStopSwitchActive(!!data.stopSwitchActive);
      if (data.controls) setControls(data.controls);
      if (data.cardSettings) setCardSettings(data.cardSettings);
      if (Array.isArray(data.trustedPersons)) setTrustedPersons(data.trustedPersons);
      setTpmEnabled(!!data.tpmEnabled);
      setTpmActivationState(nextActivation);
      setTpmThreshold(String(data.tpmThreshold ?? ''));
      if (Array.isArray(data.tpmChannels)) setTpmChannels(data.tpmChannels);
      if (Array.isArray(data.paymentRequests)) setPaymentRequests(data.paymentRequests);
      if (Array.isArray(data.auditEvents)) { lastAuditCount.current = data.auditEvents.length; setAuditEvents(data.auditEvents); }
      if (Number.isFinite(data.testCount)) setTestCount(data.testCount);
      setApprovalWindowSeconds(data.demoSettings?.approvalWindowSeconds === 90 ? 90 : 60);
      lastRemoteUpdate.current = Number(data.updatedAt) || 0;
      window.setTimeout(() => { applyingRemote.current = false; }, 150);
    };
    const syncSession = async (initial = false) => {
      try {
        const response = await fetch('http://127.0.0.1:4179/api/demo-session');
        if (!response.ok) return;
        const data = await response.json();
        if (!active) return;
        if (initial || (data.updatedAt > lastRemoteUpdate.current && data.updatedBy !== backendClientId.current)) applySession(data, initial);
      } catch { /* The demo UI remains usable when the local console is closed. */ }
    };
    void syncSession(true).then(() => { if (active) setBackendLoaded(true); });
    const timer = window.setInterval(() => void syncSession(), 1500);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!backendLoaded || applyingRemote.current) return;
    const timeout = window.setTimeout(() => {
      const session = { stopSwitchActive, controls, cardSettings, trustedPersons, tpmEnabled, tpmThreshold, tpmChannels, paymentRequests, auditEvents, testCount };
      void fetch('http://127.0.0.1:4179/api/demo-session', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, clientId: backendClientId.current }) })
        .then((response) => response.ok ? response.json() : null)
        .then((data) => { if (data) lastRemoteUpdate.current = Number(data.updatedAt) || lastRemoteUpdate.current; })
        .catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [backendLoaded, stopSwitchActive, controls, cardSettings, trustedPersons, tpmEnabled, tpmThreshold, tpmChannels, paymentRequests, auditEvents, testCount]);

  const recordDemoTransaction = (entry: { id: string; sourceReference?: string; paymentType: string; amount: number; beneficiary: string; status: string; reason: string; occurredAt?: string; expiresAt?: number }) => {
    void fetch('http://127.0.0.1:4179/api/transactions/record', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...entry, actor: activeRole }) }).catch(() => undefined);
  };

  useEffect(() => { const timer = window.setInterval(() => setClockNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    const expiredIds = paymentRequests.filter((request) => request.status === 'Pending approval' && request.expiresAt <= clockNow).map((request) => request.id);
    if (!expiredIds.length) return;
    setPaymentRequests((items) => items.map((request) => expiredIds.includes(request.id) && request.status === 'Pending approval' ? { ...request, status: 'Expired' } : request));
    setPaymentMessage((message) => message.startsWith('PENDING:') ? 'EXPIRED: The Trusted Person approval window expired. The payment was not executed.' : message);
    setAuditEvents((events) => ['TPM approval expired — request ' + expiredIds.join(', ') + '; payment not executed', ...events]);
    for (const request of paymentRequests.filter((item) => expiredIds.includes(item.id))) recordDemoTransaction({ id: 'UI-REQ-' + request.id, sourceReference: String(request.id), paymentType: request.channel, amount: request.amount, beneficiary: request.beneficiary, status: 'Expired', reason: 'Trusted Person response deadline expired; payment was not executed.' });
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
    const transactionId = 'UI-' + Date.now();
    recordDemoTransaction({ id: transactionId, sourceReference: transactionId, paymentType: scenario, amount: Number(paymentAmount) || 0, beneficiary: paymentBeneficiary.trim() || 'Demo scenario', status: allowed ? 'Approved' : 'Blocked', reason });
  };


  const initiateTpmPayment = () => {
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) { setPaymentMessage('Enter a valid payment amount greater than ₹0.'); return; }
    if (!paymentBeneficiary.trim()) { setPaymentMessage('Enter the beneficiary name or account identifier.'); return; }
    if (stopSwitchActive) { const reason = 'Stop Switch is active. This eligible outgoing payment cannot proceed.'; setPaymentMessage('BLOCKED: ' + reason); setAuditEvents((events) => ['Payment blocked by active Stop Switch — ' + paymentChannel + ' ₹' + amount, ...events]); const id = 'UI-' + Date.now(); recordDemoTransaction({ id, paymentType: paymentChannel, amount, beneficiary: paymentBeneficiary.trim(), status: 'Blocked', reason }); return; }
    if (!controls[paymentChannel as ControlKey]) { const reason = paymentChannel + ' is disabled in Payment Controls.'; setPaymentMessage('BLOCKED: ' + reason); const id = 'UI-' + Date.now(); recordDemoTransaction({ id, paymentType: paymentChannel, amount, beneficiary: paymentBeneficiary.trim(), status: 'Blocked', reason }); return; }
    // Evaluate TPM from the saved configuration at the point of payment.
    // A matching channel and an amount strictly above the threshold must never
    // fall through to the ordinary "approved" path.
    const configuredThreshold = Number(tpmThreshold);
    const channelRequiresTpm = tpmChannels.some((channel) => channel.trim().toUpperCase() === paymentChannel.trim().toUpperCase());
    const needsApproval = tpmEnabled && Number.isFinite(configuredThreshold) && configuredThreshold > 0 && channelRequiresTpm && amount > configuredThreshold;
    if (needsApproval) {
      const primary = trustedPersons.find((person) => person.role === 'Primary' && person.status === 'Registered');
      if (!primary) { const reason = 'TPM applies, but no accepted Primary Trusted Person is available. The payment has not been executed.'; setPaymentMessage('BLOCKED: ' + reason); setAuditEvents((events) => ['Payment blocked — TPM rule matched but no accepted Primary Trusted Person was available', ...events]); const id = 'UI-' + Date.now(); recordDemoTransaction({ id, paymentType: paymentChannel, amount, beneficiary: paymentBeneficiary.trim(), status: 'Blocked', reason }); return; }
      const request: PaymentRequest = { id: Date.now(), channel: paymentChannel, amount, beneficiary: paymentBeneficiary.trim(), narration: paymentNarration.trim(), trustedPersonId: primary.id, status: 'Pending approval', createdAt: new Date().toLocaleString(), expiresAt: Date.now() + approvalWindowSeconds * 1000 };
      setPaymentRequests((items) => [request, ...items]);
      setPaymentMessage('PENDING: This payment is held for Trusted Person approval. It has not been executed. Approval window: ' + approvalWindowSeconds + ' seconds.');
      setAuditEvents((events) => ['TPM approval requested — ' + paymentChannel + ' ₹' + amount + ' to ' + request.beneficiary + ' · ' + approvalWindowSeconds + '-second demo deadline', ...events]);
      recordDemoTransaction({ id: 'UI-REQ-' + request.id, sourceReference: String(request.id), paymentType: paymentChannel, amount, beneficiary: request.beneficiary, status: request.status, reason: 'Awaiting Trusted Person response until ' + new Date(request.expiresAt).toLocaleTimeString(), expiresAt: request.expiresAt });
    } else {
      setPaymentMessage('APPROVED IN DEMO: The payment passed the configured controls. No real payment was made.');
      setAuditEvents((events) => ['Simulated payment passed controls — ' + paymentChannel + ' ₹' + amount + ' to ' + paymentBeneficiary.trim(), ...events]);
      const id = 'UI-' + Date.now(); recordDemoTransaction({ id, paymentType: paymentChannel, amount, beneficiary: paymentBeneficiary.trim(), status: 'Approved', reason: 'No configured Trusted Person approval was required.' });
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
    recordDemoTransaction({ id: 'UI-REQ-' + id, sourceReference: String(id), paymentType: request.channel, amount: request.amount, beneficiary: request.beneficiary, status: decision, reason: 'Trusted Person ' + decision.toLowerCase() + ' the simulated approval request.' });
    setPaymentMessage(decision === 'Approved' ? 'Trusted Person approved the request. Demo payment completed after approval; no real money moved.' : 'Trusted Person rejected the request. The demo payment was not executed.');
  };
  const cancelPaymentRequest = (id: number) => {
    const request = paymentRequests.find((item) => item.id === id);
    if (!request || request.status !== 'Pending approval') return;
    setPaymentRequests((items) => items.map((item) => item.id === id ? { ...item, status: 'Cancelled' } : item));
    setAuditEvents((events) => ['Customer cancelled pending TPM request ' + id, ...events]);
    recordDemoTransaction({ id: 'UI-REQ-' + id, sourceReference: String(id), paymentType: request.channel, amount: request.amount, beneficiary: request.beneficiary, status: 'Cancelled', reason: 'Customer cancelled the pending Trusted Person request.' });
    setPaymentMessage('Pending request cancelled. A later response to this request will not change its status.');
  };

  const handleTpmToggle = async (enabled: boolean) => {
    if (enabled) {
      const primaryReady = trustedPersons.some((person) => person.role === 'Primary' && person.status === 'Registered');
      if (!(Number(tpmThreshold) > 0)) { setTpmMessage('Please set a transaction threshold under Configure TPM before enabling TPM.'); return; }
      if (!primaryReady) { setTpmMessage('Please register a Primary Trusted Person and complete acceptance before enabling TPM.'); return; }
      if (!tpmChannels.length) { setTpmMessage('Please select at least one eligible channel under Configure TPM.'); return; }
      try {
        const session = { stopSwitchActive, controls, cardSettings, trustedPersons, tpmEnabled: false, tpmThreshold, tpmChannels, paymentRequests, auditEvents, testCount };
        const saved = await fetch('http://127.0.0.1:4179/api/demo-session', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, clientId: backendClientId.current }) });
        if (!saved.ok) throw new Error('Could not save TPM setup to the local demo backend.');
        const response = await fetch('http://127.0.0.1:4179/api/tpm/activation', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not start TPM activation cooling.');
        setTpmActivationState(result.tpm.activationState);
        setTpmMessage('TPM activation cooling started for ' + result.demoSettings.activationCoolingSeconds + ' seconds in this demo. TPM becomes active when the timer ends.');
        setAuditEvents((events) => ['TPM activation cooling started · ' + result.demoSettings.activationCoolingSeconds + '-second demo timer', ...events]);
      } catch (error) { setTpmMessage(error instanceof Error ? error.message : 'Local backend unavailable; TPM activation was not started.'); }
      return;
    }
    setTpmEnabled(false);
    setTpmActivationState('OFF');
    setPaymentRequests((items) => items.map((request) => request.status === 'Pending approval' ? { ...request, status: 'Cancelled' } : request));
    setPaymentMessage('TPM switched OFF. Any pending demo approval requests have been cancelled; no payment will be executed from them.');
    setAuditEvents((events) => ['TPM switched OFF by customer · pending requests cancelled', ...events]);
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
            <div className="threshold-box"><div className="tpm-toggle-row"><span>Configured transaction threshold</span><label className="tpm-enable-control"><span>{tpmEnabled ? 'ON' : 'OFF'}</span><input type="checkbox" role="switch" checked={tpmEnabled} disabled={tpmActivationState === 'Cooling'} onChange={(event) => { void handleTpmToggle(event.target.checked); }} /></label></div><strong>{Number(tpmThreshold) > 0 ? '₹' + Number(tpmThreshold).toLocaleString('en-IN') : 'Not configured'}</strong><small className={tpmEnabled ? 'tpm-status-enabled' : tpmActivationState === 'Cooling' ? 'tp-pending' : 'tpm-status-off'}>{tpmEnabled ? 'TPM enabled in demo' : tpmActivationState === 'Cooling' ? 'Activation cooling in progress' : 'TPM OFF'}</small>{tpmChannels.length > 0 && <small>Channels: {tpmChannels.join(', ')}</small>}{tpmMessage && <small className="field-error">{tpmMessage}</small>}</div>
            <button className="secondary-button tpm-configure-button" onClick={() => { setTpmModalOpen(true); setTpmMessage(''); }}>Configure TPM</button>
          </article>
        </section>


        {activeRole === 'Customer' && <button className="tp-phone-launcher" type="button" onClick={() => { setTpPhoneOverlayOpen(true); setTpPhonePage('notifications'); setActiveRole('Trusted Person'); }} aria-label="Open Trusted Person phone"><span>▯</span><b>TP phone</b>{(paymentRequests.filter(r=>r.status==='Pending approval'&&!readPhoneNotices.includes('request-'+r.id)).length+trustedPersons.filter(p=>p.status==='Pending acceptance'&&!readPhoneNotices.includes('invitation-'+p.id)).length+(activationNoticePending&&!readPhoneNotices.includes('activation')?1:0))>0&&<i>{paymentRequests.filter(r=>r.status==='Pending approval'&&!readPhoneNotices.includes('request-'+r.id)).length+trustedPersons.filter(p=>p.status==='Pending acceptance'&&!readPhoneNotices.includes('invitation-'+p.id)).length+(tpmEnabled&&tpmActivationState==='Active'&&!readPhoneNotices.includes('activation')?1:0)}</i>}</button>}
        <section className="panel simulator-panel">
          <div className="panel-heading"><div><h3>Try a simulated payment</h3><p>Test how payment controls and Stop Switch affect a transaction</p></div><span className="panel-icon">⇄</span></div>
          <div className="role-switch" aria-label="Choose demo view"><button className={activeRole === 'Customer' ? 'role-active' : ''} onClick={() => setActiveRole('Customer')}>Customer view</button><button className={activeRole === 'Trusted Person' ? 'role-active' : ''} onClick={() => { setActiveRole('Trusted Person'); setTpPhoneOverlayOpen(true); setTpPhonePage('notifications'); }}>Trusted Person view</button></div>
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
          </div> : <div className={"tp-phone-layout"+(tpPhoneOverlayOpen?" tp-phone-floating":"")}><div className="tp-phone-explainer"><span className="eyebrow">TRUSTED PERSON NOTIFICATIONS</span><h4>No app required</h4><p>The TP receives a simulated message with a secure review link. Tapping the notification opens the review page in the phone’s browser.</p>{tpPhoneOverlayOpen&&<button className="tp-phone-close" onClick={()=>{setTpPhoneOverlayOpen(false);setActiveRole("Customer")}} aria-label="Close TP phone">×</button>}<div className="phone-channel-picks">{(['SMS','WhatsApp','Email'] as const).map(channel=><button key={channel} className={tpPhoneChannel===channel?'selected':''} onClick={()=>setTpPhoneChannel(channel)}>{channel}</button>)}</div><small>Demo only · No real SMS, WhatsApp, or email is sent.</small></div><div className="tp-iphone"><div className="tp-iphone-screen"><div className="tp-dynamic-island"/><div className="tp-statusbar"><b>9:41</b><span>●●● ◉ ▰</span></div>{tpPhonePage==='notifications'?<div className="tp-lockscreen"><div className="tp-lock-date">Wednesday, December 2</div><div className="tp-lock-time">9:41</div><div className="tp-notification-stack"><div className="tp-notification-label">NOTIFICATION CENTRE <span>DEMO</span></div>{paymentRequests.filter(r=>r.status==='Pending approval'&&!readPhoneNotices.includes('request-'+r.id)).map(request=><button key={request.id} className="tp-notification" onClick={()=>openPhoneRequest(request.id)}><span className={'tp-notification-icon '+tpPhoneChannel.toLowerCase()}>{tpPhoneChannel==='Email'?'✉':tpPhoneChannel==='WhatsApp'?'◉':'▤'}</span><span><small>{tpPhoneChannel==='Email'?'TRUSTFLOW BANK':tpPhoneChannel==='WhatsApp'?'WHATSAPP · TRUSTFLOW':'MESSAGES · TRUSTFLOW'} · NOW</small><b>Payment approval requested</b><em>{request.channel} · ₹{request.amount.toLocaleString('en-IN')} to {request.beneficiary}</em><u>Tap to securely review</u></span></button>)}{trustedPersons.filter(p=>p.status==='Pending acceptance'&&!readPhoneNotices.includes('invitation-'+p.id)).map(person=><button key={person.id} className="tp-notification" onClick={()=>openPhoneInvitation(person.id)}><span className="tp-notification-icon">♧</span><span><small>{tpPhoneChannel.toUpperCase()} · TRUSTFLOW · NOW</small><b>Trusted Person invitation</b><em>You’ve been invited by a customer to review eligible payments.</em><u>Tap to securely review</u></span></button>)}{activationNoticePending&&!readPhoneNotices.includes('activation')&&<button className="tp-notification" onClick={()=>{setReadPhoneNotices(current=>[...new Set([...current,'activation'])]);setActivationNoticePending(false);setTpPhonePage('secure-link');setTpPhoneRequestId(null)}}><span className="tp-notification-icon mail">✉</span><span><small>EMAIL · TRUSTFLOW BANK</small><b>Trusted Person protection is active</b><em>Read the approval and safety guidance.</em><u>Open message</u></span></button>}{!paymentRequests.some(r=>r.status==='Pending approval'&&!readPhoneNotices.includes('request-'+r.id))&&!trustedPersons.some(p=>p.status==='Pending acceptance'&&!readPhoneNotices.includes('invitation-'+p.id))&&!(activationNoticePending&&!readPhoneNotices.includes('activation'))&&<p className="tp-phone-empty">No new notifications yet. Submit a payment over the TPM threshold to create one.</p>}</div><div className="tp-home-indicator" aria-hidden="true"/></div>:<div className="tp-secure-page"><div className="tp-browser-bar"><button onClick={()=>setTpPhonePage('notifications')}>‹</button><span>🔒 demo.trustflow.local/review</span><b>•••</b></div>{tpPhoneRequestId===null?<><div className="tp-link-brand">TF <span>TRUSTFLOW · SECURE REVIEW</span></div><h3>{trustedPersons.some(p=>p.status==='Pending acceptance')?'Trusted Person invitation':'Trusted Person guidance'}</h3><p>This secure demo page is opened from your message. No TrustFlow app is needed. Review each request carefully. You may approve or reject that request only; you cannot view or operate the customer’s account.</p>{trustedPersons.filter(p=>p.status==='Pending acceptance').map(person=><article className="tp-secure-card" key={person.id}><small>INVITATION</small><h4>You’ve been invited as a Trusted Person</h4><p>Customer: {person.name === 'Maya Sample'?'Demo Customer':'TrustFlow customer'}</p><p>You can review and respond to eligible payment requests. You cannot access the customer’s account or balance.</p><button className="phone-approve-button" onClick={()=>simulateTpAcceptance(person.id)}>Accept invitation</button></article>)}</>:paymentRequests.filter(r=>r.id===tpPhoneRequestId).map(request=><article className="tp-secure-card" key={request.id}><small>PAYMENT APPROVAL REQUEST</small><h2>₹{request.amount.toLocaleString('en-IN')}</h2><div className="tp-secure-detail"><span>Payment type</span><b>{request.channel}</b></div><div className="tp-secure-detail"><span>Beneficiary</span><b>{request.beneficiary}</b></div><div className="tp-secure-detail"><span>Customer</span><b>Demo Customer</b></div><div className="tp-secure-detail"><span>Reference</span><b>TF-{request.id}</b></div><div className="tp-secure-detail"><span>Requested</span><b>{request.createdAt}</b></div>{request.status==='Pending approval'?<><div className="tp-phone-timer">Response deadline · {Math.max(0,Math.ceil((request.expiresAt-clockNow)/1000))} sec</div><button className="phone-approve-button" onClick={()=>decidePaymentRequest(request.id,'Approved')}>Approve payment</button><button className="phone-reject-button" onClick={()=>decidePaymentRequest(request.id,'Rejected')}>Reject payment</button></>:<div className={'tp-phone-final '+(request.status==='Approved'?'approved':'')}>{request.status==='Expired'?'Expired · payment was not executed':request.status==='Approved'?'Approved · decision recorded':request.status+' · decision recorded'}</div>}</article>)}</div>}<div className="tp-phone-footer"><span>🔒 Secure link · Demo simulation</span><button onClick={()=>{setTpPhonePage('notifications');setTpPhoneRequestId(null)}}>Done</button></div></div><div className="tp-phone-homebar"/></div></div>}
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

export default DemoApp;
