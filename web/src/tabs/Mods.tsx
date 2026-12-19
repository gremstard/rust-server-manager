import { useEffect, useRef, useState } from 'react';
import { api, fmtBytes, fmtDate } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Card, CodeEditor, Empty, Modal, Toggle } from '../components';
import type { TabProps } from '../pages/ServerPage';

interface Plugin { name: string; file: string; title?: string; author?: string; version?: string; description?: string; enabled: boolean; size: number; modified: string; hasConfig: boolean }
interface UmodPlugin { name: string; title: string; description: string; author: string; version: string; downloads: number; downloadUrl: string; url: string; iconUrl?: string }

export function Mods({ server }: TabProps) {
  const { meta, run, jobs } = useApp();
  const id = server.id;
  const [data, setData] = useState<{ framework: string; plugins: Plugin[] } | null>(null);
  const [edit, setEdit] = useState<{ name: string; kind: 'source' | 'config'; content: string; isNew?: boolean } | null>(null);
  const [updates, setUpdates] = useState<Record<string, string | null> | null>(null);
  const [url, setUrl] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const load = () => api(`/servers/${id}/mods`).then(setData);
  const jobRunning = jobs.some((j) => j.serverId === id && j.status === 'running');
  useEffect(() => { load(); }, [id, server.framework, jobRunning]);
  if (!data || !meta) return null;

  const fw = data.framework;
  const installed = new Map(data.plugins.map((p) => [p.name.toLowerCase(), p]));

  const upload = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      if (!f.name.endsWith('.cs')) { await run(async () => { throw new Error(`${f.name} is not a .cs plugin`); }); continue; }
      await run(async () => api(`/servers/${id}/plugins`, { body: { filename: f.name, content: await f.text() } }), `Installed ${f.name}`);
    }
    load();
  };

  return (
    <div className="stack">
      <Card title="Mod framework">
        <div className="fw-grid">
          {(['vanilla', 'oxide', 'carbon'] as const).map((k) => (
            <div key={k} className={`fw${fw === k ? ' on' : ''}`}>
              <strong>{k === 'vanilla' ? 'Vanilla' : meta.frameworks[k].label}</strong>
              <small className="muted">{{ vanilla: 'No plugins. Listed in the Community tab rather than Modded.', oxide: 'The classic uMod framework. Thousands of plugins on umod.org.', carbon: 'Fast, modern framework that runs most Oxide plugins.' }[k]}</small>
              {fw === k ? <span className="badge job-success">Installed</span> : (
                <ActionButton small kind={k === 'vanilla' ? 'ghost' : 'primary'} disabled={!server.installed || jobRunning}
                  confirm={k === 'vanilla' ? 'Remove the mod framework? Plugins and their configs are kept on disk. The server will be validated with Steam.' : fw !== 'vanilla' ? `Remove ${fw} first.` : server.runtime.running ? 'The server will be stopped while installing and started again afterwards.' : undefined}
                  action={() => (fw !== 'vanilla' && k !== 'vanilla' ? Promise.reject(new Error(`Uninstall ${fw} first`)) : api(`/servers/${id}/mods/framework`, { body: { framework: k } }))}>
                  {k === 'vanilla' ? 'Uninstall mods' : `Install ${meta.frameworks[k].label}`}
                </ActionButton>
              )}
            </div>
          ))}
        </div>
        {fw !== 'vanilla' && <p className="hint">Steam updates overwrite framework files. {server.reinstallFrameworkOnUpdate ? 'This panel re-installs it automatically after each update.' : 'Automatic re-install is off (Configuration tab).'}</p>}
      </Card>

      {fw === 'vanilla' ? (
        <Empty title="No mod framework installed">Install Oxide or Carbon above to add plugins.</Empty>
      ) : (<>
        <Card title={`Installed plugins (${data.plugins.length})`} actions={<>
          <ActionButton small kind="ghost" action={async () => setUpdates(await api(`/servers/${id}/plugins/updates`))}>Check uMod for updates</ActionButton>
          <Button small onClick={() => fileInput.current?.click()}>Upload .cs</Button>
          <Button small onClick={() => setEdit({ name: '', kind: 'source', isNew: true, content: TEMPLATE })}>New plugin</Button>
        </>}>
          <input ref={fileInput} type="file" accept=".cs" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
          <form className="row gap-s mb" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => api(`/servers/${id}/plugins`, { body: { url } }), 'Plugin installed'); if (r) { setUrl(''); load(); } }}>
            <input className="grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Install from URL – e.g. https://umod.org/plugins/Kits.cs or a raw GitHub link" />
            <Button type="submit" disabled={!url}>Install from URL</Button>
          </form>
          <div className="dropzone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files); }}>
            {!data.plugins.length ? <div className="muted">Drop .cs plugin files here, or browse uMod below.</div> : (
              <table className="table">
                <thead><tr><th>On</th><th>Plugin</th><th>Version</th><th>Size</th><th>Modified</th><th></th></tr></thead>
                <tbody>
                  {data.plugins.map((p) => {
                    const latest = updates?.[p.name];
                    const outdated = latest && p.version && latest !== p.version;
                    return (
                      <tr key={p.name} className={p.enabled ? '' : 'dim'}>
                        <td><Toggle checked={p.enabled} onChange={async (v) => { await run(() => api(`/servers/${id}/plugins/${p.name}/toggle`, { body: { enabled: v } })); load(); }} /></td>
                        <td><strong>{p.title ?? p.name}</strong> <span className="muted small">by {p.author ?? '?'}</span><div className="muted small">{p.description}</div></td>
                        <td>{p.version ?? '?'}{outdated && <div><span className="badge state-busy">v{latest} available</span></div>}</td>
                        <td>{fmtBytes(p.size)}</td>
                        <td className="small">{fmtDate(p.modified)}</td>
                        <td className="actions">
                          {outdated && <ActionButton small kind="primary" action={async () => { await api(`/servers/${id}/plugins`, { body: { url: `https://umod.org/plugins/${p.name}.cs` } }); load(); }} ok="Updated">Update</ActionButton>}
                          <ActionButton small kind="ghost" action={async () => { const r = await api(`/servers/${id}/plugins/${p.name}/config`); setEdit({ name: p.name, kind: 'config', content: r.exists ? r.content : '{\n}\n' }); }}>Config</ActionButton>
                          <ActionButton small kind="ghost" action={async () => { const r = await api(`/servers/${id}/plugins/${p.name}`); setEdit({ name: p.name, kind: 'source', content: r.source }); }}>Source</ActionButton>
                          {server.runtime.rcon && p.enabled && <ActionButton small kind="ghost" action={() => api(`/servers/${id}/plugins/${p.name}/reload`, { body: {} })} ok="Reloaded">Reload</ActionButton>}
                          <ActionButton small kind="danger" confirm={`Delete ${p.name}? Its config file is deleted too; its data folder is kept.`} action={async () => { await api(`/servers/${id}/plugins/${p.name}?config=1`, { method: 'DELETE' }); load(); }}>Delete</ActionButton>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </Card>
        <UmodBrowser serverId={id} installed={installed} onInstalled={load} />
      </>)}

      {edit && <EditorModal serverId={id} edit={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function EditorModal({ serverId, edit, onClose, onSaved }: { serverId: string; edit: { name: string; kind: 'source' | 'config'; content: string; isNew?: boolean }; onClose: () => void; onSaved: () => void }) {
  const [content, setContent] = useState(edit.content);
  const [name, setName] = useState(edit.name);
  let jsonError = '';
  if (edit.kind === 'config') { try { JSON.parse(content); } catch (e: any) { jsonError = e.message; } }
  const save = async () => {
    if (edit.isNew) await api(`/servers/${serverId}/plugins`, { body: { filename: `${name}.cs`, content } });
    else if (edit.kind === 'source') await api(`/servers/${serverId}/plugins/${name}`, { method: 'PUT', body: { source: content } });
    else await api(`/servers/${serverId}/plugins/${name}/config`, { method: 'PUT', body: { content } });
    onSaved();
  };
  return (
    <Modal wide title={edit.isNew ? 'New plugin' : `${name} – ${edit.kind === 'config' ? 'configuration' : 'source'}`} onClose={onClose} footer={<>
      {jsonError && <span className="error small grow">{jsonError}</span>}
      {edit.kind === 'config' && !jsonError && <Button kind="ghost" onClick={() => setContent(JSON.stringify(JSON.parse(content), null, 2))}>Format JSON</Button>}
      <Button kind="ghost" onClick={onClose}>Cancel</Button>
      <ActionButton kind="primary" disabled={!!jsonError || (edit.isNew && !/^\w+$/.test(name))} action={save} ok="Saved – plugin reloaded">Save</ActionButton>
    </>}>
      {edit.isNew && <input className="mb" placeholder="PluginName (letters, digits, _) – must match the class name" value={name} onChange={(e) => setName(e.target.value)} />}
      <CodeEditor value={content} onChange={setContent} rows={28} />
    </Modal>
  );
}

function UmodBrowser({ serverId, installed, onInstalled }: { serverId: string; installed: Map<string, Plugin>; onInstalled: () => void }) {
  const { run } = useApp();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('downloads');
  const [page, setPage] = useState(1);
  const [res, setRes] = useState<{ plugins: UmodPlugin[]; lastPage: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const search = async (p = 1) => {
    setLoading(true); setError('');
    try { setRes(await api(`/umod/search?q=${encodeURIComponent(q)}&page=${p}&sort=${sort}`)); setPage(p); }
    catch (e: any) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { search(1); }, [sort]);
  return (
    <Card title="Browse uMod plugins">
      <form className="row gap-s mb" onSubmit={(e) => { e.preventDefault(); search(1); }}>
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search plugins – kits, teleport, clans, gather…" />
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: 'auto' }}>
          <option value="downloads">Most downloaded</option><option value="latest_release_at">Recently updated</option><option value="title">Name</option>
        </select>
        <Button type="submit" busy={loading}>Search</Button>
      </form>
      {error && <div className="notice warn">{error}</div>}
      {res && (<>
        <div className="umod-grid">
          {res.plugins.map((p) => {
            const have = installed.get(p.name.toLowerCase());
            return (
              <div key={p.name} className="umod">
                <div className="row gap-s">
                  {p.iconUrl ? <img src={p.iconUrl} alt="" className="umod-icon" /> : <div className="umod-icon ph">{p.title[0]}</div>}
                  <div className="grow"><a href={p.url} target="_blank" rel="noreferrer"><strong>{p.title}</strong></a><div className="muted small">by {p.author} · v{p.version} · {p.downloads.toLocaleString()} downloads</div></div>
                </div>
                <p className="small">{p.description}</p>
                {have ? <span className="badge job-success">Installed{have.version ? ` v${have.version}` : ''}</span>
                  : <ActionButton small kind="primary" action={async () => { await api(`/servers/${serverId}/plugins`, { body: { url: p.downloadUrl } }); onInstalled(); }} ok={`${p.title} installed`}>Install</ActionButton>}
              </div>
            );
          })}
        </div>
        {!res.plugins.length && <div className="muted">No plugins found.</div>}
        <div className="row gap-s mt center">
          <Button small disabled={page <= 1} onClick={() => search(page - 1)}>← Prev</Button>
          <span className="small muted">Page {page} of {res.lastPage} · {res.total.toLocaleString()} plugins</span>
          <Button small disabled={page >= res.lastPage} onClick={() => run(() => search(page + 1))}>Next →</Button>
        </div>
      </>)}
    </Card>
  );
}

const TEMPLATE = `namespace Oxide.Plugins
{
    [Info("My Plugin", "You", "1.0.0")]
    [Description("Describe what it does")]
    class MyPlugin : RustPlugin
    {
        void OnPlayerConnected(BasePlayer player)
        {
            PrintToChat($"{player.displayName} joined the server!");
        }
    }
}
`;
