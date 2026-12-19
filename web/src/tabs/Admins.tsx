import { useEffect, useState } from 'react';
import { api } from '../api';
import { ActionButton, Button, Card } from '../components';
import type { TabProps } from '../pages/ServerPage';

interface UserEntry { role: 'owner' | 'moderator'; steamId: string; name: string; reason: string }

export function Admins({ server }: TabProps) {
  const id = server.id;
  const [users, setUsers] = useState<UserEntry[] | null>(null);
  const [saved, setSaved] = useState('');
  const load = () => api<UserEntry[]>(`/servers/${id}/admins`).then((u) => { setUsers(u); setSaved(JSON.stringify(u)); });
  useEffect(() => { load(); }, [id]);
  if (!users) return null;
  const dirty = JSON.stringify(users) !== saved;
  const invalid = users.some((u) => !/^\d{17}$/.test(u.steamId));
  const upd = (i: number, patch: Partial<UserEntry>) => setUsers(users.map((u, j) => (j === i ? { ...u, ...patch } : u)));
  return (
    <Card title="Owners & moderators" actions={<Button small onClick={() => setUsers([...users, { role: 'moderator', steamId: '', name: '', reason: '' }])}>+ Add</Button>}>
      <p className="muted small mb">
        <strong>Owners</strong> (auth level 2) can use every admin command. <strong>Moderators</strong> (auth level 1) can kick, ban and use most tools.
        Stored in <code>users.cfg</code>; changes apply immediately on a running server. Find a SteamID64 on the player's Steam profile URL or in the Players tab.
      </p>
      {!users.length && <div className="muted mb">No admins yet.</div>}
      {users.map((u, i) => (
        <div key={i} className="row gap-s mb wrap">
          <select value={u.role} onChange={(e) => upd(i, { role: e.target.value as UserEntry['role'] })} style={{ width: 140 }}>
            <option value="owner">Owner</option><option value="moderator">Moderator</option>
          </select>
          <input placeholder="SteamID64 (17 digits)" value={u.steamId} onChange={(e) => upd(i, { steamId: e.target.value.trim() })} style={{ maxWidth: 220 }} className={u.steamId && !/^\d{17}$/.test(u.steamId) ? 'invalid' : ''} />
          <input placeholder="Name" value={u.name} onChange={(e) => upd(i, { name: e.target.value })} style={{ maxWidth: 200 }} />
          <input placeholder="Note" value={u.reason} onChange={(e) => upd(i, { reason: e.target.value })} className="grow" />
          <Button small kind="ghost" onClick={() => setUsers(users.filter((_, j) => j !== i))}>Remove</Button>
        </div>
      ))}
      <div className="row gap-s mt">
        <ActionButton kind="primary" disabled={!dirty || invalid} action={async () => { await api(`/servers/${id}/admins`, { method: 'PUT', body: users }); await load(); }} ok="Admins saved">Save</ActionButton>
        {dirty && <Button kind="ghost" onClick={load}>Discard</Button>}
        {invalid && <span className="error small">Every entry needs a 17-digit SteamID64.</span>}
      </div>
    </Card>
  );
}
