import fs from 'node:fs';
import path from 'node:path';
import * as tar from 'tar';
import { PATHS } from './config.js';
import { manager } from './instance.js';
import { runJob, runJobAndWait, serverHasRunningJob, type JobContext } from './jobs.js';
import { identity, serverPaths } from './launch.js';
import { detectFramework, FRAMEWORKS, installFramework, uninstallFrameworkFiles, type ModFramework } from './mods.js';
import { installedBuildId, installOrUpdateServer, latestBuildId } from './steamcmd.js';
import { getServer, save } from './store.js';
import type { ServerConfig } from './types.js';
import { HttpError, rmSafe } from './util.js';
import { emit } from './events.js';

function guard(id: string) {
  const cfg = getServer(id);
  if (!cfg) throw new HttpError(404, 'Server not found');
  if (serverHasRunningJob(id)) throw new HttpError(409, 'Another task is already running for this server');
  return cfg;
}

/** Stop the server for the duration of fn and start it again if it was running. */
async function withServerStopped(id: string, ctx: JobContext, fn: () => Promise<void>) {
  const inst = manager.get(id);
  const wasRunning = inst.running;
  if (wasRunning) { ctx.log('Stopping server…'); await inst.stop(); }
  inst.setState('busy', ctx.job.title);
  try {
    await fn();
  } finally {
    inst.refreshIdleState();
  }
  if (wasRunning) { ctx.log('Starting server again…'); await inst.start({ fromJob: true }); }
}

// ---------------- Install / update ----------------

export async function doUpdate(cfg: ServerConfig, validate: boolean, ctx: JobContext) {
  ctx.log(`Branch: ${cfg.branch || 'public'}  ·  Directory: ${cfg.installDir}`);
  await installOrUpdateServer(cfg.installDir, cfg.branch, validate, ctx);
  cfg.installed = true;
  cfg.buildId = installedBuildId(cfg.installDir);
  cfg.lastUpdate = new Date().toISOString();
  ctx.log(`Installed build: ${cfg.buildId ?? 'unknown'}`);
  if (cfg.framework !== 'vanilla' && cfg.reinstallFrameworkOnUpdate) {
    ctx.log(`Re-applying ${FRAMEWORKS[cfg.framework].label} (Steam updates overwrite it)…`);
    await installFramework(cfg, cfg.framework, ctx);
  }
  save();
  emit({ type: 'servers' });
}

export function startInstall(id: string, validate = false, thenFramework?: ModFramework) {
  const cfg = guard(id);
  const title = cfg.installed ? (validate ? 'Validate server files' : 'Update server') : 'Install server';
  return runJob(title, id, (ctx) => withServerStopped(id, ctx, async () => {
    await doUpdate(cfg, validate, ctx);
    if (thenFramework) {
      await installFramework(cfg, thenFramework, ctx);
      cfg.framework = thenFramework;
      save();
      emit({ type: 'servers' });
    }
  }));
}

export function startUpdateCheck(id: string) {
  const cfg = guard(id);
  return runJob('Check for updates', id, async (ctx) => {
    const current = installedBuildId(cfg.installDir);
    const latest = await latestBuildId(cfg.branch || 'public', ctx);
    ctx.log(`Installed build: ${current ?? 'none'}  ·  Latest on Steam (${cfg.branch || 'public'}): ${latest ?? 'unknown'}`);
    ctx.log(latest && current !== latest ? 'UPDATE AVAILABLE' : 'Up to date.');
  });
}

// ---------------- Mods ----------------

export function startFrameworkInstall(id: string, fw: ModFramework) {
  const cfg = guard(id);
  if (!cfg.installed) throw new HttpError(409, 'Install the server first');
  return runJob(`Install ${FRAMEWORKS[fw].label}`, id, (ctx) => withServerStopped(id, ctx, async () => {
    await installFramework(cfg, fw, ctx);
    cfg.framework = fw;
    save();
    emit({ type: 'servers' });
  }));
}

export function startFrameworkUninstall(id: string) {
  const cfg = guard(id);
  return runJob('Uninstall mod framework', id, (ctx) => withServerStopped(id, ctx, async () => {
    uninstallFrameworkFiles(cfg, ctx);
    cfg.framework = 'vanilla';
    save();
    ctx.log('Validating server files to restore vanilla DLLs…');
    await installOrUpdateServer(cfg.installDir, cfg.branch, true, ctx);
    cfg.framework = detectFramework(cfg.installDir);
    save();
    emit({ type: 'servers' });
  }));
}

// ---------------- Wipes ----------------

export type WipeType = 'map' | 'blueprints' | 'full';

export function wipeFiles(cfg: ServerConfig, type: WipeType, ctx: JobContext, opts: { wipePluginData?: boolean } = {}) {
  const dir = serverPaths(cfg).identityDir;
  if (!fs.existsSync(dir)) { ctx.log('No save folder yet – nothing to wipe.'); return; }
  const map = [/\.map$/i, /\.sav(\.\d+)?$/i, /^player\.states\..*\.db/i, /^sv\.files\..*\.db/i];
  const bps = [/^player\.blueprints\..*\.db/i];
  const full = [...map, ...bps, /^player\.deaths\..*\.db/i, /^player\.identities\..*\.db/i, /^player\.tokens\..*\.db/i, /^relationship\..*\.db/i];
  const patterns = type === 'map' ? map : type === 'blueprints' ? bps : full;
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    if (patterns.some((re) => re.test(f))) {
      fs.rmSync(path.join(dir, f), { force: true, recursive: true });
      ctx.log(`Deleted ${f}`);
      n++;
    }
  }
  ctx.log(`${n} file(s) removed.`);
  if (opts.wipePluginData && cfg.framework !== 'vanilla') {
    const data = path.join(cfg.installDir, FRAMEWORKS[cfg.framework].dirs.data);
    if (fs.existsSync(data)) {
      for (const f of fs.readdirSync(data)) rmSafe(path.join(data, f));
      ctx.log('Plugin data folder cleared.');
    }
  }
}

export async function doWipe(id: string, type: WipeType, ctx: JobContext, opts: { newSeed?: number; randomizeSeed?: boolean; wipePluginData?: boolean; backupFirst?: boolean } = {}) {
  const cfg = getServer(id)!;
  await withServerStopped(id, ctx, async () => {
    if (opts.backupFirst) await createBackup(cfg, ctx, `pre-wipe-${type}`);
    wipeFiles(cfg, type, ctx, opts);
    if (type !== 'blueprints') {
      if (opts.newSeed !== undefined && Number.isFinite(opts.newSeed)) cfg.options['server.seed'] = Math.floor(opts.newSeed);
      else if (opts.randomizeSeed ?? cfg.randomizeSeedOnWipe) cfg.options['server.seed'] = Math.floor(Math.random() * 2147483647);
      ctx.log(`Map seed: ${cfg.options['server.seed']}`);
    }
    cfg.lastWipe = new Date().toISOString();
    save();
    emit({ type: 'servers' });
  });
}

export function startWipe(id: string, type: WipeType, opts: Parameters<typeof doWipe>[3]) {
  guard(id);
  const label = { map: 'Map wipe', blueprints: 'Blueprint wipe', full: 'Full wipe' }[type];
  return runJob(label, id, (ctx) => doWipe(id, type, ctx, opts));
}

// ---------------- Backups ----------------

export function backupDir(id: string) {
  const d = path.join(PATHS.backups, id);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function listBackups(id: string) {
  const dir = backupDir(id);
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.tar.gz'))
    .map((f) => { const st = fs.statSync(path.join(dir, f)); return { file: f, size: st.size, created: st.mtime.toISOString() }; })
    .sort((a, b) => b.created.localeCompare(a.created));
}

export function backupFile(id: string, file: string) {
  if (!/^[\w.-]+\.tar\.gz$/.test(file)) throw new HttpError(400, 'Invalid backup name');
  const p = path.join(backupDir(id), file);
  if (!fs.existsSync(p)) throw new HttpError(404, 'Backup not found');
  return p;
}

export async function createBackup(cfg: ServerConfig, ctx: JobContext, label = 'manual') {
  const entries = [path.join('server', identity(cfg))];
  for (const fw of Object.values(FRAMEWORKS)) {
    for (const d of [fw.dirs.plugins, fw.dirs.config, fw.dirs.data, `${fw.root}/plugins-disabled`]) entries.push(d);
  }
  const present = entries.filter((e) => fs.existsSync(path.join(cfg.installDir, e)));
  if (!present.length) { ctx.log('Nothing to back up yet.'); return; }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(backupDir(cfg.id), `${stamp}_${label.replace(/[^\w-]/g, '')}.tar.gz`);
  ctx.log(`Archiving: ${present.join(', ')}`);
  await tar.create({ gzip: true, file, cwd: cfg.installDir, portable: true }, present);
  ctx.log(`Backup written: ${path.basename(file)} (${(fs.statSync(file).size / 1048576).toFixed(1)} MB)`);
  const keep = Math.max(1, cfg.backupRetention || 10);
  const all = listBackups(cfg.id);
  for (const old of all.slice(keep)) { fs.rmSync(path.join(backupDir(cfg.id), old.file)); ctx.log(`Pruned old backup ${old.file}`); }
}

export function startBackup(id: string) {
  const cfg = guard(id);
  return runJob('Create backup', id, async (ctx) => {
    const inst = manager.get(id);
    if (inst.rcon?.connected) { ctx.log('Saving world first…'); await inst.query('server.save').catch(() => {}); }
    await createBackup(cfg, ctx);
  });
}

export function startRestore(id: string, file: string) {
  const cfg = guard(id);
  const archive = backupFile(id, file);
  return runJob('Restore backup', id, (ctx) => withServerStopped(id, ctx, async () => {
    const idDir = serverPaths(cfg).identityDir;
    ctx.log('Clearing current save folder…');
    rmSafe(idDir);
    ctx.log(`Extracting ${file}…`);
    await tar.extract({ file: archive, cwd: cfg.installDir });
    ctx.log('Restore complete.');
  }));
}

// ---------------- Scheduled actions ----------------

export async function runScheduledAction(id: string, action: string, payload?: string, warnMinutes = 0) {
  const cfg = getServer(id);
  if (!cfg) return;
  const inst = manager.get(id);
  const log = (m: string) => inst.log(`[schedule] ${m}`);
  switch (action) {
    case 'start':
      if (!inst.running) await inst.start();
      break;
    case 'stop':
      if (inst.running) await inst.countdown(warnMinutes, 'Shutting down', () => inst.stop());
      break;
    case 'restart':
      if (inst.running) await inst.countdown(warnMinutes, 'Restarting', () => inst.restart());
      else log('Skipped restart: server is not running.');
      break;
    case 'update': {
      // Only take the server down when Steam actually has a newer build.
      let available = true;
      await runJobAndWait('Scheduled update check', id, async (ctx) => {
        const current = installedBuildId(cfg.installDir);
        const latest = await latestBuildId(cfg.branch || 'public', ctx);
        available = !!latest && latest !== current;
        ctx.log(available ? `Update available: ${current} → ${latest}` : `Up to date (build ${current}).`);
      });
      if (!available) break;
      const go = async () => { await runJobAndWait('Scheduled update', id, (ctx) => withServerStopped(id, ctx, () => doUpdate(cfg, false, ctx))); };
      if (inst.running) await inst.countdown(warnMinutes, 'Updating', go); else await go();
      break;
    }
    case 'wipe-map':
    case 'wipe-full': {
      const type = action === 'wipe-map' ? 'map' : 'full';
      const go = async () => { await runJobAndWait(`Scheduled ${type} wipe`, id, (ctx) => doWipe(id, type, ctx, { backupFirst: true })); };
      if (inst.running) await inst.countdown(warnMinutes, 'Wiping', go); else await go();
      break;
    }
    case 'backup':
      await runJobAndWait('Scheduled backup', id, async (ctx) => {
        if (inst.rcon?.connected) await inst.query('server.save').catch(() => {});
        await createBackup(cfg, ctx, 'scheduled');
      });
      break;
    case 'command':
      if (inst.running && payload) for (const c of payload.split(/\r?\n/).filter((l) => l.trim())) await inst.command(c.trim());
      break;
    case 'announce':
      if (inst.running && payload) await inst.query(`say ${payload}`).catch(() => {});
      break;
  }
}
