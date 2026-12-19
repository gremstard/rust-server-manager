import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { api, subscribeServer, type Server } from '../api';
import { useApp } from '../store';
import { StatusBadge } from '../components';
import { Overview } from '../tabs/Overview';
import { Console } from '../tabs/Console';
import { Players } from '../tabs/Players';
import { ConfigTab } from '../tabs/Config';
import { Listing } from '../tabs/Listing';
import { Mods } from '../tabs/Mods';
import { Admins } from '../tabs/Admins';
import { Files } from '../tabs/Files';
import { WipeBackups } from '../tabs/WipeBackups';
import { Schedules } from '../tabs/Schedules';

export interface TabProps { server: Server; reload: () => Promise<void> }

const TABS = [
  ['overview', 'Overview'], ['console', 'Console'], ['players', 'Players'], ['config', 'Configuration'], ['listing', 'Listing'],
  ['mods', 'Mods & Plugins'], ['admins', 'Admins'], ['files', 'Files'], ['wipe', 'Wipes & Backups'], ['schedules', 'Schedules'],
] as const;

export function ServerPage() {
  const { id } = useParams();
  const { servers } = useApp();
  const live = servers.find((s) => s.id === id);
  const [detail, setDetail] = useState<Server | null>(null);
  const reload = async () => { if (id) setDetail(await api<Server>(`/servers/${id}`)); };

  useEffect(() => { subscribeServer(id ?? null); reload().catch(() => setDetail(null)); return () => subscribeServer(null); }, [id]);
  // Keep the command line etc. fresh whenever the live summary changes.
  useEffect(() => { if (live && detail && live.options !== detail.options) reload().catch(() => {}); }, [live?.options, live?.framework, live?.installed]);

  if (!live && servers.length) return <Navigate to="/" />;
  if (!live) return null;
  const server: Server = { ...live, commandLine: detail?.commandLine };
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="row gap-s">{server.name} <StatusBadge state={server.runtime.state} detail={server.runtime.detail} /></h1>
          <p className="muted small">{String(server.options['server.hostname'])}</p>
        </div>
      </header>
      <nav className="tabs">
        {TABS.map(([path, label]) => <NavLink key={path} to={`/servers/${id}/${path}`}>{label}</NavLink>)}
      </nav>
      <Routes>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<Overview server={server} reload={reload} />} />
        <Route path="console" element={<Console server={server} reload={reload} />} />
        <Route path="players" element={<Players server={server} reload={reload} />} />
        <Route path="config" element={<ConfigTab server={server} reload={reload} />} />
        <Route path="listing" element={<Listing server={server} reload={reload} />} />
        <Route path="mods" element={<Mods server={server} reload={reload} />} />
        <Route path="admins" element={<Admins server={server} reload={reload} />} />
        <Route path="files" element={<Files server={server} reload={reload} />} />
        <Route path="wipe" element={<WipeBackups server={server} reload={reload} />} />
        <Route path="schedules" element={<Schedules server={server} reload={reload} />} />
      </Routes>
    </div>
  );
}
