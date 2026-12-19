import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Route, Routes, Navigate } from 'react-router-dom';
import './styles.css';
import { api, auth } from './api';
import { AppProvider, useApp } from './store';
import { StatusBadge, Toasts } from './components';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { SettingsPage } from './pages/Settings';
import { ServerPage } from './pages/ServerPage';
import { JobsPage } from './pages/Jobs';

function Shell() {
  const { servers, connected, meta, jobs } = useApp();
  const running = jobs.filter((j) => j.status === 'running').length;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="logo">R</span><div><strong>Rust Server</strong><small>Manager</small></div></div>
        <nav>
          <NavLink to="/" end>Dashboard</NavLink>
          <div className="nav-section">Servers</div>
          {servers.map((s) => (
            <NavLink key={s.id} to={`/servers/${s.id}`} className="nav-server">
              <span className={`dot-only state-${s.runtime.state}`} /><span className="ellipsis">{s.name}</span>
              {s.runtime.info && <small>{s.runtime.info.Players}/{s.runtime.info.MaxPlayers}</small>}
            </NavLink>
          ))}
          {!servers.length && <div className="muted small pad-s">No servers yet</div>}
          <div className="nav-section">Panel</div>
          <NavLink to="/jobs">Tasks {running > 0 && <span className="pill">{running}</span>}</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
        <div className="sidebar-foot">
          <span className={`conn ${connected ? 'on' : 'off'}`}>{connected ? 'Live' : 'Reconnecting…'}</span>
          {meta?.mock && <span className="badge state-busy" title="RSM_MOCK=1 – servers are simulated">Demo mode</span>}
          <button className="link" onClick={async () => { await api('/auth/logout', { body: {} }).catch(() => {}); auth.set(null); location.href = '/'; }}>Sign out</button>
        </div>
      </aside>
      <main className="content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/servers/:id/*" element={<ServerPage />} />
          <Route path="/jobs" element={<JobsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      <Toasts />
    </div>
  );
}

function Root() {
  const [status, setStatus] = useState<{ setup: boolean; authenticated: boolean } | null>(null);
  useEffect(() => { api('/auth/status').then(setStatus).catch(() => setStatus({ setup: true, authenticated: false })); }, []);
  if (!status) return <div className="center-screen"><span className="spinner big" /></div>;
  if (!status.authenticated) return <Login firstRun={!status.setup} onDone={() => setStatus({ setup: true, authenticated: true })} />;
  return <AppProvider><BrowserRouter><Shell /></BrowserRouter></AppProvider>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
