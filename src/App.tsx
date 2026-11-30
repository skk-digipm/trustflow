import './App.css';

const activities = [
  { title: 'Payment channel enabled', detail: 'UPI channel · Customer settings', time: 'Today, 10:42 AM', status: 'Completed' },
  { title: 'Trusted Person registration', detail: 'Primary Trusted Person', time: 'Yesterday, 04:15 PM', status: 'Pending' },
  { title: 'Debit card controls updated', detail: 'Online transactions · Domestic', time: 'Yesterday, 11:20 AM', status: 'Completed' },
];

function App() {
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
          <article className="stat-card"><span className="stat-label">Payment channels</span><strong>4 <small>/ 5</small></strong><span className="stat-note">Channels currently enabled</span></article>
          <article className="stat-card"><span className="stat-label">Card controls</span><strong>2 <small>/ 2</small></strong><span className="stat-note">Debit and credit cards</span></article>
          <article className="stat-card"><span className="stat-label">Trusted Persons</span><strong>1 <small>/ 3</small></strong><span className="stat-note">Registered contacts</span></article>
          <article className="stat-card"><span className="stat-label">Stop Switch</span><strong className="safe-text">OFF</strong><span className="stat-note">Normal payment operations</span></article>
        </section>

        <section className="protection-card" id="protection">
          <div className="protection-icon">!</div>
          <div className="protection-copy"><span className="eyebrow">EMERGENCY PROTECTION</span><h2>Stop all eligible outgoing payments</h2><p>Use the Stop Switch if you suspect fraud, lose your device, or need to secure your payment channels immediately.</p></div>
          <button className="stop-button" disabled>Stop Switch · Coming soon</button>
        </section>

        <section className="content-grid">
          <article className="panel" id="channels">
            <div className="panel-heading"><div><h3>Payment protection</h3><p>Your payment security at a glance</p></div><span className="panel-icon">⌁</span></div>
            <div className="control-row"><div className="control-icon">⇄</div><div className="control-info"><strong>Digital payment channels</strong><span>UPI, IMPS, NEFT and RTGS</span></div><span className="status-pill">Manage</span></div>
            <div className="control-row"><div className="control-icon">▣</div><div className="control-info"><strong>Debit card controls</strong><span>ATM, POS, online and contactless</span></div><span className="status-pill">Manage</span></div>
            <div className="control-row"><div className="control-icon">▣</div><div className="control-info"><strong>Credit card controls</strong><span>Spending and transaction permissions</span></div><span className="status-pill">Manage</span></div>
          </article>
          <article className="panel" id="trusted-person">
            <div className="panel-heading"><div><h3>Trusted Person Mechanism</h3><p>Additional authentication for eligible transfers</p></div><span className="panel-icon">♧</span></div>
            <div className="tpm-summary"><div className="tpm-avatar">TP</div><div><strong>Primary Trusted Person</strong><span>One contact registered</span></div></div>
            <div className="threshold-box"><span>Configured transaction threshold</span><strong>Not configured</strong></div>
            <button className="secondary-button" disabled>Configure TPM · Coming soon</button>
          </article>
        </section>

        <section className="panel activity-panel" id="activity">
          <div className="panel-heading"><div><h3>Recent activity</h3><p>Illustrative activity for the demo environment</p></div><span className="view-all">View all</span></div>
          {activities.map((activity) => <div className="activity-row" key={`${activity.title}-${activity.time}`}>
            <div className="activity-dot" /><div className="activity-info"><strong>{activity.title}</strong><span>{activity.detail}</span></div>
            <span className="activity-time">{activity.time}</span>
            <span className={activity.status === 'Pending' ? 'activity-status pending' : 'activity-status'}>{activity.status}</span>
          </div>)}
        </section>
        <footer className="footer"><span>TrustFlow AI · MVP 1.0 · Prototype environment</span><span>Simulated banking experience — no real payments</span></footer>
      </main>
    </div>
  );
}

export default App;
