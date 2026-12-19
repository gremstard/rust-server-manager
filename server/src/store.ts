import fs from 'node:fs';
import { PATHS } from './config.js';
import type { Database, ServerConfig } from './types.js';

const empty: Database = {
  version: 1,
  auth: null,
  sessions: {},
  settings: { steamcmdPath: '', publicIp: '' },
  servers: [],
};

function load(): Database {
  try {
    const raw = JSON.parse(fs.readFileSync(PATHS.db, 'utf8')) as Database;
    return { ...empty, ...raw, settings: { ...empty.settings, ...raw.settings } };
  } catch (err: any) {
    if (err.code !== 'ENOENT') console.error('[store] could not read db.json, starting fresh:', err.message);
    return structuredClone(empty);
  }
}

export const db: Database = load();

let timer: NodeJS.Timeout | null = null;
/** Persist the database (debounced, atomic write). */
export function save(immediate = false) {
  const write = () => {
    timer = null;
    const tmp = PATHS.db + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, PATHS.db);
  };
  if (immediate) { if (timer) clearTimeout(timer); write(); return; }
  if (!timer) timer = setTimeout(write, 200);
}

export function getServer(id: string): ServerConfig | undefined {
  return db.servers.find((s) => s.id === id);
}

process.on('exit', () => { if (timer) { clearTimeout(timer); save(true); } });
