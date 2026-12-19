import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, connectSocket, onSocket, type Job, type Meta, type Server } from './api';

interface Toast { id: number; kind: 'ok' | 'error' | 'info'; text: string }
interface Ctx {
  meta: Meta | null;
  servers: Server[];
  jobs: Job[];
  connected: boolean;
  refreshServers: () => Promise<void>;
  toast: (text: string, kind?: Toast['kind']) => void;
  toasts: Toast[];
  run: <T>(fn: () => Promise<T>, okText?: string) => Promise<T | undefined>;
}

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [servers, setServers] = useState<Server[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [connected, setConnected] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToast = useRef(1);
  const pending = useRef<number | null>(null);

  const refreshServers = useCallback(async () => { setServers(await api<Server[]>('/servers')); }, []);
  const refreshSoon = useCallback(() => {
    if (pending.current) return;
    pending.current = window.setTimeout(() => { pending.current = null; refreshServers().catch(() => {}); }, 150);
  }, [refreshServers]);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = nextToast.current++;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);

  const run = useCallback(async <T,>(fn: () => Promise<T>, okText?: string) => {
    try { const r = await fn(); if (okText) toast(okText, 'ok'); return r; }
    catch (e: any) { toast(e.message ?? String(e), 'error'); return undefined; }
  }, [toast]);

  useEffect(() => {
    api<Meta>('/meta').then(setMeta);
    refreshServers();
    api<Job[]>('/jobs').then(setJobs);
    connectSocket();
    return onSocket((ev) => {
      switch (ev.type) {
        case 'connected': setConnected(true); refreshSoon(); break;
        case 'disconnected': setConnected(false); break;
        case 'servers': refreshSoon(); break;
        case 'state':
          setServers((list) => list.map((s) => s.id === ev.serverId ? { ...s, runtime: { ...s.runtime, state: ev.state, detail: ev.detail ?? '', running: ['starting', 'running', 'stopping'].includes(ev.state) || (s.runtime.running && ev.state === 'busy') } } : s));
          refreshSoon();
          break;
        case 'stats':
          setServers((list) => list.map((s) => s.id === ev.serverId ? { ...s, runtime: { ...s.runtime, info: ev.stats.info } } : s));
          break;
        case 'job':
          setJobs((list) => {
            const i = list.findIndex((j) => j.id === ev.job.id);
            if (i < 0) return [ev.job, ...list].slice(0, 50);
            const copy = [...list]; copy[i] = ev.job; return copy;
          });
          if (ev.job.status !== 'running') {
            refreshSoon();
            toast(`${ev.job.title}: ${ev.job.status === 'success' ? 'done' : ev.job.error ?? 'failed'}`, ev.job.status === 'success' ? 'ok' : 'error');
          }
          break;
      }
    });
  }, [refreshServers, refreshSoon, toast]);

  const value = useMemo(() => ({ meta, servers, jobs, connected, refreshServers, toast, toasts, run }), [meta, servers, jobs, connected, refreshServers, toast, toasts, run]);
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
