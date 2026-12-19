import { useEffect, useState } from 'react';
import { api, downloadUrl, fmtBytes, fmtDate } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Card, CodeEditor, Modal } from '../components';
import type { TabProps } from '../pages/ServerPage';

interface Entry { name: string; dir: boolean; size: number; modified: string; editable: boolean }

export function Files({ server }: TabProps) {
  const { run } = useApp();
  const id = server.id;
  const identity = String(server.options['server.identity'] ?? 'main');
  const cfgDir = `server/${identity}/cfg`;
  const [path, setPath] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ path: string; content: string; original: string } | null>(null);

  const load = async (p = path) => {
    setError('');
    try { const r = await api(`/servers/${id}/files?path=${encodeURIComponent(p)}`); setEntries(r.entries); setPath(r.path); }
    catch (e: any) { setError(e.message); setEntries([]); }
  };
  useEffect(() => { load(''); }, [id]);

  const open = async (rel: string, createIfMissing = false) => {
    try {
      const r = await api(`/servers/${id}/files?path=${encodeURIComponent(rel)}`);
      if (r.type === 'dir') { setEntries(r.entries); setPath(r.path); return; }
      setEditing({ path: r.path, content: r.content, original: r.content });
    } catch (e: any) {
      if (createIfMissing && e.status === 404) setEditing({ path: rel, content: '', original: '' });
      else run(async () => { throw e; });
    }
  };

  const crumbs = path ? path.split('/') : [];
  return (
    <div className="stack">
      <Card title="Config files">
        <p className="muted small mb">Rust reads <code>server.cfg</code> at every startup – put any convar there, one per line (e.g. <code>server.pvp false</code>). Launch options from the Configuration tab are applied first.</p>
        <div className="row gap-s wrap">
          <Button onClick={() => open(`${cfgDir}/server.cfg`, true)}>server.cfg</Button>
          <Button onClick={() => open(`${cfgDir}/users.cfg`, true)}>users.cfg</Button>
          <Button onClick={() => open(`${cfgDir}/bans.cfg`, true)}>bans.cfg</Button>
          <Button kind="ghost" onClick={() => load(cfgDir)}>Open cfg folder</Button>
          <Button kind="ghost" onClick={() => load('logs')}>Logs folder</Button>
          {server.framework !== 'vanilla' && <Button kind="ghost" onClick={() => load(server.framework === 'oxide' ? 'oxide/config' : 'carbon/configs')}>Plugin configs</Button>}
        </div>
      </Card>
      <Card title="File browser" actions={<>
        <Button small kind="ghost" onClick={() => { const n = prompt('New file name'); if (n) open(path ? `${path}/${n}` : n, true); }}>New file</Button>
        <Button small kind="ghost" onClick={async () => { const n = prompt('New folder name'); if (n) { await run(() => api(`/servers/${id}/files/mkdir`, { body: { path: path ? `${path}/${n}` : n } })); load(); } }}>New folder</Button>
      </>}>
        <div className="crumbs">
          <button className="link" onClick={() => load('')}>{server.installDir}</button>
          {crumbs.map((c, i) => <span key={i}> / <button className="link" onClick={() => load(crumbs.slice(0, i + 1).join('/'))}>{c}</button></span>)}
        </div>
        {error && <div className="notice warn">{error}</div>}
        <table className="table files">
          <thead><tr><th>Name</th><th>Size</th><th>Modified</th><th></th></tr></thead>
          <tbody>
            {path && <tr className="clickable" onClick={() => load(crumbs.slice(0, -1).join('/'))}><td colSpan={4}>📁 ..</td></tr>}
            {entries.map((e) => {
              const rel = path ? `${path}/${e.name}` : e.name;
              return (
                <tr key={e.name} className={e.dir || e.editable ? 'clickable' : ''} onClick={() => (e.dir ? load(rel) : e.editable ? open(rel) : undefined)}>
                  <td>{e.dir ? '📁' : '📄'} {e.name}</td>
                  <td>{e.dir ? '' : fmtBytes(e.size)}</td>
                  <td className="small">{fmtDate(e.modified)}</td>
                  <td className="actions" onClick={(ev) => ev.stopPropagation()}>
                    {!e.dir && <a className="btn btn-sm btn-ghost" href={downloadUrl(`/servers/${id}/files/download?path=${encodeURIComponent(rel)}`)}>Download</a>}
                    <ActionButton small kind="ghost" confirm={`Delete ${rel}${e.dir ? ' and everything inside it' : ''}?`} action={async () => { await api(`/servers/${id}/files?path=${encodeURIComponent(rel)}`, { method: 'DELETE' }); await load(); }}>Delete</ActionButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      {editing && (
        <Modal wide title={editing.path} onClose={() => { if (editing.content === editing.original || confirm('Discard changes?')) setEditing(null); }} footer={<>
          <Button kind="ghost" onClick={() => setEditing(null)}>Close</Button>
          <ActionButton kind="primary" disabled={editing.content === editing.original && editing.original !== ''} action={async () => {
            await api(`/servers/${id}/files`, { method: 'PUT', body: { path: editing.path, content: editing.content } });
            setEditing(null); load();
          }} ok="File saved">Save</ActionButton>
        </>}>
          {editing.path.endsWith('.cfg') && server.runtime.running && <div className="notice">Changes to cfg files take effect on the next restart.</div>}
          <CodeEditor value={editing.content} onChange={(c) => setEditing({ ...editing, content: c })} rows={28} />
        </Modal>
      )}
    </div>
  );
}
