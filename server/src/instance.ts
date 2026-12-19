import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { IS_WINDOWS, MOCK_MODE, RUST_EXE } from './config.js';
import { emit } from './events.js';
import { RconClient, type RconMessage } from './rcon.js';
import { buildLaunchArgs, serverPaths } from './launch.js';
import type { ServerConfig, ServerInfo, ServerState } from './types.js';
import { getServer } from './store.js';
import { serverHasRunningJob } from './jobs.js';
import { HttpError, sleep } from './util.js';

export interface StatSample { t: number; players: number; fps: number; memory: number; entities: number }
export interface ChatLine { ts: number; username: string; userId: string; message: string; channel: number }
export interface Player {
  SteamID: string; DisplayName: string; Ping: number; Address: string; ConnectedSeconds: number; Health: number; ViolationLevel?: number;
}

const LOG_LIMIT = 3000;

export class ServerInstance {
  state: ServerState = 'stopped';
  detail = '';
  child: ChildProcess | null = null;
  rcon: RconClient | null = null;
  logs: { ts: number; line: string }[] = [];
  chat: ChatLine[] = [];
  stats: StatSample[] = [];
  info: ServerInfo | null = null;
  startedAt: number | null = null;
  private intentionalStop = false;
  private crashTimes: number[] = [];
  private rconTimer: NodeJS.Timeout | null = null;
  private statsTimer: NodeJS.Timeout | null = null;
  private tailTimer: NodeJS.Timeout | null = null;
  private countdownAbort: AbortController | null = null;

  constructor(public id: string) {
    const cfg = this.cfg;
    if (cfg && !cfg.installed) this.state = 'not-installed';
  }

  get cfg(): ServerConfig {
    const c = getServer(this.id);
    if (!c) throw new HttpError(404, 'Server not found');
    return c;
  }

  get running() { return this.child !== null; }

  setState(state: ServerState, detail = '') {
    this.state = state;
    this.detail = detail;
    emit({ type: 'state', serverId: this.id, state, detail });
  }

  /** Recompute the idle state (after installs / jobs). */
  refreshIdleState() {
    if (this.child) return;
    this.setState(this.cfg.installed ? 'stopped' : 'not-installed');
  }

  log(line: string) {
    const entry = { ts: Date.now(), line };
    this.logs.push(entry);
    if (this.logs.length > LOG_LIMIT) this.logs.splice(0, this.logs.length - LOG_LIMIT);
    emit({ type: 'log', serverId: this.id, line, ts: entry.ts });
    if (/Server startup complete/i.test(line)) this.tryRcon();
  }

  async start(opts: { fromJob?: boolean } = {}) {
    const cfg = this.cfg;
    if (this.child) throw new HttpError(409, 'Server is already running');
    if (!cfg.installed) throw new HttpError(409, 'Server files are not installed yet');
    if (!opts.fromJob && serverHasRunningJob(this.id)) throw new HttpError(409, 'A task is running for this server – wait for it to finish');
    this.assertPortsFree(cfg);

    const exePath = path.join(cfg.installDir, RUST_EXE);
    const args = buildLaunchArgs(cfg);
    const paths = serverPaths(cfg);
    fs.mkdirSync(paths.cfgDir, { recursive: true });
    fs.mkdirSync(paths.logsDir, { recursive: true });
    // Rotate the previous log file.
    if (fs.existsSync(paths.logFile)) {
      try { fs.renameSync(paths.logFile, path.join(paths.logsDir, `server-${new Date().toISOString().replace(/[:.]/g, '-')}.log`)); } catch { /* in use */ }
    }
    this.pruneOldLogs(paths.logsDir);

    const env: NodeJS.ProcessEnv = { ...process.env };
    let command = exePath;
    let spawnArgs = args;
    if (!IS_WINDOWS) {
      const libs = [cfg.installDir, path.join(cfg.installDir, 'RustDedicated_Data', 'Plugins'), path.join(cfg.installDir, 'RustDedicated_Data', 'Plugins', 'x86_64')];
      env.LD_LIBRARY_PATH = [...libs, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
      const carbonEnv = path.join(cfg.installDir, 'carbon', 'tools', 'environment.sh');
      if (cfg.framework === 'carbon' && fs.existsSync(carbonEnv)) {
        // Carbon on Linux loads through a doorstop preload configured by this script.
        command = 'bash';
        spawnArgs = ['-c', `source "${carbonEnv}" && exec "${exePath}" "$@"`, 'rust', ...args];
      }
    } else if (MOCK_MODE) {
      command = path.join(cfg.installDir, 'RustDedicated.cmd');
    }

    this.intentionalStop = false;
    this.logs = [];
    this.info = null;
    this.stats = [];
    this.log(`[panel] Starting ${cfg.name}…`);
    this.setState('starting', 'Launching process');

    const child = spawn(command, spawnArgs, {
      cwd: cfg.installDir,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: IS_WINDOWS && MOCK_MODE,
      windowsHide: true,
    });
    this.child = child;
    this.startedAt = Date.now();

    let buf = '';
    const onData = (chunk: Buffer) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const l of lines) if (l.trim()) this.log(l);
    };
    child.stdout!.on('data', onData);
    child.stderr!.on('data', onData);
    child.stdin!.on('error', () => { /* process gone */ });
    // On Windows RustDedicated writes to its own console, so follow the log file instead.
    if (IS_WINDOWS && !MOCK_MODE) this.tailFile(paths.logFile);

    child.on('error', (err) => this.log(`[panel] Failed to launch: ${err.message}`));
    child.on('exit', (code, signal) => this.onExit(code, signal));

    this.rconTimer = setInterval(() => this.tryRcon(), 10000);
  }

  private pruneOldLogs(dir: string) {
    try {
      const files = fs.readdirSync(dir).filter((f) => /^server-.*\.log$/.test(f)).sort();
      for (const f of files.slice(0, Math.max(0, files.length - 10))) fs.rmSync(path.join(dir, f), { force: true });
    } catch { /* ignore */ }
  }

  private tailFile(file: string) {
    let pos = 0;
    let partial = '';
    this.tailTimer = setInterval(() => {
      fs.stat(file, (err, st) => {
        if (err || st.size <= pos) { if (!err && st.size < pos) pos = 0; return; }
        const stream = fs.createReadStream(file, { start: pos, end: st.size - 1 });
        pos = st.size;
        stream.on('data', (chunk) => {
          partial += chunk.toString();
          const lines = partial.split(/\r?\n/);
          partial = lines.pop() ?? '';
          for (const l of lines) if (l.trim()) this.log(l);
        });
      });
    }, 1000);
  }

  private assertPortsFree(cfg: ServerConfig) {
    const ports = (c: ServerConfig) => [c.options['server.port'], c.options['server.queryport'], c.options['rcon.port'], c.options['app.port']]
      .map(Number).filter((p) => p > 0);
    const mine = ports(cfg);
    if (new Set(mine).size !== mine.length) throw new HttpError(400, 'Game, query, RCON and Rust+ ports must all be different');
    for (const inst of manager.all()) {
      if (inst.id === this.id || !inst.running) continue;
      const clash = ports(inst.cfg).find((p) => mine.includes(p));
      if (clash) throw new HttpError(409, `Port ${clash} is already used by running server "${inst.cfg.name}"`);
    }
  }

  private async tryRcon() {
    if (!this.child || this.rcon?.connected) return;
    const cfg = this.cfg;
    const host = ['0.0.0.0', ''].includes(String(cfg.options['rcon.ip'] ?? '')) ? '127.0.0.1' : String(cfg.options['rcon.ip']);
    const client = new RconClient(host, Number(cfg.options['rcon.port']), String(cfg.options['rcon.password'] ?? ''));
    try {
      await client.connect(4000);
    } catch {
      client.close();
      return;
    }
    if (!this.child) { client.close(); return; }
    this.rcon?.close();
    this.rcon = client;
    client.on('message', (m: RconMessage) => this.onRconBroadcast(m));
    client.on('close', () => {
      if (this.rcon === client) this.rcon = null;
      if (this.child && this.state === 'running') this.setState('starting', 'RCON disconnected, reconnecting');
    });
    if (this.state !== 'stopping') this.setState('running');
    this.log('[panel] Connected to RCON.');
    this.pollStats();
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = setInterval(() => this.pollStats(), 5000);
  }

  private onRconBroadcast(m: RconMessage) {
    if (m.Type === 'Chat') {
      try {
        const c = JSON.parse(m.Message);
        const line: ChatLine = { ts: Date.now(), username: c.Username ?? 'SERVER', userId: String(c.UserId ?? '0'), message: c.Message ?? '', channel: c.Channel ?? 0 };
        this.chat.push(line);
        if (this.chat.length > 500) this.chat.shift();
        emit({ type: 'chat', serverId: this.id, ...line });
      } catch { /* ignore */ }
    }
    // Log lines already arrive via stdout on Linux; on Windows RCON is our best live source too.
    if (IS_WINDOWS && !MOCK_MODE && m.Type !== 'Chat' && m.Message) this.log(m.Message);
  }

  private async pollStats() {
    if (!this.rcon?.connected) return;
    try {
      const res = await this.rcon.send('serverinfo', 5000);
      const info = JSON.parse(res.Message) as ServerInfo;
      this.info = info;
      const s: StatSample = { t: Date.now(), players: info.Players ?? 0, fps: info.Framerate ?? 0, memory: info.Memory ?? 0, entities: info.EntityCount ?? 0 };
      this.stats.push(s);
      if (this.stats.length > 720) this.stats.shift();
      emit({ type: 'stats', serverId: this.id, stats: { info, sample: s } });
    } catch { /* server busy */ }
  }

  /** Run a console command. Uses RCON when connected, otherwise stdin. */
  async command(cmd: string): Promise<string> {
    if (!this.child) throw new HttpError(409, 'Server is not running');
    this.log(`> ${cmd}`);
    if (this.rcon?.connected) {
      const res = await this.rcon.send(cmd, 15000).catch((e) => ({ Message: `[panel] ${e.message}` }) as RconMessage);
      if (res.Message) for (const l of res.Message.split(/\r?\n/)) if (l.trim()) this.log(l);
      return res.Message;
    }
    this.child.stdin?.write(cmd + '\n');
    return '';
  }

  /** RCON command whose output should not be echoed into the console. */
  async query(cmd: string): Promise<string> {
    if (!this.rcon?.connected) throw new HttpError(409, 'Server is not ready (RCON not connected)');
    return (await this.rcon.send(cmd, 10000)).Message;
  }

  async players(): Promise<Player[]> {
    if (!this.rcon?.connected) return [];
    try { return JSON.parse(await this.query('playerlist')) as Player[]; } catch { return []; }
  }

  async stop(opts: { timeoutMs?: number } = {}) {
    const child = this.child;
    if (!child) return;
    this.cancelCountdown();
    this.intentionalStop = true;
    this.setState('stopping', 'Saving world');
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    try {
      if (this.rcon?.connected) {
        await this.rcon.send('server.save', 60000).catch(() => {});
        await this.rcon.send('quit', 3000).catch(() => {});
      } else {
        child.stdin?.write('quit\n');
      }
    } catch { /* ignore */ }
    const timeout = opts.timeoutMs ?? 90000;
    const timedOut = await Promise.race([exited.then(() => false), sleep(timeout).then(() => true)]);
    if (timedOut && this.child) {
      this.log('[panel] Server did not exit in time – terminating.');
      child.kill('SIGTERM');
      const forced = await Promise.race([exited.then(() => false), sleep(15000).then(() => true)]);
      if (forced && this.child) child.kill('SIGKILL');
      await exited;
    }
  }

  kill() {
    if (!this.child) return;
    this.cancelCountdown();
    this.intentionalStop = true;
    this.log('[panel] Killing process.');
    this.child.kill('SIGKILL');
  }

  async restart() {
    await this.stop();
    await this.start();
  }

  /** In-game countdown with chat warnings, then run the action. Returns false if cancelled. */
  async countdown(minutes: number, what: string, action: () => Promise<void>): Promise<boolean> {
    if (!this.running || minutes <= 0 || !this.rcon?.connected) { await action(); return true; }
    this.cancelCountdown();
    const ac = new AbortController();
    this.countdownAbort = ac;
    const marks = [60, 30, 15, 10, 5, 3, 2, 1].filter((m) => m <= minutes);
    if (!marks.includes(minutes)) marks.unshift(minutes);
    let remaining = minutes;
    this.setState(this.state, `${what} in ${minutes} min`);
    for (const m of marks) {
      await sleepAbortable((remaining - m) * 60000, ac.signal);
      if (ac.signal.aborted) return false;
      remaining = m;
      this.detail = `${what} in ${m} min`;
      emit({ type: 'state', serverId: this.id, state: this.state, detail: this.detail });
      await this.query(`say <color=#ff6b35>Server ${what.toLowerCase()} in ${m} minute${m === 1 ? '' : 's'}.</color>`).catch(() => {});
    }
    await sleepAbortable(50000, ac.signal);
    if (ac.signal.aborted) return false;
    await this.query(`say <color=#ff6b35>Server ${what.toLowerCase()} NOW.</color>`).catch(() => {});
    await sleep(5000);
    this.countdownAbort = null;
    await action();
    return true;
  }

  cancelCountdown() {
    if (this.countdownAbort) {
      this.countdownAbort.abort();
      this.countdownAbort = null;
      this.detail = '';
      emit({ type: 'state', serverId: this.id, state: this.state, detail: '' });
      if (this.rcon?.connected) this.query('say Scheduled action cancelled.').catch(() => {});
    }
  }

  get countdownActive() { return this.countdownAbort !== null; }

  private onExit(code: number | null, signal: NodeJS.Signals | null) {
    const uptime = this.startedAt ? Date.now() - this.startedAt : 0;
    this.child = null;
    this.startedAt = null;
    this.rcon?.close();
    this.rcon = null;
    this.info = null;
    for (const t of [this.rconTimer, this.statsTimer, this.tailTimer]) if (t) clearInterval(t);
    this.rconTimer = this.statsTimer = this.tailTimer = null;
    this.log(`[panel] Process exited (${signal ?? `code ${code}`}) after ${Math.round(uptime / 1000)}s.`);
    const cfg = getServer(this.id);
    if (!cfg) return;
    if (!this.intentionalStop && cfg.autoRestart) {
      const now = Date.now();
      this.crashTimes = this.crashTimes.filter((t) => now - t < 15 * 60000);
      this.crashTimes.push(now);
      if (this.crashTimes.length > 4) {
        this.log('[panel] Crashed 5 times in 15 minutes – auto-restart paused. Check the log above.');
        this.setState('stopped', 'Crash loop detected');
        return;
      }
      this.setState('stopped', 'Crashed – restarting in 10s');
      setTimeout(() => { if (!this.child) this.start().catch((e) => this.log(`[panel] Auto-restart failed: ${e.message}`)); }, 10000);
      return;
    }
    this.setState('stopped');
  }

  snapshot() {
    return {
      state: this.state,
      detail: this.detail,
      running: this.running,
      pid: this.child?.pid ?? null,
      startedAt: this.startedAt,
      rcon: !!this.rcon?.connected,
      info: this.info,
      countdown: this.countdownActive,
    };
  }
}

function sleepAbortable(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (ms <= 0 || signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

class Manager {
  private map = new Map<string, ServerInstance>();
  get(id: string): ServerInstance {
    let inst = this.map.get(id);
    if (!inst) { getServer(id) ?? (() => { throw new HttpError(404, 'Server not found'); })(); inst = new ServerInstance(id); this.map.set(id, inst); }
    return inst;
  }
  all() { return [...this.map.values()]; }
  remove(id: string) { this.map.delete(id); }
  async stopAll() { await Promise.all(this.all().map((i) => i.stop({ timeoutMs: 30000 }).catch(() => {}))); }
}

export const manager = new Manager();
