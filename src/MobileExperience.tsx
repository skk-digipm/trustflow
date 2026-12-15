import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { auditEventTone } from './auditLabels';
import { transactionDisplayName } from './transactionDisplay';

const channels = ['UPI', 'IMPS', 'NEFT', 'RTGS'] as const;
const cardControls = [
  ['atm', 'ATM withdrawals'], ['pos', 'In-store / POS'], ['online', 'Online payments'],
  ['contactless', 'Contactless'], ['domestic', 'Domestic'], ['international', 'International'],
] as const;
const money = (value: number | string) => '₹' + Number(value || 0).toLocaleString('en-IN');
const statusKey = (value: string) => String(value || 'Pending').toLowerCase().replace(/\s+/g, '-');

export default function MobileExperience(p: any) {
  const screen = p.activeScreen === 'trusted-config' ? 'trusted' : p.activeScreen === 'audit' ? 'history' : p.activeScreen;
  const [controlDetail, setControlDetail] = useState<'digital' | 'debit' | 'credit' | null>(null);
  const title = screen === 'overview' ? 'Everyday ••4821' : screen === 'stop' ? 'Stop Switch' : screen === 'controls' ? controlDetail === 'digital' ? 'Payment controls' : controlDetail ? 'Manage ' + controlDetail + ' card' : 'Payment controls' : screen === 'trusted' ? 'Trusted Person' : screen === 'history' ? 'Activity & logs' : screen === 'simulate' ? 'Simulate payment' : 'Recent activity';
  const subtitle = screen === 'overview' ? 'TrustFlow Security' : screen === 'stop' ? 'Activation & recovery' : screen === 'controls' ? 'Everyday · ••4821' : screen === 'trusted' ? 'Everyday ••4821' : screen === 'history' ? 'Everyday ••4821' : screen === 'simulate' ? 'Demo only · No real money moves' : '';
  const [phoneTab, setPhoneTab] = useState<'approval' | 'invitation'>('approval');
  const [phoneChannel, setPhoneChannel] = useState('SMS');
  const [phoneStep, setPhoneStep] = useState<'notifications' | 'review'>('notifications');
  const [phoneClockNow, setPhoneClockNow] = useState(() => Date.now());
  useEffect(() => { if (!p.phoneOpen) return; const timer = window.setInterval(() => setPhoneClockNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [p.phoneOpen]);
  const [phoneEntityId, setPhoneEntityId] = useState<string | number | null>(null);
  const tx = p.backendState?.transactions || [];
  const auditRows = p.auditTrailRows || [];
  const pendingRequests = (p.backendState?.approvalRequests || []).filter((r: any) => ['Pending approval', 'Pending'].includes(r.status));
  const pendingInvites = (p.trustedPeople || []).filter((person: any) => person.status !== 'Accepted');
  const phoneDisplayName = (phoneStep === 'review' && phoneTab === 'invitation' ? (p.trustedPeople || []).find((person:any)=>String(person.id)===String(phoneEntityId))?.name : null) || pendingInvites[0]?.name || (p.trustedPeople || []).find((person:any)=>person.role==='Primary')?.name || (p.trustedPeople || [])[0]?.name || 'Trusted Person';
  const goBack = () => { if (screen === 'controls' && controlDetail) { setControlDetail(null); return; } p.setActiveScreen('overview'); p.setTpmModal?.(false); };
  const startStop = () => p.openStopConfirmation?.('mobile');
  const closeStopConfirmation = () => { p.setStopModal(false); p.setConfirm(false); };
  const selectTab = (name: string) => { p.captureDemoEvent?.('mobile_navigation_selected', { destination: name }); if (name === 'controls') setControlDetail(null); p.setActiveScreen(name); };
  const closePhone = () => { p.setPhoneOpen(false); setPhoneStep('notifications'); };
  const phoneRequest = (id: string | number) => { setPhoneEntityId(id); setPhoneTab('approval'); setPhoneStep('review'); p.captureDemoEvent?.('tpm_approval_opened', { surface: 'tp_phone' }); };
  const phoneInvite = (id: string | number) => { setPhoneEntityId(id); setPhoneTab('invitation'); setPhoneStep('review'); p.captureDemoEvent?.('tpm_notification_opened', { notification_type: 'invitation', medium: phoneChannel.toLowerCase() }); };

  const renderHome = () => <div className="mapp-home">
    <section className={'mapp-stop-hero ' + (p.stop ? 'active' : '')}>
      <div className="mapp-stop-copy">
        <em><i /> STOP SWITCH {p.stop ? 'ACTIVE' : 'OFF'}</em>
        <b>{p.stop ? 'Eligible outgoing payments are blocked' : 'Your payments follow your saved controls'}</b>
        <small>{p.stop ? 'Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.' : 'Use the Stop Switch if you suspect fraud or need to secure your account quickly.'}</small>
        <u>ⓘ &nbsp;Understand what this affects</u>
      </div>
      <button className={'mapp-power-button ' + (p.stop ? 'on' : '')} onClick={startStop} aria-label="Open Stop Switch controls"><strong>{p.stop ? '!' : '⏻'}</strong><b>{p.stop ? 'STOP' : 'ACTIVATE'}</b><small>{p.stop ? 'Tap to deactivate' : 'Stop Switch'}</small></button>
    </section>
    <section className="mapp-balance-grid">
      <div><small>Available balance</small><b>{money(p.balances.available)}</b></div><div><small>Ledger balance</small><b>{money(p.balances.ledger)}</b></div>
      <div><small>Card outstanding</small><b>{money(p.balances.outstanding)}</b></div><div><small>Available credit</small><b>{money(p.balances.credit)}</b></div>
    </section>
    <section className="mapp-summary-list">
      <button onClick={() => selectTab('controls')}><span><b>Digital payments</b><small>{p.digitalMaster ? `${p.channelCount} of 4 channels on` : 'Master OFF'}</small></span><em>{p.digitalMaster ? 'On' : 'Off'}</em></button>
      <button onClick={() => selectTab('controls')}><span><b>Cards · {p.cardCount} of 2 active</b><small>Debit ••1104 · Credit ••7789</small></span><em>{p.cardCount ? 'Active' : 'Off'}</em></button>
      <button onClick={() => selectTab('trusted')}><span><b>Trusted Person</b><small>{p.trustedPeople.length ? `${p.primaryPerson?.name || 'Primary contact'} · ${money(p.threshold)} limit` : 'Set up a trusted contact'}</small></span><em>{p.tpm ? 'On' : 'Off'}</em></button>
    </section>
    <button className="mapp-simulate-cta" onClick={p.openPaymentSimulator}>▷ &nbsp; Simulate a demo payment</button>
    <section className="mapp-recent">
      <header><b>Recent activity</b><button onClick={() => { p.openHistory(); }}>See all</button></header>
      {p.recentActivity.length ? p.recentActivity.slice(0,3).map((entry: any) => <article key={entry.id}><span><b>{entry.title}</b><small>{entry.detail}</small></span><em className={'status-' + statusKey(entry.label)}>{entry.label}</em></article>) : <p>Your recent payments and security events will appear here.</p>}
    </section>
    <small className="mapp-footnote">Demo only · No real money moves</small>
  </div>;

  const renderStop = () => <div className="mapp-page mapp-stop-page">
    {p.stopFlowAction !== 'deactivate' ? <section className="mapp-card">
      <small className="mapp-kicker">EMERGENCY SECURITY</small><h2>Activate Stop Switch?</h2>
      <p>Eligible customer-initiated payments will be blocked. Incoming credits remain available. Existing mandates, subscriptions, EMIs, and bank-initiated debits may continue.</p>
      <div className="mapp-impact blocked"><b>⊘ &nbsp;Will be blocked immediately</b><ul><li>All outgoing UPI, IMPS, NEFT &amp; RTGS transfers</li><li>Debit &amp; credit card spends (online, POS, contactless)</li><li>ATM cash withdrawals &amp; new mandates</li></ul></div>
      <div className="mapp-impact allowed"><b>ⓘ &nbsp;Will keep working normally</b><ul><li>Customer-initiated incoming transactions and salary credits</li><li>Existing mandates, EMIs, and approved subscriptions</li><li>Bank-initiated debits and viewing statements</li></ul></div>
      <label className="mapp-confirm"><input type="checkbox" checked={p.confirm} onChange={(e) => p.setConfirm(e.target.checked)} /> I understand the effect on eligible payments.</label>
      <button className="mapp-confirm-button" disabled={!p.confirm} onClick={p.finishStopChange}>Confirm activation</button>
    </section> : <>
      <section className="mapp-card"><small className="mapp-kicker">EMERGENCY SECURITY</small><h2>Deactivate Stop Switch?</h2><p>Eligible outgoing payment controls will be restored. Your saved channel and card preferences will take effect again.</p><label className="mapp-confirm"><input type="checkbox" checked={p.confirm} onChange={(e) => p.setConfirm(e.target.checked)} /> I understand payment controls will be restored.</label><button className="mapp-confirm-button" disabled={!p.confirm} onClick={p.finishStopChange}>Confirm deactivation</button></section>
    </>}
  </div>;

  const renderControls = () => <div className="mapp-page mapp-controls-page">
    {!controlDetail ? <section className="mapp-control-menu" aria-label="Payment controls">
      <div className="mapp-control-row">
        <button type="button" aria-label="Manage digital payment channels" onClick={() => { p.captureDemoEvent?.('payment_settings_opened',{settings_category:'digital_channels',surface:'mobile'}); setControlDetail('digital'); }}>
          <span><b>Digital payment channels</b><small>{p.digitalMaster ? p.channelCount + ' of 4 channels enabled' : 'Master permission off'}</small></span><strong>Manage</strong>
        </button>
        <label className={'mapp-toggle ' + (p.digitalMaster ? 'checked' : '')} aria-label="Digital payment channels master permission">
          <input type="checkbox" role="switch" checked={p.digitalMaster} disabled={p.stop} onChange={p.toggleDigitalMaster} /><i />
        </label>
      </div>
      {(['debit','credit'] as const).map(card => <div className="mapp-control-row" key={card}>
        <button type="button" aria-label={`Manage ${card} card`} onClick={() => { p.captureDemoEvent?.('payment_settings_opened',{settings_category:card+'_card',surface:'mobile'}); setControlDetail(card); }}>
          <span><b>{card === 'debit' ? 'Debit card ···· 1104' : 'Credit card ···· 7789'}</b><small>{p.master[card] ? Object.values(p.settings[card]).filter(Boolean).length + ' of 6 controls on' : 'Master permission off'}</small></span><strong>Manage</strong>
        </button>
        <label className={'mapp-toggle ' + (p.master[card] ? 'checked' : '')} aria-label={`${card} card master permission`}>
          <input type="checkbox" role="switch" checked={p.master[card]} disabled={p.stop} onChange={() => p.toggleMaster(card)} /><i />
        </label>
      </div>)}
    </section> : controlDetail === 'digital' ? <section className="mapp-card"><small className="mapp-kicker">PAYMENT CHANNEL SETTINGS</small><h2>Digital payment channels</h2><p>Master OFF overrides all switches below.</p>
      <MobileSetting className="master-permission" label="Digital channels" detail="Master permission" value={p.digitalMaster} disabled={p.stop} onChange={p.toggleDigitalMaster} />
      {channels.map(ch => <MobileSetting key={ch} label={ch} detail="Customer preference" value={p.channelSettings[ch]} disabled={p.stop || !p.digitalMaster} onChange={() => p.toggleChannel(ch)} />)}
      {p.stop && <small className="mapp-blocked-note">Stop Switch is active. Saved preferences are temporarily overridden.</small>}
    </section> : <section className="mapp-card"><small className="mapp-kicker">CARD SETTINGS</small><h2>Manage {controlDetail} card</h2><p>Card OFF overrides every setting below.</p>
      <MobileSetting className="master-permission" label={(controlDetail === 'debit' ? 'Debit' : 'Credit') + ' card •••• ' + (controlDetail === 'debit' ? '1104' : '7789')} detail="Master permission" value={p.master[controlDetail]} disabled={p.stop} onChange={() => p.toggleMaster(controlDetail)} />
      {cardControls.map(([key,label]) => <MobileSetting key={key} label={label} detail="Customer preference" value={p.settings[controlDetail][key]} disabled={p.stop || !p.master[controlDetail]} onChange={() => p.toggleCardSetting(key, controlDetail)} />)}
      {p.stop && <small className="mapp-blocked-note">Stop Switch is active. Saved preferences are temporarily overridden.</small>}
    </section>}
  </div>;

  const renderTrusted = () => <div className="mapp-page mapp-trusted-page">
    <section className="mapp-card mapp-tp-summary"><header><span><small className="mapp-kicker">ADDITIONAL PROTECTION</small><b>Trusted Person</b><small>Everyday · ••4821</small></span></header>
      {p.primaryPerson ? <div className="mapp-person-card"><i>{p.primaryPerson.name.slice(0,1).toUpperCase()}</i><span><b>{p.primaryPerson.name}</b><small>{p.primaryPerson.relationship} · Primary contact</small></span><em className={p.coolingFinished || p.trustedProgressCount >= 3 ? 'verified' : p.primaryPerson.status === 'Accepted' ? 'accepted' : 'invited'}>{p.coolingFinished || p.trustedProgressCount >= 3 ? 'Verified' : p.primaryPerson.status === 'Accepted' ? 'Accepted' : 'Invited'}</em></div> : <p>No Trusted Person added yet.</p>}
      <div className="mapp-detail"><span>Approval threshold</span><b>{money(p.threshold)}</b></div><small className="mapp-privacy-note">A Trusted Person never sees your balance or account statements.</small>
    </section>
    <section className="mapp-card"><header className="mapp-progress-heading"><span><b>Activation progress</b></span></header>
      <div className="mapp-steps">{['Invited','Accepted','Verified','Cooling','Active'].map((step,index) => <div className={index < p.trustedProgressCount ? 'done' : index === p.trustedActiveStep ? 'current' : ''} key={step}><i>{index < p.trustedProgressCount ? '✓' : index+1}</i>{step}</div>)}</div>
      <div className="mapp-tpm-row"><span><b>Trusted Person Mechanism</b><small>{!p.primaryPerson ? 'No Primary selected · TPM stays OFF until an Alternate completes cooling and is promoted' : p.tpmJourneyPhase === 'verifying' ? 'System verification in progress…' : p.tpmJourneyPhase === 'cooling' ? `Cooling period · ${p.tpmJourneyRemaining} seconds remaining` : p.coolingFinished ? 'Cooling period finished · ready to switch' : 'Waiting for Primary cooling to finish'}</small></span><span className="mapp-tpm-controls"><em className={p.tpm ? 'on' : 'off'}>{p.tpm ? 'ON' : 'OFF'}</em><label className={'mapp-toggle ' + (p.tpm ? 'checked' : '')}><input type="checkbox" role="switch" checked={p.tpm} disabled={!p.canToggleTpm} onChange={(e) => p.toggleTpm(e.target.checked)} /><i /></label></span></div>
      {p.tpmMessage && <p className={'mapp-message ' + p.tpmMessageType}>{p.tpmMessage}</p>}
      {p.backendState?.tpm?.activationState === 'Cooling' && <p className="mapp-cooling-note">Cooling period in progress · {Math.max(1,Number(p.backendState.tpm.coolingRemainingSeconds)||1)} seconds remaining.</p>}
    </section>
    <section className="mapp-card"><small className="mapp-kicker">CONTACT &amp; THRESHOLD</small><b className="mapp-section-title">Your Trusted Person</b>
      {p.trustedPeople.map((person:any)=><div className="mapp-contact-row" key={person.id}><span><b>{person.name}</b><small>{person.relationship} · {person.role} · {person.phone}</small><small>{person.status!=='Accepted'?'Invitation pending acceptance':person.coolingCompleted||Number(person.coolingEndsAt)<=p.coolingNow?(person.role==='Alternate'?'Cooling complete · ready to become Primary':'Cooling complete'):person.coolingEndsAt?`Cooling · ${Math.max(1,Math.ceil((Number(person.coolingEndsAt)-p.coolingNow)/1000))} seconds remaining`:person.role==='Alternate'?'Cooling status pending':'Accepted'}</small></span><div><button onClick={()=>p.editPerson(person)}>Edit</button><button className="remove" onClick={()=>p.removePerson(person)}>Remove</button></div></div>)}
      {(p.trustedPeople.length < 3 || p.editingId !== null) && <div className="mapp-form-grid"><label>Full name<input value={p.personName} onChange={(e)=>p.setPersonName(e.target.value)} placeholder="Enter full name" /></label><label>Mobile number<div className="mapp-mobile-input"><b>+91</b><input type="tel" inputMode="numeric" maxLength={10} value={p.personPhone.replace(/\D/g,'').slice(0,10)} onChange={(e)=>{p.setPersonPhone(e.target.value.replace(/\D/g,'').slice(0,10));p.setPersonPhoneError('')}} placeholder="Enter 10-digit mobile number" /></div>{p.personPhoneError&&<small className="error">{p.personPhoneError}</small>}</label><label>Relationship<select value={p.relationship} onChange={(e)=>p.setRelationship(e.target.value)}><option>Spouse</option><option>Parent</option><option>Family member</option><option>Friend</option><option>Other</option></select></label><label>Role<select value={p.personRole} onChange={(e)=>{p.setPersonRole(e.target.value);p.setPersonRoleError('')}}><option value="Primary" disabled={p.editingAlternateCooling}>Primary{p.editingAlternateCooling?' · cooling':''}</option><option>Alternate</option></select></label>{p.editingAlternateCooling&&<small>Primary role unlocks when this TP’s personal cooling period ends.</small>}{p.personRoleError&&<small className="error">{p.personRoleError}</small>}<button className="mapp-outline-button" onClick={p.saveTrustedPerson}>{p.editingId===null?'Add Trusted Person':'Save contact'}</button></div>}
      <label className="mapp-field">Approve transfers above (INR)<input type="number" min="1" value={p.threshold} onChange={(e)=>p.setThreshold(e.target.value)} /></label>
      <fieldset className="mapp-channel-checks"><legend>Channels covered</legend>{channels.map(ch=><label key={ch}><input type="checkbox" checked={p.tpmChannels.includes(ch)} onChange={()=>p.setTpmChannels((current:any[])=>current.includes(ch)?current.filter(x=>x!==ch):[...current,ch])}/>{ch}</label>)}</fieldset>
      <button className="mapp-orange-button" onClick={p.configureTpm}>Save Trusted Person</button>
    </section>
  </div>;

  const renderHistory = () => <div className="mapp-page mapp-history-page">
    <div className="mapp-tabs"><button className={p.activityTab==='transactions'?'selected':''} onClick={()=>{p.setActivityTab('transactions');p.loadCustomerActivity()}}>Transactions</button><button className={p.activityTab==='audit'?'selected':''} onClick={p.openAuditTrail}>Audit trail</button></div>
    {p.activityTab==='transactions' ? <><div className="mapp-filters">{['All','Approved','Blocked','Pending','Expired'].map((f)=> <button className={p.transactionFilter===f?'selected':''} onClick={()=>p.setTransactionFilter(f)} key={f}>{f}</button>)}</div>
      <section className="mapp-card mapp-record-list">{tx.filter((t:any)=>p.transactionFilter==='All'||String(t.status||t.result||'').toLowerCase().includes(p.transactionFilter.toLowerCase())).map((t:any)=><article key={t.id}><span><b>{transactionDisplayName(t.beneficiary)}</b><small>{t.paymentType} · {new Date(t.occurredAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</small><small>Ref · {String(t.id).slice(-8).toUpperCase()}</small></span><strong>{money(t.amount)}</strong><em className={'status-'+statusKey(t.status||t.result)}>{t.status||t.result||'Pending'}</em></article>)}{!tx.length&&<p>No transactions have been recorded yet.</p>}</section>
    </> : <section className="mapp-card mapp-audit-list">{p.auditTrailLoading?<p>Loading audit events…</p>:p.auditTrailError?<p>{p.auditTrailError}</p>:auditRows.map((e:any)=><article key={e.id}><b className={'audit-event-'+auditEventTone(String(e.event||''))}>{e.label}</b><small>{e.actor||'System'} · {e.occurredAt?new Date(e.occurredAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'Time unavailable'}</small>{(e.paymentType||e.amount||e.transactionId)&&<span>{[e.paymentType,e.amount?money(e.amount):'',e.transactionId?'Transaction '+e.transactionId:''].filter(Boolean).join(' · ')}</span>}</article>)}{!p.auditTrailLoading&&!auditRows.length&&!p.auditTrailError&&<p>No audit events recorded yet.</p>}</section>}
  </div>;

  const renderSimulation = () => <div className="mapp-page mapp-simulation-page"><form className="mapp-card" onSubmit={p.runPaymentScenario}><label>Scenario<select value={p.paymentType} onChange={(e)=>p.selectPaymentScenario(e.target.value)}>{p.simulationScenarioGroups.flatMap((group:any)=>group.options.map((o:any)=><option value={o.value} key={o.value}>{o.label}</option>))}</select></label>
    {p.paymentType!=='New UPI registration'&&<label>Amount (₹)<input type="number" min="1" value={p.paymentAmount} onChange={(e)=>p.setPaymentAmount(e.target.value)} /></label>}
    <label>Beneficiary name<input value={p.paymentBeneficiary} onChange={(e)=>p.setPaymentBeneficiary(e.target.value)} /></label>
    {p.paymentType!=='Credit card'&&p.paymentType!=='Debit card'&&<label>UPI ID / Account<input value={p.paymentDetails} onChange={(e)=>p.setPaymentDetails(e.target.value)} /></label>}
    <button className="mapp-orange-button" type="submit">Submit demo payment</button>
    {p.paymentResult&&<p className={'mapp-message '+p.paymentResultTone}>{p.paymentResult}</p>}
  </form></div>;

  const screenBody = screen==='overview'?renderHome():screen==='stop'?renderStop():screen==='controls'?renderControls():screen==='trusted'?renderTrusted():screen==='history'?renderHistory():screen==='simulate'?renderSimulation():renderHome();
  const backButton = screen!=='overview';
  const homeSelected = screen === 'overview' || screen === 'stop';
  const nav = <nav className="mapp-bottom-nav" aria-label="Mobile banking navigation"><button className={homeSelected?'selected':''} aria-current={homeSelected?'page':undefined} onClick={()=>selectTab('overview')}><i>⌂</i><small>Home</small></button><button className={screen==='controls'?'selected':''} aria-current={screen==='controls'?'page':undefined} onClick={()=>selectTab('controls')}><i>☷</i><small>Controls</small></button><button className={screen==='history'?'selected':''} aria-current={screen==='history'?'page':undefined} onClick={()=>selectTab('history')}><i>◷</i><small>Activity</small></button><button className={screen==='trusted'?'selected':''} aria-current={screen==='trusted'?'page':undefined} onClick={()=>selectTab('trusted')}><i>♧</i><small>Trusted</small></button></nav>;

  return <div className="mapp-root" data-screen={screen}>
    <div className="mapp-demo-bar"><span>♜ &nbsp;Demo environment: no real money moves</span></div>
    <header className="mapp-header">{backButton?<button className="mapp-back" onClick={goBack}>‹ <span>{title}</span><small>{subtitle}</small></button>:<div className="mapp-account"><i>◈</i><span><b>{title}</b><small>{subtitle}</small></span></div>}
      <div className="mapp-header-actions">{screen==='overview'&&<button className="mapp-signout" onClick={p.onSignOut}>Sign out</button>}</div>
    </header>
    <main className="mapp-main" key={screen}>{screenBody}</main>
    {p.mobileChrome&&createPortal(nav,p.mobileChrome)}
    {p.stopModal&&<div className="modal-shade mapp-stop-overlay" onMouseDown={(event)=>{if(event.target===event.currentTarget)closeStopConfirmation()}}><section className="mapp-stop-dialog" role="dialog" aria-modal="true" aria-label="Stop Switch confirmation"><button className="mapp-stop-close" type="button" onClick={closeStopConfirmation} aria-label="Close Stop Switch confirmation">×</button>{renderStop()}</section></div>}
    {p.phoneOpen&&createPortal(<div className="mapp-phone-overlay" onMouseDown={(event)=>{if(event.target===event.currentTarget)closePhone()}}><section className="mapp-phone-screen"><button className="mapp-phone-close" type="button" onClick={closePhone} aria-label="Close TP phone">×</button><header><button onClick={closePhone}>‹ Back</button><b>{phoneDisplayName}’s Phone (TP)</b><time>{new Date(phoneClockNow).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</time></header>
      {phoneStep==='notifications'?<div className="mapp-phone-message"><small>{phoneChannel} · TrustFlow</small>{pendingRequests.map((r:any)=><button onClick={()=>phoneRequest(r.id)} key={'request-'+r.id}><b>Payment approval requested — {money(r.amount)}</b><span>{r.paymentType} · {money(r.amount)} to {transactionDisplayName(r.beneficiary)}. Tap to securely review.</span></button>)}{pendingInvites.map((person:any)=><button onClick={()=>phoneInvite(person.id)} key={'invite-'+person.id}><b>You’ve been added as a Trusted Person</b><span>{p.userName} invited you to review eligible payments. Tap to securely review.</span></button>)} {p.activationGuidanceUnread&&<button onClick={()=>{p.markActivationGuidanceRead();setPhoneTab('invitation');setPhoneEntityId('activation-guidance');setPhoneStep('review')}}><b>TPM cooling period complete</b><span>The 60-second demo cooling period is over. Review this guidance before handling eligible payment requests.</span></button>}{!pendingRequests.length&&!pendingInvites.length&&!p.activationGuidanceUnread&&<p>No new notifications.</p>}</div>:<div className="mapp-phone-review">{phoneTab==='approval'?(()=>{const r=(p.backendState?.approvalRequests||[]).find((x:any)=>String(x.id)===String(phoneEntityId));return r?<article><div className="mapp-phone-request-heading"><div><small>PAYMENT APPROVAL REQUEST</small><h2>{money(r.amount)}</h2></div>{r.status==='Pending approval'&&<span className="mapp-phone-countdown-badge" aria-label={Math.max(0,Math.ceil(((Number(r.expiresAt)||Date.parse(r.expiresAt)||phoneClockNow)-phoneClockNow)/1000))+ ' seconds remaining'}>{Math.max(0,Math.ceil(((Number(r.expiresAt)||Date.parse(r.expiresAt)||phoneClockNow)-phoneClockNow)/1000))}<small>SEC</small></span>}</div><p>Payment type <b>{r.paymentType}</b></p><p>Beneficiary <b>{transactionDisplayName(r.beneficiary)}</b></p><p>Reference <b>{r.transactionId||r.id}</b></p><p>Date &amp; time <b>{new Date(r.transactionAt||r.createdAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</b></p><aside>You can’t see or access their account.</aside><div className="mapp-phone-actions"><button className="reject" onClick={()=>p.decideBackendRequest(String(r.id),'Rejected')}>Reject</button><button className="approve" onClick={()=>p.decideBackendRequest(String(r.id),'Approved')}>Approve</button></div></article>:<p>Request unavailable.</p>})():phoneEntityId==='activation-guidance'?<article><small>TRUSTFLOW BANK · TP GUIDANCE</small><h2>Trusted Person guidance</h2><p>The cooling period is over. Review the payment type, amount, beneficiary, and reference. Approve only a request you recognize and expect; reject one that seems suspicious.</p><p>You cannot view or operate the customer’s account, cards, or balances, or initiate payments.</p></article>:<article><small>TRUSTED PERSON INVITATION</small><h2>You’ve been added as a Trusted Person</h2><p>{p.userName} invited you to review eligible payments.</p><p>You may verify payment type, amount, beneficiary, and reference. You cannot access the customer’s account, cards, or balances, or initiate payments.</p><div className="mapp-phone-actions"><button className="reject" onClick={()=>{const person=p.trustedPeople.find((x:any)=>String(x.id)===String(phoneEntityId));if(person)p.removePerson(person);setPhoneStep('notifications')}}>Decline</button><button className="approve" onClick={()=>{p.simulateAcceptance(Number(phoneEntityId));setPhoneStep('notifications')}}>Accept</button></div></article>}</div>}
      <div className="mapp-phone-channel-dock" aria-label="Notification delivery method">{(['SMS','WhatsApp','Email'] as const).map(channel=><button type="button" key={channel} className={phoneChannel===channel?'selected':''} aria-label={channel} title={channel} onClick={()=>setPhoneChannel(channel)}><svg viewBox="0 0 24 24" aria-hidden="true">{channel==='Email'?<><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></>:channel==='WhatsApp'?<><path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4A8 8 0 1 1 20 11.5Z"/><path d="M9 8.5c.5 2 2 3.5 4.5 4.5l1.2-1.2 1.8.8-.3 1.8c-.2.7-.9 1-1.6.9-3.8-.7-6.6-3.5-7.3-7.3-.1-.7.2-1.4.9-1.6L10 6l.8 1.8L9.6 9Z"/></>:<><path d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 2v-4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M7 10h10M7 14h7"/></>}</svg></button>)}</div><footer><span>Demo · No real message sent</span><button onClick={closePhone}>Done</button></footer></section></div>, p.mobileChrome?.parentElement?.parentElement || document.body)}
  </div>;
}

function MobileSetting({label,detail,value,disabled,onChange,className=''}:any){return <div className={`mapp-setting ${className}`.trim()}><span><b>{label}</b><small>{detail}</small></span><span className="mapp-setting-actions"><em className={value?'on':'off'}>{value?'ON':'OFF'}</em><label className={'mapp-toggle '+(value?'checked':'')}><input type="checkbox" role="switch" checked={value} disabled={disabled} onChange={onChange}/><i/></label></span></div>}
