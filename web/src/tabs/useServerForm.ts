import { useEffect, useMemo, useState } from 'react';
import { api, type OptionValue, type Server } from '../api';
import { useApp } from '../store';

/** Local edit buffer for a server's convars with save/reset and restart hints. */
export function useServerForm(server: Server, reload: () => Promise<void>) {
  const { run, toast } = useApp();
  const [draft, setDraft] = useState<Record<string, OptionValue>>({});
  const [saving, setSaving] = useState(false);
  const [needsRestart, setNeedsRestart] = useState<string[]>([]);
  useEffect(() => { setDraft({}); }, [server.id]);

  const value = (k: string) => (k in draft ? draft[k] : server.options[k]);
  const set = (k: string, v: OptionValue) => setDraft((d) => {
    const next = { ...d, [k]: v };
    if (server.options[k] === v) delete next[k];
    return next;
  });
  const dirty = useMemo(() => Object.keys(draft).length > 0, [draft]);

  const save = async (extra: Record<string, unknown> = {}) => {
    setSaving(true);
    const res = await run(() => api(`/servers/${server.id}`, { method: 'PUT', body: { options: draft, ...extra } }));
    setSaving(false);
    if (!res) return false;
    setDraft({});
    await reload();
    if (res.appliedLive?.length) toast(`Saved – ${res.appliedLive.length} setting(s) applied live`, 'ok');
    else toast('Saved', 'ok');
    setNeedsRestart(res.needsRestart ?? []);
    return true;
  };
  return { value, set, dirty, save, saving, reset: () => setDraft({}), needsRestart, clearRestart: () => setNeedsRestart([]) };
}
