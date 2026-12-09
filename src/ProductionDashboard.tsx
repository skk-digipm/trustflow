import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { captureDemoEvent, trustflowLogger } from './analytics';
import './ProductionDashboard.css';
import './TrustFlowWebRedesign.css';
import MobileExperience from './MobileExperience';
import { auditEventTone, prepareAuditEvents } from './auditLabels';
import { transactionDisplayName } from './transactionDisplay';

type Card = 'debit' | 'credit';
type DigitalChannel = 'UPI' | 'IMPS' | 'NEFT' | 'RTGS';
type SimulationType = DigitalChannel | 'Debit card' | 'Credit card' | 'Credit-card repayment' | 'New payment mandate' | 'New UPI registration' | 'Incoming UPI' | 'Incoming IMPS' | 'Incoming NEFT' | 'Incoming RTGS';
type CardSetting = { atm: boolean; pos: boolean; online: boolean; contactless: boolean; domestic: boolean; international: boolean };
type TrustedPerson = { id: number; recordId?: string; name: string; phone: string; relationship: string; role: 'Primary' | 'Alternate'; status: 'Accepted' | 'Invitation pending acceptance'; coolingEndsAt?: number; coolingCompleted?: boolean; activationGuidancePending?: boolean; activationGuidanceAt?: number };
type PaymentResultTone = 'neutral' | 'success' | 'error';

function StopSwitchConfirmationContent({ action, confirm, setConfirm, onConfirm }: { action: 'activate' | 'deactivate'; confirm: boolean; setConfirm: (value: boolean) => void; onConfirm: () => void }) {
  return action === 'activate' ? <>
    <small>EMERGENCY SECURITY</small><h2 id="stop-confirmation-title">Activate Stop Switch?</h2><p>Eligible customer-initiated payments will be blocked. Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.</p>
    <div className="stop-impact-grid"><article className="stop-impact-blocked"><b>⊘ &nbsp;Will be blocked immediately</b><ul><li>All outgoing UPI, IMPS, NEFT &amp; RTGS transfers</li><li>Debit Card &amp; Credit Card spends (online, POS, contactless)</li><li>ATM cash withdrawals &amp; new mandates</li></ul></article><article className="stop-impact-allowed"><b>✓ &nbsp;Will keep working normally</b><ul><li>All incoming credits, including salary and refund credits</li><li>Existing mandates, EMIs, and approved subscriptions</li><li>Bank-initiated debits &amp; viewing statements</li></ul></article></div>
    <label className="confirm-line"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} />I understand the effect on eligible payments.</label>
    <button type="button" className="stop-confirm-button" disabled={!confirm} onClick={onConfirm}>Confirm activation</button>
  </> : <>
    <small>EMERGENCY SECURITY</small><h2 id="stop-confirmation-title">Deactivate Stop Switch?</h2><p>Eligible outgoing payment controls will be restored. Your saved channel and card preferences will take effect again.</p>
    <label className="confirm-line"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} />I understand payment controls will be restored.</label>
    <button type="button" className="stop-confirm-button stop-confirm-button-deactivate" disabled={!confirm} onClick={onConfirm}>Confirm deactivation</button>
  </>;
}

function paymentResultToneFor(status: string): PaymentResultTone {
  const normalized = status.toLowerCase();
  if (normalized.includes('approved')) return 'success';
  if (/(rejected|expired|cancelled|blocked|declined)/.test(normalized)) return 'error';
  return 'neutral';
}

function trustedPersonCoolingLabel(person: TrustedPerson, now: number) {
  if (person.status !== 'Accepted') return 'Invitation pending acceptance';
  if (person.coolingCompleted || (person.coolingEndsAt && person.coolingEndsAt <= now)) return person.role === 'Alternate' ? 'Cooling complete · ready to become Primary' : 'Cooling complete';
  if (person.coolingEndsAt) return `Cooling · ${Math.max(1, Math.ceil((person.coolingEndsAt - now) / 1000))} seconds remaining`;
  return person.role === 'Alternate' ? 'Cooling status pending' : 'Accepted';
}

function recentActivityOutcome(event: string, fallback = '—') {
  const name = String(event || '').toUpperCase();
  if (name.includes('STOP_SWITCH_ACTIVATED')) return 'Active';
  if (name.includes('STOP_SWITCH_DEACTIVATED')) return 'Deactivated';
  if (/(REJECTED|DECLINED)/.test(name)) return 'Rejected';
  if (name.includes('BLOCKED')) return 'Blocked';
  if (name.includes('EXPIRED')) return 'Expired';
  if (name.includes('CANCELLED')) return 'Cancelled';
  if (/(TPM_ACTIVATED|REACTIVATED)/.test(name)) return 'Active';
  if (/(TPM_DEACTIVATED|SWITCHED_OFF)/.test(name)) return 'Switched off';
  if (name.includes('APPROVED')) return 'Approved';
  if (name.includes('HELD')) return 'On hold';
  if (name.includes('REQUESTED')) return 'Requested';
  if (/(NOTIFICATION_SENT|GUIDANCE_SENT|INVITATION_SENT|INVITATION_CREATED)/.test(name)) return 'Sent';
  if (/(ACCEPTED|INVITATION_ACCEPTED)/.test(name)) return 'Accepted';
  if (/COOLING.*STARTED/.test(name)) return 'Started';
  if (/COOLING.*COMPLETED/.test(name)) return 'Completed';
  return fallback;
}

const cardLabels: [keyof CardSetting, string][] = [
  ['atm', 'ATM withdrawals'], ['pos', 'In-store / POS'], ['online', 'Online payments'],
  ['contactless', 'Contactless'], ['domestic', 'Domestic'], ['international', 'International'],
];
const channels: DigitalChannel[] = ['UPI', 'IMPS', 'NEFT', 'RTGS'];
const simulationScenarioGroups: { label: string; options: { value: SimulationType; label: string }[] }[] = [
  { label: 'Outgoing transfers', options: [{ value: 'UPI', label: 'UPI transfer' }, { value: 'IMPS', label: 'IMPS transfer' }, { value: 'NEFT', label: 'NEFT transfer' }, { value: 'RTGS', label: 'RTGS transfer' }] },
  { label: 'Card', options: [{ value: 'Debit card', label: 'Debit card purchase' }, { value: 'Credit card', label: 'Credit card purchase' }] },
  { label: 'Credit-card repayment', options: [{ value: 'Credit-card repayment', label: 'Credit-card repayment' }] },
  { label: 'Incoming credits', options: [{ value: 'Incoming UPI', label: 'Incoming UPI credit' }, { value: 'Incoming IMPS', label: 'Incoming IMPS credit' }, { value: 'Incoming NEFT', label: 'Incoming NEFT credit' }, { value: 'Incoming RTGS', label: 'Incoming RTGS credit' }] },
  { label: 'New payment setup', options: [{ value: 'New payment mandate', label: 'Create new mandate' }, { value: 'New UPI registration', label: 'New UPI registration' }] },
];
const simulationPresets: Record<SimulationType, [string, string, string]> = {
  UPI: ['Utility Store','utility@upi','1250'], IMPS: ['Rent Account','MMID-001 · +91 00000 00000','12000'],
  NEFT: ['Project Vendor','ACCT-0099 / IFSC001','45000'], RTGS: ['Supplier','ACCT-1001 / IFSC002','175000'],
  'Debit card': ['Sample Department Store','','2350'], 'Credit card': ['Sample Online Shop','','7200'],
  'Credit-card repayment': ['Everyday Credit Card','Credit-card repayment','5000'],
  'New payment mandate': ['Utilities','Monthly · 5th of each month','3500'], 'New UPI registration': ['UPI App','customer@example.test','0'],
  'Incoming UPI': ['Refund Source','refunds@upi','1200'], 'Incoming IMPS': ['Sender','MMID-009 · +91 00000 00009','9000'],
  'Incoming NEFT': ['Salary Source','ACCT-0077 / IFSC003','65000'], 'Incoming RTGS': ['Business Source','ACCT-0088 / IFSC004','125000'],
};
const API_BASE = import.meta.env.DEV ? 'http://127.0.0.1:4179' : '';
const initialCardSettings: Record<Card, CardSetting> = {
  debit: { atm: true, pos: true, online: true, contactless: true, domestic: true, international: false },
  credit: { atm: false, pos: true, online: true, contactless: true, domestic: true, international: false },
};

function apiRequest(path: string, authToken: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('authorization', 'Bearer ' + authToken);
  return fetch(API_BASE + path, { ...init, headers });
}

type BankIconName = 'shield' | 'home' | 'controls' | 'trusted' | 'simulate' | 'history' | 'audit' | 'activity' | 'transfer' | 'card' | 'balance' | 'check' | 'info' | 'phone';

function BankIcon({ name, size = 20 }: { name: BankIconName; size?: number }) {
  const paths: Record<BankIconName, ReactNode> = {
    shield: <><path d="M12 3 19 6v5c0 4.7-2.8 8-7 10-4.2-2-7-5.3-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/></>,
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10Z"/></>,
    controls: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></>,
    trusted: <><circle cx="9" cy="8" r="3"/><path d="M3 19c.5-3.1 2.5-5 6-5 2.2 0 3.8.8 4.8 2.3"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.5c2.8-.4 4.8 1 5.5 3.5"/></>,
    simulate: <><path d="M4 7h15l-3-3M20 17H5l3 3"/><path d="M19 7 16 10M5 17l3-3"/></>,
    history: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    audit: <><path d="M7 3h8l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M9 12h7M9 16h7"/><path d="m8 9 .5.5L10 8"/></>,
    activity: <><path d="M3 12h4l2-6 4 12 2-6h6"/></>,
    transfer: <><path d="M4 8h15l-3-3M20 16H5l3 3"/></>,
    card: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></>,
    balance: <><path d="M4 8h16M6 8l2-4h8l2 4M6 8v10h12V8M9 12h6M9 15h6"/></>,
    check: <><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
    phone: <><rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M10 18.5h4"/></>,
  };

  return <svg className="bank-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export default function ProductionDashboard({ authToken, userId, userName, mobileMode = false, mobileChrome = null, onSwitchView, onSignOut }: { authToken: string; userId: string; userName: string; mobileMode?: boolean; mobileChrome?: HTMLElement | null; onSwitchView?: () => void; onSignOut?: () => void }) {
  const userInitials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const [activeScreen, setActiveScreen] = useState<'overview' | 'controls' | 'trusted' | 'trusted-config' | 'simulate' | 'history' | 'audit' | 'activity' | 'stop'>('overview');
  const [backendReady, setBackendReady] = useState(false);
  const backendStamp = useRef(0);
  const stopConfirmationStartedAt = useRef<number | null>(null);
  const previousApprovalStatuses = useRef<Map<string, string> | null>(null);
  const backendClient = useRef('customer-preview-' + Math.random().toString(36).slice(2));
  const backendSession = useRef<Record<string, any>>({});
  const [stop, setStop] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [stopFlowAction, setStopFlowAction] = useState<'activate' | 'deactivate'>('activate');
  const [stopModal, setStopModal] = useState(false);
  const [master, setMaster] = useState<Record<Card, boolean>>({ debit: true, credit: true });
  const [settings, setSettings] = useState(initialCardSettings);
  const [channelSettings, setChannelSettings] = useState<Record<DigitalChannel, boolean>>({ UPI: true, IMPS: true, NEFT: true, RTGS: true });
  const [digitalMaster, setDigitalMaster] = useState(true);
  const [card, setCard] = useState<Card | null>(null);
  const [channelsModal, setChannelsModal] = useState(false);
  const [tpm, setTpm] = useState(false);
  const [tpmJourneyPhase, setTpmJourneyPhase] = useState<'none' | 'invited' | 'verifying' | 'cooling' | 'ready' | 'complete'>('none');
  const [tpmJourneyRemaining, setTpmJourneyRemaining] = useState(0);
  const tpmJourneyEndsAt = useRef<number | null>(null);
  const [tpmModal, setTpmModal] = useState(false);
  const [tpmMessage, setTpmMessage] = useState('');
  const [tpmMessageType, setTpmMessageType] = useState<'info' | 'error' | 'success'>('info');
  const [notice, setNotice] = useState('');
  const [trustedPeople, setTrustedPeople] = useState<TrustedPerson[]>([]);
  const [coolingNow, setCoolingNow] = useState(() => Date.now());
  const [threshold, setThreshold] = useState('25000');
  const [tpmChannels, setTpmChannels] = useState<DigitalChannel[]>(['UPI', 'IMPS', 'NEFT', 'RTGS']);
  const [personName, setPersonName] = useState('');
  const [personPhone, setPersonPhone] = useState('');
  const [relationship, setRelationship] = useState('Family member');
  const [personRole, setPersonRole] = useState<'Primary' | 'Alternate'>('Primary');
  const [personRoleError, setPersonRoleError] = useState('');
  const [personPhoneError, setPersonPhoneError] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [backendState, setBackendState] = useState<any>(null);
  const configuredCoolingSeconds = Number(backendState?.demoSettings?.activationCoolingSeconds);
  const tpmCoolingSeconds = Number.isFinite(configuredCoolingSeconds) ? Math.max(0, configuredCoolingSeconds) : 60;
  const tpmCoolingDuration = tpmCoolingSeconds + ' second' + (tpmCoolingSeconds === 1 ? '' : 's');
  const [paymentType, setPaymentType] = useState<SimulationType>('UPI');
  const [scenarioMenuOpen, setScenarioMenuOpen] = useState(false);
  const scenarioSelectRef = useRef<HTMLDivElement>(null);
  const scenarioTriggerRef = useRef<HTMLButtonElement>(null);
  const [paymentAmount, setPaymentAmount] = useState('12500');
  const [paymentBeneficiary, setPaymentBeneficiary] = useState('Utility Store');
  const [paymentDetails, setPaymentDetails] = useState('utility.demo@upi');
  const [paymentReference, setPaymentReference] = useState('');
  const [cardUsage, setCardUsage] = useState('POS');
  const [cardRegion, setCardRegion] = useState('Domestic');
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentResult, setPaymentResult] = useState('');
  const [paymentResultTone, setPaymentResultTone] = useState<PaymentResultTone>('neutral');
  const lastSimulationKey = 'trustflow-last-simulation:' + userId;
  const [paymentTransactionId, setPaymentTransactionId] = useState(() => sessionStorage.getItem(lastSimulationKey) || '');
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneClockNow, setPhoneClockNow] = useState(() => Date.now());
  const [transactionHistoryOpen, setTransactionHistoryOpen] = useState(false);
  const [auditTrailOpen, setAuditTrailOpen] = useState(false);
  const [auditTrailRows, setAuditTrailRows] = useState<any[]>([]);
  const [auditTrailLoading, setAuditTrailLoading] = useState(false);
  const [auditTrailError, setAuditTrailError] = useState('');
  const [activityTab, setActivityTab] = useState<'transactions' | 'audit'>('transactions');
  const [transactionFilter, setTransactionFilter] = useState('All');
  const [phonePage, setPhonePage] = useState<'notifications' | 'request' | 'invitation' | 'guidance'>('notifications');
  const [phoneChannel, setPhoneChannel] = useState<'SMS' | 'WhatsApp' | 'Email'>('SMS');
  const [phoneRequestId, setPhoneRequestId] = useState<string | null>(null);
  const [phonePersonId, setPhonePersonId] = useState<number | null>(null);
  const currentScenarioLabel = simulationScenarioGroups.flatMap((group) => group.options).find((option) => option.value === paymentType)?.label || paymentType;
  const selectPaymentScenario = (next: SimulationType) => {
    setPaymentType(next);
    setPaymentResult('');
    setPaymentReference('');
    const [beneficiary, details, amount] = simulationPresets[next];
    setPaymentBeneficiary(beneficiary);
    setPaymentDetails(details);
    setPaymentAmount(amount);
    setScenarioMenuOpen(false);
  };

  useEffect(() => {
    if (!scenarioMenuOpen) return;
    const closeScenarioMenu = (event: PointerEvent) => {
      if (!scenarioSelectRef.current?.contains(event.target as Node)) setScenarioMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeScenarioMenu);
    return () => document.removeEventListener('pointerdown', closeScenarioMenu);
  }, [scenarioMenuOpen]);

  useEffect(() => {
    if (editingId !== null) return;
    setPersonRole(trustedPeople.some((person) => person.role === 'Primary') ? 'Alternate' : 'Primary');
  }, [trustedPeople, editingId]);

  const readNotificationsKey = 'trustflow-customer-read-notices:' + userId;
  const [readNotifications, setReadNotificationsRaw] = useState<string[]>(() => { try { return (JSON.parse(sessionStorage.getItem(readNotificationsKey) || '[]') as string[]).filter((key) => !key.startsWith('request-') && !key.startsWith('invite-')); } catch { return []; } });
  const setReadNotifications = (update: string[] | ((current: string[]) => string[])) => setReadNotificationsRaw((current) => {
    const next = typeof update === 'function' ? update(current) : update;
    // Requests and invitations stay in the notification centre until their status is resolved.
    return next.filter((key) => !key.startsWith('request-') && !key.startsWith('invite-'));
  });

  useEffect(() => {
    if (stopConfirmationStartedAt.current === null) return;
    const latencyMs = Math.max(0, Math.round(performance.now() - stopConfirmationStartedAt.current));
    stopConfirmationStartedAt.current = null;
    captureDemoEvent(stop ? 'stop_switch_activation_completed' : 'stop_switch_deactivation_completed', { latency_ms: latencyMs });
  }, [stop]);

  useEffect(() => {
    if (!backendState) return;
    const requests = (backendState.approvalRequests || []) as Array<{ id: string | number; status: string; paymentType?: string }>;
    const nextStatuses = new Map(requests.map((request) => [String(request.id), request.status]));
    const previous = previousApprovalStatuses.current;
    if (previous) {
      for (const request of requests) {
        const id = String(request.id);
        if (previous.get(id) === 'Pending approval' && request.status === 'Expired') captureDemoEvent('tpm_approval_request_expired', { payment_type: request.paymentType || 'unknown' });
        if (previous.get(id) === 'Pending approval' && request.status === 'Cancelled') captureDemoEvent('tpm_approval_request_cancelled', { payment_type: request.paymentType || 'unknown', cancel_source: 'tpm_disabled' });
      }
    }
    previousApprovalStatuses.current = nextStatuses;
  }, [backendState]);
  const previousActivation = useRef<string | null>(null);

  useEffect(() => { sessionStorage.setItem(readNotificationsKey, JSON.stringify(readNotifications)); }, [readNotificationsKey, readNotifications]);

  useEffect(() => {
    if (!phoneOpen || mobileMode) return;
    const timer = window.setInterval(() => setPhoneClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phoneOpen, mobileMode]);

  useEffect(() => {
    if (!mobileMode) return;
    const openPhone = () => { captureDemoEvent('tpm_phone_opened', { surface: 'mobile' }); setPhoneOpen(true); setPhonePage('notifications'); };
    window.addEventListener('trustflow-open-tp-phone', openPhone);
    return () => window.removeEventListener('trustflow-open-tp-phone', openPhone);
  }, [mobileMode]);

  useEffect(() => {
    if (mobileMode && phoneOpen) document.body.classList.add('tp-phone-open');
    else document.body.classList.remove('tp-phone-open');
    return () => document.body.classList.remove('tp-phone-open');
  }, [mobileMode, phoneOpen]);

  useEffect(() => {
    if (tpmJourneyPhase !== 'cooling' || !tpmJourneyEndsAt.current) return;
    const updateCountdown = () => {
      const remaining = Math.max(0, Math.ceil((tpmJourneyEndsAt.current! - Date.now()) / 1000));
      setTpmJourneyRemaining(remaining);
      if (remaining === 0) {
        setTpmJourneyPhase('ready');
        setTpmMessageType('success');
        setTpmMessage('Demo cooling period complete. All TPM setup steps are complete; you can now switch TPM on.');
      }
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 250);
    return () => window.clearInterval(timer);
  }, [tpmJourneyPhase]);

  useEffect(() => {
    if (!trustedPeople.some((person) => person.status === 'Accepted' && person.coolingEndsAt && !person.coolingCompleted)) return;
    const timer = window.setInterval(() => setCoolingNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [trustedPeople]);

  useEffect(() => {
    let mounted = true;
    const refreshBackend = async () => {
      try { const response = await apiRequest('/api/customer-preview', authToken); if (response.ok && mounted) setBackendState(await response.json()); } catch { /* Backend is optional until the local app starts. */ }
    };
    void refreshBackend();
    const interval = window.setInterval(() => void refreshBackend(), 1500);
    return () => { mounted = false; window.clearInterval(interval); };
  }, []);

  useEffect(() => {
    if (!backendReady) return;
    let mounted = true;
    const refreshAuditTrail = async () => {
      try {
        const response = await apiRequest('/api/audit', authToken);
        if (!response.ok) return;
        const rows = await response.json();
        if (mounted) setAuditTrailRows(Array.isArray(rows) ? prepareAuditEvents(rows) : []);
      } catch { /* Audit activity is optional while the demo backend is starting. */ }
    };
    void refreshAuditTrail();
    const interval = window.setInterval(() => void refreshAuditTrail(), 5000);
    return () => { mounted = false; window.clearInterval(interval); };
  }, [backendReady, authToken]);

  useEffect(() => {
    if (activeScreen !== 'simulate') setPaymentModalOpen(false);
    if (activeScreen !== 'history') setTransactionHistoryOpen(false);
    if (activeScreen !== 'audit') setAuditTrailOpen(false);
    if (activeScreen !== 'trusted-config') setTpmModal(false);
  }, [activeScreen]);

  useEffect(() => {
    const activation = backendState?.tpm?.activationState;
    if (!activation) return;
    if (previousActivation.current === 'Cooling' && activation === 'Ready') { captureDemoEvent('tpm_cooling_period_completed'); captureDemoEvent('tpm_notification_generated', { notification_type: 'activation_guidance', medium: 'tp_phone' }); }
    previousActivation.current = activation;
  }, [backendState?.tpm?.activationState, backendState?.tpm?.activationGuidancePending]);

  useEffect(() => {
    let mounted = true;
    const pull = async () => {
      try {
        const response = await apiRequest('/api/demo-session', authToken);
        if (!response.ok) return;
        const data = await response.json();
        backendSession.current = { ...data };
        if (!mounted || (!backendReady && backendStamp.current)) return;
        if (!backendReady || (data.updatedAt > backendStamp.current && data.updatedBy !== backendClient.current)) {
          setStop(!!data.stopSwitchActive);
          setTpm(!!data.tpmEnabled);
          setThreshold(String(data.tpmThreshold ?? '25000'));
          if (Array.isArray(data.tpmChannels)) setTpmChannels(data.tpmChannels);
          if (data.cardSettings) setSettings({ debit: { atm: data.cardSettings.debit?.ATM !== false, pos: data.cardSettings.debit?.POS !== false, online: data.cardSettings.debit?.Online !== false, contactless: data.cardSettings.debit?.Contactless !== false, domestic: data.cardSettings.debit?.Domestic !== false, international: data.cardSettings.debit?.International !== false }, credit: { atm: data.cardSettings.credit?.ATM !== false, pos: data.cardSettings.credit?.POS !== false, online: data.cardSettings.credit?.Online !== false, contactless: data.cardSettings.credit?.Contactless !== false, domestic: data.cardSettings.credit?.Domestic !== false, international: data.cardSettings.credit?.International !== false } });
          if (data.controls) {
            setChannelSettings({ UPI: data.controls.UPI !== false, IMPS: data.controls.IMPS !== false, NEFT: data.controls.NEFT !== false, RTGS: data.controls.RTGS !== false });
            setMaster({ debit: data.controls['Debit card'] !== false, credit: data.controls['Credit card'] !== false });
            setDigitalMaster(['UPI','IMPS','NEFT','RTGS'].some((key) => data.controls[key] !== false));
          }
          if (Array.isArray(data.trustedPersons)) {
            const loadedPeople: TrustedPerson[] = data.trustedPersons.map((person: any) => ({ id: Number(person.id), recordId: person.recordId, name: person.name, phone: person.phone, relationship: person.relationship, role: person.role === 'Primary' ? 'Primary' : 'Alternate', status: person.status === 'Registered' || person.status === 'Accepted' ? 'Accepted' : 'Invitation pending acceptance', coolingEndsAt: Number(person.coolingEndsAt) || undefined, coolingCompleted: person.coolingCompleted === true, activationGuidancePending: person.activationGuidancePending === true, activationGuidanceAt: Number(person.activationGuidanceAt) || undefined }));
            // When there is only one TP, it is the primary contact even if an older demo record
            // incorrectly stored it as Alternate. This repairs existing demo profiles on load.
            if (loadedPeople.length === 1) loadedPeople[0] = { ...loadedPeople[0], role: 'Primary' };
            setTrustedPeople(loadedPeople);
          }
          backendStamp.current = Number(data.updatedAt) || Date.now();
          setBackendReady(true);
        }
      } catch { /* Backend is optional while the customer preview is used alone. */ }
    };
    void pull();
    const timer = window.setInterval(() => void pull(), 1500);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [backendReady]);

  useEffect(() => {
    if (!backendReady) return;
    const timer = window.setTimeout(() => {
      const controls = { UPI: digitalMaster && channelSettings.UPI, IMPS: digitalMaster && channelSettings.IMPS, NEFT: digitalMaster && channelSettings.NEFT, RTGS: digitalMaster && channelSettings.RTGS, 'Debit card': master.debit, 'Credit card': master.credit };
      const cardSettings = { debit: { ATM: settings.debit.atm, POS: settings.debit.pos, Online: settings.debit.online, Contactless: settings.debit.contactless, Domestic: settings.debit.domestic, International: settings.debit.international }, credit: { ATM: settings.credit.atm, POS: settings.credit.pos, Online: settings.credit.online, Contactless: settings.credit.contactless, Domestic: settings.credit.domestic, International: settings.credit.international } };
      const session = { ...backendSession.current, stopSwitchActive: stop, controls, cardSettings, trustedPersons: trustedPeople.map((person) => ({ ...person, status: person.status === 'Accepted' ? 'Registered' : 'Pending acceptance' })), tpmEnabled: tpm, tpmThreshold: threshold, tpmChannels };
      void apiRequest('/api/demo-session', authToken, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, clientId: backendClient.current }) })
        .then((response) => response.ok ? response.json() : null).then((data) => { if (data) backendStamp.current = Number(data.updatedAt) || backendStamp.current; }).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [backendReady, stop, tpm, threshold, tpmChannels, channelSettings, master, trustedPeople]);

  useEffect(() => {
    if (!tpm) return;
    let reason = '';
    if (!Number.isFinite(Number(threshold)) || Number(threshold) <= 0) reason = 'the transaction threshold is missing or invalid';
    else if (!tpmChannels.length) reason = 'no payment channels are selected';
    else if (!trustedPeople.some((person) => person.role === 'Primary' && person.status === 'Accepted')) reason = 'there is no accepted Primary Trusted Person';
    if (reason) {
      setTpm(false);
      setTpmMessage('TPM switched OFF because ' + reason + '.');
      setTpmMessageType('error');
    }
  }, [tpm, threshold, tpmChannels, trustedPeople]);

  useEffect(() => {
    if (!paymentTransactionId || !backendState) return;
    const transaction = (backendState.transactions || []).find((item: any) => item.id === paymentTransactionId);
    if (!transaction) return;
    const request = (backendState.approvalRequests || []).find((item: any) => item.transactionId === paymentTransactionId);
    const status = request?.status || transaction.status || transaction.result;
    setPaymentResultTone(paymentResultToneFor(status));
    if (status === 'Pending approval') setPaymentResult('Awaiting Trusted Person approval · demo funds are reserved, not debited.');
    else if (status === 'Approved' && request) setPaymentResult('Approved by Trusted Person · demo funds debited.');
    else if (status === 'Rejected') setPaymentResult('Rejected by Trusted Person · reserved demo funds released; no payment was made.');
    else if (status === 'Expired') setPaymentResult('Expired · no payment was made; reserved demo funds released.');
    else if (status === 'Cancelled') setPaymentResult('Cancelled · no payment was made; reserved demo funds released.');
    else setPaymentResult((transaction.status || transaction.result || 'Recorded') + ' · ' + (transaction.reason || 'The simulated transaction status is updated.') + (transaction.paymentType?.startsWith('Incoming ') ? ' Fictional balance updated.' : ''));
  }, [backendState, paymentTransactionId]);

  const toggleMaster = (key: Card) => {
    if (stop) return;
    captureDemoEvent('payment_control_changed', { control_group: 'card_master', control_name: key, enabled: !master[key] });
    setMaster((current) => ({ ...current, [key]: !current[key] }));
    setNotice((master[key] ? 'Card switched off.' : 'Card switched on.') + ' Saved detailed settings are unchanged.');
  };
  const toggleCardSetting = (key: keyof CardSetting, targetCard: Card | null = card) => {
    if (!targetCard || stop || !master[targetCard]) return;
    captureDemoEvent('payment_control_changed', { control_group: 'card_usage', control_name: targetCard + '_' + key, enabled: !settings[targetCard][key] });
    setSettings((current) => ({ ...current, [targetCard]: { ...current[targetCard], [key]: !current[targetCard][key] } }));
  };
  const toggleChannel = (key: DigitalChannel) => {
    if (stop || !digitalMaster) return;
    captureDemoEvent('payment_control_changed', { control_group: 'digital_channel', control_name: key, enabled: !channelSettings[key] });
    setChannelSettings((current) => ({ ...current, [key]: !current[key] }));
  };
  const toggleDigitalMaster = () => {
    if (stop) return;
    const enabled = !digitalMaster;
    captureDemoEvent('payment_control_changed', { control_group: 'digital_master', enabled });
    setDigitalMaster(enabled);
    setNotice(enabled ? 'Digital payment channels switched ON. Saved channel preferences are active.' : 'Digital payment channels switched OFF. Individual channel preferences are saved.');
  };
  const openStopConfirmation = (surface: 'mobile' | 'web') => {
    const action = stop ? 'deactivate' : 'activate';
    setStopFlowAction(action);
    captureDemoEvent('stop_switch_confirmation_opened', { current_state: stop ? 'active' : 'inactive', action, surface });
    stopConfirmationStartedAt.current = performance.now();
    setConfirm(false);
    setStopModal(true);
  };
  const finishStopChange = () => {
    const next = stopFlowAction === 'activate';
    captureDemoEvent(next ? 'stop_switch_activation_started' : 'stop_switch_deactivation_started', { surface: mobileMode ? 'mobile' : 'web' });
    setStop(next);
    setStopModal(false);
    setConfirm(false);
    setActiveScreen('overview');
    setNotice(next
      ? 'Stop Switch activated. Eligible outgoing payments are blocked in this preview.'
      : 'Stop Switch deactivated. Your saved payment controls are active again in this preview.');
  };
  const resetPersonForm = () => {
    setPersonName('');
    setPersonPhone('');
    setPersonPhoneError('');
    setRelationship('Family member');
    setPersonRole(trustedPeople.some((person) => person.role === 'Primary' && person.id !== editingId) ? 'Alternate' : 'Primary');
    setPersonRoleError('');
    setEditingId(null);
  };
  const saveTrustedPerson = () => {
    setPersonRoleError('');
    const digits = personPhone.replace(/\D/g, '').slice(0, 10);
    if (!personName.trim()) { setTpmMessage('Enter the Trusted Person’s full name.'); return; }
    if (digits.length !== 10) { setPersonPhoneError('Enter a correct 10-digit mobile number.'); setTpmMessageType('error'); return; }
    setPersonPhoneError('');
    if (trustedPeople.length >= 3 && editingId === null) { setTpmMessage('You can add up to three Trusted Persons.'); return; }
    if (trustedPeople.some((person) => person.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') === digits && person.id !== editingId)) { setTpmMessage('That mobile number is already registered.'); return; }
    setPersonRoleError('');
    const existing = trustedPeople.find((person) => person.id === editingId);
    const demotingCurrentPrimary = existing?.role === 'Primary' && personRole === 'Alternate';
    if (personRole === 'Alternate' && !trustedPeople.some((person) => person.role === 'Primary' && person.id !== editingId) && !demotingCurrentPrimary) { setPersonRoleError('Add or promote a Primary before saving an Alternate.'); return; }
    if (personRole === 'Primary' && existing?.role === 'Alternate') {
      if (existing.status !== 'Accepted') { setPersonRoleError('This Alternate must accept their invitation and finish their cooling period before becoming Primary.'); return; }
      if (!existing.coolingCompleted) {
        const remaining = Math.max(0, Math.ceil(((Number(existing.coolingEndsAt) || 0) - Date.now()) / 1000));
        if (!existing.coolingEndsAt || remaining > 0) { setPersonRoleError(remaining ? `This Trusted Person can become Primary after their cooling period ends (${remaining} seconds remaining).` : 'This Trusted Person must complete their cooling period before becoming Primary.'); return; }
      }
    }
    if (personRole === 'Primary' && trustedPeople.some((person) => person.role === 'Primary' && person.id !== editingId)) { setTpmMessageType('error'); setTpmMessage('There is already a Primary Trusted Person. Choose Alternate or edit the current Primary.'); return; }
    const normalizedPhone = '+91 ' + digits;
    const existingDigits = existing?.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    const person: TrustedPerson = { id: existing?.id ?? Date.now(), recordId: existing?.recordId ?? 'TP-' + crypto.randomUUID(), name: personName.trim(), phone: normalizedPhone, relationship, role: personRole, status: existingDigits === digits ? existing!.status : 'Invitation pending acceptance', coolingEndsAt: existing?.coolingEndsAt, coolingCompleted: existing?.coolingCompleted || Boolean(existing?.coolingEndsAt && existing.coolingEndsAt <= Date.now()), activationGuidancePending: existing?.activationGuidancePending, activationGuidanceAt: existing?.activationGuidanceAt };
    if (!existing) { captureDemoEvent('tpm_trusted_person_invitation_created', { role: personRole.toLowerCase() }); captureDemoEvent('tpm_notification_generated', { notification_type: 'invitation', medium: phoneChannel.toLowerCase() }); }
    setTrustedPeople((current) => editingId === null ? [...current, person] : current.map((item) => item.id === editingId ? person : item));
    if (demotingCurrentPrimary) {
      setTpm(false);
      setTpmJourneyPhase('none');
      setTpmJourneyRemaining(0);
      tpmJourneyEndsAt.current = null;
      setTpmMessageType('info');
      setTpmMessage('Primary role changed to Alternate. TPM is OFF until a cooling-complete Alternate is promoted to Primary.');
    }
    if (existing?.role === 'Alternate' && personRole === 'Primary') {
      setTpm(false);
      setTpmJourneyPhase('ready');
      setTpmMessageType('success');
      setTpmMessage('Primary role updated. TPM is OFF; you can switch it on or off now.');
    }
    if (person.role === 'Primary' && editingId === null) setTpmJourneyPhase('invited');
    setTpmMessageType('info');
    setTpmMessage(editingId === null ? 'Invitation prepared in this preview. No message was sent; the Trusted Person must accept before becoming active.' : 'Trusted Person details saved in this preview.');
    setEditingId(null);
    setPersonName('');
    setPersonPhone('');
    setPersonPhoneError('');
    setRelationship('Family member');
    setPersonRole('Alternate');
  };
  const configureTpm = () => {
    const value = Number(threshold);
    if (!Number.isFinite(value) || value <= 0) { captureDemoEvent('tpm_configuration_validation_failed', { reason: 'threshold_missing' }); setTpmMessageType('error'); setTpmMessage('Enter a threshold greater than ₹0.'); return; }
    if (!tpmChannels.length) { captureDemoEvent('tpm_configuration_validation_failed', { reason: 'no_channels_selected' }); setTpmMessageType('error'); setTpmMessage('Select at least one payment channel.'); return; }
    captureDemoEvent('trusted_person_configuration_completed', { trusted_person_count: trustedPeople.length, accepted_person_count: trustedPeople.filter((person) => person.status === 'Accepted').length, selected_channel_count: tpmChannels.length, threshold_configured: value > 0 });
    setTpmMessageType('success');
    setTpmMessage('TPM configuration saved. When the Primary Trusted Person accepts, a ' + tpmCoolingDuration + ' demo cooling period begins. TPM can be switched on after it ends.');
    setNotice(trustedPeople.some((person) => person.role === 'Primary' && person.status === 'Accepted') ? 'Trusted Person settings saved.' : 'TPM settings saved. The cooling period starts after the Primary Trusted Person accepts.');
    setTpmModal(false);
    setActiveScreen("trusted");
    resetPersonForm();
  };
  const toggleTpm = async (enabled: boolean) => {
    if (enabled) {
      if (tpmJourneyPhase === 'verifying') { setTpmMessageType('info'); setTpmMessage('System verification is in progress. TPM will remain unavailable until the 60-second demo cooling period finishes.'); return; }
      if (tpmJourneyPhase === 'cooling') { const remaining = Math.max(1, tpmJourneyRemaining); setTpmMessageType('info'); setTpmMessage('TPM is in its demo cooling period · ' + remaining + ' seconds remaining.'); return; }
      if (tpmJourneyPhase === 'invited') { setTpmMessageType('info'); setTpmMessage('The Primary Trusted Person must accept the invitation before TPM can be enabled.'); return; }
      if (backendState?.tpm?.activationState === 'Verifying') { setTpmMessageType('info'); setTpmMessage('The system is verifying the Trusted Person. The 60-second demo cooling period will start shortly.'); return; }
      if (backendState?.tpm?.activationState === 'Cooling') { const remaining = Math.max(1, Number(backendState?.tpm?.coolingRemainingSeconds) || tpmCoolingSeconds); captureDemoEvent('tpm_activation_blocked', { reason: 'cooling_period', remaining_seconds: remaining }); setTpmMessageType('info'); setTpmMessage('TPM is in its demo cooling period · ' + remaining + ' seconds remaining. You can switch it on when the timer ends.'); return; }
      if (!coolingFinished) { setTpmMessageType('info'); setTpmMessage('TPM can be switched on after the 60-second demo cooling period ends.'); return; }
      if (!Number.isFinite(Number(threshold)) || Number(threshold) <= 0) { captureDemoEvent('tpm_activation_blocked', { reason: 'threshold_missing' }); setTpmMessageType('error'); setTpmMessage('Set a transaction threshold before enabling TPM.'); return; }
      if (!trustedPeople.some((person) => person.role === 'Primary' && person.status === 'Accepted')) { captureDemoEvent('tpm_activation_blocked', { reason: 'primary_not_accepted' }); setTpmMessageType('error'); setTpmMessage('TPM cannot be enabled until the Primary Trusted Person accepts the invitation.'); return; }
      if (!tpmChannels.length) { captureDemoEvent('tpm_activation_blocked', { reason: 'no_channels_selected' }); setTpmMessageType('error'); setTpmMessage('Select at least one payment channel before enabling TPM.'); return; }
      captureDemoEvent('tpm_activation_started');
    }
    if (enabled) {
      try {
        const controls = { UPI: digitalMaster && channelSettings.UPI, IMPS: digitalMaster && channelSettings.IMPS, NEFT: digitalMaster && channelSettings.NEFT, RTGS: digitalMaster && channelSettings.RTGS, 'Debit card': master.debit, 'Credit card': master.credit };
        const cardSettings = { debit: { ATM: settings.debit.atm, POS: settings.debit.pos, Online: settings.debit.online, Contactless: settings.debit.contactless, Domestic: settings.debit.domestic, International: settings.debit.international }, credit: { ATM: settings.credit.atm, POS: settings.credit.pos, Online: settings.credit.online, Contactless: settings.credit.contactless, Domestic: settings.credit.domestic, International: settings.credit.international } };
        const session = { ...backendSession.current, stopSwitchActive: stop, controls, cardSettings, trustedPersons: trustedPeople.map((person) => ({ ...person, status: person.status === 'Accepted' ? 'Registered' : 'Pending acceptance' })), tpmEnabled: false, tpmThreshold: threshold, tpmChannels };
        const saved = await apiRequest('/api/demo-session', authToken, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, clientId: backendClient.current }) });
        if (!saved.ok) throw new Error('TPM setup could not be saved to the local demo backend.');
        const response = await apiRequest('/api/tpm/activation', authToken, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'TPM activation could not start.');
        if (result.activationBlocked) { setTpm(false); setBackendState((current: any) => current ? { ...current, tpm: { ...current.tpm, ...result.tpm, coolingCompleted: false, coolingRemainingSeconds: result.coolingRemainingSeconds, activationState: 'Cooling' } } : current); setTpmMessageType('info'); setTpmMessage('TPM is in its demo cooling period · ' + Math.max(1, Number(result.coolingRemainingSeconds) || tpmCoolingSeconds) + ' seconds remaining. You can switch it on when the timer ends.'); return; }
        setTpm(!!result.tpm.enabled);
        if (result.tpm?.enabled) setTpmJourneyPhase('complete');
        const activationState = result.tpm?.activationState || (result.tpm?.enabled ? 'Active' : 'Cooling');
        captureDemoEvent('tpm_activation_request_accepted', { activation_state: activationState });
        trustflowLogger.info('tpm activation accepted', { outcome: 'accepted', activation_state: activationState });
        setTpmMessageType('info');
        setBackendState((current: any) => current ? { ...current, tpm: { ...current.tpm, ...result.tpm } } : current);
        if (result.tpm?.activationState === 'Cooling') setTpmMessage('TPM is in its demo cooling period · ' + Math.max(1, Number(result.tpm?.coolingRemainingSeconds) || tpmCoolingSeconds) + ' seconds remaining. You can switch it on when the timer ends.');
        else setTpmMessage('Cooling period complete. TPM is now active.');
      } catch (error) { captureDemoEvent('tpm_activation_failed', { surface: mobileMode ? 'mobile' : 'web' }); trustflowLogger.warn('tpm activation failed', { operation: 'tpm_activation', outcome: 'failed' }); setTpmMessageType('error'); setTpmMessage(error instanceof Error ? error.message : 'Local demo backend unavailable.'); }
      return;
    }
    captureDemoEvent('tpm_deactivation_started');
    setTpm(false);
    captureDemoEvent('tpm_deactivation_completed');
    setTpmMessageType('success');
    setTpmMessage('TPM switched OFF. Pending approval requests are cancelled; no payment will proceed from them.');
  };
  const simulateAcceptance = async (id: number) => {
    const person = trustedPeople.find((item) => item.id === id);
    if (!person) return;
    const acceptedPeople = trustedPeople.map((item) => item.id === id ? { ...item, status: 'Accepted' as const, ...(person.role === 'Alternate' ? { coolingEndsAt: Date.now() + tpmCoolingSeconds * 1000, coolingCompleted: tpmCoolingSeconds === 0 } : {}) } : item);
    setTrustedPeople(acceptedPeople);
    captureDemoEvent('tpm_trusted_person_invitation_accepted', { role: person.role.toLowerCase() });

    if (person.role === 'Primary') {
      setTpmJourneyPhase('verifying'); setTpmJourneyRemaining(0); tpmJourneyEndsAt.current = null;
      setBackendState((current: any) => current ? { ...current, tpm: { ...current.tpm, enabled: false, coolingCompleted: false, activationState: 'Verifying', coolingRemainingSeconds: 0 } } : current);
      setTpmMessageType('info');
      setTpmMessage('Invitation accepted. System verification in progress…');

      // Short demo verification stage, then start the backend's 60-second cooling timer.
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      if (!trustedPeople.some((item) => item.id === id && item.role === 'Primary')) return;
      const primaryCoolingEndsAt = Date.now() + tpmCoolingSeconds * 1000;
      const primaryCoolingPeople = acceptedPeople.map((item) => item.id === id ? { ...item, coolingEndsAt: primaryCoolingEndsAt, coolingCompleted: tpmCoolingSeconds === 0 } : item);
      setTrustedPeople(primaryCoolingPeople);
      tpmJourneyEndsAt.current = primaryCoolingEndsAt;
      setTpmJourneyRemaining(tpmCoolingSeconds);
      setTpmJourneyPhase(tpmCoolingSeconds > 0 ? 'cooling' : 'ready');

      try {
        const session = {
          ...backendSession.current,
          stopSwitchActive: stop,
          trustedPersons: primaryCoolingPeople.map((item) => ({ ...item, status: item.status === 'Accepted' ? 'Registered' : 'Pending acceptance' })),
          tpmEnabled: false,
          tpmThreshold: threshold,
          tpmChannels,
        };
        const response = await apiRequest('/api/demo-session', authToken, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ session, clientId: backendClient.current }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Trusted Person verification could not be completed.');

        const state = data.activationState === 'Cooling' ? 'Cooling' : data.activationState === 'Ready' ? 'Ready' : 'Cooling';
        setBackendState((current: any) => current ? {
          ...current,
          tpm: {
            ...current.tpm,
            enabled: false,
            coolingCompleted: state === 'Ready',
            activationState: state,
            activationEndsAt: data.activationEndsAt || Date.now() + tpmCoolingSeconds * 1000,
            coolingRemainingSeconds: Number(data.coolingRemainingSeconds) || tpmCoolingSeconds,
          },
        } : current);
        captureDemoEvent('tpm_cooling_period_started', { duration_seconds: tpmCoolingSeconds, trigger: 'primary_acceptance' });
        setTpmMessageType('info');
        setTpmMessage('Primary accepted and verified. Demo cooling period · ' + tpmCoolingDuration + ' remaining.');
      } catch (error) {
        setTpmMessageType('error');
        setTpmMessage(error instanceof Error ? error.message : 'Trusted Person verification failed.');
      }
    } else {
      setTpmMessageType('info');
      setTpmMessage(person.name + ' accepted. Their separate cooling period must finish before they can be promoted to Primary.');
    }
  };
  const editPerson = (person: TrustedPerson) => {
    setEditingId(person.id);
    setPersonName(person.name);
    setPersonPhone(person.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').slice(-10));
    setPersonPhoneError('');
    setRelationship(person.relationship);
    setPersonRole(person.role);
    setPersonRoleError('');
    setTpmMessage('');
  };
  const removePerson = (person: TrustedPerson) => {
    captureDemoEvent('tpm_trusted_person_removed', { role: person.role.toLowerCase(), was_accepted: person.status === 'Accepted' });
    setTrustedPeople((current) => current.filter((item) => item.id !== person.id));
    if (person.role === 'Primary') { setTpm(false); setTpmJourneyPhase('none'); setTpmJourneyRemaining(0); tpmJourneyEndsAt.current = null; setBackendState((current: any) => current ? { ...current, tpm: { ...current.tpm, enabled: false, activationState: 'OFF', coolingRemainingSeconds: 0, activationGuidancePending: false } } : current); }
    setTpmMessage(person.role === 'Primary' ? 'Primary removed. TPM has been switched off until an accepted Primary is configured.' : 'Trusted Person removed.');
  };

  const runPaymentScenario = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const transactionCategory = paymentType.startsWith('Incoming ') ? 'incoming_credit' : ['New payment mandate', 'New UPI registration'].includes(paymentType) ? 'payment_setup' : 'outgoing_payment';
    try {
      const amount = paymentType === 'New UPI registration' ? 0 : Number(paymentAmount);
      captureDemoEvent('demo_transaction_submitted', { payment_type: paymentType, transaction_category: transactionCategory, surface: mobileMode ? 'mobile' : 'web', stop_switch_active: stop });
      const response = await apiRequest('/api/transactions', authToken, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paymentType, amount, beneficiary: paymentBeneficiary, details: paymentDetails, reference: paymentReference, cardUsage, cardRegion }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The demo payment could not be submitted.');
      setPaymentTransactionId(String(data.transaction.id));
      sessionStorage.setItem(lastSimulationKey, String(data.transaction.id));
      setBackendState(data.state);
      setPaymentResultTone(paymentResultToneFor(data.transaction.status));
      setPaymentResult(data.transaction.status === 'Pending approval' ? 'Awaiting Trusted Person approval · demo funds are reserved, not debited.' : data.transaction.status + ' · ' + data.transaction.reason + (data.transaction.balanceEffect ? ' · ' + data.transaction.balanceEffect : ''));
      trustflowLogger.info('payment simulation recorded', { payment_type: paymentType, status: data.transaction.status, requires_approval: data.transaction.status === 'Pending approval' });
      captureDemoEvent('demo_transaction_resolved', { payment_type: paymentType, transaction_category: transactionCategory, result: String(data.transaction.status).toLowerCase().replace(/\s+/g, '_'), surface: mobileMode ? 'mobile' : 'web' });
      if (data.transaction.status === 'Blocked' && stop) captureDemoEvent('stop_switch_blocked_transaction', { payment_type: paymentType, transaction_category: transactionCategory, surface: mobileMode ? 'mobile' : 'web' });
      if (data.transaction.status === 'Pending approval') {
        captureDemoEvent('tpm_approval_request_created', { payment_type: paymentType });
        captureDemoEvent('tpm_notification_generated', { notification_type: 'payment_approval', medium: phoneChannel.toLowerCase(), payment_type: paymentType });
      }
    } catch (error) { captureDemoEvent('demo_transaction_failed', { payment_type: paymentType, transaction_category: transactionCategory, surface: mobileMode ? 'mobile' : 'web' }); trustflowLogger.warn('payment simulation failed', { operation: 'payment_simulation', outcome: 'failed' }); setPaymentResultTone('error'); setPaymentResult(error instanceof Error ? error.message : 'The local demo backend is unavailable.'); }
  };
  const decideBackendRequest = async (id: string, decision: 'Approved' | 'Rejected') => {
    try {
      const response = await apiRequest('/api/approvals/' + encodeURIComponent(id), authToken, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The request is no longer pending.');
      setBackendState(data.state);
      captureDemoEvent('tpm_approval_response_recorded', { decision: decision.toLowerCase(), surface: 'tp_phone', payment_type: allBackendRequests.find((request: any) => String(request.id) === id)?.paymentType || 'unknown' });
    } catch (error) { captureDemoEvent('tpm_approval_response_failed', { decision: decision.toLowerCase(), surface: 'tp_phone' }); setPaymentResultTone('error'); setPaymentResult(error instanceof Error ? error.message : 'The decision could not be recorded.'); }
  };
  const allBackendRequests = (backendState?.approvalRequests || []).map((item: any) => {
    const transaction = (backendState?.transactions || []).find((row: any) => row.id === item.transactionId);
    return { ...item, paymentType: item.paymentType ?? transaction?.paymentType ?? 'Payment', amount: item.amount ?? transaction?.amount ?? 0, beneficiary: item.beneficiary ?? transaction?.beneficiary ?? '—', transactionId: item.transactionId ?? transaction?.id };
  });
  const pendingBackendRequests = allBackendRequests.filter((item: any) => item.status === 'Pending approval');
  const pendingInvitations = trustedPeople.filter((person) => person.status === 'Invitation pending acceptance');
  const activationGuidanceKey = 'activation-' + (backendState?.tpm?.activationGuidanceAt || 'current');
  const activationGuidanceUnread = Boolean(backendState?.tpm?.activationGuidancePending) && !readNotifications.includes(activationGuidanceKey);
  const markActivationGuidanceRead = () => {
    captureDemoEvent('tpm_notification_opened', { notification_type: 'activation_guidance', medium: phoneChannel.toLowerCase() });
    captureDemoEvent('tpm_guidance_viewed');
    setReadNotifications((current) => [...new Set([...current, activationGuidanceKey])]);
    void apiRequest('/api/tpm/guidance-notice/read', authToken, { method: 'POST' }).catch(() => undefined);
  };
  const alternateGuidancePeople = trustedPeople.filter((person) => person.role === 'Alternate' && person.status === 'Accepted' && person.activationGuidancePending);
  const unreadAlternateGuidance = alternateGuidancePeople.filter((person) => !readNotifications.includes('alternate-guidance-' + (person.recordId || person.id) + '-' + (person.activationGuidanceAt || person.coolingEndsAt || 'complete')));
  const phoneUnreadCount = pendingBackendRequests.filter((item: any) => !readNotifications.includes('request-' + item.id)).length + pendingInvitations.filter((person) => !readNotifications.includes('invite-' + person.id)).length + unreadAlternateGuidance.length + (activationGuidanceUnread ? 1 : 0);

  const recentActivity = [
    ...(backendState?.transactions || []).map((entry: any) => ({
      id: 'transaction-' + entry.id,
      at: entry.occurredAt,
      title: (entry.paymentType || 'Payment') + ' · ' + transactionDisplayName(entry.beneficiary, 'Transaction'),
      activity: 'Transaction',
      detail: '₹' + Number(entry.amount || 0).toLocaleString('en-IN') + ' · ' + (entry.status || entry.result || 'Recorded'),
      tone: paymentResultToneFor(String(entry.status || entry.result || '')) === 'error' ? 'danger' : paymentResultToneFor(String(entry.status || entry.result || '')),
      label: entry.status || entry.result || 'Recorded',
      actor: 'Customer',
      type: entry.paymentType || 'Payment',
      payee: transactionDisplayName(entry.beneficiary),
      amount: entry.amount,
      status: entry.status || entry.result || 'Recorded',
      icon: paymentResultToneFor(String(entry.status || entry.result || '')) === 'error' ? '!' : '↔',
    })),
    ...(auditTrailRows || []).map((entry: any) => {
      const linkedTransaction = (backendState?.transactions || []).find((transaction: any) => String(transaction.id) === String(entry.transactionId));
      const event = String(entry.event || '');
      const tone = auditEventTone(event);
      const amount = entry.amount ?? linkedTransaction?.amount;
      return {
        id: 'audit-' + entry.id,
        at: entry.occurredAt,
        title: entry.label || event.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter: string) => letter.toUpperCase()),
        activity: entry.label || event.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter: string) => letter.toUpperCase()),
        detail: [entry.actor || 'System', entry.trustedPersonName ? entry.trustedPersonName + (entry.trustedPersonRole ? ' · ' + entry.trustedPersonRole : '') : '', entry.paymentType || '', entry.amount ? '₹' + Number(entry.amount).toLocaleString('en-IN') : ''].filter(Boolean).join(' · '),
        tone,
        label: 'Security',
        actor: entry.actor || 'System',
        type: entry.paymentType || linkedTransaction?.paymentType || 'Security',
        payee: entry.trustedPersonName ? entry.trustedPersonName + (entry.trustedPersonRole ? ' · ' + entry.trustedPersonRole : '') : transactionDisplayName(linkedTransaction?.beneficiary),
        amount,
        status: recentActivityOutcome(event, 'Security event'),
        icon: tone === 'success' ? '✓' : tone === 'danger' ? '!' : tone === 'warning' ? '•' : '•',
      };
    }),
  ].filter((entry: any) => entry.at && Number.isFinite(Date.parse(String(entry.at)))).sort((a: any, b: any) => Date.parse(String(b.at)) - Date.parse(String(a.at))).slice(0, 5);
  const primaryPerson = trustedPeople.find((person) => person.role === 'Primary');
  const primaryTrustedPersonAccepted = primaryPerson?.status === 'Accepted';
  const tpPhoneDisplayName = trustedPeople.find((person) => person.id === phonePersonId)?.name || pendingInvitations[0]?.name || trustedPeople.find((person) => person.role === 'Primary')?.name || trustedPeople[0]?.name || 'Trusted Person';
  const hasPrimaryTrustedPerson = trustedPeople.some((person) => person.role === 'Primary');
  const coolingFinished = primaryTrustedPersonAccepted && (['ready', 'complete'].includes(tpmJourneyPhase) || backendState?.tpm?.activationState === 'Ready' || backendState?.tpm?.activationState === 'Active' || backendState?.tpm?.coolingCompleted === true || Boolean(primaryPerson?.coolingCompleted) || Boolean(primaryPerson?.coolingEndsAt && primaryPerson.coolingEndsAt <= coolingNow));
  const canToggleTpm = primaryTrustedPersonAccepted && (tpm || coolingFinished);
  const editingPerson = trustedPeople.find((person) => person.id === editingId);
  const editingAlternateCooling = editingPerson?.role === 'Alternate' && (editingPerson.status !== 'Accepted' || (!editingPerson.coolingCompleted && (!editingPerson.coolingEndsAt || editingPerson.coolingEndsAt > coolingNow)));
  const trustedProgressCount = !hasPrimaryTrustedPerson ? 0 : tpmJourneyPhase === 'invited' ? 1 : tpmJourneyPhase === 'verifying' ? 2 : tpmJourneyPhase === 'cooling' ? 3 : coolingFinished ? 5 : !primaryTrustedPersonAccepted ? 1 : backendState?.tpm?.activationState === 'Cooling' ? 3 : 2;
  const trustedActiveStep = !hasPrimaryTrustedPerson ? -1 : tpmJourneyPhase === 'invited' ? 1 : tpmJourneyPhase === 'verifying' ? 2 : tpmJourneyPhase === 'cooling' ? 3 : coolingFinished ? -1 : !primaryTrustedPersonAccepted ? 1 : backendState?.tpm?.activationState === 'Cooling' ? 3 : 2;
  const openPaymentSimulator = () => {
    setPaymentResult('');
    setPaymentResultTone('neutral');
    setPaymentTransactionId('');
    sessionStorage.removeItem(lastSimulationKey);
    setActiveScreen('simulate');
    setPaymentModalOpen(true);
  };

  const loadCustomerActivity = async () => {
    try {
      const response = await apiRequest('/api/customer-preview', authToken);
      if (response.ok) setBackendState(await response.json());
    } catch { /* The activity view remains usable if the preview API is temporarily unavailable. */ }
  };

  const openHistory = () => {
    setActivityTab('transactions');
    setTransactionFilter('All');
    setActiveScreen('history');
    setTransactionHistoryOpen(false);
    void loadCustomerActivity();
  };

  const openAuditTrail = async () => {
    setActiveScreen('history');
    setActivityTab('audit');
    setAuditTrailOpen(false);
    setAuditTrailLoading(true);
    setAuditTrailError('');
    try {
      const response = await apiRequest('/api/audit', authToken);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Audit trail could not be loaded.');
      setAuditTrailRows(Array.isArray(data) ? prepareAuditEvents(data) : []);
    } catch (error) {
      setAuditTrailError(error instanceof Error ? error.message : 'Audit trail could not be loaded.');
    } finally {
      setAuditTrailLoading(false);
    }
  };

  useEffect(() => {
    if (mobileMode) window.dispatchEvent(new CustomEvent('trustflow-mobile-tp-count', { detail: phoneUnreadCount }));
  }, [mobileMode, phoneUnreadCount]);

  const desktopPageTitle = activeScreen === 'overview' ? 'Security overview' : activeScreen === 'controls' ? 'Payment & card settings' : activeScreen === 'trusted-config' || activeScreen === 'trusted' ? 'Trusted Person setup' : activeScreen === 'simulate' ? 'Simulate a payment' : activeScreen === 'history' || activeScreen === 'audit' ? 'Transaction history & Audit trail' : activeScreen === 'stop' ? 'Stop Switch activation & recovery' : 'Recent activity';

  if (mobileMode) {
    if (!mobileChrome) return <div className="mapp-root mapp-loading">Preparing mobile screens…</div>;
    return <MobileExperience
    activeScreen={activeScreen} setActiveScreen={setActiveScreen} setTpmModal={setTpmModal}
    userName={userName} onSwitchView={onSwitchView} onSignOut={onSignOut} mobileChrome={mobileChrome} captureDemoEvent={captureDemoEvent}
    stop={stop} stopFlowAction={stopFlowAction} confirm={confirm} setConfirm={setConfirm} finishStopChange={finishStopChange} openStopConfirmation={openStopConfirmation} stopModal={stopModal} setStopModal={setStopModal}
    digitalMaster={digitalMaster} channelCount={channels.filter((key) => channelSettings[key]).length}
    cardCount={Number(master.debit) + Number(master.credit)} tpm={tpm} trustedPeople={trustedPeople}
    primaryPerson={trustedPeople.find((person) => person.role === 'Primary')} threshold={threshold}
    balances={{ available:Number(backendState?.balances?.find((item:any)=>item.kind==='deposit')?.availableBalance??250000), ledger:Number(backendState?.balances?.find((item:any)=>item.kind==='deposit')?.ledgerBalance??250000), outstanding:Number(backendState?.balances?.find((item:any)=>item.kind==='credit-card')?.ledgerBalance??18000), credit:Number(backendState?.balances?.find((item:any)=>item.kind==='credit-card')?.availableBalance??82000) }}
    recentActivity={recentActivity} openHistory={openHistory} openPaymentSimulator={openPaymentSimulator}
    settings={settings} master={master} channelSettings={channelSettings} toggleDigitalMaster={toggleDigitalMaster}
    toggleChannel={toggleChannel} toggleMaster={toggleMaster} toggleCardSetting={toggleCardSetting} setCard={setCard}
    trustedProgressCount={trustedProgressCount} trustedActiveStep={trustedActiveStep} tpmJourneyPhase={tpmJourneyPhase}
    tpmJourneyRemaining={tpmJourneyRemaining} coolingFinished={coolingFinished} coolingNow={coolingNow} canToggleTpm={canToggleTpm} tpmMessage={tpmMessage}
    tpmMessageType={tpmMessageType} backendState={backendState} toggleTpm={toggleTpm}
    activationGuidanceUnread={activationGuidanceUnread} markActivationGuidanceRead={markActivationGuidanceRead}
    personName={personName} setPersonName={setPersonName} personPhone={personPhone} setPersonPhone={setPersonPhone}
    personPhoneError={personPhoneError} setPersonPhoneError={setPersonPhoneError} relationship={relationship} editingAlternateCooling={editingAlternateCooling} setPersonRoleError={setPersonRoleError}
    setRelationship={setRelationship} personRole={personRole} setPersonRole={setPersonRole} editingId={editingId}
    saveTrustedPerson={saveTrustedPerson} editPerson={editPerson} removePerson={removePerson} tpmChannels={tpmChannels}
    setTpmChannels={setTpmChannels} configureTpm={configureTpm} activityTab={activityTab}
    setActivityTab={setActivityTab} loadCustomerActivity={loadCustomerActivity} openAuditTrail={openAuditTrail}
    transactionFilter={transactionFilter} setTransactionFilter={setTransactionFilter} auditTrailRows={auditTrailRows}
    auditTrailLoading={auditTrailLoading} auditTrailError={auditTrailError} paymentType={paymentType}
    selectPaymentScenario={selectPaymentScenario} simulationScenarioGroups={simulationScenarioGroups}
    paymentAmount={paymentAmount} setPaymentAmount={setPaymentAmount} paymentBeneficiary={paymentBeneficiary}
    setPaymentBeneficiary={setPaymentBeneficiary} paymentDetails={paymentDetails} setPaymentDetails={setPaymentDetails}
    paymentResult={paymentResult} paymentResultTone={paymentResultTone} runPaymentScenario={runPaymentScenario}
    phoneOpen={phoneOpen} setPhoneOpen={setPhoneOpen} decideBackendRequest={decideBackendRequest}
    simulateAcceptance={simulateAcceptance}
  />;
  }

  return <div className={'bank-shell ' + (mobileMode ? 'bank-mobile-view' : 'bank-web-view')}>
    {!mobileMode && <div className="design-demo-banner"><BankIcon name="shield" size={17} /><span><b>Demo environment:</b> no real money moves</span></div>}
    <aside className="bank-side">
      <a className="bank-brand" href="#overview"><i><BankIcon name="shield" size={24} /></i><span>TrustFlow<small>Retail Security</small></span></a>
      <small className="nav-caption">YOUR ACCOUNT</small>
      <nav aria-label="Main navigation">
        <button type="button" className={'side-nav-button ' + (activeScreen === 'overview' ? 'current' : '')} onClick={() => setActiveScreen('overview')}><BankIcon name="home" /><span>Overview</span></button>
        <button type="button" className={'side-nav-button ' + (activeScreen === 'controls' ? 'current' : '')} onClick={() => setActiveScreen('controls')}><BankIcon name="controls" /><span>Security controls</span></button>
        <button type="button" className={'side-nav-button ' + ((activeScreen === 'trusted' || activeScreen === 'trusted-config') ? 'current' : '')} onClick={() => { setActiveScreen('trusted'); setTpmModal(false); }}><BankIcon name="trusted" /><span>Trusted Person</span></button>
        <button type="button" className={'side-nav-button ' + (activeScreen === 'simulate' ? 'current' : '')} onClick={openPaymentSimulator}><BankIcon name="simulate" /><span>Simulate payment</span></button>
        <button type="button" className={'side-nav-button ' + ((activeScreen === 'history' || activeScreen === 'audit') ? 'current' : '')} onClick={openHistory}><BankIcon name="history" /><span>History &amp; Audit</span></button>
        <button type="button" className={'side-nav-button ' + (activeScreen === 'activity' ? 'current' : '')} onClick={() => setActiveScreen('activity')}><BankIcon name="activity" /><span>Activity</span></button>
      </nav>
      <div className="help-box"><b>24/7 Fraud Helpline</b><small>Call 1800-209-4821 anytime if you notice unfamiliar activity.</small></div>
      <div className="account-user"><i>{userInitials}</i><span><b>{userName}</b><small>Demo customer</small></span></div>
    </aside>
    <main className="bank-main" id="overview" data-screen={activeScreen}>
      <header className="bank-header">
        {mobileMode ? <div><small>Personal banking / {activeScreen === 'overview' ? 'Overview' : activeScreen === 'controls' ? 'Security controls' : activeScreen === 'trusted' ? 'Trusted Person' : activeScreen === 'stop' ? 'Stop Switch' : activeScreen === 'history' || activeScreen === 'audit' ? 'Activity & logs' : activeScreen === 'simulate' ? 'Simulate payment' : 'Activity'}</small><h1>{activeScreen === 'overview' ? 'Security overview' : activeScreen === 'controls' ? 'Payment controls' : activeScreen === 'trusted' ? 'Trusted Person setup' : activeScreen === 'stop' ? 'Stop Switch' : activeScreen === 'history' || activeScreen === 'audit' ? 'Activity & logs' : activeScreen === 'simulate' ? 'Simulate payment' : 'Recent activity'}</h1></div> : <div className="bank-page-title">{activeScreen !== 'overview' && activeScreen !== 'simulate' && <button className="bank-back-button" type="button" onClick={() => { setActiveScreen('overview'); setTpmModal(false); }}>← Back to Overview</button>}<small>Personal banking / {desktopPageTitle}</small><h1>{desktopPageTitle}</h1>{activeScreen === 'overview' && <p className="bank-header-description">Manage emergency payment blocks, channel limits, and Trusted Person checks in one calm place.</p>}</div>}
        <div className="bank-header-right">
          <button className="account-picker"><span>Everyday account</span><b>•• 4821</b><small>{userName} · Savings</small><span className="account-chevron">⌄</span></button>
          {!mobileMode ? <button className="experience-signout web-header-signout" type="button" onClick={() => onSignOut?.()}><span>{userInitials}</span> Sign out</button> : <><button className="bell" aria-label="Open Trusted Person phone" onClick={() => setPhoneOpen(true)}><BankIcon name="trusted" />{phoneUnreadCount > 0 && <i className="bank-notice-count">{phoneUnreadCount}</i>}</button><i className="user-circle">{userInitials}</i></>}
        </div>
      </header>
      {mobileMode && <div className="preview-disclaimer"><b>DEMO ENVIRONMENT</b> Simulated transactions are recorded locally · No real payment is made</div>}

            <div className="web-screen-content">
        {notice && <div className="bank-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
        {activeScreen === 'overview' && <>
          <section className={'emergency ' + (stop ? 'is-on' : '')} aria-labelledby="stop-switch-heading">
            <div className="emergency-copy">
              <span className={'status ' + (stop ? 'status-on' : '')}><i />STOP SWITCH {stop ? 'ACTIVE' : 'OFF'}</span>
              <h2 id="stop-switch-heading">{stop ? 'Eligible outgoing payments are blocked' : 'Your payments follow your saved controls'}</h2>
              <p>{stop ? 'Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.' : 'Use the Stop Switch if you suspect fraud or need to secure your account quickly.'}</p>
              <a href="#scope">Understand what this affects</a>
            </div>
            <button type="button" className={'panic-button ' + (stop ? 'panic-button-active' : '')} aria-label={stop ? 'Manage Stop Switch' : 'Activate Stop Switch'} onClick={() => openStopConfirmation('web')}>
              <span aria-hidden="true" className="panic-icon">{stop ? '!' : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v9"/><path d="M6.2 5.8a8 8 0 1 0 11.6 0"/></svg>}</span>
              <span className="panic-label">{stop ? 'STOP ACTIVE' : 'ACTIVATE'}</span><span className="panic-caption">{stop ? 'Tap to deactivate' : 'STOP SWITCH'}</span>
            </button>
          </section>
          {stop && <div className="stop-active-banner"><strong>STOP SWITCH ACTIVE</strong><span>Eligible customer-initiated payments and new card purchases are blocked. Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.</span></div>}
          <section className="summary-grid" aria-label="Security summary">
            <article><i><BankIcon name="transfer" /></i><span><small>Digital payments</small><b>{digitalMaster ? channels.filter((key) => channelSettings[key]).length + ' of 4 channels on' : 'Master OFF'}</b><em>UPI, IMPS, NEFT, and RTGS are {digitalMaster ? 'enabled' : 'paused'}.</em><em className={'summary-state-chip ' + (digitalMaster ? 'enabled' : 'disabled')}>{digitalMaster ? 'Active' : 'Off'}</em></span></article>
            <article><i><BankIcon name="card" /></i><span><small>Cards</small><b>{Number(master.debit) + Number(master.credit)} of 2 active</b><em>Debit ••1104 and Credit ••7789.</em><em className={'summary-state-chip ' + (master.debit || master.credit ? 'enabled' : 'disabled')}>{master.debit || master.credit ? 'Active' : 'Off'}</em></span></article>
            <article><i><BankIcon name="trusted" /></i><span><small>Trusted Person</small><b>{tpm ? 'Protection on' : 'Not enabled'} · {trustedPeople.length} contact{trustedPeople.length === 1 ? '' : 's'}</b><em>{threshold ? '₹' + Number(threshold).toLocaleString('en-IN') + ' approval limit' : 'Approval limit not set'}</em><em className={'summary-state-chip ' + (tpm ? 'enabled' : 'disabled')}>{tpm ? 'On' : 'Off'}</em></span></article>
          </section>
          <section className="balance-strip" aria-label="Fictional demo balances">
            <div><small>LEDGER BALANCE</small><b>₹{Number(backendState?.balances?.find((item: any) => item.kind === 'deposit')?.ledgerBalance ?? 250000).toLocaleString('en-IN')}</b></div>
            <div><small>AVAILABLE BALANCE</small><b>₹{Number(backendState?.balances?.find((item: any) => item.kind === 'deposit')?.availableBalance ?? 250000).toLocaleString('en-IN')}</b></div>
            <div><small>CREDIT CARD OUTSTANDING</small><b>₹{Number(backendState?.balances?.find((item: any) => item.kind === 'credit-card')?.ledgerBalance ?? 18000).toLocaleString('en-IN')}</b></div>
            <div><small>AVAILABLE CREDIT</small><b>₹{Number(backendState?.balances?.find((item: any) => item.kind === 'credit-card')?.availableBalance ?? 82000).toLocaleString('en-IN')}</b></div>
          </section>
          <section className="bank-columns" aria-label="Payment protections">
            <article className="bank-panel" id="controls">
              <div className="panel-heading"><div><small>PAYMENT SECURITY</small><h3>Payment controls</h3><p>Turn individual channels on or off without blocking your whole account.</p></div><button type="button" className="panel-link" onClick={() => setActiveScreen('controls')}>View all</button></div>
              <div className="control-line"><i><BankIcon name="transfer" /></i><span><b>Digital payment channels</b><small>{digitalMaster ? channels.filter((key) => channelSettings[key]).length + ' of 4 channels enabled' : 'OFF · saved channel settings retained'}</small></span>{stop ? <em className="blocked-tag">Blocked</em> : <label className="switch payment-switch"><span className="sr-only">Digital payment channels master switch</span><input type="checkbox" role="switch" checked={digitalMaster} onChange={toggleDigitalMaster} /><i /></label>}<button type="button" onClick={() => { captureDemoEvent('payment_settings_opened', { settings_category: 'digital_channels', stop_switch_active: stop }); setActiveScreen('controls'); }}>Manage</button></div>
              {(['debit', 'credit'] as Card[]).map((key) => <div className="control-line card-line" key={key}><i><BankIcon name="card" /></i><span><b>{key === 'debit' ? 'Debit' : 'Credit'} card <small className="masked">•••• {key === 'debit' ? '1104' : '7789'}</small></b><small>{master[key] ? Object.values(settings[key]).filter(Boolean).length + ' usage controls on' : 'OFF · saved settings retained'}</small></span>{stop ? <em className="blocked-tag">Blocked</em> : <label className="switch payment-switch"><span className="sr-only">{key} card</span><input type="checkbox" role="switch" checked={master[key]} onChange={() => toggleMaster(key)} /><i /></label>}<button type="button" onClick={() => { captureDemoEvent('payment_settings_opened', { settings_category: key + '_card', stop_switch_active: stop }); setActiveScreen('controls'); }}>Manage</button></div>)}
              {stop && <p className="overridden-message">Stop Switch overrides saved channel and card settings. They’ll apply again after deactivation.</p>}
            </article>
            <article className="bank-panel" id="trusted">
              <div className="panel-heading"><div><small>ADDITIONAL PROTECTION</small><h3>Trusted Person</h3><p>Approval for eligible transfers you initiate.</p></div><BankIcon name="trusted" size={24} /></div>
              {trustedPeople.slice(0, 2).map((person) => <div className="trusted-contact" key={person.id}><i>{person.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</i><span><b>{person.role}: {person.name}</b><small>{trustedPersonCoolingLabel(person, coolingNow)}</small></span><em className={person.status === 'Accepted' ? 'enabled-tag' : 'pending-chip'}>{person.status === 'Accepted' ? 'Verified' : 'Pending'}</em></div>)}
              {trustedPeople.length === 0 && <div className="empty-contact">No Trusted Person added yet. Add a trusted contact to begin setup.</div>}
              <div className="detail-line"><span>Approval threshold</span><b>{threshold ? '₹' + Number(threshold).toLocaleString('en-IN') : 'Not set'}</b></div>
              <div className="detail-line"><span>Selected channels</span><b>{tpmChannels.length ? tpmChannels.join(', ') : 'None selected'}</b></div>
              <div className="detail-line tpm-line"><span><b>Trusted Person Mechanism</b><small>{!hasPrimaryTrustedPerson ? 'No Primary selected · TPM is OFF until a cooling-complete Alternate is promoted' : tpmJourneyPhase === 'verifying' ? 'System verification in progress…' : tpmJourneyPhase === 'cooling' ? 'Cooling period · ' + tpmJourneyRemaining + ' seconds remaining' : backendState?.tpm?.activationState === 'Cooling' ? 'Cooling period · ' + Math.max(1, Number(backendState?.tpm?.coolingRemainingSeconds) || 1) + ' seconds remaining' : backendState?.tpm?.activationState === 'Ready' && !tpm ? 'Cooling period complete · ready to switch on' : tpm ? 'Protection is active' : 'Currently off'}</small></span><div className="tpm-switch-control"><span className={'tpm-switch-label ' + (tpm ? 'is-on' : 'is-off')}>{tpm ? 'ON' : 'OFF'}</span><label className="switch tpm-switch"><span className="sr-only">{tpm ? 'Turn TPM off' : 'Turn TPM on'}</span><input type="checkbox" role="switch" aria-label={'Turn Trusted Person Mechanism ' + (tpm ? 'off' : 'on')} checked={tpm} disabled={!canToggleTpm} onChange={(event) => { void toggleTpm(event.target.checked); }} /><i /></label></div></div>
              <div className="trusted-mini-progress">{['Invited', 'Accepted', 'Verified', 'Cooling', 'Active'].map((step, index) => <span className={(index < trustedProgressCount ? 'complete ' : '') + (index === trustedActiveStep ? 'step-active' : '')} key={step}><i>{index < trustedProgressCount ? '✓' : index + 1}</i>{step}</span>)}</div>
              {tpmMessage && <div className={'tpm-inline-message tpm-message-' + tpmMessageType} role="status">{tpmMessage}</div>}
              <button className="outline-button" onClick={() => { setActiveScreen('trusted'); setTpmModal(false); setTpmMessage(''); setTpmMessageType('info'); captureDemoEvent('trusted_person_configuration_started', { surface: 'web' }); }}>Manage setup</button>
            </article>
          </section>
          <section className="bank-panel activity-panel" id="activity"><div className="panel-heading"><div><small>ACCOUNT ACTIVITY</small><h3>Recent activity</h3><p>Latest payment checks and security events on Everyday account ••4821</p></div><button type="button" className="panel-link" onClick={openHistory}>View full history</button></div><div className="overview-transaction-table"><div className="overview-transaction-head"><span>Payment / Event</span><span>Ref ID</span><span>Time</span><span>Amount</span><span>Status</span></div>{(backendState?.transactions || []).slice(0, 3).map((transaction: any) => <div className="overview-transaction-row" key={transaction.id}><b>{transactionDisplayName(transaction.beneficiary)} · {transaction.paymentType}</b><span>{String(transaction.id).slice(-8).toUpperCase()}</span><span>{new Date(transaction.occurredAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span><strong>₹{Number(transaction.amount).toLocaleString('en-IN')}</strong><em className={'transaction-status transaction-' + String(transaction.status || transaction.result || 'pending').toLowerCase().replace(/\s+/g, '-')}>{transaction.status || transaction.result || 'Pending'}</em></div>)}{!backendState?.transactions?.length && <div className="empty-contact">No recent transactions yet.</div>}</div></section>
        </>}
        {activeScreen === 'controls' && <section className="web-controls-page">
          <div className="web-page-intro"><p>Payment channel settings</p><span>Manage saved preferences for transfers and card use.</span></div>
          <section className="bank-panel web-settings-panel"><div className="panel-heading"><div><small>PAYMENT CHANNEL SETTINGS</small><h3>Digital payment channels</h3><p>Turn individual transfer channels on or off. Master OFF overrides all switches below.</p></div></div>
            <div className="setting-line channel-master-setting"><span><b>Digital payment channels</b><small>Master permission</small></span>{stop ? <em className="blocked-tag">Blocked by Stop Switch</em> : <label className="switch payment-switch"><span className="sr-only">Digital payment channels</span><input type="checkbox" role="switch" checked={digitalMaster} onChange={toggleDigitalMaster} /><i /></label>}</div>
            {channels.map((key) => <div className="setting-line" key={key}><span><b>{key}</b><small>{stop ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span>{stop ? <em className="blocked-tag">Blocked</em> : <label className="switch payment-switch"><span className="sr-only">{key}</span><input type="checkbox" role="switch" checked={channelSettings[key]} disabled={!digitalMaster} onChange={() => toggleChannel(key)} /><i /></label>}</div>)}
            <section className="additional-protections"><h3>Additional protections</h3><p>New recurring payment setups and new UPI registrations can also be reviewed.</p><div className="restriction-row"><span><b>New payment mandates &amp; standing instructions</b><small>Creating new recurring payment instructions</small></span><em className={stop ? 'blocked-tag' : 'available-tag'}>{stop ? 'Blocked' : 'Available'}</em></div><div className="restriction-row"><span><b>New UPI registration on third-party apps</b><small>Registering this bank account on another UPI app</small></span><em className={stop ? 'blocked-tag' : 'available-tag'}>{stop ? 'Blocked' : 'Available'}</em></div></section>
          </section>
          <div className="web-card-settings-grid">{(['debit', 'credit'] as Card[]).map((key) => <section className="bank-panel web-settings-panel" key={key}><div className="panel-heading"><div><small>CARD SETTINGS</small><h3>Manage {key} card</h3><p>Card OFF overrides every setting below. When ON, enabled channels and limits apply.</p></div><BankIcon name="card" size={24} /></div><div className="setting-line channel-master-setting"><span><b>{key === 'debit' ? 'Debit card' : 'Credit card'} (•••• {key === 'debit' ? '1104' : '7789'})</b><small>Master permission</small></span>{stop ? <em className="blocked-tag">Blocked</em> : <label className="switch payment-switch"><span className="sr-only">{key} card</span><input type="checkbox" role="switch" checked={master[key]} onChange={() => toggleMaster(key)} /><i /></label>}</div>{cardLabels.map(([setting, label]) => <div className="setting-line" key={setting}><span><b>{label}</b><small>{stop ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span>{stop ? <em className="blocked-tag">Blocked</em> : <label className="switch payment-switch"><span className="sr-only">{label}</span><input type="checkbox" role="switch" checked={settings[key][setting]} disabled={!master[key]} onChange={() => toggleCardSetting(setting, key)} /><i /></label>}</div>)}<div className="limit-sample"><b>Spending limits</b><p>Per transaction <strong>₹50,000</strong></p><p>Per day <strong>₹1,00,000</strong></p><small>Example values for this preview</small></div></section>)}</div>
        </section>}
        {activeScreen === 'trusted' && <section className="web-trusted-page">
          <div className="web-page-intro"><p>Trusted Person</p><span>Nominate a spouse, parent, or close friend to double-check large transfers. They never get access to your account or balance.</span></div>
          <section className="bank-panel trusted-progress-panel"><div className="panel-heading"><div><small>ADDITIONAL PROTECTION</small><h3>Activation progress &amp; TPM control</h3><p>TPM turns on after the Primary accepts and their cooling period ends.</p></div></div><div className="trusted-progress-steps">{['Invited', 'Accepted', 'Verified', 'Cooling', 'Active'].map((step, index) => <div className={(index < trustedProgressCount ? 'step-complete ' : '') + (index === trustedActiveStep ? 'step-active' : '')} key={step}><i>{index < trustedProgressCount ? <BankIcon name="check" size={16} /> : index + 1}</i><span>{step}</span></div>)}</div><div className="trusted-page-tpm-row"><span><b>Trusted Person Mechanism (TPM)</b><small>{!hasPrimaryTrustedPerson ? 'No Primary selected · TPM is OFF until a cooling-complete Alternate is promoted' : tpmJourneyPhase === 'verifying' ? 'System verification in progress…' : tpmJourneyPhase === 'cooling' ? 'Cooling period · ' + tpmJourneyRemaining + ' seconds remaining' : backendState?.tpm?.activationState === 'Cooling' ? 'Cooling period · ' + Math.max(1, Number(backendState?.tpm?.coolingRemainingSeconds) || 1) + ' seconds remaining' : coolingFinished ? (tpm ? 'Cooling complete · currently on' : 'Cooling complete · ready to switch on') : tpm ? 'Currently on' : 'Currently off'}</small></span><div className="tpm-switch-control"><span className={'tpm-switch-label ' + (tpm ? 'is-on' : 'is-off')}>{tpm ? 'ON' : 'OFF'}</span><label className="switch tpm-switch"><span className="sr-only">{tpm ? 'Turn TPM off' : 'Turn TPM on'}</span><input type="checkbox" role="switch" aria-label={'Turn Trusted Person Mechanism ' + (tpm ? 'off' : 'on')} checked={tpm} disabled={!canToggleTpm} onChange={(event) => { void toggleTpm(event.target.checked); }} /><i /></label></div></div>{tpmMessage && <div className={'tpm-inline-message tpm-message-' + tpmMessageType} role="status">{tpmMessage}</div>}{backendState?.tpm?.activationState === 'Ready' && primaryTrustedPersonAccepted && <div className="trusted-cooling-banner">Cooling period is finished. You can now switch Trusted Person Mechanism (TPM) ON or OFF.</div>}{backendState?.tpm?.activationState === 'Cooling' && <div className="trusted-cooling-banner">Cooling period in progress · {Math.max(1, Number(backendState?.tpm?.coolingRemainingSeconds) || 1)} seconds remaining.</div>}</section>

          <div className="trusted-form-grid">
            <section className="bank-panel trusted-form-card">
              <div className="panel-heading"><div><small>CONTACT DETAILS</small><h3>Your Trusted Person</h3><p>Add a Primary contact and up to two Alternates.</p></div></div>
              {trustedPeople.map((person) => <div className="trusted-contact trusted-contact-editable" key={person.id}>
                <i>{person.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</i>
                <span><b>{person.name}</b><small>{person.relationship} · {person.role} · {person.phone}</small><small className={person.status === 'Accepted' ? 'accepted-text' : 'pending-text'}>{trustedPersonCoolingLabel(person, coolingNow)}</small></span>
                <div className="trusted-edit-actions"><button type="button" onClick={() => editPerson(person)}>Edit</button><button type="button" onClick={() => removePerson(person)}>Remove</button></div>
              </div>)}
              {(trustedPeople.length < 3 || editingId !== null) && <div className="trusted-inline-form">
                <label>Full name<input value={personName} onChange={(event) => setPersonName(event.target.value)} placeholder="Enter full name" /></label>
                <label>Mobile number<div className="india-mobile-input"><span>+91</span><input type="tel" inputMode="numeric" maxLength={10} value={personPhone.replace(/\D/g, '').slice(0, 10)} onChange={(event) => { setPersonPhone(event.target.value.replace(/\D/g, '').slice(0, 10)); setPersonPhoneError(''); }} placeholder="Enter 10-digit mobile number" aria-invalid={!!personPhoneError} /></div>{personPhoneError && <small className="field-error" role="alert">{personPhoneError}</small>}</label>
                <div className="tp-form-pair"><label>Relationship<select value={relationship} onChange={(event) => setRelationship(event.target.value)}><option>Spouse</option><option>Parent</option><option>Child</option><option>Family member</option><option>Friend</option><option>Other</option></select></label><label>Role<select value={personRole} onChange={(event) => { setPersonRole(event.target.value as 'Primary' | 'Alternate'); setPersonRoleError(''); }}><option value="Primary" disabled={editingAlternateCooling}>Primary{editingAlternateCooling ? ' · cooling' : ''}</option><option>Alternate</option></select></label></div>{editingAlternateCooling && <small className="pending-text">Primary role unlocks when this TP’s personal cooling period ends.</small>}
                {personRoleError && <small className="field-error">{personRoleError}</small>}
                <button type="button" className="done-button tpm-orange-button" onClick={saveTrustedPerson}>{editingId === null ? 'Add Trusted Person' : 'Save contact'}</button>
              </div>}
            </section>
            <section className="bank-panel trusted-form-card trusted-approval-card">
              <div className="panel-heading"><div><small>APPROVAL SETTINGS</small><h3>Approval threshold &amp; channels</h3><p>Request Trusted Person review above this transfer amount.</p></div></div>
              <label className="threshold-input">Ask for approval on single transfers above (INR)<input type="number" min="1" value={threshold} onChange={(event) => setThreshold(event.target.value)} placeholder="e.g. 25000" /></label>
              <fieldset className="trusted-channel-list"><legend>Channels covered</legend>{channels.map((channel) => <label key={channel}><input type="checkbox" checked={tpmChannels.includes(channel)} onChange={() => setTpmChannels((current) => current.includes(channel) ? current.filter((item) => item !== channel) : [...current, channel])} /><span>{channel} transfers</span></label>)}</fieldset>
              {tpmMessage && <div className={'tpm-feedback tpm-message-' + tpmMessageType} role="status">{tpmMessage}</div>}
              <button type="button" className="done-button tpm-orange-button save-trusted-person" onClick={configureTpm}>Save Trusted Person</button>
            </section>
          </div>
          <section className="bank-panel trusted-contacts-panel"><div className="panel-heading"><div><small>CONTACT DETAILS</small><h3>Your Trusted Persons</h3><p>Add a primary person and up to two alternates.</p></div><button className="done-button" type="button" onClick={() => { setActiveScreen('trusted-config'); setTpmModal(true); captureDemoEvent('trusted_person_configuration_started', { surface: 'web' }); }}>Configure Trusted Persons</button></div>{trustedPeople.length ? trustedPeople.map((person) => <div className="trusted-contact" key={person.id}><i>{person.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</i><span><b>{person.role}: {person.name}</b><small>{person.relationship} · {person.phone}</small><small>{trustedPersonCoolingLabel(person, coolingNow)}</small></span><em className={person.status === 'Accepted' ? 'enabled-tag' : 'pending-chip'}>{person.status === 'Accepted' ? 'Accepted' : 'Invitation pending'}</em></div>) : <div className="empty-contact">No Trusted Person is registered yet. Configure a primary contact to start the invitation flow.</div>}<div className="detail-line"><span>Approval threshold</span><b>{threshold ? '₹' + Number(threshold).toLocaleString('en-IN') : 'Not set'}</b></div><div className="detail-line"><span>Channels covered</span><b>{tpmChannels.length ? tpmChannels.join(', ') : 'None selected'}</b></div></section>
        </section>}

        {(activeScreen === 'history' || activeScreen === 'audit') && <section className="web-history-page">
          <div className="web-page-intro"><p>Clear record of every payment check, Trusted Person decision, and security setting change.</p></div>
          <div className="history-tabs" role="tablist" aria-label="Account activity">
            <button type="button" role="tab" aria-selected={activityTab === 'transactions'} className={activityTab === 'transactions' ? 'selected' : ''} onClick={() => { setActivityTab('transactions'); void loadCustomerActivity(); }}>Transactions</button>
            <button type="button" role="tab" aria-selected={activityTab === 'audit'} className={activityTab === 'audit' ? 'selected' : ''} onClick={() => { void openAuditTrail(); }}>Audit trail</button>
          </div>
          {activityTab === 'transactions' ? <>
            <div className="transaction-filters" role="group" aria-label="Filter transactions">{['All', 'Approved', 'Blocked', 'Pending', 'Expired'].map((filter) => <button type="button" key={filter} className={transactionFilter === filter ? 'selected' : ''} onClick={() => setTransactionFilter(filter)}>{filter}</button>)}</div>
            <div className="mobile-transaction-list">{(backendState?.transactions || []).filter((transaction: any) => transactionFilter === 'All' || String(transaction.status || transaction.result || '').toLowerCase().includes(transactionFilter.toLowerCase())).map((transaction: any) => <article key={'mobile-' + transaction.id}><div><b>{transactionDisplayName(transaction.beneficiary)}</b><small>{transaction.paymentType} · {new Date(transaction.occurredAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</small><small>Ref · {String(transaction.id).slice(-8).toUpperCase()}</small></div><strong>₹{Number(transaction.amount).toLocaleString('en-IN')}</strong><em className={'transaction-status transaction-' + String(transaction.status || transaction.result || 'pending').toLowerCase().replace(/\s+/g, '-')}>{transaction.status || transaction.result || 'Pending'}</em></article>)}{!backendState?.transactions?.length && <div className="empty-contact">No transactions have been recorded yet.</div>}</div>
            <div className="history-table-wrap"><table className="history-table"><thead><tr><th>Payee &amp; Channel</th><th>Ref ID</th><th>Timestamp</th><th>Amount</th><th>Status</th></tr></thead><tbody>{(backendState?.transactions || []).filter((transaction: any) => transactionFilter === 'All' || String(transaction.status || transaction.result || '').toLowerCase().includes(transactionFilter.toLowerCase())).map((transaction: any) => <tr key={transaction.id}><td>{transactionDisplayName(transaction.beneficiary)} · {transaction.paymentType}</td><td>{String(transaction.id).slice(-8).toUpperCase()}</td><td>{new Date(transaction.occurredAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td><td>₹{Number(transaction.amount).toLocaleString('en-IN')}</td><td><em className={'transaction-status transaction-' + String(transaction.status || transaction.result || 'pending').toLowerCase().replace(/\s+/g, '-')}>{transaction.status || transaction.result || 'Pending'}</em></td></tr>)}</tbody></table>{!backendState?.transactions?.length && <div className="empty-contact">No transactions have been recorded yet.</div>}</div>
          </> : mobileMode ? <div className="history-audit-list">{auditTrailLoading ? <div className="empty-contact">Loading audit events…</div> : auditTrailError ? <div className="empty-contact audit-trail-error">{auditTrailError}</div> : auditTrailRows.length ? auditTrailRows.map((entry: any) => <article key={entry.id}><b className={'audit-event-' + auditEventTone(String(entry.event || ''))}>{entry.label}</b><small>{entry.actor || 'System'} · {entry.occurredAt ? new Date(entry.occurredAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Timestamp unavailable'}</small>{entry.trustedPersonName && <small>{entry.trustedPersonName} · {entry.trustedPersonRole || 'Trusted Person'}</small>}{(entry.paymentType || entry.amount || entry.transactionId || entry.requestId) && <span>{[entry.paymentType, entry.amount ? '₹' + Number(entry.amount).toLocaleString('en-IN') : '', entry.transactionId ? 'Transaction ' + entry.transactionId : '', entry.requestId ? 'Request ' + entry.requestId : ''].filter(Boolean).join(' · ')}</span>}</article>) : <div className="empty-contact">No audit events have been recorded yet.</div>}</div> : <div className="history-table-wrap audit-history-table-wrap">{auditTrailLoading ? <div className="empty-contact">Loading audit events…</div> : auditTrailError ? <div className="empty-contact audit-trail-error">{auditTrailError}</div> : auditTrailRows.length ? <table className="history-table audit-history-table"><thead><tr><th>Event</th><th>Initiated by</th><th>Trusted Person</th><th>Payment type</th><th>Reference</th><th>Timestamp</th><th>Amount</th></tr></thead><tbody>{auditTrailRows.map((entry: any) => <tr key={entry.id}><td><b className={'audit-event-' + auditEventTone(String(entry.event || ''))}>{entry.label}</b></td><td>{entry.actor || 'System'}</td><td>{entry.trustedPersonName ? entry.trustedPersonName + (entry.trustedPersonRole ? ' · ' + entry.trustedPersonRole : '') : '—'}</td><td>{entry.paymentType || '—'}</td><td className="audit-history-reference">{[entry.transactionId, entry.requestId].filter(Boolean).join(' · ') || '—'}</td><td>{entry.occurredAt ? new Date(entry.occurredAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td><td className="audit-history-amount">{entry.amount !== null && entry.amount !== undefined ? '₹' + Number(entry.amount).toLocaleString('en-IN') : '—'}</td></tr>)}</tbody></table> : <div className="empty-contact">No audit events have been recorded yet.</div>}</div>}
        </section>}

        {activeScreen === 'stop' && <section className="stop-switch-page"><section className="stop-flow-card bank-panel"><StopSwitchConfirmationContent action={stopFlowAction} confirm={confirm} setConfirm={setConfirm} onConfirm={finishStopChange} /></section></section>}
        {activeScreen === 'activity' && <section className="bank-panel activity-panel activity-page"><div className="panel-heading"><div><small>ACCOUNT SECURITY</small><h3>Recent activity</h3><p>Latest payment checks and security events on Everyday account ••4821</p></div><span className="activity-view">Latest 5</span></div>{recentActivity.length ? mobileMode ? recentActivity.map((entry: any) => <div className="activity-line" key={entry.id}><i className={'activity-' + entry.tone}>{entry.icon}</i><span><b>{entry.title}</b><small>{entry.detail} · {new Date(entry.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</small></span><em className={'activity-label activity-label-' + entry.tone}>{entry.label}</em></div>) : <div className="recent-activity-table-wrap"><table className="recent-activity-table"><thead><tr><th>Activity</th><th>Initiated by</th><th>Type</th><th>Payee / details</th><th>Timestamp</th><th>Amount</th><th>Status</th></tr></thead><tbody>{recentActivity.map((entry: any) => <tr key={entry.id}><td><span className={'recent-activity-icon activity-' + entry.tone}>{entry.icon}</span><span className={'recent-activity-title activity-label-' + entry.tone}>{entry.activity || entry.title}</span></td><td>{entry.actor || '—'}</td><td>{entry.type || '—'}</td><td>{entry.payee || '—'}</td><td>{new Date(entry.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td><td>{entry.amount !== null && entry.amount !== undefined ? '₹' + Number(entry.amount).toLocaleString('en-IN') : '—'}</td><td><em className={'recent-activity-status activity-label-' + entry.tone}>{entry.status || entry.label || '—'}</em></td></tr>)}</tbody></table></div> : <div className="empty-contact">No transactions or security events have been recorded yet.</div>}</section>}
        {activeScreen === 'overview' && <><p className="scope-note" id="scope">Coverage depends on supported bank channels, card network rules, and applicable requirements. Review the details before activation.</p><footer className="bank-footer"><span>TrustFlow · Customer security preview</span><span>Help · Privacy · Accessibility</span></footer></>}
      </div>
    </main>

    {mobileMode && mobileChrome && createPortal(<nav className="mobile-bottom-nav" aria-label="Mobile banking navigation">
      <button type="button" className={activeScreen === 'overview' || activeScreen === 'stop' ? 'mobile-tab-active' : ''} onClick={() => { setActiveScreen('overview'); document.querySelector('.iphone-app-viewport')?.scrollTo({ top: 0, behavior: 'smooth' }); }}><span aria-hidden="true">⌂</span><small>Home</small></button>
      <button type="button" className={activeScreen === 'controls' ? 'mobile-tab-active' : ''} onClick={() => setActiveScreen('controls')}><span aria-hidden="true">◈</span><small>Controls</small></button>
      <button type="button" className={activeScreen === 'history' || activeScreen === 'audit' || activeScreen === 'activity' ? 'mobile-tab-active' : ''} onClick={() => openHistory()}><span aria-hidden="true">◷</span><small>Activity</small></button>
      <button type="button" className={activeScreen === 'trusted' || activeScreen === 'trusted-config' ? 'mobile-tab-active' : ''} onClick={() => { setActiveScreen('trusted'); setTpmModal(false); }}><span aria-hidden="true">♧</span><small>Trusted</small></button>    </nav>, mobileChrome)}

    {!mobileMode && <button className="customer-phone-fab" onClick={() => { captureDemoEvent('tpm_phone_opened', { surface: mobileMode ? 'mobile' : 'web' }); setPhoneOpen(true); setPhonePage('notifications'); }} aria-label="Open Trusted Person phone"><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.2"/><path d="M10 18.5h4"/></svg><span>TP phone</span>{phoneUnreadCount>0&&<i>{phoneUnreadCount}</i>}</button>}
    {paymentModalOpen && <div className={"modal-shade simulate-payment-shade " + (activeScreen === "simulate" && mobileMode ? "screen-page-shade" : "")} onMouseDown={(event) => { if (event.target === event.currentTarget) { setPaymentModalOpen(false); setActiveScreen("overview"); } }}><section className="bank-modal dialog-layout simulate-payment-modal" role="region" aria-labelledby="simulate-payment-title">
      <button className="close" type="button" aria-label="Close payment simulator" onClick={() => { setPaymentModalOpen(false); setActiveScreen("overview"); }}>×</button>
      <header className="bank-modal-header"><small>DEMO TOOLS · FICTIONAL TRANSACTIONS</small><h2 id="simulate-payment-title">Simulate a payment</h2><p>Choose a scenario. No real payment or money movement occurs. Successful demo debits and incoming credits update the fictional ledger below.</p></header>
      <div className="bank-modal-body">
        <form className="scenario-form" onSubmit={runPaymentScenario}>
                    <div className="scenario-type-field" ref={scenarioSelectRef} onKeyDown={(event) => {
            if (event.key === 'Escape') { setScenarioMenuOpen(false); scenarioTriggerRef.current?.focus(); return; }
            if (!scenarioMenuOpen || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
            event.preventDefault();
            const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
            const activeIndex = options.indexOf(document.activeElement as HTMLButtonElement);
            const nextIndex = event.key === 'ArrowDown' ? Math.min(activeIndex + 1, options.length - 1) : Math.max(activeIndex - 1, 0);
            options[nextIndex]?.focus();
          }}>
            <span>Scenario</span>
            <div className="scenario-select-control">
              <button ref={scenarioTriggerRef} type="button" className="scenario-select-trigger" aria-haspopup="listbox" aria-expanded={scenarioMenuOpen} onClick={() => setScenarioMenuOpen((open) => !open)}>
                <span>{currentScenarioLabel}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
              </button>
              {scenarioMenuOpen && <div className="scenario-select-menu" role="listbox" aria-label="Payment scenario">
                {simulationScenarioGroups.map((group) => <div className="scenario-select-group" role="group" aria-label={group.label} key={group.label}>
                  <b>{group.label}</b>
                  {group.options.map((option) => <button type="button" role="option" aria-selected={paymentType === option.value} className={'scenario-menu-option ' + (paymentType === option.value ? 'selected' : '')} key={option.value} onClick={() => selectPaymentScenario(option.value)}>{option.label}</button>)}
                </div>)}
              </div>}
            </div>
          </div>
          {paymentType !== 'New UPI registration' && <label>{paymentType === 'New payment mandate' ? 'Monthly mandate amount (INR)' : 'Amount (INR)'}<input type="number" min="1" step="1" required={paymentType !== 'New payment mandate'} value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>}
          <label>{paymentType === 'New UPI registration' ? 'UPI app / provider' : paymentType === 'New payment mandate' ? 'Biller / merchant' : paymentType.startsWith('Incoming ') ? 'Sender / source' : paymentType === 'Credit-card repayment' ? 'Credit card account' : paymentType.includes('card') ? 'Merchant' : 'Beneficiary'}<input required value={paymentBeneficiary} onChange={(event) => setPaymentBeneficiary(event.target.value)} placeholder={paymentType === 'Credit-card repayment' ? 'Everyday Credit Card' : paymentType.startsWith('Incoming ') ? 'Sending account' : paymentType.includes('card') ? 'Merchant' : 'Beneficiary'} /></label>
          {!paymentType.includes('card') && paymentType !== 'New payment mandate' && <label>{paymentType === 'UPI' ? 'Recipient UPI ID' : paymentType === 'IMPS' ? 'Recipient MMID / mobile' : paymentType === 'NEFT' || paymentType === 'RTGS' ? 'Recipient account / IFSC' : paymentType === 'New UPI registration' ? 'UPI ID to register' : 'Payment reference'}<input value={paymentDetails} onChange={(event) => setPaymentDetails(event.target.value)} placeholder={paymentType === 'UPI' || paymentType === 'New UPI registration' ? 'receiver@example.test' : paymentType === 'IMPS' ? 'MMID / mobile' : 'Account details'} /></label>}
          {paymentType === 'New payment mandate' && <label>Frequency / narration<input value={paymentDetails} onChange={(event) => setPaymentDetails(event.target.value)} placeholder="Monthly · 5th of each month" /></label>}
          {paymentType.includes('card') && paymentType !== 'Credit-card repayment' && <div className="scenario-field-pair"><label>Purchase channel<select value={cardUsage} onChange={(event) => setCardUsage(event.target.value)}><option value="POS">In-store / POS</option><option value="Online">Online</option><option value="Contactless">Contactless</option><option value="ATM">ATM withdrawal</option></select></label><label>Region<select value={cardRegion} onChange={(event) => setCardRegion(event.target.value)}><option value="Domestic">Domestic</option><option value="International">International</option></select></label></div>}
          {paymentType !== 'New UPI registration' && <label>Reference (optional)<input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder="Auto-generated if blank" /></label>}
          <div className="scenario-form-actions"><button className="done-button saffron-action-button" type="submit">{paymentType.startsWith('Incoming ') ? 'Record incoming credit' : paymentType === 'Credit-card repayment' ? 'Submit repayment' : paymentType === 'New payment mandate' ? 'Simulate mandate setup' : paymentType === 'New UPI registration' ? 'Simulate UPI registration' : 'Submit Payment'}</button></div>
        </form>
        {paymentResult && <div className={'demo-payment-result demo-payment-result-' + paymentResultTone} role="status">{paymentResult}</div>}
        <div className="scenario-balance-preview"><b>Current fictional balances</b><span>Account available: ₹{Number(backendState?.balances?.find((item:any)=>item.kind==='deposit')?.availableBalance ?? 250000).toLocaleString('en-IN')}</span><span>Credit available: ₹{Number(backendState?.balances?.find((item:any)=>item.kind==='credit-card')?.availableBalance ?? 82000).toLocaleString('en-IN')}</span></div>
      </div>
      <footer className="bank-modal-footer"><span className="scenario-disclaimer">Demo only · No real money is moved</span><button className="modal-done-button saffron-action-button" onClick={() => { setPaymentModalOpen(false); setActiveScreen("overview"); }}>Done</button></footer>
    </section></div>}
    {phoneOpen&&<div className="customer-phone-overlay" onMouseDown={(event)=>{if(event.target===event.currentTarget)setPhoneOpen(false)}}><section className="customer-phone-dialog tp-phone-redesign" role="dialog" aria-modal="true" aria-label="Trusted Person virtual phone"><button className="customer-phone-close" onClick={()=>setPhoneOpen(false)} aria-label="Close TP phone">×</button><div className="mapp-phone-screen"><header><button onClick={()=>{if(phonePage==='notifications')setPhoneOpen(false);else setPhonePage('notifications')}}>‹ Back</button><b>{tpPhoneDisplayName}’s Phone (TP)</b><time>{new Date(phoneClockNow).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</time></header>{phonePage==='notifications'?<div className="mapp-phone-message"><small>{phoneChannel} · TrustFlow</small>{pendingBackendRequests.filter((item:any)=>!readNotifications.includes('request-'+item.id)).map((request:any)=><button key={'request-'+request.id} onClick={()=>{captureDemoEvent('tpm_notification_opened',{notification_type:'payment_approval',medium:phoneChannel.toLowerCase()});captureDemoEvent('tpm_approval_opened',{surface:'tp_phone'});setReadNotifications(current=>[...new Set([...current,'request-'+request.id])]);setPhoneRequestId(String(request.id));setPhonePage('request')}}><b>Payment approval requested — ₹{Number(request.amount).toLocaleString('en-IN')}</b><span>{request.paymentType} · ₹{Number(request.amount).toLocaleString('en-IN')} to {transactionDisplayName(request.beneficiary)}. Tap to securely review.</span></button>)}{pendingInvitations.filter((person:any)=>!readNotifications.includes('invite-'+person.id)).map((person:any)=><button key={'invite-'+person.id} onClick={()=>{captureDemoEvent('tpm_notification_opened',{notification_type:'invitation',medium:phoneChannel.toLowerCase()});setReadNotifications(current=>[...new Set([...current,'invite-'+person.id])]);setPhonePersonId(person.id);setPhonePage('invitation')}}><b>You’ve been added as a Trusted Person</b><span>{userName} invited you to review eligible payments. Tap to securely review.</span></button>)}{activationGuidanceUnread&&<button onClick={()=>{captureDemoEvent('tpm_notification_opened',{notification_type:'activation_guidance',medium:'email'});captureDemoEvent('tpm_guidance_viewed');markActivationGuidanceRead();setPhonePage('guidance')}}><b>TPM cooling period complete</b><span>The cooling period is over. Open this message for Trusted Person guidance.</span></button>}{unreadAlternateGuidance.map((person:any)=><button key={'alternate-guidance-'+person.recordId} onClick={()=>{captureDemoEvent('tpm_notification_opened',{notification_type:'alternate_activation_guidance',medium:phoneChannel.toLowerCase()});setReadNotifications(current=>[...new Set([...current,'alternate-guidance-'+(person.recordId||person.id)+'-'+(person.activationGuidanceAt||person.coolingEndsAt||'complete')])]);setPhonePersonId(person.id);setPhonePage('guidance')}}><b>Cooling complete · {person.name}</b><span>Your Alternate TP cooling period is complete. Review the guidance before promoting them to Primary.</span></button>)}{phoneUnreadCount===0&&<p>No new notifications.</p>}</div>:<div className="mapp-phone-review">{phonePage==='request'?allBackendRequests.filter((request:any)=>String(request.id)===phoneRequestId).map((request:any)=><article key={request.id}><div className="mapp-phone-request-heading"><div><small>PAYMENT APPROVAL REQUEST</small><h2>₹{Number(request.amount).toLocaleString('en-IN')}</h2></div>{request.status==='Pending approval'&&<span className="mapp-phone-countdown-badge" aria-label={Math.max(0,Math.ceil((Number(request.expiresAt)-phoneClockNow)/1000))+' seconds remaining'}>{Math.max(0,Math.ceil((Number(request.expiresAt)-phoneClockNow)/1000))}<small>SEC</small></span>}</div><p>Payment type <b>{request.paymentType}</b></p><p>Beneficiary <b>{transactionDisplayName(request.beneficiary)}</b></p><p>Reference <b>{request.transactionId||request.id}</b></p><p>Transaction date &amp; time <b>{new Date(request.transactionAt||request.createdAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</b></p>{request.status==='Pending approval'?<div className="mapp-phone-actions"><button className="reject" onClick={()=>void decideBackendRequest(String(request.id),'Rejected')}>Reject</button><button className="approve" onClick={()=>void decideBackendRequest(String(request.id),'Approved')}>Approve</button></div>:<aside className={'mapp-phone-result mapp-phone-result-' + String(request.status).toLowerCase().replace(/\s+/g, '-')}>{request.status} · recorded in audit trail</aside>}</article>):phonePage==='invitation'?<article><small>TRUSTED PERSON INVITATION</small><h2>You’ve been added as a Trusted Person</h2><p>{userName} invited you to review eligible payment requests.</p><p>You may verify the payment type, amount, beneficiary, and reference. You cannot access the customer’s account, cards, or balances, or initiate payments.</p><div className="mapp-phone-actions"><button className="reject" onClick={()=>{const person=trustedPeople.find(x=>x.id===phonePersonId);if(person){captureDemoEvent('tpm_trusted_person_invitation_declined',{role:person.role.toLowerCase()});removePerson(person)}setPhonePage('notifications')}}>Decline</button><button className="approve" onClick={()=>{if(phonePersonId!==null)simulateAcceptance(phonePersonId);setPhonePage('notifications')}}>Accept</button></div></article>:<article><small>TRUSTFLOW BANK · TP GUIDANCE</small><h2>{trustedPeople.find((person)=>person.id===phonePersonId)?.name || 'Trusted Person'} guidance</h2><p>Review the payment type, amount, beneficiary, and reference. Approve only a request you recognize and expect; reject one that seems suspicious.</p><p>You cannot view or operate the customer’s account, cards, or balances, or initiate payments.</p></article>}</div>}<div className="mapp-phone-channel-dock" aria-label="Notification delivery method">{(['SMS','WhatsApp','Email'] as const).map(channel=><button type="button" key={channel} className={phoneChannel===channel?'selected':''} aria-label={channel} title={channel} onClick={()=>setPhoneChannel(channel)}><svg viewBox="0 0 24 24" aria-hidden="true">{channel==='Email'?<><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></>:channel==='WhatsApp'?<><path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4A8 8 0 1 1 20 11.5Z"/><path d="M9 8.5c.5 2 2 3.5 4.5 4.5l1.2-1.2 1.8.8-.3 1.8c-.2.7-.9 1-1.6.9-3.8-.7-6.6-3.5-7.3-7.3-.1-.7.2-1.4.9-1.6L10 6l.8 1.8L9.6 9Z"/></>:<><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 2v-4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M7 10h10M7 14h7"/></>}</svg></button>)}</div><footer><span>Demo · No real message sent</span><button onClick={()=>setPhoneOpen(false)}>Done</button></footer></div></section></div>}

    {transactionHistoryOpen && mobileMode && <div className={"modal-shade history-shade " + (activeScreen === "history" ? "screen-page-shade" : "")} onMouseDown={(event)=>{if(event.target===event.currentTarget){setTransactionHistoryOpen(false);setActiveScreen("overview")}}}><section className="bank-modal transaction-history-modal" role="region" aria-labelledby="transaction-history-title"><button className="close" type="button" aria-label="Close transaction history" onClick={()=>{setTransactionHistoryOpen(false);setActiveScreen("overview")}}>×</button><small>ACCOUNT ACTIVITY</small><h2 id="transaction-history-title">Transaction history</h2><p>Transactions recorded for your signed-in demo account.</p><div className="transaction-history-list">{backendState?.transactions?.length?backendState.transactions.map((transaction:any)=><article key={transaction.id}><div><b>{transaction.paymentType} · {transactionDisplayName(transaction.beneficiary)}</b><small>{new Date(transaction.occurredAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})} · {transaction.id}</small></div><strong>₹{Number(transaction.amount).toLocaleString('en-IN')}</strong><em className={'transaction-status transaction-'+String(transaction.status||transaction.result||'recorded').toLowerCase().replace(/\s+/g,'-')}>{transaction.status||transaction.result||'Recorded'}</em></article>):<div className="empty-contact">No transactions have been recorded yet.</div>}</div></section></div>}

    {auditTrailOpen && mobileMode && <div className={"modal-shade history-shade " + (activeScreen === "audit" ? "screen-page-shade" : "")} onMouseDown={(event)=>{if(event.target===event.currentTarget){setAuditTrailOpen(false);setActiveScreen("overview")}}}><section className="bank-modal audit-trail-modal" role="region" aria-labelledby="audit-trail-title"><button className="close" type="button" aria-label="Close audit trail" onClick={()=>{setAuditTrailOpen(false);setActiveScreen("overview")}}>×</button><small>SECURITY ACTIVITY</small><h2 id="audit-trail-title">Audit trail</h2><p>Trusted Person setup, notifications, decisions, and payment outcomes recorded for your demo account.</p><div className="audit-trail-list">{auditTrailLoading?<div className="empty-contact">Loading audit events…</div>:auditTrailError?<div className="empty-contact audit-trail-error">{auditTrailError}</div>:auditTrailRows.length?auditTrailRows.map((entry:any)=><article key={entry.id}><div className="audit-trail-event"><b className={'audit-event-'+auditEventTone(String(entry.event||''))}>{entry.label}</b><small>{entry.actor||'System'} · {entry.occurredAt?new Date(entry.occurredAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'Timestamp unavailable'}</small>{(entry.paymentType||entry.amount||entry.transactionId||entry.requestId)&&<span>{[entry.paymentType,entry.amount?`₹${Number(entry.amount).toLocaleString('en-IN')}`:'',entry.transactionId?`Transaction ${entry.transactionId}`:'',entry.requestId?`Request ${entry.requestId}`:''].filter(Boolean).join(' · ')}</span>}</div></article>):<div className="empty-contact">No audit events have been recorded yet.</div>}</div></section></div>}

    {channelsModal && <div className="modal-shade"><section className="bank-modal dialog-layout" role="dialog" aria-modal="true" aria-labelledby="channels-title">
      <button className="close" type="button" aria-label="Close" onClick={() => setChannelsModal(false)}>×</button>
      <header className="bank-modal-header"><small>PAYMENT CHANNEL SETTINGS</small><h2 id="channels-title">Digital payment channels</h2><p>{stop ? 'Stop Switch is active. Your saved channel settings are shown but cannot be changed.' : 'Turn individual transfer channels on or off. Your changes apply to future eligible payments.'}</p></header>
      <div className="bank-modal-body"><label className="setting-line channel-master-setting"><span><b>Digital payment channels</b><small>Master permission</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={digitalMaster} disabled={stop} onChange={toggleDigitalMaster} /><em className={stop ? 'blocked-tag' : digitalMaster ? 'enabled-tag' : 'disabled-tag'}>{stop ? 'Blocked' : digitalMaster ? 'ON' : 'OFF'}</em></label>{channels.map((key) => <label className="setting-line" key={key}><span><b>{key}</b><small>{stop ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={channelSettings[key]} disabled={stop || !digitalMaster} onChange={() => toggleChannel(key)} /><em className={stop ? 'blocked-tag' : !digitalMaster || !channelSettings[key] ? 'disabled-tag' : 'enabled-tag'}>{stop ? 'Blocked' : !digitalMaster ? 'OFF' : channelSettings[key] ? 'ON' : 'OFF'}</em></label>)}
        <section className="additional-protections" aria-labelledby="additional-protections-title"><h3 id="additional-protections-title">Additional protections</h3><p>{stop ? 'These activities are blocked while Stop Switch is active.' : 'These activities are available while Stop Switch is inactive.'}</p>
          <div className="restriction-row"><span><b>New payment mandates &amp; standing instructions</b><small>Creating new recurring payment instructions</small></span><em className={stop ? 'blocked-tag' : 'available-tag'}>{stop ? 'Blocked' : 'Available'}</em></div>
          <div className="restriction-row"><span><b>New UPI registration on third-party apps</b><small>Registering this bank account on another UPI app</small></span><em className={stop ? 'blocked-tag' : 'available-tag'}>{stop ? 'Blocked' : 'Available'}</em></div>
        </section>
      </div>
      <footer className="bank-modal-footer"><button className="done-button" onClick={() => setChannelsModal(false)}>Done</button></footer>
    </section></div>}

    {card && <div className="modal-shade"><section className="bank-modal dialog-layout" role="dialog" aria-modal="true" aria-labelledby="card-title">
      <button className="close" type="button" aria-label="Close" onClick={() => setCard(null)}>×</button>
      <header className="bank-modal-header"><small>CARD SETTINGS</small><h2 id="card-title">Manage {card} card</h2><p>{stop ? 'Stop Switch is active. Saved settings are visible but overridden.' : 'Card OFF overrides every setting below. When ON, enabled channels and limits apply.'}</p></header>
      <div className="bank-modal-body">
        <label className="setting-line"><span><b>{card === 'debit' ? 'Debit' : 'Credit'} card</b><small>Master permission</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={master[card]} disabled={stop} onChange={() => toggleMaster(card)} /><em className={stop ? 'blocked-tag' : master[card] ? 'enabled-tag' : 'disabled-tag'}>{stop ? 'Blocked' : master[card] ? 'ON' : 'OFF'}</em></label>
        {cardLabels.map(([key, label]) => <label className="setting-line" key={key}><span><b>{label}</b><small>{stop ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={settings[card][key]} disabled={stop || !master[card]} onChange={() => toggleCardSetting(key)} /><em className={stop ? 'blocked-tag' : master[card] && settings[card][key] ? 'enabled-tag' : 'disabled-tag'}>{stop ? 'Blocked' : master[card] && settings[card][key] ? 'ON' : 'OFF'}</em></label>)}
        <div className="limit-sample"><b>Spending limits</b><p>Per transaction <strong>₹50,000</strong></p><p>Per day <strong>₹1,00,000</strong></p><small>Example values for this preview</small></div>
      </div>
      <footer className="bank-modal-footer"><button className="done-button" onClick={() => setCard(null)}>Done</button></footer>
    </section></div>}

    {tpmModal && mobileMode && <div className={"modal-shade " + (activeScreen === "trusted-config" ? "screen-page-shade" : "")}><section className="bank-modal tpm-config-modal dialog-layout" role="region" aria-labelledby="tpm-title">
      <button className="close" type="button" aria-label="Back to Trusted Person" onClick={() => { setTpmModal(false); setActiveScreen("trusted"); resetPersonForm(); }}>×</button>
      <header className="bank-modal-header"><small>TRUSTED PERSON MECHANISM</small><h2 id="tpm-title">Configure Trusted Persons</h2><p>Register a Primary and up to two Alternate contacts, then set the threshold and channels for approval.</p></header>
      <div className="bank-modal-body">
        <div className="tp-list">{trustedPeople.map((person) => <div className="tp-entry" key={person.id}><div><b>{person.role}: {person.name}</b><small>{person.relationship} · {person.phone}</small><small className={person.status === 'Accepted' ? 'accepted-text' : 'pending-text'}>{trustedPersonCoolingLabel(person, coolingNow)}</small></div><div className="tp-entry-actions"><button type="button" onClick={() => editPerson(person)}>Edit</button><button type="button" className="remove-action" onClick={() => removePerson(person)}>Remove</button></div></div>)}</div>
        {(trustedPeople.length < 3 || editingId !== null) && <div className="tp-form"><h3>{editingId === null ? 'Add a Trusted Person' : 'Edit Trusted Person'}</h3><label>Full name<input value={personName} onChange={(event) => setPersonName(event.target.value)} placeholder="Enter full name" /></label><label>Mobile number<div className="india-mobile-input"><span>+91</span><input type="tel" inputMode="numeric" maxLength={10} value={personPhone.replace(/\D/g, '').slice(0, 10)} onChange={(event) => { setPersonPhone(event.target.value.replace(/\D/g, '').slice(0, 10)); setPersonPhoneError(''); }} placeholder="Enter 10-digit mobile number" aria-invalid={!!personPhoneError} /></div>{personPhoneError && <small className="field-error" role="alert">{personPhoneError}</small>}</label><div className="tp-form-pair"><label>Relationship<select value={relationship} onChange={(event) => setRelationship(event.target.value)}><option>Family member</option><option>Friend</option><option>Other</option></select></label><label>Role<select value={personRole} onChange={(event) => { setPersonRole(event.target.value as 'Primary' | 'Alternate'); setPersonRoleError(''); }}><option>Primary</option><option>Alternate</option></select></label></div>{personRoleError && <div className="tpm-feedback tpm-message-error" role="alert">{personRoleError}</div>}<div className="tp-form-actions"><button className="done-button tpm-orange-button" type="button" onClick={saveTrustedPerson}>{editingId === null ? 'Add Trusted Person' : 'Save contact'}</button>{editingId !== null && <button type="button" className="cancel-edit" onClick={resetPersonForm}>Cancel edit</button>}</div><small className="preview-only-note">Invitation and acceptance are simulated in this UI preview.</small></div>}
        <div className="tpm-config-section"><h3>Approval threshold</h3><label className="threshold-input">Request approval for transfers above (INR)<input type="number" min="1" value={threshold} onChange={(event) => setThreshold(event.target.value)} placeholder="e.g. 25000" /></label><h3>Selected payment channels</h3><div className="tpm-channel-options">{channels.map((channel) => <label key={channel}><input type="checkbox" checked={tpmChannels.includes(channel)} onChange={() => setTpmChannels((current) => current.includes(channel) ? current.filter((item) => item !== channel) : [...current, channel])} />{channel}</label>)}</div></div>
        {tpmMessage && <div className={'tpm-feedback tpm-message-' + tpmMessageType} role="status">{tpmMessage}</div>}
        <div className="modal-footer-note">After the Primary Trusted Person accepts, TPM stays off during a {tpmCoolingDuration} demo cooling period. You can switch it on after the timer ends.</div>
      </div>
      <footer className="bank-modal-footer"><button type="button" className="done-button save-tpm-button tpm-orange-button" onClick={configureTpm}>Save TPM configuration</button></footer>
    </section></div>}

    {stopModal && !mobileMode && <div className="modal-shade stop-confirmation-shade" onMouseDown={(event) => { if (event.target === event.currentTarget) { setStopModal(false); setConfirm(false); } }}><section className={'bank-modal stop-flow-card stop-confirmation-modal' + (stopFlowAction === 'deactivate' ? ' stop-confirmation-deactivation' : '')} role="dialog" aria-modal="true" aria-labelledby="stop-confirmation-title"><button className="close" type="button" aria-label="Close Stop Switch confirmation" onClick={() => { setStopModal(false); setConfirm(false); }}>×</button><StopSwitchConfirmationContent action={stopFlowAction} confirm={confirm} setConfirm={setConfirm} onConfirm={finishStopChange} /></section></div>}
  </div>;
}
