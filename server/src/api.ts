import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { MOCK_MODE, PATHS, RUST_EXE } from './config.js';
import { db, getServer, save } from './store.js';
import { defaultOptions, MAPS, OPTION_GROUPS, OPTIONS, PRESETS, SERVER_TAGS } from './options.js';
import type { OptionValue, Schedule, ServerConfig } from './types.js';
import { manager } from './instance.js';
import { getJob, listJobs, runJob } from './jobs.js';
import { buildLaunchArgs, formatCommandLine, serverPaths } from './launch.js';
import * as ops from './operations.js';
import * as mods from './mods.js';
import { installSteamCmd, steamcmdExecutable, steamcmdInstalled } from './steamcmd.js';
import { nextRuns, syncSchedules, validateCron } from './scheduler.js';
import { readUsers, writeUsers, type UserEntry } from './usersCfg.js';
import * as auth from './auth.js';
import { HttpError, randomPassword, rmSafe, safeJoin } from './util.js';
import { emit } from './events.js';

export const api = express.Router();
api.use(express.json({ limit: '8mb' }));

const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res)).then((out) => { if (!res.headersSent) res.json(out ?? { ok: true }); }).catch(next);
};

// ---------------- Auth ----------------

api.get('/auth/status', (req, res) => {
  res.json({ setup: auth.isSetup(), authenticated: auth.validToken(auth.tokenFrom(req)) });
});

api.post('/auth/setup', wrap((req) => {
  if (auth.isSetup()) throw new HttpError(409, 'Already set up');
  auth.setPassword(String(req.body.password ?? ''));
  return { token: auth.createSession() };
}));

api.post('/auth/login', wrap((req) => {
  const ip = req.ip ?? 'unknown';
  if (!auth.loginRateLimit(ip)) throw new HttpError(429, 'Too many attempts – try again in a few minutes');
  if (!auth.checkPassword(String(req.body.password ?? ''))) { auth.loginFailed(ip); throw new HttpError(401, 'Wrong password'); }
  auth.loginOk(ip);
  return { token: auth.createSession() };
}));

api.use(auth.requireAuth);

api.post('/auth/logout', wrap((req) => { const t = auth.tokenFrom(req); if (t) auth.revoke(t); }));

api.post('/auth/password', wrap((req) => {
  if (!auth.checkPassword(String(req.body.current ?? ''))) throw new HttpError(401, 'Current password is wrong');
  auth.setPassword(String(req.body.password ?? ''));
  return { token: auth.createSession() };
}));

// ---------------- Meta & settings ----------------

api.get('/meta', (_req, res) => {
  res.json({
    options: OPTIONS, groups: OPTION_GROUPS, tags: SERVER_TAGS, maps: MAPS,
    presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, { label: v.label, description: v.description }])),
    frameworks: Object.fromEntries(Object.entries(mods.FRAMEWORKS).map(([k, v]) => [k, { label: v.label, url: v.url }])),
    platform: process.platform, mock: MOCK_MODE, serversDir: PATHS.servers, version: '1.0.0',
  });
});

api.get('/settings', (_req, res) => {
  res.json({ ...db.settings, steamcmdInstalled: steamcmdInstalled(), steamcmdResolved: steamcmdExecutable(), dataDir: path.dirname(PATHS.db) });
});

api.put('/settings', wrap((req) => {
  const { steamcmdPath, publicIp } = req.body ?? {};
  if (typeof steamcmdPath === 'string') db.settings.steamcmdPath = steamcmdPath.trim();
  if (typeof publicIp === 'string') db.settings.publicIp = publicIp.trim();
  save();
  return db.settings;
}));

api.post('/steamcmd/install', wrap(() => runJob('Install SteamCMD', undefined, installSteamCmd)));

api.get('/jobs', (req, res) => { res.json(listJobs(req.query.serverId as string | undefined)); });
api.get('/jobs/:id', (req, res) => {
  const j = getJob(String(req.params.id));
  if (!j) { res.status(404).json({ error: 'Job not found' }); return; }
  res.json(j);
});

// ---------------- Servers ----------------

function summary(cfg: ServerConfig) {
  const inst = manager.get(cfg.id);
  return { ...cfg, runtime: inst.snapshot(), nextRuns: nextRuns(cfg.id) };
}

function allocatePorts() {
  const used = new Set<number>();
  for (const s of db.servers) for (const k of ['server.port', 'server.queryport', 'rcon.port', 'app.port']) used.add(Number(s.options[k]));
  for (let k = 0; k < 200; k++) {
    const base = 28015 + k * 100;
    const ports = { 'server.port': base, 'rcon.port': base + 1, 'server.queryport': base + 2, 'app.port': base + 67 };
    if (Object.values(ports).every((p) => !used.has(p))) return ports;
  }
  throw new HttpError(500, 'No free port range found');
}

api.get('/servers', (_req, res) => { res.json(db.servers.map(summary)); });

api.post('/servers', wrap((req) => {
  const body = req.body ?? {};
  const name = String(body.name ?? '').trim();
  if (!name) throw new HttpError(400, 'Name is required');
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) + '-' + crypto.randomBytes(3).toString('hex');
  let installDir = path.join(PATHS.servers, id);
  let installed = false;
  if (body.existingDir) {
    installDir = path.resolve(String(body.existingDir));
    if (!fs.existsSync(path.join(installDir, RUST_EXE))) throw new HttpError(400, `${RUST_EXE} was not found in ${installDir}`);
    installed = true;
  }
  const preset = PRESETS[String(body.preset ?? 'vanilla')] ?? PRESETS.vanilla;
  const options: Record<string, OptionValue> = {
    ...defaultOptions(),
    ...preset.options,
    ...allocatePorts(),
    'server.hostname': name,
    'rcon.password': randomPassword(),
    'server.seed': Math.floor(Math.random() * 2147483647),
    ...(body.options ?? {}),
  };
  const cfg: ServerConfig = {
    id, name, createdAt: new Date().toISOString(), installDir,
    branch: String(body.branch ?? 'public'),
    framework: installed ? mods.detectFramework(installDir) : 'vanilla',
    options, customConvars: [], extraArgs: '',
    autoRestart: true, updateOnStart: false, reinstallFrameworkOnUpdate: true, randomizeSeedOnWipe: false,
    backupRetention: 10, schedules: [], installed,
  };
  db.servers.push(cfg);
  save();
  emit({ type: 'servers' });
  let job;
  const fw = body.framework === 'oxide' || body.framework === 'carbon' ? body.framework : undefined;
  if (!installed && body.install !== false) job = ops.startInstall(id, false, fw);
  else if (fw && installed && cfg.framework === 'vanilla') job = ops.startFrameworkInstall(id, fw);
  return { server: summary(cfg), job };
}));

function server(req: Request): ServerConfig {
  const cfg = getServer(String(req.params.id));
  if (!cfg) throw new HttpError(404, 'Server not found');
  return cfg;
}

api.get('/servers/:id', wrap((req) => {
  const cfg = server(req);
  return { ...summary(cfg), commandLine: formatCommandLine(path.join(cfg.installDir, RUST_EXE), buildLaunchArgs(cfg)) };
}));

const LIVE_KEYS = new Set([
  'server.hostname', 'server.description', 'server.url', 'server.headerimage', 'server.logoimage', 'server.tags',
  'server.maxplayers', 'decay.scale', 'decay.upkeep', 'server.radiation', 'server.stability', 'server.globalchat',
  'server.events', 'server.itemdespawn', 'server.corpsedespawn', 'craft.instant', 'ai.think', 'fps.limit',
  'server.saveinterval', 'server.idlekick', 'server.idlekickmode', 'server.idlekickadmins', 'server.pve',
  'server.respawnresetrange', 'server.maxconnectionsperip', 'server.savebackupcount',
]);

function coerce(key: string, value: unknown): OptionValue {
  const def = OPTIONS.find((o) => o.key === key);
  if (!def) return typeof value === 'boolean' || typeof value === 'number' ? value : String(value ?? '');
  if (def.type === 'boolean') return value === true || value === 'true' || value === 1 || value === '1';
  if (def.type === 'number') {
    const n = Number(value);
    if (!Number.isFinite(n)) throw new HttpError(400, `${def.label} must be a number`);
    if (def.min !== undefined && n < def.min) throw new HttpError(400, `${def.label} must be ≥ ${def.min}`);
    if (def.max !== undefined && n > def.max) throw new HttpError(400, `${def.label} must be ≤ ${def.max}`);
    return n;
  }
  const s = String(value ?? '');
  if (def.type === 'url' && s && !/^https?:\/\//i.test(s)) throw new HttpError(400, `${def.label} must start with http:// or https://`);
  if (def.type === 'select' && def.choices && s && !def.choices.some((c) => c.value === s)) throw new HttpError(400, `Invalid value for ${def.label}`);
  return s;
}

api.put('/servers/:id', wrap(async (req) => {
  const cfg = server(req);
  const b = req.body ?? {};
  const changedLive: string[] = [];
  const changedRestart: string[] = [];
  if (typeof b.name === 'string' && b.name.trim()) cfg.name = b.name.trim();
  if (typeof b.branch === 'string') cfg.branch = b.branch.trim() || 'public';
  if (b.options && typeof b.options === 'object') {
    for (const [k, v] of Object.entries(b.options)) {
      if (!/^[\w.]+$/.test(k)) throw new HttpError(400, `Invalid convar name: ${k}`);
      const val = coerce(k, v);
      if (cfg.options[k] === val) continue;
      cfg.options[k] = val;
      (LIVE_KEYS.has(k) ? changedLive : changedRestart).push(k);
    }
  }
  if (Array.isArray(b.customConvars)) {
    cfg.customConvars = b.customConvars
      .map((c: any) => ({ key: String(c.key ?? '').trim().replace(/^\+/, ''), value: String(c.value ?? '') }))
      .filter((c: any) => c.key);
    for (const c of cfg.customConvars) if (!/^[\w.]+$/.test(c.key)) throw new HttpError(400, `Invalid convar name: ${c.key}`);
  }
  if (typeof b.extraArgs === 'string') cfg.extraArgs = b.extraArgs;
  for (const k of ['autoRestart', 'updateOnStart', 'reinstallFrameworkOnUpdate', 'randomizeSeedOnWipe'] as const) {
    if (typeof b[k] === 'boolean') cfg[k] = b[k];
  }
  if (b.backupRetention !== undefined) cfg.backupRetention = Math.max(1, Math.min(500, Number(b.backupRetention) || 10));
  if (Array.isArray(b.schedules)) {
    const schedules: Schedule[] = [];
    for (const s of b.schedules) {
      const err = validateCron(String(s.cron ?? ''));
      if (err) throw new HttpError(400, `Invalid schedule "${s.cron}": ${err}`);
      schedules.push({
        id: String(s.id || crypto.randomBytes(4).toString('hex')), cron: String(s.cron), action: s.action,
        payload: s.payload ? String(s.payload) : undefined, warnMinutes: Number(s.warnMinutes) || 0, enabled: s.enabled !== false,
      });
    }
    cfg.schedules = schedules;
  }
  save();
  syncSchedules();
  emit({ type: 'servers' });
  // Push live-safe convars to a running server so listing changes show up without a restart.
  const inst = manager.get(cfg.id);
  const applied: string[] = [];
  if (inst.rcon?.connected) {
    for (const k of changedLive) {
      let v = cfg.options[k];
      if (typeof v === 'boolean') v = v ? 'true' : 'false';
      const str = String(v).replace(/\r?\n/g, '\\n').replace(/"/g, "'");
      await inst.query(`${k} "${str}"`).then(() => applied.push(k)).catch(() => {});
    }
  }
  const needsRestart = inst.running ? [...changedRestart, ...changedLive.filter((k) => !applied.includes(k))] : [];
  return { server: summary(cfg), appliedLive: applied, needsRestart };
}));

api.delete('/servers/:id', wrap(async (req) => {
  const cfg = server(req);
  const inst = manager.get(cfg.id);
  await inst.stop({ timeoutMs: 30000 });
  db.servers = db.servers.filter((s) => s.id !== cfg.id);
  manager.remove(cfg.id);
  save(true);
  syncSchedules();
  if (req.query.deleteFiles === '1') {
    if (path.resolve(cfg.installDir).startsWith(path.resolve(PATHS.servers) + path.sep)) rmSafe(cfg.installDir);
    rmSafe(path.join(PATHS.backups, cfg.id));
  }
  emit({ type: 'servers' });
}));

api.post('/servers/:id/clone', wrap((req) => {
  const src = server(req);
  const name = String(req.body?.name ?? `${src.name} (copy)`);
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) + '-' + crypto.randomBytes(3).toString('hex');
  const cfg: ServerConfig = {
    ...structuredClone(src), id, name, createdAt: new Date().toISOString(), installDir: path.join(PATHS.servers, id),
    installed: false, buildId: undefined, lastWipe: undefined, lastUpdate: undefined, framework: 'vanilla',
    schedules: src.schedules.map((s) => ({ ...s, id: crypto.randomBytes(4).toString('hex') })),
  };
  Object.assign(cfg.options, allocatePorts(), { 'server.hostname': name, 'rcon.password': randomPassword() });
  db.servers.push(cfg);
  save();
  syncSchedules();
  emit({ type: 'servers' });
  return { server: summary(cfg), job: ops.startInstall(id) };
}));

// ---- lifecycle ----

api.post('/servers/:id/start', wrap(async (req) => {
  const cfg = server(req);
  const inst = manager.get(cfg.id);
  if (cfg.updateOnStart && cfg.installed && !MOCK_MODE) {
    return { job: runJob('Update & start', cfg.id, async (ctx) => {
      inst.setState('busy', 'Updating before start');
      try { await ops.doUpdate(cfg, false, ctx); } finally { inst.refreshIdleState(); }
      await inst.start({ fromJob: true });
    }) };
  }
  await inst.start();
}));
api.post('/servers/:id/stop', wrap(async (req) => {
  const inst = manager.get(server(req).id);
  const minutes = Number(req.body?.warnMinutes ?? 0);
  if (minutes > 0) { inst.countdown(minutes, 'Shutting down', () => inst.stop()).catch(() => {}); return { scheduled: true }; }
  await inst.stop();
}));
api.post('/servers/:id/restart', wrap(async (req) => {
  const inst = manager.get(server(req).id);
  const minutes = Number(req.body?.warnMinutes ?? 0);
  if (!inst.running) { await inst.start(); return; }
  if (minutes > 0) { inst.countdown(minutes, 'Restarting', () => inst.restart()).catch(() => {}); return { scheduled: true }; }
  await inst.restart();
}));
api.post('/servers/:id/cancel-countdown', wrap((req) => { manager.get(server(req).id).cancelCountdown(); }));
api.post('/servers/:id/kill', wrap((req) => { manager.get(server(req).id).kill(); }));
api.post('/servers/:id/install', wrap((req) => ({ job: ops.startInstall(server(req).id, !!req.body?.validate) })));
api.post('/servers/:id/check-update', wrap((req) => ({ job: ops.startUpdateCheck(server(req).id) })));

api.post('/servers/:id/command', wrap(async (req) => {
  const cmd = String(req.body?.command ?? '').trim();
  if (!cmd) throw new HttpError(400, 'Command is empty');
  return { output: await manager.get(server(req).id).command(cmd) };
}));

api.get('/servers/:id/logs', wrap((req) => {
  const inst = manager.get(server(req).id);
  return { logs: inst.logs, chat: inst.chat };
}));
api.get('/servers/:id/stats', wrap((req) => {
  const inst = manager.get(server(req).id);
  return { info: inst.info, history: inst.stats };
}));
api.get('/servers/:id/logfiles', wrap((req) => {
  const dir = serverPaths(server(req)).logsDir;
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.log')).map((f) => {
    const st = fs.statSync(path.join(dir, f)); return { file: f, size: st.size, modified: st.mtime.toISOString() };
  }).sort((a, b) => b.modified.localeCompare(a.modified));
}));
api.get('/servers/:id/logfiles/:file', (req, res, next) => {
  try {
    const file = String(req.params.file);
    if (!/^[\w.-]+\.log$/.test(file)) throw new HttpError(400, 'Invalid file');
    res.download(path.join(serverPaths(server(req)).logsDir, file));
  } catch (e) { next(e); }
});

// ---- players ----

const steamId = (s: unknown) => { const v = String(s); if (!/^\d{17}$/.test(v)) throw new HttpError(400, 'Invalid SteamID64'); return v; };
const q = (s: unknown) => String(s ?? '').replace(/["\r\n]/g, "'");

api.get('/servers/:id/players', wrap(async (req) => manager.get(server(req).id).players()));
api.post('/servers/:id/players/:steamId/:action', wrap(async (req) => {
  const inst = manager.get(server(req).id);
  const id = steamId(req.params.steamId);
  const reason = q(req.body?.reason || 'No reason given');
  const name = q(req.body?.name || 'player');
  switch (req.params.action) {
    case 'kick': return { output: await inst.query(`kick ${id} "${reason}"`) };
    case 'ban': {
      const out = await inst.query(`banid ${id} "${name}" "${reason}"`);
      await inst.query(`kick ${id} "Banned: ${reason}"`).catch(() => {});
      await inst.query('server.writecfg').catch(() => {});
      return { output: out };
    }
    case 'unban': { const out = await inst.query(`unban ${id}`); await inst.query('server.writecfg').catch(() => {}); return { output: out }; }
    case 'mute': return { output: await inst.query(`mute ${id}`) };
    case 'unmute': return { output: await inst.query(`unmute ${id}`) };
    case 'kill': return { output: await inst.query(`killplayer ${id}`).catch(() => inst.query(`kill ${id}`)) };
    default: throw new HttpError(400, 'Unknown action');
  }
}));

api.get('/servers/:id/bans', wrap((req) => {
  const file = path.join(serverPaths(server(req)).cfgDir, 'bans.cfg');
  if (!fs.existsSync(file)) return [];
  const out: { steamId: string; name: string; reason: string; expiry: string }[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*banid\s+(\d{17})\s*(?:"([^"]*)")?\s*(?:"([^"]*)")?\s*(-?\d+)?/i.exec(line);
    if (m) out.push({ steamId: m[1], name: m[2] ?? '', reason: m[3] ?? '', expiry: m[4] ?? '-1' });
  }
  return out;
}));
api.delete('/servers/:id/bans/:steamId', wrap(async (req) => {
  const cfg = server(req);
  const id = steamId(req.params.steamId);
  const inst = manager.get(cfg.id);
  if (inst.rcon?.connected) {
    await inst.query(`unban ${id}`);
    await inst.query('server.writecfg');
  } else {
    const file = path.join(serverPaths(cfg).cfgDir, 'bans.cfg');
    if (fs.existsSync(file)) fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => !l.includes(id)).join('\n'));
  }
}));

// ---- admins (users.cfg) ----

api.get('/servers/:id/admins', wrap((req) => readUsers(server(req))));
api.put('/servers/:id/admins', wrap(async (req) => {
  const cfg = server(req);
  const users = (Array.isArray(req.body) ? req.body : []) as UserEntry[];
  for (const u of users) steamId(u.steamId);
  const before = readUsers(cfg);
  writeUsers(cfg, users);
  const inst = manager.get(cfg.id);
  if (inst.rcon?.connected) {
    for (const u of users) {
      if (!before.some((b) => b.steamId === u.steamId && b.role === u.role)) {
        await inst.query(`${u.role === 'owner' ? 'ownerid' : 'moderatorid'} ${u.steamId} "${q(u.name)}" "${q(u.reason)}"`).catch(() => {});
      }
    }
    for (const b of before) {
      if (!users.some((u) => u.steamId === b.steamId && u.role === b.role)) {
        await inst.query(`${b.role === 'owner' ? 'removeowner' : 'removemoderator'} ${b.steamId}`).catch(() => {});
      }
    }
    await inst.query('server.writecfg').catch(() => {});
  }
  return readUsers(cfg);
}));

// ---- files ----

const TEXT_EXT = /\.(cfg|txt|json|cs|log|ini|xml|yml|yaml|md|sh|bat|cmd|toml|conf|lang)$/i;

api.get('/servers/:id/files', wrap((req) => {
  const cfg = server(req);
  const rel = String(req.query.path ?? '');
  const target = safeJoin(cfg.installDir, rel);
  if (!fs.existsSync(target)) throw new HttpError(404, 'Not found');
  const st = fs.statSync(target);
  if (st.isDirectory()) {
    const entries = fs.readdirSync(target, { withFileTypes: true }).map((d) => {
      let size = 0; let modified = '';
      try { const s = fs.statSync(path.join(target, d.name)); size = s.size; modified = s.mtime.toISOString(); } catch { /* broken link */ }
      return { name: d.name, dir: d.isDirectory(), size, modified, editable: !d.isDirectory() && TEXT_EXT.test(d.name) };
    }).sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    return { type: 'dir', path: path.relative(cfg.installDir, target).split(path.sep).join('/'), entries };
  }
  if (st.size > 4 * 1024 * 1024) throw new HttpError(413, 'File is too large to edit in the browser (> 4 MB)');
  const buf = fs.readFileSync(target);
  if (buf.subarray(0, 8000).includes(0)) throw new HttpError(415, 'Binary file – cannot edit');
  return { type: 'file', path: path.relative(cfg.installDir, target).split(path.sep).join('/'), content: buf.toString('utf8'), size: st.size };
}));
api.put('/servers/:id/files', wrap((req) => {
  const cfg = server(req);
  const target = safeJoin(cfg.installDir, String(req.body?.path ?? ''));
  if (target === path.resolve(cfg.installDir)) throw new HttpError(400, 'Invalid path');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, String(req.body?.content ?? ''));
}));
api.post('/servers/:id/files/mkdir', wrap((req) => {
  const cfg = server(req);
  fs.mkdirSync(safeJoin(cfg.installDir, String(req.body?.path ?? '')), { recursive: true });
}));
api.delete('/servers/:id/files', wrap((req) => {
  const cfg = server(req);
  const target = safeJoin(cfg.installDir, String(req.query.path ?? ''));
  if (target === path.resolve(cfg.installDir)) throw new HttpError(400, 'Refusing to delete the server root');
  rmSafe(target);
}));
api.get('/servers/:id/files/download', (req, res, next) => {
  try {
    const target = safeJoin(server(req).installDir, String(req.query.path ?? ''));
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) throw new HttpError(404, 'Not a file');
    res.download(target);
  } catch (e) { next(e); }
});

// ---- mods ----

api.get('/servers/:id/mods', wrap((req) => {
  const cfg = server(req);
  const detected = cfg.installed ? mods.detectFramework(cfg.installDir) : 'vanilla';
  if (detected !== cfg.framework && cfg.installed) { cfg.framework = detected; save(); }
  return { framework: cfg.framework, plugins: cfg.framework === 'vanilla' ? [] : mods.listPlugins(cfg) };
}));
api.post('/servers/:id/mods/framework', wrap((req) => {
  const cfg = server(req);
  const fw = String(req.body?.framework);
  if (fw === 'vanilla') return { job: ops.startFrameworkUninstall(cfg.id) };
  if (fw !== 'oxide' && fw !== 'carbon') throw new HttpError(400, 'Unknown framework');
  return { job: ops.startFrameworkInstall(cfg.id, fw) };
}));

async function reloadPlugin(cfg: ServerConfig, name: string) {
  const inst = manager.get(cfg.id);
  if (cfg.framework !== 'vanilla' && inst.rcon?.connected) {
    await inst.command(mods.FRAMEWORKS[cfg.framework].reloadCmd(name)).catch(() => {});
  }
}

api.get('/servers/:id/plugins/updates', wrap(async (req) => {
  const cfg = server(req);
  const list = mods.listPlugins(cfg);
  const out: Record<string, string | null> = {};
  const queue = [...list];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) out[p.name] = (await mods.umodLatestVersion(p.name)) ?? null;
  }));
  return out;
}));
api.post('/servers/:id/plugins', wrap(async (req) => {
  const cfg = server(req);
  let name: string;
  if (req.body?.url) name = await mods.installPluginFromUrl(cfg, String(req.body.url));
  else {
    const filename = String(req.body?.filename ?? '');
    name = mods.validPluginName(filename.replace(/\.cs$/i, ''));
    mods.writePlugin(cfg, name, String(req.body?.content ?? ''));
  }
  await reloadPlugin(cfg, name);
  return { name };
}));
api.get('/servers/:id/plugins/:name', wrap((req) => {
  const cfg = server(req);
  const p = mods.pluginPath(cfg, String(req.params.name));
  if ((p as any).missing) throw new HttpError(404, 'Plugin not found');
  return { name: req.params.name, enabled: p.enabled, source: fs.readFileSync(p.file, 'utf8') };
}));
api.put('/servers/:id/plugins/:name', wrap(async (req) => {
  const cfg = server(req);
  mods.writePlugin(cfg, String(req.params.name), String(req.body?.source ?? ''));
  await reloadPlugin(cfg, String(req.params.name));
}));
api.delete('/servers/:id/plugins/:name', wrap(async (req) => {
  const cfg = server(req);
  const name = String(req.params.name);
  const inst = manager.get(cfg.id);
  if (cfg.framework !== 'vanilla' && inst.rcon?.connected) await inst.command(mods.FRAMEWORKS[cfg.framework].unloadCmd(name)).catch(() => {});
  mods.deletePlugin(cfg, name, req.query.config === '1', req.query.data === '1');
}));
api.post('/servers/:id/plugins/:name/toggle', wrap(async (req) => {
  const cfg = server(req);
  const name = String(req.params.name);
  const enabled = !!req.body?.enabled;
  const inst = manager.get(cfg.id);
  if (!enabled && cfg.framework !== 'vanilla' && inst.rcon?.connected) await inst.command(mods.FRAMEWORKS[cfg.framework].unloadCmd(name)).catch(() => {});
  mods.setPluginEnabled(cfg, name, enabled);
  if (enabled) await reloadPlugin(cfg, name);
}));
api.post('/servers/:id/plugins/:name/reload', wrap(async (req) => { await reloadPlugin(server(req), String(req.params.name)); }));
api.get('/servers/:id/plugins/:name/config', wrap((req) => {
  const p = mods.pluginConfigPath(server(req), String(req.params.name));
  return { exists: fs.existsSync(p), content: fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '' };
}));
api.put('/servers/:id/plugins/:name/config', wrap(async (req) => {
  const cfg = server(req);
  const content = String(req.body?.content ?? '');
  try { JSON.parse(content); } catch (e: any) { throw new HttpError(400, `Invalid JSON: ${e.message}`); }
  const p = mods.pluginConfigPath(cfg, String(req.params.name));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  await reloadPlugin(cfg, String(req.params.name));
}));

api.get('/umod/search', wrap(async (req) => {
  try {
    return await mods.searchUmod(String(req.query.q ?? ''), Number(req.query.page ?? 1), String(req.query.sort ?? 'downloads'));
  } catch (e: any) {
    throw new HttpError(502, `Could not reach umod.org: ${e.message}`);
  }
}));

// ---- wipe & backups ----

api.post('/servers/:id/wipe', wrap((req) => {
  const cfg = server(req);
  const type = String(req.body?.type);
  if (!['map', 'blueprints', 'full'].includes(type)) throw new HttpError(400, 'Unknown wipe type');
  return {
    job: ops.startWipe(cfg.id, type as ops.WipeType, {
      newSeed: req.body?.newSeed !== undefined && req.body?.newSeed !== '' ? Number(req.body.newSeed) : undefined,
      randomizeSeed: !!req.body?.randomizeSeed,
      wipePluginData: !!req.body?.wipePluginData,
      backupFirst: req.body?.backupFirst !== false,
    }),
  };
}));
api.get('/servers/:id/backups', wrap((req) => ops.listBackups(server(req).id)));
api.post('/servers/:id/backups', wrap((req) => ({ job: ops.startBackup(server(req).id) })));
api.post('/servers/:id/backups/:file/restore', wrap((req) => ({ job: ops.startRestore(server(req).id, String(req.params.file)) })));
api.delete('/servers/:id/backups/:file', wrap((req) => { fs.rmSync(ops.backupFile(server(req).id, String(req.params.file))); }));
api.get('/servers/:id/backups/:file/download', (req, res, next) => {
  try { res.download(ops.backupFile(server(req).id, String(req.params.file))); } catch (e) { next(e); }
});

// ---------------- Errors ----------------

api.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : err.status ?? 500;
  if (status >= 500) console.error('[api]', err);
  res.status(status).json({ error: err.message ?? 'Internal error' });
});

