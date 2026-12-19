import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, fmtAgo, fmtDuration, type Server } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Empty, StatusBadge } from '../components';
import { NewServerModal } from './NewServer';

export function Dashboard() {
  const { servers, meta } = useApp();
  const [creating, setCreating] = useState(false);
  const online = servers.filter((s) => s.runtime.state === 'running');
  const players = online.reduce((n, s) => n + (s.runtime.info?.Players ?? 0), 0);
  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Dashboard</h1><p className="muted">{servers.length} server{servers.length === 1 ? '' : 's'} · {online.length} online · {players} player{players === 1 ? '' : 's'}</p></div>
        <Button kind="primary" onClick={() => setCreating(true)}>+ New server</Button>
      </header>
      {meta?.mock && <div className="notice">Demo mode is on (<code>RSM_MOCK=1</code>). Servers are simulated and nothing is downloaded from Steam. Unset it to manage real servers.</div>}
      {!servers.length ? (
        <Empty title="No servers yet">
          <p className="muted">Create your first Rust server. The panel downloads it with SteamCMD, sets up ports and RCON, and keeps it running.</p>
          <Button kind="primary" onClick={() => setCreating(true)}>Create a server</Button>
        </Empty>
      ) : (
        <div className="server-grid">{servers.map((s) => <ServerCard key={s.id} s={s} />)}</div>
      )}
      {creating && <NewServerModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function ServerCard({ s }: { s: Server }) {
  const nav = useNavigate();
  const info = s.runtime.info;
  const st = s.runtime.state;
  return (
    <div className="card server-card" onClick={() => nav(`/servers/${s.id}`)}>
      <div className="row between">
        <h3 className="ellipsis">{s.name}</h3>
        <StatusBadge state={st} />
      </div>
      <div className="muted small ellipsis">{String(s.options['server.hostname'])}</div>
      <div className="stats-row">
        <div><small>Players</small><strong>{info ? `${info.Players}/${info.MaxPlayers}` : `–/${s.options['server.maxplayers']}`}</strong></div>
        <div><small>FPS</small><strong>{info?.Framerate ?? '–'}</strong></div>
        <div><small>Uptime</small><strong>{info?.Uptime ? fmtDuration(info.Uptime) : '–'}</strong></div>
        <div><small>Map</small><strong>{String(s.options['server.worldsize'])}</strong></div>
      </div>
      <div className="row between small muted">
        <span>{s.framework === 'vanilla' ? 'Vanilla' : s.framework === 'oxide' ? 'Oxide' : 'Carbon'} · :{String(s.options['server.port'])}</span>
        <span>Wiped {fmtAgo(s.lastWipe)}</span>
      </div>
      <div className="row gap-s" onClick={(e) => e.stopPropagation()}>
        {st === 'not-installed' && <Link className="btn btn-sm" to={`/servers/${s.id}`}>Set up</Link>}
        {st === 'stopped' && <ActionButton small kind="success" action={() => api(`/servers/${s.id}/start`, { body: {} })}>Start</ActionButton>}
        {(st === 'running' || st === 'starting') && <>
          <ActionButton small action={() => api(`/servers/${s.id}/restart`, { body: {} })}>Restart</ActionButton>
          <ActionButton small kind="danger" action={() => api(`/servers/${s.id}/stop`, { body: {} })}>Stop</ActionButton>
        </>}
      </div>
    </div>
  );
}
