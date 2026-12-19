import fs from 'node:fs';
import path from 'node:path';
import { serverPaths } from './launch.js';
import type { ServerConfig } from './types.js';

export interface UserEntry { role: 'owner' | 'moderator'; steamId: string; name: string; reason: string }

const LINE = /^\s*(ownerid|moderatorid)\s+(\d{17})\s*(?:"([^"]*)")?\s*(?:"([^"]*)")?/i;

export function usersCfgPath(cfg: ServerConfig) { return path.join(serverPaths(cfg).cfgDir, 'users.cfg'); }

export function readUsers(cfg: ServerConfig): UserEntry[] {
  let txt = '';
  try { txt = fs.readFileSync(usersCfgPath(cfg), 'utf8'); } catch { return []; }
  const out: UserEntry[] = [];
  for (const line of txt.split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (m) out.push({ role: m[1].toLowerCase() === 'ownerid' ? 'owner' : 'moderator', steamId: m[2], name: m[3] ?? '', reason: m[4] ?? '' });
  }
  return out;
}

export function writeUsers(cfg: ServerConfig, users: UserEntry[]) {
  const clean = (s: string) => s.replace(/["\r\n]/g, '');
  const body = users
    .filter((u) => /^\d{17}$/.test(u.steamId))
    .map((u) => `${u.role === 'owner' ? 'ownerid' : 'moderatorid'} ${u.steamId} "${clean(u.name || 'unnamed')}" "${clean(u.reason || 'no reason')}"`)
    .join('\n');
  const p = usersCfgPath(cfg);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body + '\n');
}
