import { useEffect, useState } from 'react';
import { api, downloadUrl, fmtAgo, fmtBytes, fmtDate } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Card, Field, Modal, Toggle } from '../components';
import type { TabProps } from '../pages/ServerPage';

interface Backup { file: string; size: number; created: string }

const WIPES = {
  map: { label: 'Map wipe', desc: 'New map: removes buildings, items and the world save. Blueprints are kept.' },
  blueprints: { label: 'Blueprint wipe', desc: 'Resets what every player has learned. The map is kept.' },
  full: { label: 'Full wipe', desc: 'Map + blueprints + player data. Everyone starts from scratch.' },
} as const;

export function WipeBackups({ server }: TabProps) {
  const { jobs, run } = useApp();
  const id = server.id;
  const [backups, setBackups] = useState<Backup[]>([]);
  const [wipe, setWipe] = useState<keyof typeof WIPES | null>(null);
  const [retention, setRetention] = useState(server.backupRetention);
  const load = () => api<Backup[]>(`/servers/${id}/backups`).then(setBackups);
  const running = jobs.some((j) => j.serverId === id && j.status === 'running');
  useEffect(() => { load(); }, [id, running]);

  return (
    <div className="stack">
      <Card title="Wipe" actions={<span className="muted small">Last wipe: {fmtAgo(server.lastWipe)}</span>}>
        <div className="grid-3">
          {(Object.keys(WIPES) as (keyof typeof WIPES)[]).map((k) => (
            <div key={k} className="wipe-card">
              <strong>{WIPES[k].label}</strong>
              <p className="muted small">{WIPES[k].desc}</p>
              <Button kind={k === 'full' ? 'danger' : 'default'} disabled={running || !server.installed} onClick={() => setWipe(k)}>{WIPES[k].label}…</Button>
            </div>
          ))}
        </div>
        <p className="hint mt">Facepunch force-wipes every server on the first Thursday of each month when the monthly update lands. Set up automatic wipes in the Schedules tab.</p>
      </Card>

      <Card title={`Backups (${backups.length})`} actions={<ActionButton small kind="primary" disabled={running} action={() => api(`/servers/${id}/backups`, { body: {} })}>Back up now</ActionButton>}>
        <p className="muted small mb">A backup holds the world save, player data, cfg files and plugin configs/data. The server saves the world before archiving.</p>
        <div className="row gap-s mb">
          <span className="small">Keep the newest</span>
          <input type="number" min={1} max={500} value={retention} onChange={(e) => setRetention(Number(e.target.value))} style={{ width: 90 }} />
          <span className="small">backups</span>
          {retention !== server.backupRetention && <ActionButton small action={() => api(`/servers/${id}`, { method: 'PUT', body: { backupRetention: retention } })} ok="Saved">Save</ActionButton>}
        </div>
        {!backups.length ? <div className="muted">No backups yet.</div> : (
          <table className="table">
            <thead><tr><th>Backup</th><th>Created</th><th>Size</th><th></th></tr></thead>
            <tbody>
              {backups.map((b) => (
                <tr key={b.file}>
                  <td><code>{b.file}</code></td>
                  <td>{fmtDate(b.created)}</td>
                  <td>{fmtBytes(b.size)}</td>
                  <td className="actions">
                    <a className="btn btn-sm btn-ghost" href={downloadUrl(`/servers/${id}/backups/${b.file}/download`)}>Download</a>
                    <ActionButton small disabled={running} confirm={`Restore ${b.file}? The current world save will be replaced${server.runtime.running ? ' and the server restarted' : ''}.`} action={() => api(`/servers/${id}/backups/${b.file}/restore`, { body: {} })}>Restore</ActionButton>
                    <ActionButton small kind="danger" confirm={`Delete ${b.file}?`} action={async () => { await api(`/servers/${id}/backups/${b.file}`, { method: 'DELETE' }); load(); }}>Delete</ActionButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {wipe && <WipeModal type={wipe} server={server} onClose={() => setWipe(null)} onDone={() => { setWipe(null); run(load); }} />}
    </div>
  );
}

function WipeModal({ type, server, onClose, onDone }: { type: keyof typeof WIPES; server: TabProps['server']; onClose: () => void; onDone: () => void }) {
  const [seedMode, setSeedMode] = useState<'keep' | 'random' | 'custom'>(server.randomizeSeedOnWipe ? 'random' : 'keep');
  const [seed, setSeed] = useState(String(server.options['server.seed']));
  const [backupFirst, setBackupFirst] = useState(true);
  const [pluginData, setPluginData] = useState(false);
  return (
    <Modal title={WIPES[type].label} onClose={onClose} footer={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <ActionButton kind="danger" action={async () => {
        await api(`/servers/${server.id}/wipe`, { body: { type, backupFirst, wipePluginData: pluginData, randomizeSeed: seedMode === 'random', newSeed: seedMode === 'custom' ? Number(seed) : undefined } });
        onDone();
      }} ok="Wipe started">Wipe now</ActionButton>
    </>}>
      <p>{WIPES[type].desc}</p>
      {server.runtime.running && <div className="notice warn">The server will be stopped, wiped and started again.</div>}
      {type !== 'blueprints' && (
        <Field label="Map seed">
          <div className="seg">
            <button className={seedMode === 'keep' ? 'on' : ''} onClick={() => setSeedMode('keep')}>Keep {String(server.options['server.seed'])}</button>
            <button className={seedMode === 'random' ? 'on' : ''} onClick={() => setSeedMode('random')}>Random</button>
            <button className={seedMode === 'custom' ? 'on' : ''} onClick={() => setSeedMode('custom')}>Custom</button>
          </div>
          {seedMode === 'custom' && <input type="number" value={seed} onChange={(e) => setSeed(e.target.value)} />}
        </Field>
      )}
      <div className="stack-s">
        <Toggle checked={backupFirst} onChange={setBackupFirst} label="Back up first" />
        {server.framework !== 'vanilla' && <Toggle checked={pluginData} onChange={setPluginData} label="Also clear plugin data (economy, kits cooldowns, clans…)" />}
      </div>
    </Modal>
  );
}
