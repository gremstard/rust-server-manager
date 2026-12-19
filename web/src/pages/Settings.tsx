import { useEffect, useState } from 'react';
import { api, auth } from '../api';
import { useApp } from '../store';
import { ActionButton, Card, Field } from '../components';

export function SettingsPage() {
  const { meta } = useApp();
  const [s, setS] = useState<any>(null);
  const [cur, setCur] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const load = () => api('/settings').then(setS);
  useEffect(() => { load(); }, []);
  if (!s) return null;
  return (
    <div className="page">
      <header className="page-head"><div><h1>Panel settings</h1><p className="muted">Version {meta?.version} · {meta?.platform} · data in <code>{s.dataDir}</code></p></div></header>
      <div className="grid-2">
        <Card title="SteamCMD" actions={<span className={`badge ${s.steamcmdInstalled ? 'job-success' : 'job-error'}`}>{s.steamcmdInstalled ? 'Installed' : 'Missing'}</span>}>
          <p className="muted">SteamCMD downloads and updates the Rust dedicated server (Steam app 258550). The panel can install its own copy, or use one you already have.</p>
          <Field label="Custom SteamCMD path" hint={<>Leave empty to use the panel's copy: <code>{s.steamcmdResolved}</code></>}>
            <input value={s.steamcmdPath} onChange={(e) => setS({ ...s, steamcmdPath: e.target.value })} placeholder="/usr/games/steamcmd" />
          </Field>
          <div className="row gap-s">
            <ActionButton kind="primary" action={async () => { await api('/settings', { method: 'PUT', body: s }); await load(); }} ok="Saved">Save</ActionButton>
            <ActionButton action={() => api('/steamcmd/install', { body: {} })} ok="Installing SteamCMD – see Tasks">{s.steamcmdInstalled ? 'Reinstall SteamCMD' : 'Install SteamCMD'}</ActionButton>
          </div>
          {meta?.platform === 'linux' && <p className="hint">On 64-bit Linux SteamCMD needs 32-bit libraries, e.g. <code>sudo apt install lib32gcc-s1</code>.</p>}
        </Card>
        <Card title="Public address">
          <p className="muted">Used for the connect strings shown on each server. Leave empty to show this machine's hostname.</p>
          <Field label="Public IP or hostname"><input value={s.publicIp} onChange={(e) => setS({ ...s, publicIp: e.target.value })} placeholder="203.0.113.10 or play.example.com" /></Field>
          <ActionButton kind="primary" action={async () => { await api('/settings', { method: 'PUT', body: s }); await load(); }} ok="Saved">Save</ActionButton>
        </Card>
        <Card title="Admin password">
          <Field label="Current password"><input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" /></Field>
          <Field label="New password" hint="At least 8 characters. Signs out every other session."><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
          <Field label="Confirm new password"><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></Field>
          <ActionButton kind="primary" disabled={!pw || pw !== pw2} action={async () => {
            const { token } = await api('/auth/password', { body: { current: cur, password: pw } });
            auth.set(token); setCur(''); setPw(''); setPw2('');
          }} ok="Password changed">Change password</ActionButton>
        </Card>
      </div>
    </div>
  );
}
