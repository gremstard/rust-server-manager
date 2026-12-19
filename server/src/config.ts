import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

export const IS_WINDOWS = process.platform === 'win32';
export const DATA_DIR = path.resolve(process.env.RSM_DATA_DIR ?? path.join(process.cwd(), 'data'));
export const PORT = Number(process.env.RSM_PORT ?? 8080);
export const HOST = process.env.RSM_HOST ?? '0.0.0.0';
/** Demo mode installs a tiny fake RustDedicated instead of downloading ~10 GB from Steam. */
export const MOCK_MODE = process.env.RSM_MOCK === '1';

export const PATHS = {
  db: path.join(DATA_DIR, 'db.json'),
  servers: path.join(DATA_DIR, 'servers'),
  steamcmd: path.join(DATA_DIR, 'steamcmd'),
  backups: path.join(DATA_DIR, 'backups'),
  tmp: path.join(DATA_DIR, 'tmp'),
};

for (const p of [DATA_DIR, PATHS.servers, PATHS.steamcmd, PATHS.backups, PATHS.tmp]) {
  fs.mkdirSync(p, { recursive: true });
}

export const RUST_APP_ID = '258550';
export const RUST_EXE = IS_WINDOWS ? 'RustDedicated.exe' : 'RustDedicated';
export const HOSTNAME = os.hostname();
