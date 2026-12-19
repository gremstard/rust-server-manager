import { useEffect, useState } from 'react';
import { api, fmtDuration } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Card, Empty, Field, Modal } from '../components';
import type { TabProps } from '../pages/ServerPage';

interface Player { SteamID: string; DisplayName: string; Ping: number; Address: string; ConnectedSeconds: number; Health: number; ViolationLevel?: number }
interface Ban { steamId: string; name: string; reason: string; expiry: string }

export function Players({ server }: TabProps) {
  const { run } = useApp();
  const id = server.id;
  const [players, setPlayers] = useState<Player[]>([]);
  const [bans, setBans] = useState<Ban[]>([]);
  const [action, setAction] = useState<{ p: Player; kind: 'kick' | 'ban' } | null>(null);
  const [reason, setReason] = useState('');
  const [manualBan, setManualBan] = useState({ steamId: '', name: '', reason: '' });

  const load = async () => {
    setPlayers(await api(`/servers/${id}/players`));
    setBans(await api(`/servers/${id}/bans`));
  };
  useEffect(() => {
    load();
    const t = setInterval(() => { if (server.runtime.rcon) api(`/servers/${id}/players`).then(setPlayers).catch(() => {}); }, 10000);
    return () => clearInterval(t);
  }, [id, server.runtime.rcon]);

  const act = (steamId: string, a: string, body: object = {}) => api(`/servers/${id}/players/${steamId}/${a}`, { body });

  return (
    <div className="stack">
      <Card title={`Online players (${players.length})`} actions={<Button small kind="ghost" onClick={load}>Refresh</Button>}>
        {!server.runtime.rcon ? <Empty title="Server is offline">Start the server to see who is playing.</Empty> : !players.length ? <Empty title="Nobody online right now" /> : (
          <table className="table">
            <thead><tr><th>Name</th><th>SteamID</th><th>Ping</th><th>Connected</th><th>Health</th><th></th></tr></thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.SteamID}>
                  <td><strong>{p.DisplayName}</strong><div className="muted small">{p.Address}</div></td>
                  <td><a href={`https://steamcommunity.com/profiles/${p.SteamID}`} target="_blank" rel="noreferrer"><code>{p.SteamID}</code></a></td>
                  <td>{p.Ping} ms</td>
                  <td>{fmtDuration(p.ConnectedSeconds)}</td>
                  <td>{Math.round(p.Health)}</td>
                  <td className="actions">
                    <ActionButton small kind="ghost" action={() => act(p.SteamID, 'mute')} ok={`${p.DisplayName} muted`}>Mute</ActionButton>
                    <Button small onClick={() => { setReason(''); setAction({ p, kind: 'kick' }); }}>Kick</Button>
                    <Button small kind="danger" onClick={() => { setReason(''); setAction({ p, kind: 'ban' }); }}>Ban</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title={`Bans (${bans.length})`}>
        {server.runtime.rcon && (
          <form className="row gap-s wrap mb" onSubmit={async (e) => {
            e.preventDefault();
            const ok = await run(() => act(manualBan.steamId, 'ban', { name: manualBan.name, reason: manualBan.reason }), 'Player banned');
            if (ok !== undefined) { setManualBan({ steamId: '', name: '', reason: '' }); load(); }
          }}>
            <input placeholder="SteamID64" value={manualBan.steamId} onChange={(e) => setManualBan({ ...manualBan, steamId: e.target.value })} style={{ maxWidth: 200 }} />
            <input placeholder="Name" value={manualBan.name} onChange={(e) => setManualBan({ ...manualBan, name: e.target.value })} style={{ maxWidth: 180 }} />
            <input placeholder="Reason" value={manualBan.reason} onChange={(e) => setManualBan({ ...manualBan, reason: e.target.value })} className="grow" />
            <Button kind="danger" type="submit" disabled={!/^\d{17}$/.test(manualBan.steamId)}>Ban by SteamID</Button>
          </form>
        )}
        {!bans.length ? <div className="muted">No bans in bans.cfg.</div> : (
          <table className="table">
            <thead><tr><th>Name</th><th>SteamID</th><th>Reason</th><th>Expires</th><th></th></tr></thead>
            <tbody>
              {bans.map((b) => (
                <tr key={b.steamId}>
                  <td>{b.name}</td><td><code>{b.steamId}</code></td><td>{b.reason}</td>
                  <td>{Number(b.expiry) > 0 ? new Date(Number(b.expiry) * 1000).toLocaleString() : 'Never'}</td>
                  <td className="actions"><ActionButton small action={async () => { await api(`/servers/${id}/bans/${b.steamId}`, { method: 'DELETE' }); await load(); }} ok="Unbanned">Unban</ActionButton></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!server.runtime.rcon && <p className="hint">While the server is offline, unbanning edits bans.cfg directly.</p>}
      </Card>

      {action && (
        <Modal title={`${action.kind === 'kick' ? 'Kick' : 'Ban'} ${action.p.DisplayName}`} onClose={() => setAction(null)} footer={<>
          <Button kind="ghost" onClick={() => setAction(null)}>Cancel</Button>
          <ActionButton kind="danger" action={async () => {
            await act(action.p.SteamID, action.kind, { reason, name: action.p.DisplayName });
            setAction(null); await load();
          }} ok={action.kind === 'kick' ? 'Player kicked' : 'Player banned'}>{action.kind === 'kick' ? 'Kick' : 'Ban permanently'}</ActionButton>
        </>}>
          <Field label="Reason (shown to the player)"><input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </Modal>
      )}
    </div>
  );
}
