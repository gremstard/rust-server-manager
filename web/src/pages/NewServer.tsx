import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Server } from '../api';
import { useApp } from '../store';
import { Button, Field, Modal } from '../components';

export function NewServerModal({ onClose }: { onClose: () => void }) {
  const { meta, run, refreshServers } = useApp();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [preset, setPreset] = useState('vanilla');
  const [level, setLevel] = useState('Procedural Map');
  const [worldsize, setWorldsize] = useState(3500);
  const [maxplayers, setMaxplayers] = useState(100);
  const [branch, setBranch] = useState('public');
  const [framework, setFramework] = useState('vanilla');
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [existingDir, setExistingDir] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    const res = await run(() => api<{ server: Server }>('/servers', {
      body: {
        name, preset, branch, framework,
        existingDir: mode === 'existing' ? existingDir : undefined,
        options: { 'server.level': level, 'server.worldsize': worldsize, 'server.maxplayers': maxplayers },
      },
    }), mode === 'new' ? 'Server created – downloading files' : 'Server imported');
    setBusy(false);
    if (res) { await refreshServers(); onClose(); nav(`/servers/${res.server.id}`); }
  };

  return (
    <Modal title="New server" onClose={onClose} wide footer={<>
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <Button kind="primary" busy={busy} disabled={!name.trim() || (mode === 'existing' && !existingDir.trim())} onClick={create}>{mode === 'new' ? 'Create & install' : 'Import server'}</Button>
    </>}>
      <div className="seg">
        <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>Fresh install</button>
        <button className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>Import existing install</button>
      </div>
      <div className="form-grid">
        <Field label="Server name" hint="Also used as the name in the in-game browser. You can change it later." wide>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. EU Monthly | Vanilla | 2x" />
        </Field>
        {mode === 'existing' && (
          <Field label="Existing install folder" hint="Folder that contains RustDedicated. Saves and plugins are kept." wide>
            <input value={existingDir} onChange={(e) => setExistingDir(e.target.value)} placeholder="/home/rust/server" />
          </Field>
        )}
      </div>
      <h4>Starting point</h4>
      <div className="preset-grid">
        {Object.entries(meta?.presets ?? {}).map(([k, p]) => (
          <button key={k} className={`preset${preset === k ? ' on' : ''}`} onClick={() => setPreset(k)}>
            <strong>{p.label}</strong><small>{p.description}</small>
          </button>
        ))}
      </div>
      <div className="form-grid">
        <Field label="Map"><select value={level} onChange={(e) => setLevel(e.target.value)}>{meta?.maps.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></Field>
        <Field label="World size" hint="1000–6000"><input type="number" min={1000} max={6000} step={250} value={worldsize} onChange={(e) => setWorldsize(Number(e.target.value))} /></Field>
        <Field label="Max players"><input type="number" min={1} max={1000} value={maxplayers} onChange={(e) => setMaxplayers(Number(e.target.value))} /></Field>
        <Field label="Steam branch" hint="public = normal release. staging = test branch.">
          <select value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="public">public</option><option value="staging">staging</option><option value="aux01">aux01</option><option value="aux02">aux02</option>
          </select>
        </Field>
        <Field label="Mod framework" hint="Install a plugin framework right after the server files.">
          <select value={framework} onChange={(e) => setFramework(e.target.value)}>
            <option value="vanilla">None (vanilla)</option><option value="oxide">Oxide / uMod</option><option value="carbon">Carbon</option>
          </select>
        </Field>
      </div>
      <p className="muted small">Ports, an RCON password and a random map seed are generated automatically. {mode === 'new' && 'The first download is about 10 GB.'}</p>
    </Modal>
  );
}
