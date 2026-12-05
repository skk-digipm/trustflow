import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { captureDemoEvent, trustflowLogger } from './analytics';
import './ProductionDashboard.css';

type Card = 'debit' | 'credit';
type DigitalChannel = 'UPI' | 'IMPS' | 'NEFT' | 'RTGS';
type SimulationType = DigitalChannel | 'Debit card' | 'Credit card' | 'New payment mandate' | 'New UPI registration' | 'Incoming UPI' | 'Incoming IMPS' | 'Incoming NEFT' | 'Incoming RTGS';
type CardSetting = { atm: boolean; pos: boolean; online: boolean; contactless: boolean; domestic: boolean; international: boolean };
type TrustedPerson = { id: number; name: string; phone: string; relationship: string; role: 'Primary' | 'Alternate'; status: 'Accepted' | 'Invitation pending acceptance' };
type PaymentResultTone = 'neutral' | 'success' | 'error';

function paymentResultToneFor(status: string): PaymentResultTone {
  const normalized = status.toLowerCase();
  if (normalized.includes('approved')) return 'success';
  if (/(rejected|expired|cancelled|blocked|declined)/.test(normalized)) return 'error';
  return 'neutral';
}

function auditEventTone(event: string): 'success' | 'danger' | 'info' | 'warning' {
  const name = event.toUpperCase();
  if (/(REJECTED|EXPIRED|CANCELLED|DECLINED|BLOCKED|STOP_SWITCH_ACTIVATED)/.test(name)) return 'danger';
  if (/(COOLING_STARTED)/.test(name)) return 'warning';
  if (/(APPROVED|ACCEPTED|COOLING_COMPLETED|TPM_ACTIVATED|REACTIVATED|STOP_SWITCH_DEACTIVATED|INCOMING_CREDIT_POSTED)/.test(name)) return 'success';
  if (/(INVITATION_CREATED|NOTIFICATION|GUIDANCE|THRESHOLD|CHANNEL|DETAILS_UPDATED)/.test(name)) return 'info';
  return 'warning';
}

const cardLabels: [keyof CardSetting, string][] = [
  ['atm', 'ATM withdrawals'], ['pos', 'In-store / POS'], ['online', 'Online payments'],
  ['contactless', 'Contactless'], ['domestic', 'Domestic'], ['international', 'International'],
];
const channels: DigitalChannel[] = ['UPI', 'IMPS', 'NEFT', 'RTGS'];
const simulationScenarioGroups: { label: string; options: { value: SimulationType; label: string }[] }[] = [
  { label: 'Outgoing transfers', options: [{ value: 'UPI', label: 'UPI transfer' }, { value: 'IMPS', label: 'IMPS transfer' }, { value: 'NEFT', label: 'NEFT transfer' }, { value: 'RTGS', label: 'RTGS transfer' }] },
  { label: 'Card', options: [{ value: 'Debit card', label: 'Debit card purchase' }, { value: 'Credit card', label: 'Credit card purchase' }] },
  { label: 'Incoming credits', options: [{ value: 'Incoming UPI', label: 'Incoming UPI credit' }, { value: 'Incoming IMPS', label: 'Incoming IMPS credit' }, { value: 'Incoming NEFT', label: 'Incoming NEFT credit' }, { value: 'Incoming RTGS', label: 'Incoming RTGS credit' }] },
  { label: 'New payment setup', options: [{ value: 'New payment mandate', label: 'Create new mandate' }, { value: 'New UPI registration', label: 'New UPI registration' }] },
];
const simulationPresets: Record<SimulationType, [string, string, string]> = {
  UPI: ['Demo Utility Store','utility.demo@upi','1250'], IMPS: ['Demo Rent Account','DEMO-MMID-001 · +91 00000 00000','12000'],
  NEFT: ['Demo Project Vendor','DEMO-ACCT-0099 / DEMOIFSC001','45000'], RTGS: ['Demo Supplier','DEMO-ACCT-1001 / DEMOIFSC002','175000'],
  'Debit card': ['Sample Department Store','','2350'], 'Credit card': ['Sample Online Shop','','7200'],
  'New payment mandate': ['Demo Utilities','Monthly · 5th of each month','3500'], 'New UPI registration': ['Demo UPI App','demo.customer@example.test','0'],
  'Incoming UPI': ['Demo Refund Source','refunds.demo@upi','1200'], 'Incoming IMPS': ['Demo Sender','DEMO-MMID-009 · +91 00000 00009','9000'],
  'Incoming NEFT': ['Demo Salary Source','DEMO-ACCT-0077 / DEMOIFSC003','65000'], 'Incoming RTGS': ['Demo Business Source','DEMO-ACCT-0088 / DEMOIFSC004','125000'],
};
const API_BASE = import.meta.env.DEV ? 'http://127.0.0.1:4179' : '';
const initialCardSettings: Record<Card, CardSetting> = {
  debit: { atm: true, pos: true, online: true, contactless: true, domestic: true, international: false },
  credit: { atm: false, pos: true, online: true, contactless: true, domestic: true, international: false },
};

function ViewSettingsButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="view-settings-icon" title={label} aria-label={label} onClick={onClick}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12s3.5-6.5 9.8-6.5 9.8 6.5 9.8 6.5-3.5 6.5-9.8 6.5S2.2 12 2.2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
  </button>;
}

function apiRequest(path: string, authToken: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('authorization', 'Bearer ' + authToken);
  return fetch(API_BASE + path, { ...init, headers });
}

export default function ProductionDashboard({ authToken, userId, userName, mobileMode = false, mobileChrome = null }: { authToken: string; userId: string; userName: string; mobileMode?: boolean; mobileChrome?: HTMLElement | null }) {
  const userInitials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const [activeScreen, setActiveScreen] = useState<'overview' | 'controls' | 'trusted' | 'trusted-config' | 'simulate' | 'history' | 'audit' | 'activity'>('overview');
  const [backendReady, setBackendReady] = useState(false);
  const backendStamp = useRef(0);
  const stopConfirmationStartedAt = useRef<number | null>(null);
  const previousApprovalStatuses = useRef<Map<string, string> | null>(null);
  const backendClient = useRef('customer-preview-' + Math.random().toString(36).slice(2));
  const backendSession = useRef<Record<string, any>>({});
  const [stop, setStop] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [stopModal, setStopModal] = useState(false);
  const [master, setMaster] = useState<Record<Card, boolean>>({ debit: true, credit: true });
  const [settings, setSettings] = useState(initialCardSettings);
  const [channelSettings, setChannelSettings] = useState<Record<DigitalChannel, boolean>>({ UPI: true, IMPS: true, NEFT: true, RTGS: true });
  const [digitalMaster, setDigitalMaster] = useState(true);
  const [card, setCard] = useState<Card | null>(null);
  const [channelsModal, setChannelsModal] = useState(false);
  const [tpm, setTpm] = useState(false);
  const [tpmModal, setTpmModal] = useState(false);
  const [tpmMessage, setTpmMessage] = useState('');
  const [tpmMessageType, setTpmMessageType] = useState<'info' | 'error' | 'success'>('info');
  const [notice, setNotice] = useState('');
  const [trustedPeople, setTrustedPeople] = useState<TrustedPerson[]>([]);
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
  const [paymentBeneficiary, setPaymentBeneficiary] = useState('Demo Utility Store');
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
  const [transactionHistoryOpen, setTransactionHistoryOpen] = useState(false);
  const [auditTrailOpen, setAuditTrailOpen] = useState(false);
  const [auditTrailRows, setAuditTrailRows] = useState<any[]>([]);
  const [auditTrailLoading, setAuditTrailLoading] = useState(false);
  const [auditTrailError, setAuditTrailError] = useState('');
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
  const [activationNotice, setActivationNotice] = useState(false);

  useEffect(() => { sessionStorage.setItem(readNotificationsKey, JSON.stringify(readNotifications)); }, [readNotificationsKey, readNotifications]);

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
        if (mounted) setAuditTrailRows(Array.isArray(rows) ? rows : []);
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
    if (backendState?.tpm?.activationGuidancePending) setActivationNotice(true);
    if (previousActivation.current === 'Cooling' && activation === 'Ready') { captureDemoEvent('tpm_cooling_period_completed'); captureDemoEvent('tpm_notification_generated', { notification_type: 'activation_guidance', medium: 'email' }); }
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
            const loadedPeople: TrustedPerson[] = data.trustedPersons.map((person: any) => ({ id: Number(person.id), name: person.name, phone: person.phone, relationship: person.relationship, role: person.role === 'Primary' ? 'Primary' : 'Alternate', status: person.status === 'Registered' || person.status === 'Accepted' ? 'Accepted' : 'Invitation pending acceptance' }));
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
  const toggleCardSetting = (key: keyof CardSetting) => {
    if (!card || stop || !master[card]) return;
    captureDemoEvent('payment_control_changed', { control_group: 'card_usage', control_name: card + '_' + key, enabled: !settings[card][key] });
    setSettings((current) => ({ ...current, [card]: { ...current[card], [key]: !current[card][key] } }));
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
  const finishStopChange = () => {
    const next = !stop;
    captureDemoEvent(next ? 'stop_switch_activation_started' : 'stop_switch_deactivation_started', { surface: mobileMode ? 'mobile' : 'web' });
    stopConfirmationStartedAt.current = performance.now();
    setStop(next);
    setStopModal(false);
    setConfirm(false);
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
    if (personRole === 'Alternate' && !trustedPeople.some((person) => person.role === 'Primary' && person.id !== editingId)) { setPersonRoleError('The first Trusted Person must be Primary. Change the role to Primary before saving.'); return; }
    if (personRole === 'Primary' && trustedPeople.some((person) => person.role === 'Primary' && person.id !== editingId)) { setTpmMessageType('error'); setTpmMessage('There is already a Primary Trusted Person. Choose Alternate or edit the current Primary.'); return; }
    const existing = trustedPeople.find((person) => person.id === editingId);
    const normalizedPhone = '+91 ' + digits;
    const existingDigits = existing?.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    const person: TrustedPerson = { id: existing?.id ?? Date.now(), name: personName.trim(), phone: normalizedPhone, relationship, role: personRole, status: existingDigits === digits ? existing!.status : 'Invitation pending acceptance' };
    if (!existing) { captureDemoEvent('tpm_trusted_person_invitation_created', { role: personRole.toLowerCase() }); captureDemoEvent('tpm_notification_generated', { notification_type: 'invitation', medium: phoneChannel.toLowerCase() }); }
    setTrustedPeople((current) => editingId === null ? [...current, person] : current.map((item) => item.id === editingId ? person : item));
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
      if (!Number.isFinite(Number(threshold)) || Number(threshold) <= 0) { captureDemoEvent('tpm_activation_blocked', { reason: 'threshold_missing' }); setTpmMessageType('error'); setTpmMessage('Set a transaction threshold before enabling TPM.'); return; }
      if (!trustedPeople.some((person) => person.role === 'Primary' && person.status === 'Accepted')) { captureDemoEvent('tpm_activation_blocked', { reason: 'primary_not_accepted' }); setTpmMessageType('error'); setTpmMessage('TPM cannot be enabled until the Primary Trusted Person accepts the invitation.'); return; }
      if (!tpmChannels.length) { captureDemoEvent('tpm_activation_blocked', { reason: 'no_channels_selected' }); setTpmMessageType('error'); setTpmMessage('Select at least one payment channel before enabling TPM.'); return; }
      if (backendState?.tpm?.activationState === 'Cooling') { const remaining = Math.max(1, Number(backendState?.tpm?.coolingRemainingSeconds) || tpmCoolingSeconds); captureDemoEvent('tpm_activation_blocked', { reason: 'cooling_period', remaining_seconds: remaining }); setTpmMessageType('info'); setTpmMessage('The Primary Trusted Person accepted. TPM can be switched on after the ' + tpmCoolingDuration + ' demo cooling period ends.'); return; }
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
        if (result.activationBlocked) { setTpm(false); setTpmMessageType('info'); setTpmMessage('TPM can be switched on after the ' + tpmCoolingDuration + ' demo cooling period ends.'); return; }
        setTpm(!!result.tpm.enabled);
        const activationState = result.tpm?.activationState || (result.tpm?.enabled ? 'Active' : 'Cooling');
        captureDemoEvent('tpm_activation_request_accepted', { activation_state: activationState });
        trustflowLogger.info('tpm activation accepted', { outcome: 'accepted', activation_state: activationState });
        setTpmMessageType('info');
        if (result.tpm?.activationState === 'Cooling') setTpmMessage('The Primary Trusted Person accepted. TPM can be switched on after the ' + tpmCoolingDuration + ' demo cooling period ends.');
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
  const simulateAcceptance = (id: number) => {
    const person = trustedPeople.find((item) => item.id === id);
    setTrustedPeople((current) => current.map((item) => item.id === id ? { ...item, status: 'Accepted' } : item));
    if (person) { captureDemoEvent('tpm_trusted_person_invitation_accepted', { role: person.role.toLowerCase() }); if (person.role === 'Primary') { captureDemoEvent('tpm_cooling_period_started', { duration_seconds: tpmCoolingSeconds, trigger: 'primary_acceptance' }); setTpmMessage('' + person.name + ' accepted the invitation. A ' + tpmCoolingDuration + ' demo cooling period has started. TPM can be switched on after it ends.'); } else setTpmMessage(person.name + ' accepted the invitation. The Primary Trusted Person’s acceptance starts the TPM cooling period.'); setTpmMessageType('info'); }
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
    if (person.role === 'Primary') setTpm(false);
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
  const phoneUnreadCount = pendingBackendRequests.filter((item: any) => !readNotifications.includes('request-' + item.id)).length + pendingInvitations.filter((person) => !readNotifications.includes('invite-' + person.id)).length + (activationNotice && !readNotifications.includes('activation') ? 1 : 0);

  const recentActivity = [
    ...(backendState?.transactions || []).map((entry: any) => ({
      id: 'transaction-' + entry.id,
      at: entry.occurredAt,
      title: (entry.paymentType || 'Payment') + ' · ' + (entry.beneficiary || 'Transaction'),
      detail: '₹' + Number(entry.amount || 0).toLocaleString('en-IN') + ' · ' + (entry.status || entry.result || 'Recorded'),
      tone: paymentResultToneFor(String(entry.status || entry.result || '')) === 'error' ? 'danger' : paymentResultToneFor(String(entry.status || entry.result || '')),
      label: entry.status || entry.result || 'Recorded',
      icon: paymentResultToneFor(String(entry.status || entry.result || '')) === 'error' ? '!' : '↔',
    })),
    ...(auditTrailRows || []).map((entry: any) => ({
      id: 'audit-' + entry.id,
      at: entry.occurredAt,
      title: String(entry.event || 'Security event').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter: string) => letter.toUpperCase()),
      detail: [entry.actor || 'System', entry.paymentType || '', entry.amount ? '₹' + Number(entry.amount).toLocaleString('en-IN') : ''].filter(Boolean).join(' · '),
      tone: auditEventTone(String(entry.event || '')),
      label: 'Security',
      icon: auditEventTone(String(entry.event || '')) === 'success' ? '✓' : auditEventTone(String(entry.event || '')) === 'danger' ? '!' : '•',
    })),
  ].filter((entry: any) => entry.at && Number.isFinite(Date.parse(String(entry.at)))).sort((a: any, b: any) => Date.parse(String(b.at)) - Date.parse(String(a.at))).slice(0, 5);
  const openPaymentSimulator = () => {
    setPaymentResult('');
    setPaymentResultTone('neutral');
    setPaymentTransactionId('');
    sessionStorage.removeItem(lastSimulationKey);
    setActiveScreen('simulate');
    setPaymentModalOpen(true);
  };

  const openAuditTrail = async () => {
    setActiveScreen('audit');
    setAuditTrailOpen(true);
    setAuditTrailLoading(true);
    setAuditTrailError('');
    try {
      const response = await apiRequest('/api/audit', authToken);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Audit trail could not be loaded.');
      setAuditTrailRows(Array.isArray(data) ? data : []);
    } catch (error) {
      setAuditTrailError(error instanceof Error ? error.message : 'Audit trail could not be loaded.');
    } finally {
      setAuditTrailLoading(false);
    }
  };

  useEffect(() => {
    if (mobileMode) window.dispatchEvent(new CustomEvent('trustflow-mobile-tp-count', { detail: phoneUnreadCount }));
  }, [mobileMode, phoneUnreadCount]);

  return <div className="bank-shell">
    <aside className="bank-side">
      <a className="bank-brand" href="#overview"><i>T</i>TrustFlow</a>
      <small className="nav-caption">YOUR ACCOUNT</small>
      <nav aria-label="Main navigation"><button type="button" className={"side-nav-button " + (activeScreen === "overview" ? "current" : "")} onClick={() => setActiveScreen("overview")}>⌂ &nbsp; Overview</button><button type="button" className={"side-nav-button " + (activeScreen === "controls" ? "current" : "")} onClick={() => setActiveScreen("controls")}>⛨ &nbsp; Security controls</button><button type="button" className={"side-nav-button " + ((activeScreen === "trusted" || activeScreen === "trusted-config") ? "current" : "")} onClick={() => setActiveScreen("trusted")}>♧ &nbsp; Trusted Person</button><button type="button" className={"side-nav-button " + (activeScreen === "simulate" ? "current" : "")} onClick={openPaymentSimulator}>⇄ &nbsp; Simulate Payment</button><button type="button" className={"side-nav-button " + (activeScreen === "history" ? "current" : "")} onClick={() => { setActiveScreen("history"); void apiRequest("/api/customer-preview", authToken).then(async (response) => { if (response.ok) setBackendState(await response.json()); }).catch(() => undefined); setTransactionHistoryOpen(true); }}>◷ &nbsp; Transaction history</button><button type="button" className={"side-nav-button " + (activeScreen === "audit" ? "current" : "")} onClick={() => void openAuditTrail()}>☷ &nbsp; Audit trail</button><button type="button" className={"side-nav-button " + (activeScreen === "activity" ? "current" : "")} onClick={() => setActiveScreen("activity")}>☷ &nbsp; Activity</button></nav>
      <div className="help-box"><b>Need help?</b><small>Contact TrustFlow support</small></div>
      <div className="account-user"><i>{userInitials}</i><span><b>{userName}</b><small>Demo customer</small></span></div>
    </aside>
    <main className="bank-main" id="overview" data-screen={activeScreen}>
      <header className="bank-header"><div><small>Personal banking / {activeScreen === "overview" ? "Overview" : activeScreen === "controls" ? "Security controls" : (activeScreen === "trusted" || activeScreen === "trusted-config") ? (activeScreen === "trusted-config" ? "Configure Trusted Person" : "Trusted Person") : activeScreen === "simulate" ? "Simulate payment" : activeScreen === "history" ? "Transaction history" : activeScreen === "audit" ? "Audit trail" : "Activity"}</small><h1>{activeScreen === "overview" ? "Security overview" : activeScreen === "controls" ? "Security controls" : (activeScreen === "trusted" || activeScreen === "trusted-config") ? (activeScreen === "trusted-config" ? "Configure Trusted Person" : "Trusted Person") : activeScreen === "simulate" ? "Simulate payment" : activeScreen === "history" ? "Transaction history" : activeScreen === "audit" ? "Audit trail" : "Activity"}</h1></div><div className="bank-header-right"><button className="account-picker">Everyday account <b>•• 4821</b>⌄</button><button className="bell" aria-label="Open Trusted Person phone" onClick={() => setPhoneOpen(true)}>♧{phoneUnreadCount>0&&<i className="bank-notice-count">{phoneUnreadCount}</i>}</button><i className="user-circle">{userInitials}</i></div></header>
      <div className="preview-disclaimer"><b>DEMO ENVIRONMENT</b> Simulated transactions are recorded locally · No real payment is made</div>

      <section className={'emergency ' + (stop ? 'is-on' : '')}>
        <div className="emergency-copy"><span className={'status ' + (stop ? 'status-on' : '')}><i />STOP SWITCH {stop ? 'ACTIVE' : 'OFF'}</span><h2>{stop ? 'Eligible outgoing payments are blocked' : 'Your payments follow your saved controls'}</h2><p>{stop ? 'Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.' : 'Use the Stop Switch if you suspect fraud or need to secure your account quickly.'}</p><a href="#scope">Understand what this affects</a></div>
        <button type="button" className={'panic-button ' + (stop ? 'panic-button-active' : '')} aria-label={stop ? 'Deactivate Stop Switch' : 'Activate Stop Switch'} onClick={() => { captureDemoEvent('stop_switch_confirmation_opened', { current_state: stop ? 'active' : 'inactive', surface: mobileMode ? 'mobile' : 'web' }); setConfirm(false); setStopModal(true); }}><span aria-hidden="true" className="panic-icon">{stop ? '!' : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v9"/><path d="M6.2 5.8a8 8 0 1 0 11.6 0"/></svg>}</span><span className="panic-label">{stop ? 'STOP ACTIVE' : 'ACTIVATE'}</span><span className="panic-caption">{stop ? 'Tap to deactivate' : 'STOP SWITCH'}</span></button>
      </section>

      {notice && <div className="bank-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}
      {stop && <div className="stop-active-banner"><strong>STOP SWITCH ACTIVE</strong><span>Eligible customer-initiated payments and new card purchases are blocked. Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.</span></div>}

      <section className="summary-grid" aria-label="Security summary">
        <article><i>⇄</i><span><small>Digital payments</small><b>{digitalMaster ? channels.filter((key) => channelSettings[key]).length + ' of 4 channels on' : 'Master OFF'}</b><em>See payment controls below</em></span></article>
        <article><i>▰</i><span><small>Cards</small><b>{Number(master.debit) + Number(master.credit)} of 2 active</b><em>Debit and credit controls</em></span></article>
        <article><i>♧</i><span><small>Trusted Person</small><b>{tpm ? 'Protection on' : 'Not enabled'}</b><em>{trustedPeople.length} contact{trustedPeople.length === 1 ? '' : 's'} · {threshold ? '₹' + Number(threshold).toLocaleString('en-IN') + ' threshold' : 'No threshold set'}</em></span></article>
      </section>
      <section className="balance-strip" aria-label="Fictional demo balances">
        <div><small>LEDGER BALANCE</small><b>₹{Number(backendState?.balances?.find((item:any)=>item.kind==='deposit')?.ledgerBalance ?? 250000).toLocaleString('en-IN')}</b></div>
        <div><small>AVAILABLE BALANCE</small><b>₹{Number(backendState?.balances?.find((item:any)=>item.kind==='deposit')?.availableBalance ?? 250000).toLocaleString('en-IN')}</b></div>
        <div><small>CREDIT CARD OUTSTANDING</small><b>₹{Number(backendState?.balances?.find((item:any)=>item.kind==='credit-card')?.ledgerBalance ?? 18000).toLocaleString('en-IN')}</b></div>
        <div><small>AVAILABLE CREDIT</small><b>₹{Number(backendState?.balances?.find((item:any)=>item.kind==='credit-card')?.availableBalance ?? 82000).toLocaleString('en-IN')}</b></div>
      </section>

      <section className="bank-columns">
        <article className="bank-panel" id="controls">
          <div className="panel-heading"><div><small>PAYMENT SECURITY</small><h3>Payment controls</h3><p>Manage transfer channels and card use.</p></div></div>
          <div className="control-line"><i>⇄</i><span><b>Digital payment channels</b><small className={!digitalMaster ? 'payment-off-label' : ''}>{digitalMaster ? channels.filter((key) => channelSettings[key]).length + ' of 4 channels enabled' : 'OFF · saved channel settings retained'}</small></span>{stop && <em className="blocked-tag">Blocked</em>}{!stop && <label className="switch payment-switch"><span className="sr-only">Digital payment channels master switch</span><input type="checkbox" role="switch" checked={digitalMaster} onChange={toggleDigitalMaster} /><i /></label>}{stop ? <ViewSettingsButton label="View saved digital payment settings" onClick={() => { captureDemoEvent('payment_settings_opened', { settings_category: 'digital_channels', stop_switch_active: true }); setChannelsModal(true); }} /> : <button type="button" onClick={() => { captureDemoEvent('payment_settings_opened', { settings_category: 'digital_channels', stop_switch_active: false }); setChannelsModal(true); }}>Manage</button>}</div>
          {(['debit', 'credit'] as Card[]).map((key) => <div className="control-line card-line" id={key === 'debit' ? 'cards' : undefined} key={key}><i>▰</i><span><b>{key === 'debit' ? 'Debit' : 'Credit'} card <small className="masked">•••• 4821</small></b><small className={!master[key] ? 'payment-off-label' : ''}>{master[key] ? Object.values(settings[key]).filter(Boolean).length + ' usage controls on' : 'OFF · saved settings retained'}</small></span>{stop && <em className="blocked-tag">Blocked</em>}{!stop && <label className="switch payment-switch"><span className="sr-only">{key} card</span><input type="checkbox" role="switch" checked={master[key]} onChange={() => toggleMaster(key)} /><i /></label>}{stop ? <ViewSettingsButton label={"View saved " + key + " card settings"} onClick={() => { captureDemoEvent('payment_settings_opened', { settings_category: key + '_card', stop_switch_active: true }); setCard(key); }} /> : <button type="button" onClick={() => { captureDemoEvent('payment_settings_opened', { settings_category: key + '_card', stop_switch_active: false }); setCard(key); }}>Manage</button>}</div>)}
          {stop && <p className="overridden-message">Stop Switch overrides saved channel and card settings. They’ll apply again after deactivation.</p>}
        </article>

        <article className="bank-panel" id="trusted">
          <div className="panel-heading"><div><small>ADDITIONAL PROTECTION</small><h3>Trusted Person</h3><p>Approval for eligible transfers you initiate.</p></div><i className="tpm-icon">♧</i></div>
          {trustedPeople.slice(0, 2).map((person) => <div className="trusted-contact" key={person.id}><i>{person.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</i><span><b>{person.role}: {person.name}</b><small>{person.status === 'Accepted' ? 'Accepted' : 'Invitation pending acceptance'}</small></span><em className={person.status === 'Accepted' ? '' : 'pending-chip'}>{person.status === 'Accepted' ? 'Verified' : 'Pending'}</em></div>)}
          {trustedPeople.length > 2 && <small className="more-contacts">+{trustedPeople.length - 2} more Trusted Person{trustedPeople.length > 3 ? 's' : ''}</small>}
          {trustedPeople.length === 0 && <div className="empty-contact">No Trusted Person added yet.</div>}
          <div className="detail-line"><span>Approval threshold</span><b>{threshold ? '₹' + Number(threshold).toLocaleString('en-IN') : 'Not set'}</b></div>
          <div className="detail-line"><span>Selected channels</span><b>{tpmChannels.length ? tpmChannels.join(', ') : 'None selected'}</b></div>
          <div className="detail-line tpm-line"><span><b>Trusted Person Mechanism (TPM)</b><small>{backendState?.tpm?.activationState==="Cooling"?"Cooling period · "+Math.max(1,Number(backendState?.tpm?.coolingRemainingSeconds)||1)+" seconds remaining":backendState?.tpm?.activationState==="Ready"&&!tpm?"Cooling period complete · ready to switch on":tpm?"Currently on":"Currently off"}</small></span><div className="tpm-switch-control"><span className={"tpm-switch-label "+(tpm?"is-on":"is-off")}>{tpm?"ON":"OFF"}</span><label className="switch tpm-switch"><span className="sr-only">{tpm?"Turn TPM off":"Turn TPM on"}</span><input type="checkbox" role="switch" aria-label={"Turn Trusted Person Mechanism "+(tpm?"off":"on")} checked={tpm} onChange={(event) => { void toggleTpm(event.target.checked); }} /><i /></label></div></div>
          {tpmMessage && <div className={"tpm-inline-message tpm-message-" + tpmMessageType} role="status">{tpmMessage}</div>}
          <button className="outline-button" onClick={() => { setActiveScreen("trusted-config"); setTpmModal(true); setTpmMessage(''); setTpmMessageType('info'); captureDemoEvent('trusted_person_configuration_started', { surface: mobileMode ? 'mobile' : 'web' }); }}>Configure Trusted Persons &amp; threshold</button>
        </article>
      </section>


      <section className="bank-panel activity-panel" id="activity"><div className="panel-heading"><div><small>ACCOUNT SECURITY</small><h3>Recent activity</h3><p>Your latest transactions and security events</p></div><span className="activity-view">Latest 5</span></div>{recentActivity.length ? recentActivity.map((entry: any) => <div className="activity-line" key={entry.id}><i className={'activity-' + entry.tone}>{entry.icon}</i><span><b>{entry.title}</b><small>{entry.detail} · {new Date(entry.at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</small></span><em className={'activity-label activity-label-' + entry.tone}>{entry.label}</em></div>) : <div className="empty-contact">No transactions or security events have been recorded yet.</div>}</section>
      <p className="scope-note" id="scope">Coverage depends on supported bank channels, card network rules, and applicable requirements. Review the details before activation.</p>
      <footer className="bank-footer"><span>TrustFlow · Customer security preview</span><span>Help · Privacy · Accessibility</span></footer>
    </main>

    {mobileMode && mobileChrome && createPortal(<nav className="mobile-bottom-nav" aria-label="Mobile banking navigation">
      <button type="button" className={activeScreen === 'overview' ? 'mobile-tab-active' : ''} onClick={() => { setActiveScreen('overview'); document.querySelector('.iphone-app-viewport')?.scrollTo({ top: 0, behavior: 'smooth' }); }}><span aria-hidden="true">⌂</span><small>Home</small></button>
      <button type="button" className={activeScreen === 'controls' ? 'mobile-tab-active' : ''} onClick={() => setActiveScreen('controls') }><span aria-hidden="true">◈</span><small>Controls</small></button>
      <button type="button" className={'mobile-simulate-tab ' + (activeScreen === 'simulate' ? 'mobile-tab-active' : '')} onClick={openPaymentSimulator}><span aria-hidden="true">⇄</span><small>Simulate</small></button>
      <button type="button" className={activeScreen === 'history' ? 'mobile-tab-active' : ''} onClick={() => { setActiveScreen('history'); void apiRequest('/api/customer-preview', authToken).then(async (response) => { if (response.ok) setBackendState(await response.json()); }).catch(() => undefined); setTransactionHistoryOpen(true); }}><span aria-hidden="true">◷</span><small>History</small></button>
      <button type="button" className={activeScreen === 'audit' ? 'mobile-tab-active' : ''} aria-label="Open audit trail" onClick={() => { void openAuditTrail(); }}><span aria-hidden="true">☷</span><small>Audit</small></button>
      <button type="button" className={(activeScreen === 'trusted' || activeScreen === 'trusted-config') ? 'mobile-tab-active' : ''} onClick={() => setActiveScreen('trusted') }><span aria-hidden="true">♧</span><small>Trusted</small></button>
    </nav>, mobileChrome)}

    {!mobileMode && <button className="customer-phone-fab" onClick={() => { captureDemoEvent('tpm_phone_opened', { surface: mobileMode ? 'mobile' : 'web' }); setPhoneOpen(true); setPhonePage('notifications'); }} aria-label="Open Trusted Person phone">▯ <span>TP phone</span>{phoneUnreadCount>0&&<i>{phoneUnreadCount}</i>}</button>}
    {paymentModalOpen && <div className={"modal-shade simulate-payment-shade " + (activeScreen === "simulate" ? "screen-page-shade" : "")} onMouseDown={(event) => { if (event.target === event.currentTarget) { setPaymentModalOpen(false); setActiveScreen("overview"); } }}><section className="bank-modal dialog-layout simulate-payment-modal" role="region" aria-labelledby="simulate-payment-title">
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
          <label>{paymentType === 'New UPI registration' ? 'UPI app / provider' : paymentType === 'New payment mandate' ? 'Biller / merchant' : paymentType.startsWith('Incoming ') ? 'Sender / source' : paymentType.includes('card') ? 'Merchant' : 'Beneficiary'}<input required value={paymentBeneficiary} onChange={(event) => setPaymentBeneficiary(event.target.value)} placeholder={paymentType.startsWith('Incoming ') ? 'Demo sending account' : paymentType.includes('card') ? 'Demo merchant' : 'Demo beneficiary'} /></label>
          {!paymentType.includes('card') && paymentType !== 'New payment mandate' && <label>{paymentType === 'UPI' ? 'Recipient UPI ID' : paymentType === 'IMPS' ? 'Recipient MMID / mobile' : paymentType === 'NEFT' || paymentType === 'RTGS' ? 'Recipient account / IFSC' : paymentType === 'New UPI registration' ? 'UPI ID to register' : 'Payment reference'}<input value={paymentDetails} onChange={(event) => setPaymentDetails(event.target.value)} placeholder={paymentType === 'UPI' || paymentType === 'New UPI registration' ? 'demo.receiver@example.test' : paymentType === 'IMPS' ? 'Demo MMID / mobile' : 'Demo account details'} /></label>}
          {paymentType === 'New payment mandate' && <label>Frequency / narration<input value={paymentDetails} onChange={(event) => setPaymentDetails(event.target.value)} placeholder="Monthly · 5th of each month" /></label>}
          {paymentType.includes('card') && <div className="scenario-field-pair"><label>Purchase channel<select value={cardUsage} onChange={(event) => setCardUsage(event.target.value)}><option value="POS">In-store / POS</option><option value="Online">Online</option><option value="Contactless">Contactless</option><option value="ATM">ATM withdrawal</option></select></label><label>Region<select value={cardRegion} onChange={(event) => setCardRegion(event.target.value)}><option value="Domestic">Domestic</option><option value="International">International</option></select></label></div>}
          {paymentType !== 'New UPI registration' && <label>Reference (optional)<input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} placeholder="Auto-generated if blank" /></label>}
          <div className="scenario-form-actions"><button className="done-button saffron-action-button" type="submit">{paymentType.startsWith('Incoming ') ? 'Record incoming credit' : paymentType === 'New payment mandate' ? 'Simulate mandate setup' : paymentType === 'New UPI registration' ? 'Simulate UPI registration' : 'Submit Payment'}</button></div>
        </form>
        {paymentResult && <div className={'demo-payment-result demo-payment-result-' + paymentResultTone} role="status">{paymentResult}</div>}
        <div className="scenario-balance-preview"><b>Current fictional balances</b><span>Account available: ₹{Number(backendState?.balances?.find((item:any)=>item.kind==='deposit')?.availableBalance ?? 250000).toLocaleString('en-IN')}</span><span>Credit available: ₹{Number(backendState?.balances?.find((item:any)=>item.kind==='credit-card')?.availableBalance ?? 82000).toLocaleString('en-IN')}</span></div>
      </div>
      <footer className="bank-modal-footer"><span className="scenario-disclaimer">Demo only · No real money is moved</span><button className="modal-done-button saffron-action-button" onClick={() => { setPaymentModalOpen(false); setActiveScreen("overview"); }}>Done</button></footer>
    </section></div>}
    {phoneOpen&&<div className="customer-phone-overlay" onMouseDown={(event)=>{if(event.target===event.currentTarget)setPhoneOpen(false)}}><section className="customer-phone-dialog" role="dialog" aria-modal="true" aria-label="Trusted Person virtual phone"><button className="customer-phone-close" onClick={()=>setPhoneOpen(false)} aria-label="Close TP phone">×</button><div className="customer-phone-info"><small>TRUSTED PERSON · DEMO</small><h2>Notifications on the TP’s phone</h2><p>Simulated SMS, WhatsApp, and email with secure review links. No app is required and no real messages are sent.</p><div className="customer-channel-picker">{(['SMS','WhatsApp','Email'] as const).map(channel=><button className={phoneChannel===channel?'selected':''} key={channel} onClick={()=>setPhoneChannel(channel)}>{channel}</button>)}</div></div><div className="customer-iphone"><div className="customer-iphone-screen"><div className="customer-iphone-island"/><div className="customer-phone-status"><b>9:41</b><span>●●● ◉ ▰</span></div>{phonePage==='notifications'?<div className="customer-phone-lock"><small>NOTIFICATION CENTRE</small><div className="customer-phone-clock">9:41</div>{pendingBackendRequests.filter((item:any)=>!readNotifications.includes('request-'+item.id)).map((request:any)=><button className="customer-phone-notice" key={request.id} onClick={()=>{captureDemoEvent('tpm_notification_opened', { notification_type: 'payment_approval', medium: phoneChannel.toLowerCase() });captureDemoEvent('tpm_approval_opened', { surface: 'tp_phone' });setReadNotifications(current=>[...new Set([...current,'request-'+request.id])]);setPhoneRequestId(String(request.id));setPhonePage('request')}}><b>{phoneChannel} · TrustFlow</b><strong>Payment approval requested</strong><span>{request.paymentType} · ₹{Number(request.amount).toLocaleString('en-IN')} to {request.beneficiary}</span><u>Tap to securely review</u></button>)}{pendingInvitations.filter(person=>!readNotifications.includes('invite-'+person.id)).map(person=><button className="customer-phone-notice" key={person.id} onClick={()=>{captureDemoEvent('tpm_notification_opened', { notification_type: 'invitation', medium: phoneChannel.toLowerCase() });setReadNotifications(current=>[...new Set([...current,'invite-'+person.id])]);setPhonePersonId(person.id);setPhonePage('invitation')}}><b>{phoneChannel} · TrustFlow</b><strong>You’ve been added as a Trusted Person</strong><span>{userName} invited you to review eligible payments.</span><u>Tap to securely review</u></button>)}{activationNotice&&!readNotifications.includes('activation')&&<button className="customer-phone-notice" onClick={async ()=>{captureDemoEvent('tpm_notification_opened', { notification_type: 'activation_guidance', medium: 'email' });captureDemoEvent('tpm_guidance_viewed');setReadNotifications(current=>[...new Set([...current,'activation'])]);setActivationNotice(false);void apiRequest('/api/tpm/guidance-notice/read',authToken,{method:'POST'}).catch(()=>undefined);setPhonePage('guidance')}}><b>Email · TrustFlow Bank</b><strong>TPM cooling period complete</strong><span>The cooling period is over. The customer can now switch TPM on. You may receive eligible payment requests after it is enabled.</span><u>Open message</u></button>}{phoneUnreadCount===0&&<p className="customer-phone-empty">No new notifications</p>}</div>:<div className="customer-phone-secure"><div className="customer-phone-browser"><button onClick={()=>setPhonePage('notifications')}>‹</button><span>🔒 demo.trustflow.local/secure-review</span></div>{phonePage==='request'?allBackendRequests.filter((r:any)=>String(r.id)===phoneRequestId).map((request:any)=><article key={request.id}><div className="customer-phone-request-header"><div><small>PAYMENT APPROVAL REQUEST</small><h3>₹{Number(request.amount).toLocaleString('en-IN')}</h3></div>{request.status==='Pending approval'&&<span className="customer-phone-countdown-badge">{Math.max(0,Math.ceil((Number(request.expiresAt)-Date.now())/1000))}<small>SEC</small></span>}</div><p>Payment type <b>{request.paymentType}</b></p><p>Beneficiary <b>{request.beneficiary}</b></p><p>Reference <b>{request.transactionId||request.id}</b></p><p>Transaction date &amp; time <b>{new Date(request.transactionAt||request.createdAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</b></p>{request.status==='Pending approval'?<div className="customer-phone-actions"><button className="phone-reject-button" onClick={()=>void decideBackendRequest(String(request.id),'Rejected')}>Reject</button><button className="phone-approve-button" onClick={()=>void decideBackendRequest(String(request.id),'Approved')}>Approve</button></div>:<b className={'customer-phone-final ' + (['Rejected', 'Expired', 'Cancelled', 'Blocked'].includes(request.status) ? 'customer-phone-final-error' : 'customer-phone-final-success')}>{request.status} · recorded in audit trail</b>}</article>):null}{phonePage==='invitation'&&<article><small>TRUSTED PERSON INVITATION</small><h3>You’ve been added as a Trusted Person</h3><p>{userName} invited you to review eligible payment requests. You can approve or reject each request individually.</p><p>You may verify the payment type, amount, beneficiary, and reference. Approve only a request you recognize and expect; reject one that seems suspicious. Your response applies only to that request.</p><p>You cannot view or operate the customer’s account, cards, or balances, or initiate payments. If a request expires, it is not executed.</p><div className="customer-phone-actions"><button className="phone-reject-button" aria-label="Decline invitation" onClick={()=>{const person=trustedPeople.find(x=>x.id===phonePersonId);if(person){captureDemoEvent('tpm_trusted_person_invitation_declined',{role:person.role.toLowerCase()});removePerson(person)}setPhonePage('notifications')}}>Decline</button><button className="phone-approve-button" onClick={()=>{if(phonePersonId!==null)simulateAcceptance(phonePersonId);setPhonePage('notifications')}}>Accept</button></div></article>}{phonePage==='guidance'&&<article><small>TRUSTFLOW BANK · TP GUIDANCE</small><h3>Trusted Person guidance</h3><p>Review the payment type, amount, beneficiary, and reference. Approve only a request you recognize and expect; reject one that seems suspicious. Your response applies only to that request.</p><p>You cannot view or operate the customer’s account, cards, or balances, or initiate payments. If a request expires, it is not executed.</p></article>}</div>}<div className="customer-phone-bottom"><span>Secure demo link</span><button onClick={()=>{setPhonePage('notifications');setPhoneRequestId(null)}}>Done</button></div></div><div className="customer-phone-homebar"/></div></section></div>}

    {transactionHistoryOpen&&<div className={"modal-shade history-shade " + (activeScreen === "history" ? "screen-page-shade" : "")} onMouseDown={(event)=>{if(event.target===event.currentTarget){setTransactionHistoryOpen(false);setActiveScreen("overview")}}}><section className="bank-modal transaction-history-modal" role="region" aria-labelledby="transaction-history-title"><button className="close" type="button" aria-label="Close transaction history" onClick={()=>{setTransactionHistoryOpen(false);setActiveScreen("overview")}}>×</button><small>ACCOUNT ACTIVITY</small><h2 id="transaction-history-title">Transaction history</h2><p>Transactions recorded for your signed-in demo account.</p><div className="transaction-history-list">{backendState?.transactions?.length?backendState.transactions.map((transaction:any)=><article key={transaction.id}><div><b>{transaction.paymentType} · {transaction.beneficiary}</b><small>{new Date(transaction.occurredAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})} · {transaction.id}</small></div><strong>₹{Number(transaction.amount).toLocaleString('en-IN')}</strong><em className={'transaction-status transaction-'+String(transaction.status||transaction.result||'recorded').toLowerCase().replace(/\s+/g,'-')}>{transaction.status||transaction.result||'Recorded'}</em></article>):<div className="empty-contact">No transactions have been recorded yet.</div>}</div></section></div>}

    {auditTrailOpen&&<div className={"modal-shade history-shade " + (activeScreen === "audit" ? "screen-page-shade" : "")} onMouseDown={(event)=>{if(event.target===event.currentTarget){setAuditTrailOpen(false);setActiveScreen("overview")}}}><section className="bank-modal audit-trail-modal" role="region" aria-labelledby="audit-trail-title"><button className="close" type="button" aria-label="Close audit trail" onClick={()=>{setAuditTrailOpen(false);setActiveScreen("overview")}}>×</button><small>SECURITY ACTIVITY</small><h2 id="audit-trail-title">Audit trail</h2><p>Trusted Person setup, notifications, decisions, and payment outcomes recorded for your demo account.</p><div className="audit-trail-list">{auditTrailLoading?<div className="empty-contact">Loading audit events…</div>:auditTrailError?<div className="empty-contact audit-trail-error">{auditTrailError}</div>:auditTrailRows.length?auditTrailRows.map((entry:any)=><article key={entry.id}><div className="audit-trail-event"><b className={'audit-event-'+auditEventTone(String(entry.event||''))}>{String(entry.event||'Audit event').replaceAll('_',' ').toLowerCase().replace(/\b\w/g,(letter:string)=>letter.toUpperCase())}</b><small>{entry.actor||'System'} · {entry.occurredAt?new Date(entry.occurredAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'Timestamp unavailable'}</small>{(entry.paymentType||entry.amount||entry.transactionId||entry.requestId)&&<span>{[entry.paymentType,entry.amount?`₹${Number(entry.amount).toLocaleString('en-IN')}`:'',entry.transactionId?`Transaction ${entry.transactionId}`:'',entry.requestId?`Request ${entry.requestId}`:''].filter(Boolean).join(' · ')}</span>}</div></article>):<div className="empty-contact">No audit events have been recorded yet.</div>}</div></section></div>}

    {channelsModal && <div className="modal-shade"><section className="bank-modal dialog-layout" role="dialog" aria-modal="true" aria-labelledby="channels-title">
      <button className="close" type="button" aria-label="Close" onClick={() => setChannelsModal(false)}>×</button>
      <header className="bank-modal-header"><small>PAYMENT CHANNEL SETTINGS</small><h2 id="channels-title">Digital payment channels</h2><p>{stop ? 'Stop Switch is active. Your saved channel settings are shown but cannot be changed.' : 'Turn individual transfer channels on or off. Your changes apply to future eligible payments.'}</p></header>
      <div className="bank-modal-body"><label className="setting-line channel-master-setting"><span><b>Digital payment channels</b><small>Master permission · overrides individual channel switches</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={digitalMaster} disabled={stop} onChange={toggleDigitalMaster} /><em className={stop ? 'blocked-tag' : digitalMaster ? 'enabled-tag' : 'disabled-tag'}>{stop ? 'Blocked' : digitalMaster ? 'ON' : 'OFF'}</em></label>{channels.map((key) => <label className="setting-line" key={key}><span><b>{key}</b><small>{stop ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={channelSettings[key]} disabled={stop || !digitalMaster} onChange={() => toggleChannel(key)} /><em className={stop ? 'blocked-tag' : !digitalMaster || !channelSettings[key] ? 'disabled-tag' : 'enabled-tag'}>{stop ? 'Blocked' : !digitalMaster ? 'OFF' : channelSettings[key] ? 'ON' : 'OFF'}</em></label>)}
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
        <label className="setting-line"><span><b>{card === 'debit' ? 'Debit' : 'Credit'} card</b><small>Master card permission</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={master[card]} disabled={stop} onChange={() => toggleMaster(card)} /><em className={stop ? 'blocked-tag' : master[card] ? 'enabled-tag' : 'disabled-tag'}>{stop ? 'Blocked' : master[card] ? 'ON' : 'OFF'}</em></label>
        {cardLabels.map(([key, label]) => <label className="setting-line" key={key}><span><b>{label}</b><small>{stop ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span><input className="demo-control-toggle" type="checkbox" role="switch" checked={settings[card][key]} disabled={stop || !master[card]} onChange={() => toggleCardSetting(key)} /><em className={stop ? 'blocked-tag' : master[card] && settings[card][key] ? 'enabled-tag' : 'disabled-tag'}>{stop ? 'Blocked' : master[card] && settings[card][key] ? 'ON' : 'OFF'}</em></label>)}
        <div className="limit-sample"><b>Spending limits</b><p>Per transaction <strong>₹50,000</strong></p><p>Per day <strong>₹1,00,000</strong></p><small>Example values for this preview</small></div>
      </div>
      <footer className="bank-modal-footer"><button className="done-button" onClick={() => setCard(null)}>Done</button></footer>
    </section></div>}

    {tpmModal && <div className={"modal-shade " + (activeScreen === "trusted-config" ? "screen-page-shade" : "")}><section className="bank-modal tpm-config-modal dialog-layout" role="region" aria-labelledby="tpm-title">
      <button className="close" type="button" aria-label="Back to Trusted Person" onClick={() => { setTpmModal(false); setActiveScreen("trusted"); resetPersonForm(); }}>×</button>
      <header className="bank-modal-header"><small>TRUSTED PERSON MECHANISM</small><h2 id="tpm-title">Configure Trusted Persons</h2><p>Register a Primary and up to two Alternate contacts, then set the threshold and channels for approval.</p></header>
      <div className="bank-modal-body">
        <div className="tp-list">{trustedPeople.map((person) => <div className="tp-entry" key={person.id}><div><b>{person.role}: {person.name}</b><small>{person.relationship} · {person.phone}</small><small className={person.status === 'Accepted' ? 'accepted-text' : 'pending-text'}>{person.status}</small></div><div className="tp-entry-actions"><button type="button" onClick={() => editPerson(person)}>Edit</button><button type="button" className="remove-action" onClick={() => removePerson(person)}>Remove</button></div></div>)}</div>
        {(trustedPeople.length < 3 || editingId !== null) && <div className="tp-form"><h3>{editingId === null ? 'Add a Trusted Person' : 'Edit Trusted Person'}</h3><label>Full name<input value={personName} onChange={(event) => setPersonName(event.target.value)} placeholder="Enter full name" /></label><label>Mobile number<div className="india-mobile-input"><span>+91</span><input type="tel" inputMode="numeric" maxLength={10} value={personPhone.replace(/\D/g, '').slice(0, 10)} onChange={(event) => { setPersonPhone(event.target.value.replace(/\D/g, '').slice(0, 10)); setPersonPhoneError(''); }} placeholder="Enter 10-digit mobile number" aria-invalid={!!personPhoneError} /></div>{personPhoneError && <small className="field-error" role="alert">{personPhoneError}</small>}</label><div className="tp-form-pair"><label>Relationship<select value={relationship} onChange={(event) => setRelationship(event.target.value)}><option>Family member</option><option>Friend</option><option>Other</option></select></label><label>Role<select value={personRole} onChange={(event) => { setPersonRole(event.target.value as 'Primary' | 'Alternate'); setPersonRoleError(''); }}><option>Primary</option><option>Alternate</option></select></label></div>{personRoleError && <div className="tpm-feedback tpm-message-error" role="alert">{personRoleError}</div>}<div className="tp-form-actions"><button className="done-button tpm-orange-button" type="button" onClick={saveTrustedPerson}>{editingId === null ? 'Add Trusted Person' : 'Save contact'}</button>{editingId !== null && <button type="button" className="cancel-edit" onClick={resetPersonForm}>Cancel edit</button>}</div><small className="preview-only-note">Invitation and acceptance are simulated in this UI preview.</small></div>}
        <div className="tpm-config-section"><h3>Approval threshold</h3><label className="threshold-input">Request approval for transfers above (INR)<input type="number" min="1" value={threshold} onChange={(event) => setThreshold(event.target.value)} placeholder="e.g. 25000" /></label><h3>Selected payment channels</h3><div className="tpm-channel-options">{channels.map((channel) => <label key={channel}><input type="checkbox" checked={tpmChannels.includes(channel)} onChange={() => setTpmChannels((current) => current.includes(channel) ? current.filter((item) => item !== channel) : [...current, channel])} />{channel}</label>)}</div></div>
        {tpmMessage && <div className={'tpm-feedback tpm-message-' + tpmMessageType} role="status">{tpmMessage}</div>}
        <div className="modal-footer-note">After the Primary Trusted Person accepts, TPM stays off during a {tpmCoolingDuration} demo cooling period. You can switch it on after the timer ends.</div>
      </div>
      <footer className="bank-modal-footer"><button type="button" className="done-button save-tpm-button tpm-orange-button" onClick={configureTpm}>Save TPM configuration</button></footer>
    </section></div>}

    {stopModal && <div className="modal-shade"><section className="bank-modal" role="dialog" aria-modal="true" aria-labelledby="stop-title"><button className="close" type="button" aria-label="Close" onClick={() => { setStopModal(false); setConfirm(false); }}>×</button><small className="danger-text">EMERGENCY SECURITY</small><h2 id="stop-title">{stop ? 'Deactivate Stop Switch?' : 'Activate Stop Switch?'}</h2><p>{stop ? 'Eligible outgoing payment controls will be restored. Your saved channel and card preferences will take effect again.' : 'Eligible customer-initiated payments will be blocked. Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.'}</p><label className="confirm-line"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} />{stop ? 'I understand payment controls will be restored.' : 'I understand the effect on eligible payments.'}</label><button className={stop ? 'deactivate-button' : 'danger-button'} disabled={!confirm} onClick={finishStopChange}>{stop ? 'Confirm deactivation' : 'Confirm activation'}</button></section></div>}
  </div>;
}
