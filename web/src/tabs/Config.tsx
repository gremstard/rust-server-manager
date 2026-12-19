import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Card, Field, OptionInput, Toggle } from '../components';
import type { TabProps } from '../pages/ServerPage';
import { useServerForm } from './useServerForm';

export function RestartNotice({ keys, serverId, onDone }: { keys: string[]; serverId: string; onDone: () => void }) {
  if (!keys.length) return null;
  return (
    <div className="notice warn row between">
      <span>Restart the server to apply: {keys.join(', ')}</span>
      <ActionButton small kind="primary" action={async () => { await api(`/servers/${serverId}/restart`, { body: {} }); onDone(); }}>Restart now</ActionButton>
    </div>
  );
}

export function ConfigTab({ server, reload }: TabProps) {
  const { meta } = useApp();
  const form = useServerForm(server, reload);
  const [custom, setCustom] = useState(server.customConvars);
  const [extraArgs, setExtraArgs] = useState(server.extraArgs);
  const [name, setName] = useState(server.name);
  const [branch, setBranch] = useState(server.branch);
  const [flags, setFlags] = useState({ reinstallFrameworkOnUpdate: server.reinstallFrameworkOnUpdate });
  useEffect(() => { setCustom(server.customConvars); setExtraArgs(server.extraArgs); setName(server.name); setBranch(server.branch); }, [server.id]);
  if (!meta) return null;

  const otherDirty = JSON.stringify(custom) !== JSON.stringify(server.customConvars) || extraArgs !== server.extraArgs || name !== server.name
    || branch !== server.branch || flags.reinstallFrameworkOnUpdate !== server.reinstallFrameworkOnUpdate;
  const dirty = form.dirty || otherDirty;
  const save = () => form.save({ customConvars: custom, extraArgs, name, branch, ...flags });

  return (
    <div className="stack">
      <RestartNotice keys={form.needsRestart} serverId={server.id} onDone={form.clearRestart} />
      <Card title="General">
        <div className="form-grid">
          <Field label="Panel name" hint="Only shown in this panel."><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Steam branch" hint={branch !== server.branch ? 'Run "Update server" after saving to switch branches.' : 'public, staging, aux01…'}>
            <input value={branch} onChange={(e) => setBranch(e.target.value)} list="branches" />
            <datalist id="branches"><option value="public" /><option value="staging" /><option value="aux01" /><option value="aux02" /><option value="aux03" /></datalist>
          </Field>
          <Field label="Mod framework after updates" hint="Steam updates overwrite Oxide/Carbon files.">
            <Toggle checked={flags.reinstallFrameworkOnUpdate} onChange={(v) => setFlags({ ...flags, reinstallFrameworkOnUpdate: v })} label="Re-install automatically" />
          </Field>
        </div>
      </Card>

      {meta.groups.filter((g) => g.id !== 'listing').map((g) => (
        <Card key={g.id} title={g.label}>
          <p className="muted small mb">{g.description}</p>
          <div className="form-grid">
            {meta.options.filter((o) => o.group === g.id).map((o) => (
              <Field key={o.key} label={<>{o.label} <code className="convar">{o.key}</code>{o.key in server.options && form.value(o.key) !== server.options[o.key] ? <span className="changed">•</span> : null}</>} hint={o.description}>
                <OptionInput def={o} value={form.value(o.key)} onChange={(v) => form.set(o.key, v)} />
              </Field>
            ))}
          </div>
        </Card>
      ))}

      <Card title="Custom convars" actions={<Button small onClick={() => setCustom([...custom, { key: '', value: '' }])}>+ Add</Button>}>
        <p className="muted small mb">Any other Rust or plugin convar, passed as <code>+key value</code> on the command line. For example <code>server.pvp</code>, <code>spawn.min_rate</code>, <code>bradley.enabled</code> or <code>nametags.enabled</code>.</p>
        {!custom.length && <div className="muted small">None.</div>}
        {custom.map((c, i) => (
          <div key={i} className="row gap-s mb">
            <input placeholder="convar.name" value={c.key} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} style={{ maxWidth: 280 }} />
            <input placeholder="value" value={c.value} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} className="grow" />
            <Button small kind="ghost" onClick={() => setCustom(custom.filter((_, j) => j !== i))}>Remove</Button>
          </div>
        ))}
      </Card>

      <Card title="Extra launch arguments">
        <Field label="Appended to the command line" hint="Advanced. Example: -disable-server-occlusion">
          <input value={extraArgs} onChange={(e) => setExtraArgs(e.target.value)} placeholder="" />
        </Field>
        <p className="hint">Settings in <code>server/{String(server.options['server.identity'])}/cfg/server.cfg</code> are also loaded at startup – edit it from the Files tab.</p>
      </Card>

      <div className={`savebar${dirty ? ' show' : ''}`}>
        <span>You have unsaved changes</span>
        <Button kind="ghost" onClick={() => { form.reset(); setCustom(server.customConvars); setExtraArgs(server.extraArgs); setName(server.name); setBranch(server.branch); setFlags({ reinstallFrameworkOnUpdate: server.reinstallFrameworkOnUpdate }); }}>Discard</Button>
        <Button kind="primary" busy={form.saving} onClick={save}>Save changes</Button>
      </div>
    </div>
  );
}
