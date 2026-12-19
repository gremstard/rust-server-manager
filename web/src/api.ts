export type OptionValue = string | number | boolean;

export interface OptionDef {
  key: string; label: string; group: string; type: string; default: OptionValue; description?: string;
  choices?: { value: string; label: string }[]; min?: number; max?: number; step?: number; managed?: boolean;
}
export interface Meta {
  options: OptionDef[];
  groups: { id: string; label: string; description: string }[];
  tags: Record<'gamemode' | 'wipe' | 'region', { value: string; label: string }[]>;
  maps: { value: string; label: string }[];
  presets: Record<string, { label: string; description: string }>;
  frameworks: Record<string, { label: string; url: string }>;
  platform: string; mock: boolean; serversDir: string; version: string;
}
export interface Schedule { id: string; cron: string; action: string; payload?: string; warnMinutes?: number; enabled: boolean }
export interface ServerInfo { Hostname?: string; MaxPlayers?: number; Players?: number; Queued?: number; Joining?: number; EntityCount?: number; Uptime?: number; Map?: string; Framerate?: number; Memory?: number; NetworkIn?: number; NetworkOut?: number }
export interface Runtime { state: string; detail: string; running: boolean; pid: number | null; startedAt: number | null; rcon: boolean; info: ServerInfo | null; countdown: boolean }
export interface Server {
  id: string; name: string; createdAt: string; installDir: string; branch: string; framework: 'vanilla' | 'oxide' | 'carbon';
  options: Record<string, OptionValue>; customConvars: { key: string; value: string }[]; extraArgs: string;
  autoRestart: boolean; updateOnStart: boolean; reinstallFrameworkOnUpdate: boolean; randomizeSeedOnWipe: boolean; backupRetention: number;
  schedules: Schedule[]; installed: boolean; buildId?: string; lastWipe?: string; lastUpdate?: string;
  runtime: Runtime; nextRuns: Record<string, string | null>; commandLine?: string;
}
export interface Job { id: string; serverId?: string; title: string; status: 'running' | 'success' | 'error'; progress?: number; log: string[]; error?: string; startedAt: number; endedAt?: number }

const TOKEN_KEY = 'rsm.token';
export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set(t: string | null) { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); },
};

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (res.status === 401 && !path.startsWith('/auth/')) { auth.set(null); location.reload(); }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? res.statusText);
  return data as T;
}

/** Authenticated download link (token in query, since <a href> can't send headers). */
export const downloadUrl = (path: string) => `/api${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(auth.token ?? '')}`;

// ---------------- live socket ----------------

type Listener = (ev: any) => void;
const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let subscribed: string | null = null;

export function connectSocket() {
  if (socket || !auth.token) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(auth.token)}`);
  socket = ws;
  ws.onopen = () => { if (subscribed) ws.send(JSON.stringify({ subscribe: subscribed })); for (const l of listeners) l({ type: 'connected' }); };
  ws.onmessage = (m) => { const ev = JSON.parse(m.data); for (const l of listeners) l(ev); };
  ws.onclose = () => { socket = null; for (const l of listeners) l({ type: 'disconnected' }); setTimeout(connectSocket, 2000); };
}

export function onSocket(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }
export function subscribeServer(id: string | null) {
  subscribed = id;
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ subscribe: id }));
}

// ---------------- formatting ----------------

export const fmtBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`;
};
export const fmtDuration = (s: number) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${Math.floor(s % 60)}s`;
};
export const fmtDate = (s?: string | number | null) => (s ? new Date(s).toLocaleString() : '—');
export const fmtAgo = (s?: string | null) => {
  if (!s) return 'never';
  const d = (Date.now() - new Date(s).getTime()) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return `${Math.floor(d / 86400)} days ago`;
};
