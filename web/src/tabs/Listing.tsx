import { useState } from 'react';
import { useApp } from '../store';
import { Button, Card, Field, OptionInput } from '../components';
import type { TabProps } from '../pages/ServerPage';
import { useServerForm } from './useServerForm';
import { RestartNotice } from './Config';

function TagPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { meta } = useApp();
  const tags = value.split(',').map((t) => t.trim()).filter(Boolean);
  const toggle = (t: string, exclusiveGroup?: string[]) => {
    let next = tags.includes(t) ? tags.filter((x) => x !== t) : [...tags.filter((x) => !exclusiveGroup?.includes(x)), t];
    onChange(next.join(','));
  };
  if (!meta) return null;
  const known = new Set([...meta.tags.gamemode, ...meta.tags.wipe, ...meta.tags.region].map((t) => t.value));
  const custom = tags.filter((t) => !known.has(t));
  return (
    <div className="stack-s">
      {(['gamemode', 'wipe', 'region'] as const).map((group) => (
        <div key={group}>
          <div className="muted small">{{ gamemode: 'Game mode', wipe: 'Wipe schedule (pick one)', region: 'Region (pick one)' }[group]}</div>
          <div className="chips">
            {meta.tags[group].map((t) => (
              <button type="button" key={t.value} className={`chip${tags.includes(t.value) ? ' on' : ''}`}
                onClick={() => toggle(t.value, group === 'gamemode' ? undefined : meta.tags[group].map((x) => x.value))}>{t.label}</button>
            ))}
          </div>
        </div>
      ))}
      {custom.length > 0 && <div className="muted small">Other tags: {custom.join(', ')}</div>}
      <input value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Preview({ get }: { get: (k: string) => any }) {
  const [headerOk, setHeaderOk] = useState<null | string>(null);
  const desc = String(get('server.description') ?? '');
  const tags = String(get('server.tags') ?? '').split(',').filter(Boolean);
  return (
    <div className="listing-preview">
      <div className="lp-header">
        {get('server.headerimage') ? (
          <img src={String(get('server.headerimage'))} alt="" onLoad={(e) => {
            const i = e.currentTarget; setHeaderOk(i.naturalWidth === 512 && i.naturalHeight === 256 ? null : `Image is ${i.naturalWidth}×${i.naturalHeight}; 512×256 is recommended.`);
          }} onError={() => setHeaderOk('Header image failed to load.')} />
        ) : <div className="lp-noimg">No header image</div>}
      </div>
      <div className="lp-body">
        <div className="row gap-s">
          {get('server.logoimage') && <img className="lp-logo" src={String(get('server.logoimage'))} alt="" />}
          <h3>{String(get('server.hostname') ?? '')}</h3>
        </div>
        <div className="chips">{tags.map((t) => <span key={t} className="chip on small">{t}</span>)}</div>
        <div className="lp-desc">{desc.split('\n').map((l, i) => <p key={i}>{l || '\u00a0'}</p>)}</div>
        <div className="row gap-s">
          <span className="lp-btn">Join server</span>
          {get('server.url') && <a className="lp-btn ghost" href={String(get('server.url'))} target="_blank" rel="noreferrer">Visit website</a>}
        </div>
      </div>
      {headerOk && <div className="hint warn-text">{headerOk}</div>}
    </div>
  );
}

export function Listing({ server, reload }: TabProps) {
  const { meta } = useApp();
  const form = useServerForm(server, reload);
  if (!meta) return null;
  const listing = meta.options.filter((o) => o.group === 'listing');
  const hostname = String(form.value('server.hostname') ?? '');
  const checks = [
    { ok: hostname.length > 0 && hostname.length <= 64, text: `Server name is ${hostname.length} characters (keep it under 64).` },
    { ok: form.value('server.secure') !== false, text: 'Easy Anti-Cheat is on – servers without it are hidden by most browser filters.' },
    { ok: String(form.value('server.tags') ?? '').length > 0, text: 'Has browser tags so players can filter for it.' },
    { ok: !!form.value('server.headerimage'), text: 'Has a header image.' },
    { ok: !!form.value('server.description'), text: 'Has a description.' },
  ];
  return (
    <div className="stack">
      <RestartNotice keys={form.needsRestart} serverId={server.id} onDone={form.clearRestart} />
      <div className="grid-2 align-start">
        <Card title="Server browser listing">
          <p className="muted small mb">Name, description, images and tags are pushed to a running server immediately – no restart needed.</p>
          {listing.map((o) => (
            <Field key={o.key} label={<>{o.label} <code className="convar">{o.key}</code></>} hint={o.description} wide>
              {o.type === 'tags'
                ? <TagPicker value={String(form.value(o.key) ?? '')} onChange={(v) => form.set(o.key, v)} />
                : <OptionInput def={o} value={form.value(o.key)} onChange={(v) => form.set(o.key, v)} />}
            </Field>
          ))}
          <div className="row gap-s">
            <Button kind="primary" disabled={!form.dirty} busy={form.saving} onClick={() => form.save()}>Save listing</Button>
            <Button kind="ghost" disabled={!form.dirty} onClick={form.reset}>Discard</Button>
          </div>
        </Card>
        <div className="stack">
          <Card title="Preview"><Preview get={form.value} /></Card>
          <Card title="Being found">
            <ul className="checklist">{checks.map((c, i) => <li key={i} className={c.ok ? 'ok' : 'bad'}>{c.text}</li>)}</ul>
            <h4>Ports to open in your firewall / router</h4>
            <table className="table compact">
              <tbody>
                <tr><td>Game</td><td><code>{String(server.options['server.port'])}</code></td><td>UDP</td><td>Required</td></tr>
                <tr><td>Query (server browser)</td><td><code>{String(server.options['server.queryport'])}</code></td><td>UDP</td><td>Required to be listed</td></tr>
                <tr><td>Rust+ companion</td><td><code>{String(server.options['app.port'])}</code></td><td>TCP</td><td>Optional</td></tr>
                <tr><td>RCON</td><td><code>{String(server.options['rcon.port'])}</code></td><td>TCP</td><td>Keep closed unless you use external RCON tools</td></tr>
              </tbody>
            </table>
            <p className="hint">New servers can take a few minutes to show up in the in-game browser. Blocking the query port usually keeps a server out of the browser while players can still join with <code>client.connect</code>.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
