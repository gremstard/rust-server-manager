import path from 'node:path';
import { OPTIONS } from './options.js';
import type { OptionValue, ServerConfig } from './types.js';
import { splitArgs } from './util.js';

export function identity(cfg: ServerConfig) {
  const id = String(cfg.options['server.identity'] ?? 'main').trim() || 'main';
  return id.replace(/[^\w.-]/g, '_');
}

export function serverPaths(cfg: ServerConfig) {
  const identityDir = path.join(cfg.installDir, 'server', identity(cfg));
  return {
    identityDir,
    cfgDir: path.join(identityDir, 'cfg'),
    logsDir: path.join(cfg.installDir, 'logs'),
    logFile: path.join(cfg.installDir, 'logs', 'server.log'),
  };
}

const WORLD_KEYS = new Set(['server.level', 'server.seed', 'server.worldsize']);

/** Build the RustDedicated command line from a server's configuration. */
export function buildLaunchArgs(cfg: ServerConfig): string[] {
  const args = ['-batchmode', '-nographics', '-logfile', serverPaths(cfg).logFile];
  const opts: Record<string, OptionValue> = { ...cfg.options, 'server.identity': identity(cfg), 'rcon.web': true };
  const customMap = !!String(opts['server.levelurl'] ?? '').trim();
  const known = OPTIONS.map((o) => o.key);
  const keys = [...known, ...Object.keys(opts).filter((k) => !known.includes(k))];
  for (const key of keys) {
    if (!(key in opts)) continue;
    let value = opts[key];
    if (value === '' || value === null || value === undefined) continue;
    if (customMap && WORLD_KEYS.has(key)) continue;
    if (typeof value === 'boolean') value = value ? 'true' : 'false';
    let str = String(value);
    if (key === 'server.description') str = str.replace(/\r?\n/g, '\\n');
    args.push(`+${key}`, str);
  }
  for (const { key, value } of cfg.customConvars ?? []) {
    const k = key.trim().replace(/^\+/, '');
    if (!k) continue;
    args.push(`+${k}`, value);
  }
  if (cfg.extraArgs?.trim()) args.push(...splitArgs(cfg.extraArgs));
  return args;
}

/** Human-readable command line (for display / copy-paste). */
export function formatCommandLine(exe: string, args: string[]) {
  return [exe, ...args.map((a) => (/[\s"]/.test(a) || a === '' ? `"${a.replace(/"/g, '\\"')}"` : a))].join(' ');
}
