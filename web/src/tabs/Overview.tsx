import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, fmtAgo, fmtBytes, fmtDate, fmtDuration, onSocket } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Card, JobView, Modal, Sparkline, Toggle } from '../components';
import type { TabProps } from '../pages/ServerPage';

interface Sample { t: number; players: number; fps: number; memory: number; entities: number }

export function Overview({ server }: TabProps) {
  const { jobs, run } = useApp();
  const nav = useNavigate();
  const [history, setHistory] = useState<Sample[]>([]);
  const [settings, setSettings] = useState<{ publicIp: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [warn, setWarn] = useState(0);
  const rt = server.runtime;
  const info = rt.info;
  const id = server.id;
  const job = jobs.find((j) => j.serverId === id && j.status === 'running') ?? jobs.find((j) => j.serverId === id && Date.now() - (j.endedAt ?? 0) < 60000);

  useEffect(() => {
    api(`/servers/${id}/stats`).then((r) => setHistory(r.history));
    api('/settings').then(setSettings);
    return onSocket((ev) => { if (ev.type === 'stats' && ev.serverId === id) setHistory((h) => [...h.slice(-719), ev.stats.sample]); });
  }, [id]);

  const host = settings?.publicIp || location.hostname;
  const connect = `${host}:${server.options['server.port']}`;
  const st = rt.state;
  const busy = st === 'busy' || !!jobs.find((j) => j.serverId === id && j.status === 'running');

  return (
    <div className="stack">
      {!server.installed && (
        <Card title="Install server files">
          <p>This server has not been downloaded yet. The panel will use SteamCMD to install Rust Dedicated Server (branch <code>{server.branch}</code>) into <code>{server.installDir}</code>.</p>
          <ActionButton kind="primary" disabled={busy} action={() => api(`/servers/${id}/install`, { body: {} })}>Install now</ActionButton>
        </Card>
      )}
      {job && <Card title="Current task"><JobView job={job} /></Card>}

      <div className="grid-4">
        <Stat label="Players" value={info ? `${info.Players} / ${info.MaxPlayers}` : '–'} sub={info?.Queued ? `${info.Queued} queued · ${info.Joining} joining` : undefined} data={history.map((h) => h.players)} />
        <Stat label="Server FPS" value={info?.Framerate ?? '–'} data={history.map((h) => h.fps)} color="var(--green)" />
        <Stat label="Memory" value={info?.Memory ? fmtBytes(info.Memory * 1048576) : '–'} data={history.map((h) => h.memory)} color="var(--blue)" />
        <Stat label="Entities" value={info?.EntityCount?.toLocaleString() ?? '–'} data={history.map((h) => h.entities)} color="var(--purple)" />
      </div>

      <div className="grid-2">
        <Card title="Controls">
          <div className="row gap-s wrap">
            {(st === 'stopped' || st === 'not-installed') && <ActionButton kind="success" disabled={!server.installed || busy} action={() => api(`/servers/${id}/start`, { body: {} })}>▶ Start</ActionButton>}
            {(st === 'running' || st === 'starting') && <>
              <ActionButton action={() => api(`/servers/${id}/restart`, { body: { warnMinutes: warn } })} ok={warn ? `Restart in ${warn} min announced` : undefined}>↻ Restart</ActionButton>
              <ActionButton kind="danger" action={() => api(`/servers/${id}/stop`, { body: { warnMinutes: warn } })} ok={warn ? `Shutdown in ${warn} min announced` : undefined}>■ Stop</ActionButton>
            </>}
            {rt.running && <ActionButton kind="ghost" confirm="Kill the process without saving? Progress since the last save will be lost." action={() => api(`/servers/${id}/kill`, { body: {} })}>Kill</ActionButton>}
            {rt.countdown && <ActionButton kind="ghost" action={() => api(`/servers/${id}/cancel-countdown`, { body: {} })}>Cancel countdown</ActionButton>}
          </div>
          {rt.running && (
            <div className="row gap-s mt">
              <span className="muted small">Warn players first:</span>
              <select value={warn} onChange={(e) => setWarn(Number(e.target.value))} style={{ width: 'auto' }}>
                {[0, 1, 2, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m ? `${m} min countdown` : 'No warning'}</option>)}
              </select>
            </div>
          )}
          <hr />
          <div className="row gap-s wrap">
            <ActionButton disabled={busy || !server.installed} action={() => api(`/servers/${id}/install`, { body: {} })} confirm={rt.running ? 'The server will be stopped, updated and started again. Continue?' : undefined}>Update server</ActionButton>
            <ActionButton disabled={busy || !server.installed} action={() => api(`/servers/${id}/check-update`, { body: {} })}>Check for update</ActionButton>
            <ActionButton disabled={busy || !server.installed} kind="ghost" action={() => api(`/servers/${id}/install`, { body: { validate: true } })} confirm="Validate re-checks every file against Steam and can take a while. Continue?">Validate files</ActionButton>
          </div>
          <hr />
          <div className="stack-s">
            <Toggle checked={server.autoRestart} label="Restart automatically if it crashes" onChange={(v) => run(() => api(`/servers/${id}`, { method: 'PUT', body: { autoRestart: v } }))} />
            <Toggle checked={server.updateOnStart} label="Update from Steam every time it starts" onChange={(v) => run(() => api(`/servers/${id}`, { method: 'PUT', body: { updateOnStart: v } }))} />
          </div>
        </Card>

        <Card title="Connect">
          <dl className="kv">
            <dt>F1 console</dt><dd><code className="copy" onClick={() => navigator.clipboard?.writeText(`client.connect ${connect}`)}>client.connect {connect}</code></dd>
            <dt>Steam link</dt><dd><a href={`steam://connect/${connect}`}>steam://connect/{connect}</a></dd>
            <dt>Uptime</dt><dd>{info?.Uptime ? fmtDuration(info.Uptime) : '–'}</dd>
            <dt>Network</dt><dd>{info ? `↓ ${fmtBytes(info.NetworkIn ?? 0)}/s · ↑ ${fmtBytes(info.NetworkOut ?? 0)}/s` : '–'}</dd>
            <dt>Map</dt><dd>{String(server.options['server.levelurl'] || server.options['server.level'])} · size {String(server.options['server.worldsize'])} · seed {String(server.options['server.seed'])}</dd>
            <dt>Framework</dt><dd>{server.framework === 'vanilla' ? 'Vanilla (no mods)' : server.framework === 'oxide' ? 'Oxide / uMod' : 'Carbon'}</dd>
            <dt>Build</dt><dd>{server.buildId ?? '–'} · branch {server.branch}</dd>
            <dt>Last update</dt><dd>{fmtAgo(server.lastUpdate)}</dd>
            <dt>Last wipe</dt><dd>{fmtAgo(server.lastWipe)}</dd>
            <dt>Created</dt><dd>{fmtDate(server.createdAt)}</dd>
            <dt>Folder</dt><dd><code className="small">{server.installDir}</code></dd>
          </dl>
        </Card>
      </div>

      {server.commandLine && (
        <Card title="Launch command" actions={<Button small kind="ghost" onClick={() => navigator.clipboard?.writeText(server.commandLine!)}>Copy</Button>}>
          <pre className="cmdline">{server.commandLine}</pre>
        </Card>
      )}

      <Card title="Danger zone">
        <div className="row gap-s wrap">
          <ActionButton action={async () => { const r = await api(`/servers/${id}/clone`, { body: {} }); nav(`/servers/${r.server.id}`); }} ok="Cloned – installing a copy">Clone server</ActionButton>
          <Button kind="danger" onClick={() => setConfirmDelete(true)}>Delete server…</Button>
        </div>
      </Card>
      {confirmDelete && <DeleteModal id={id} name={server.name} onClose={() => setConfirmDelete(false)} />}
    </div>
  );
}

function DeleteModal({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const nav = useNavigate();
  const [files, setFiles] = useState(true);
  const [typed, setTyped] = useState('');
  return (
    <Modal title="Delete server" onClose={onClose} footer={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <ActionButton kind="danger" disabled={typed !== name} action={async () => { await api(`/servers/${id}?deleteFiles=${files ? 1 : 0}`, { method: 'DELETE' }); nav('/'); }}>Delete</ActionButton>
    </>}>
      <p>The server will be stopped and removed from the panel.</p>
      <Toggle checked={files} onChange={setFiles} label="Also delete its files, saves and backups from disk" />
      <p className="mt">Type <strong>{name}</strong> to confirm:</p>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} />
    </Modal>
  );
}

function Stat({ label, value, sub, data, color }: { label: string; value: React.ReactNode; sub?: string; data: number[]; color?: string }) {
  return (
    <div className="card stat">
      <small>{label}</small>
      <strong>{value}</strong>
      {sub && <small className="muted">{sub}</small>}
      <Sparkline data={data.slice(-120)} color={color} />
    </div>
  );
}
