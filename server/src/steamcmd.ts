import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { IS_WINDOWS, MOCK_MODE, PATHS, RUST_APP_ID, RUST_EXE } from './config.js';
import { db } from './store.js';
import { download, extractArchive, rmSafe } from './util.js';
import type { JobContext } from './jobs.js';

const STEAMCMD_URL = IS_WINDOWS
  ? 'https://steamcdn-media.akamaized.net/client/installer/steamcmd.zip'
  : 'https://steamcdn-media.akamaized.net/client/installer/steamcmd_linux.tar.gz';

export function steamcmdExecutable(): string {
  if (db.settings.steamcmdPath) return db.settings.steamcmdPath;
  return path.join(PATHS.steamcmd, IS_WINDOWS ? 'steamcmd.exe' : 'steamcmd.sh');
}

export function steamcmdInstalled(): boolean {
  if (MOCK_MODE) return true;
  return fs.existsSync(steamcmdExecutable());
}

export async function installSteamCmd(ctx: JobContext) {
  if (MOCK_MODE) { ctx.log('Demo mode: SteamCMD is simulated.'); return; }
  ctx.log(`Downloading SteamCMD from ${STEAMCMD_URL}`);
  const file = await download(STEAMCMD_URL, (pct) => ctx.progress(pct * 0.5));
  ctx.log('Extracting…');
  await extractArchive(file, PATHS.steamcmd);
  rmSafe(file);
  if (!IS_WINDOWS) {
    for (const f of ['steamcmd.sh', 'linux32/steamcmd']) {
      const p = path.join(PATHS.steamcmd, f);
      if (fs.existsSync(p)) fs.chmodSync(p, 0o755);
    }
  }
  ctx.log('Running SteamCMD self-update (first run downloads ~40 MB)…');
  await runSteamCmd(['+quit'], ctx).catch((e) => ctx.log(`Self-update exited: ${e.message}`));
  ctx.log('SteamCMD ready.');
}

function runSteamCmd(args: string[], ctx: JobContext, onLine?: (line: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const exe = steamcmdExecutable();
    if (!fs.existsSync(exe)) return reject(new Error('SteamCMD is not installed. Install it from Settings first.'));
    const child = spawn(exe, args, { cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    const handle = (chunk: Buffer) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop() ?? '';
      for (const line of lines) { if (line.trim()) { ctx.log(line); onLine?.(line); } }
    };
    child.stdout.on('data', handle);
    child.stderr.on('data', handle);
    child.on('error', reject);
    child.on('close', (code) => {
      if (buf.trim()) { ctx.log(buf); onLine?.(buf); }
      // SteamCMD exits 7 after a self-update on first run; treat as retryable by caller.
      if (code === 0) resolve(); else reject(Object.assign(new Error(`SteamCMD exited with code ${code}`), { code }));
    });
  });
}

/** Install or update RustDedicated into installDir from the given Steam branch. */
export async function installOrUpdateServer(installDir: string, branch: string, validate: boolean, ctx: JobContext) {
  fs.mkdirSync(installDir, { recursive: true });
  if (MOCK_MODE) return mockInstall(installDir, ctx);
  if (!steamcmdInstalled()) {
    ctx.log('SteamCMD not found – installing it first.');
    await installSteamCmd(ctx);
  }
  const args = ['+force_install_dir', installDir, '+login', 'anonymous', '+app_update', RUST_APP_ID];
  if (branch && branch !== 'public') args.push('-beta', branch);
  if (validate) args.push('validate');
  args.push('+quit');
  const onLine = (line: string) => {
    const m = /progress:\s*([\d.]+)/.exec(line);
    if (m) ctx.progress(Number(m[1]));
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await runSteamCmd(args, ctx, onLine);
      break;
    } catch (err: any) {
      if (attempt === 3) throw err;
      ctx.log(`Attempt ${attempt} failed (${err.message}); retrying…`);
    }
  }
  if (!fs.existsSync(path.join(installDir, RUST_EXE))) throw new Error(`${RUST_EXE} not found after install – check the SteamCMD log above.`);
  if (!IS_WINDOWS) fs.chmodSync(path.join(installDir, RUST_EXE), 0o755);
}

/** Build ID of the installed copy, from the Steam app manifest. */
export function installedBuildId(installDir: string): string | undefined {
  const manifest = path.join(installDir, 'steamapps', `appmanifest_${RUST_APP_ID}.acf`);
  try {
    const txt = fs.readFileSync(manifest, 'utf8');
    return /"buildid"\s+"([^"]+)"/.exec(txt)?.[1];
  } catch { return undefined; }
}

/** Latest build ID available on Steam for a branch. */
export async function latestBuildId(branch: string, ctx: JobContext): Promise<string | undefined> {
  if (MOCK_MODE) return 'mock-2';
  let out = '';
  await runSteamCmd(['+login', 'anonymous', '+app_info_update', '1', '+app_info_print', RUST_APP_ID, '+quit'], ctx, (l) => { out += l + '\n'; });
  const branches = out.indexOf('"branches"');
  if (branches < 0) return undefined;
  const section = out.slice(branches);
  const re = new RegExp(`"${branch.replace(/[^\w-]/g, '')}"\\s*\\{[^}]*?"buildid"\\s+"(\\d+)"`, 's');
  return re.exec(section)?.[1];
}

/** Demo mode: copy a tiny Node-based fake server so the whole panel can be exercised without Steam. */
async function mockInstall(installDir: string, ctx: JobContext) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const mock = path.resolve(here, '../../scripts/mock-rust-server.mjs');
  ctx.log('Demo mode: installing mock RustDedicated…');
  for (let i = 0; i <= 100; i += 20) { ctx.progress(i); ctx.log(` Update state (0x61) downloading, progress: ${i}.00`); await new Promise((r) => setTimeout(r, 150)); }
  const exe = path.join(installDir, RUST_EXE);
  if (IS_WINDOWS) {
    fs.writeFileSync(path.join(installDir, 'RustDedicated.cmd'), `@node "${mock}" %*\r\n`);
  } else {
    fs.writeFileSync(exe, `#!/bin/sh\nexec node "${mock}" "$@"\n`, { mode: 0o755 });
  }
  fs.mkdirSync(path.join(installDir, 'steamapps'), { recursive: true });
  fs.mkdirSync(path.join(installDir, 'RustDedicated_Data', 'Managed'), { recursive: true });
  fs.writeFileSync(path.join(installDir, 'steamapps', `appmanifest_${RUST_APP_ID}.acf`), `"AppState"\n{\n\t"appid"\t\t"${RUST_APP_ID}"\n\t"buildid"\t\t"mock-1"\n}\n`);
  ctx.log('Success! App \'258550\' fully installed (demo).');
}
