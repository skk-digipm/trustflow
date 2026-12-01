import { Fragment, useState } from 'react';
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
          <span className="account-status">● Account protected</span>
        </section>

        <section className="stats-grid">
          <article className="stat-card"><span className="stat-label">Payment channels</span><strong>{controlGroups.channels.filter((key) => controls[key]).length} <small>/ 4</small></strong><span className="stat-note">Channels currently enabled</span></article>
          <article className="stat-card"><span className="stat-label">Card controls</span><strong>{controlGroups.debit.concat(controlGroups.credit).filter((key) => controls[key]).length} <small>/ 2</small></strong><span className="stat-note">Cards currently enabled</span></article>
          <article className="stat-card"><span className="stat-label">Trusted Persons</span><strong>1 <small>/ 3</small></strong><span className="stat-note">Registered contacts</span></article>
          <article className="stat-card"><span className="stat-label">Stop Switch</span><strong className={stopSwitchActive ? "blocked-text" : "safe-text"}>{stopSwitchActive ? "ACTIVE" : "OFF"}</strong><span className="stat-note">{stopSwitchActive ? "Eligible outgoing payments blocked" : "Normal payment operations"}</span></article>
        </section>

        <section className="protection-card" id="protection">
          <div className="protection-icon">!</div>
          <div className="protection-copy"><span className="eyebrow">EMERGENCY PROTECTION</span><h2>Stop all eligible outgoing payments</h2><p>Use the Stop Switch if you suspect fraud, lose your device, or need to secure your payment channels immediately.</p></div>
          <button className={stopSwitchActive ? "stop-button deactivate-button" : "stop-button"} onClick={() => setStopDialogOpen(true)}>{stopSwitchActive ? 'Deactivate Stop Switch' : 'Activate Stop Switch'}</button>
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
            <div className="tpm-summary"><div className="tpm-avatar">TP</div><div><strong>Primary Trusted Person</strong><span>One contact registered</span></div></div>
            <div className="threshold-box"><span>Configured transaction threshold</span><strong>Not configured</strong></div>
            <button className="secondary-button" disabled>Configure TPM · Coming soon</button>
          </article>
        </section>


        <section className="panel simulator-panel">
          <div className="panel-heading"><div><h3>Try a simulated payment</h3><p>Test how payment controls and Stop Switch affect a transaction</p></div><span className="panel-icon">⇄</span></div>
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

        {manageGroup && <div className="modal-backdrop" role="presentation"><section className="stop-modal controls-modal" role="dialog" aria-modal="true" aria-labelledby="controls-dialog-title"><span className="eyebrow">PAYMENT CONTROLS</span><h2 id="controls-dialog-title">{manageGroup === 'channels' ? 'Digital payment channels' : manageGroup === 'debit' ? 'Debit card controls' : 'Credit card controls'}</h2><p>{stopSwitchActive ? 'Stop Switch is active. Your saved settings are shown but cannot be changed until Stop Switch is deactivated.' : 'Turn individual payment methods on or off. These saved preferences apply when Stop Switch is inactive.'}</p>{controlGroups[manageGroup].map((key) => <Fragment key={key}><label className="setting-row" key={key}><span><strong>{key}</strong><small>{stopSwitchActive ? 'Saved preference · Overridden by Stop Switch' : 'Master permission · Customer preference'}</small></span><input className="toggle-input" type="checkbox" role="switch" checked={controls[key]} disabled={stopSwitchActive} onChange={() => toggleControl(key)} /><b className={stopSwitchActive ? 'effective-blocked' : controls[key] ? 'effective-on' : 'effective-off'}>{stopSwitchActive ? 'Blocked' : controls[key] ? 'ON' : 'OFF'}</b></label>{(manageGroup === 'debit' || manageGroup === 'credit') && <div className="card-subsettings"><p>Transaction permissions</p>{(['ATM','POS','Online','Contactless','Domestic','International'] as CardSettingKey[]).map((setting) => <label className="setting-row subsetting-row" key={setting}><span><strong>{setting}</strong><small>{stopSwitchActive ? 'Saved preference · Overridden by Stop Switch' : 'Customer preference'}</small></span><input className="toggle-input" type="checkbox" role="switch" checked={cardSettings[manageGroup][setting]} disabled={stopSwitchActive || !controls[key]} onChange={() => toggleCardSetting(manageGroup, setting)} /><b className={stopSwitchActive ? 'effective-blocked' : !controls[key] || !cardSettings[manageGroup][setting] ? 'effective-off' : 'effective-on'}>{stopSwitchActive ? 'Blocked' : !controls[key] || !cardSettings[manageGroup][setting] ? 'OFF' : 'ON'}</b></label>)}</div>}</Fragment>)}{manageGroup === 'channels' && <div className="additional-protections"><h3>Additional protections</h3><p>{stopSwitchActive ? 'These activities are blocked while Stop Switch is active.' : 'These activities are permitted while Stop Switch is inactive.'}</p><div className="restriction-row"><span><strong>New payment mandates &amp; standing instructions</strong><small>Creating new recurring payment instructions</small></span><b className={stopSwitchActive ? 'restriction-blocked' : 'restriction-available'}>{stopSwitchActive ? 'Blocked' : 'Available'}</b></div><div className="restriction-row"><span><strong>New UPI registration on third-party apps</strong><small>Registering this bank account on another UPI app</small></span><b className={stopSwitchActive ? 'restriction-blocked' : 'restriction-available'}>{stopSwitchActive ? 'Blocked' : 'Available'}</b></div></div>}<div className="modal-actions"><button className="cancel-button" onClick={() => setManageGroup(null)}>Done</button></div><small>Prototype only · Changes apply immediately and are stored in page state until refresh.</small></section></div>}
        {stopDialogOpen && <div className="modal-backdrop" role="presentation"><section className="stop-modal" role="dialog" aria-modal="true" aria-labelledby="stop-dialog-title"><div className="modal-symbol">!</div><span className="eyebrow">EMERGENCY PROTECTION</span><h2 id="stop-dialog-title">{stopSwitchActive ? 'Deactivate Stop Switch?' : 'Activate Stop Switch?'}</h2><p>{stopSwitchActive ? 'This demo will restore the payment settings that were in place before activation.' : 'This demo will block eligible customer-initiated outgoing payments across supported channels and new debit/credit card spend authorisations. Incoming credits remain available.'}</p><label className="confirm-check"><input type="checkbox" checked={confirmationChecked} onChange={(event) => setConfirmationChecked(event.target.checked)} /><span>{stopSwitchActive ? 'I understand payment controls will be restored.' : 'I understand eligible outgoing payments will be blocked.'}</span></label><div className="modal-actions"><button className="cancel-button" onClick={() => { setStopDialogOpen(false); setConfirmationChecked(false); }}>Cancel</button><button className={stopSwitchActive ? 'modal-confirm deactivate-button' : 'modal-confirm'} disabled={!confirmationChecked} onClick={confirmStopSwitch}>{stopSwitchActive ? 'Confirm deactivation' : 'Confirm activation'}</button></div><small>Prototype only · No real bank account or payment rail is changed.</small></section></div>}
        <footer className="footer"><span>TrustFlow AI · MVP 1.0 · Prototype environment</span><span>Simulated banking experience — no real payments</span></footer>
      </main>
    </div>
  );
}

export default App;
