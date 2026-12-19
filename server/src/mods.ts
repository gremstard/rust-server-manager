import fs from 'node:fs';
import path from 'node:path';
import { IS_WINDOWS, MOCK_MODE } from './config.js';
import type { Framework, ServerConfig } from './types.js';
import { download, extractArchive, fetchText, HttpError, rmSafe } from './util.js';
import type { JobContext } from './jobs.js';

export const FRAMEWORKS = {
  oxide: {
    label: 'Oxide (uMod)',
    url: IS_WINDOWS
      ? 'https://github.com/OxideMod/Oxide.Rust/releases/latest/download/Oxide.Rust.zip'
      : 'https://github.com/OxideMod/Oxide.Rust/releases/latest/download/Oxide.Rust-linux.zip',
    root: 'oxide',
    dirs: { plugins: 'oxide/plugins', config: 'oxide/config', data: 'oxide/data', logs: 'oxide/logs' },
    reloadCmd: (name: string) => `oxide.reload ${name}`,
    unloadCmd: (name: string) => `oxide.unload ${name}`,
  },
  carbon: {
    label: 'Carbon',
    url: IS_WINDOWS
      ? 'https://github.com/CarbonCommunity/Carbon/releases/download/production_build/Carbon.Windows.Release.zip'
      : 'https://github.com/CarbonCommunity/Carbon/releases/download/production_build/Carbon.Linux.Release.tar.gz',
    root: 'carbon',
    dirs: { plugins: 'carbon/plugins', config: 'carbon/configs', data: 'carbon/data', logs: 'carbon/logs' },
    reloadCmd: (name: string) => `c.reload ${name}`,
    unloadCmd: (name: string) => `c.unload ${name}`,
  },
} as const;

export type ModFramework = keyof typeof FRAMEWORKS;

/** Look at the files on disk to see which framework is actually present. */
export function detectFramework(installDir: string): Framework {
  if (fs.existsSync(path.join(installDir, 'carbon', 'managed')) || fs.existsSync(path.join(installDir, 'carbon', 'tools'))) return 'carbon';
  if (fs.existsSync(path.join(installDir, 'RustDedicated_Data', 'Managed', 'Oxide.Rust.dll'))) return 'oxide';
  return 'vanilla';
}

export async function installFramework(cfg: ServerConfig, fw: ModFramework, ctx: JobContext) {
  const def = FRAMEWORKS[fw];
  const other = fw === 'oxide' ? 'carbon' : 'oxide';
  if (detectFramework(cfg.installDir) === other) {
    throw new Error(`${FRAMEWORKS[other].label} is installed. Uninstall it first – the two frameworks cannot run together.`);
  }
  if (MOCK_MODE) {
    ctx.log(`Demo mode: simulating ${def.label} install.`);
    if (fw === 'oxide') fs.writeFileSync(path.join(cfg.installDir, 'RustDedicated_Data', 'Managed', 'Oxide.Rust.dll'), 'mock');
    else fs.mkdirSync(path.join(cfg.installDir, 'carbon', 'managed'), { recursive: true });
  } else {
    ctx.log(`Downloading ${def.label} from ${def.url}`);
    const file = await download(def.url, (pct) => ctx.progress(pct * 0.9));
    ctx.log('Extracting into server directory…');
    await extractArchive(file, cfg.installDir);
    rmSafe(file);
  }
  for (const d of Object.values(def.dirs)) fs.mkdirSync(path.join(cfg.installDir, d), { recursive: true });
  ctx.log(`${def.label} installed. Restart the server to load it.`);
}

export function uninstallFrameworkFiles(cfg: ServerConfig, ctx: JobContext) {
  // Steam "validate" restores the vanilla Managed DLLs that Oxide patches; Carbon uses a doorstop loader we remove here.
  for (const f of ['winhttp.dll', 'doorstop_config.ini', 'libdoorstop.so', '.doorstop_version']) {
    const p = path.join(cfg.installDir, f);
    if (fs.existsSync(p)) { fs.rmSync(p); ctx.log(`Removed ${f}`); }
  }
  for (const d of ['carbon/managed', 'carbon/native', 'carbon/tools']) {
    const p = path.join(cfg.installDir, d);
    if (fs.existsSync(p)) { rmSafe(p); ctx.log(`Removed ${d}/`); }
  }
  if (MOCK_MODE) rmSafe(path.join(cfg.installDir, 'RustDedicated_Data', 'Managed', 'Oxide.Rust.dll'));
  ctx.log('Plugins, configs and data folders were kept.');
}

// ---------------- Plugins ----------------

export interface PluginInfo {
  name: string;
  file: string;
  title?: string;
  author?: string;
  version?: string;
  description?: string;
  enabled: boolean;
  size: number;
  modified: string;
  hasConfig: boolean;
}

function fwDef(cfg: ServerConfig) {
  if (cfg.framework === 'vanilla') throw new HttpError(400, 'No mod framework installed on this server.');
  return FRAMEWORKS[cfg.framework];
}

export function pluginDirs(cfg: ServerConfig) {
  const def = fwDef(cfg);
  const abs = (p: string) => path.join(cfg.installDir, p);
  return {
    plugins: abs(def.dirs.plugins),
    disabled: abs(`${def.root}/plugins-disabled`),
    config: abs(def.dirs.config),
    data: abs(def.dirs.data),
  };
}

export function validPluginName(name: string) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new HttpError(400, 'Invalid plugin name');
  return name;
}

export function parsePluginHeader(src: string) {
  const info = /\[Info\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*"?([\w.\-]+)"?/.exec(src);
  const desc = /\[Description\(\s*"((?:[^"\\]|\\.)*)"\s*\)\]/.exec(src);
  return { title: info?.[1], author: info?.[2], version: info?.[3], description: desc?.[1] };
}

export function listPlugins(cfg: ServerConfig): PluginInfo[] {
  const dirs = pluginDirs(cfg);
  const out: PluginInfo[] = [];
  for (const [dir, enabled] of [[dirs.plugins, true], [dirs.disabled, false]] as const) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.cs')) continue;
      const full = path.join(dir, file);
      const st = fs.statSync(full);
      const name = file.slice(0, -3);
      let header = {};
      try { header = parsePluginHeader(fs.readFileSync(full, 'utf8').slice(0, 20000)); } catch { /* ignore */ }
      out.push({
        name, file, enabled, size: st.size, modified: st.mtime.toISOString(),
        hasConfig: fs.existsSync(path.join(dirs.config, `${name}.json`)),
        ...header,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function pluginPath(cfg: ServerConfig, name: string) {
  validPluginName(name);
  const dirs = pluginDirs(cfg);
  const enabled = path.join(dirs.plugins, `${name}.cs`);
  const disabled = path.join(dirs.disabled, `${name}.cs`);
  if (fs.existsSync(enabled)) return { file: enabled, enabled: true };
  if (fs.existsSync(disabled)) return { file: disabled, enabled: false };
  return { file: enabled, enabled: true, missing: true };
}

export function writePlugin(cfg: ServerConfig, name: string, source: string) {
  validPluginName(name);
  if (!/class\s+\w+/.test(source)) throw new HttpError(400, 'That does not look like a C# plugin.');
  const p = pluginPath(cfg, name);
  fs.mkdirSync(path.dirname(p.file), { recursive: true });
  fs.writeFileSync(p.file, source);
}

export function setPluginEnabled(cfg: ServerConfig, name: string, enabled: boolean) {
  const dirs = pluginDirs(cfg);
  const p = pluginPath(cfg, name);
  if ((p as any).missing) throw new HttpError(404, 'Plugin not found');
  if (p.enabled === enabled) return;
  const target = path.join(enabled ? dirs.plugins : dirs.disabled, `${name}.cs`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.renameSync(p.file, target);
}

export function deletePlugin(cfg: ServerConfig, name: string, removeConfig: boolean, removeData: boolean) {
  const p = pluginPath(cfg, name);
  if ((p as any).missing) throw new HttpError(404, 'Plugin not found');
  fs.rmSync(p.file);
  const dirs = pluginDirs(cfg);
  if (removeConfig) fs.rmSync(path.join(dirs.config, `${name}.json`), { force: true });
  if (removeData) {
    fs.rmSync(path.join(dirs.data, `${name}.json`), { force: true });
    rmSafe(path.join(dirs.data, name));
  }
}

export function pluginConfigPath(cfg: ServerConfig, name: string) {
  validPluginName(name);
  return path.join(pluginDirs(cfg).config, `${name}.json`);
}

/** Download a plugin .cs from a URL (uMod, GitHub raw, Codefling direct link…) and install it. */
export async function installPluginFromUrl(cfg: ServerConfig, url: string): Promise<string> {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new HttpError(400, 'Only http(s) URLs are supported');
  const src = await fetchText(url);
  const fromUrl = path.basename(u.pathname).replace(/\.cs$/i, '');
  const fromClass = /class\s+(\w+)\s*:\s*(?:Rust|Covalence|Carbon)?Plugin/.exec(src)?.[1];
  const name = validPluginName(fromClass ?? fromUrl);
  writePlugin(cfg, name, src);
  return name;
}

// ---------------- uMod catalogue ----------------

export interface UmodPlugin {
  name: string;
  title: string;
  description: string;
  author: string;
  version: string;
  downloads: number;
  downloadUrl: string;
  url: string;
  iconUrl?: string;
  updatedAt?: string;
}

function mapUmod(p: any): UmodPlugin {
  return {
    name: p.name,
    title: p.title ?? p.name,
    description: p.description ?? '',
    author: p.author ?? p.author_name ?? '',
    version: p.latest_release_version ?? p.latest_release_version_formatted ?? '',
    downloads: Number(p.downloads ?? 0),
    downloadUrl: p.download_url ?? `https://umod.org/plugins/${p.name}.cs`,
    url: p.url ?? `https://umod.org/plugins/${p.slug ?? p.name}`,
    iconUrl: p.icon_url ?? undefined,
    updatedAt: p.latest_release_at ?? p.updated_at ?? undefined,
  };
}

export async function searchUmod(query: string, page = 1, sort = 'downloads') {
  const params = new URLSearchParams({ query, page: String(page), sort, sortdir: sort === 'title' ? 'asc' : 'desc', filter: '' });
  params.append('categories[]', 'rust');
  const txt = await fetchText(`https://umod.org/plugins/search.json?${params}`);
  const json = JSON.parse(txt);
  return {
    page: json.current_page ?? page,
    lastPage: json.last_page ?? 1,
    total: json.total ?? 0,
    plugins: (json.data ?? []).map(mapUmod) as UmodPlugin[],
  };
}

export async function umodLatestVersion(name: string): Promise<string | undefined> {
  try {
    const json = JSON.parse(await fetchText(`https://umod.org/plugins/${encodeURIComponent(name)}.json`));
    return json.latest_release_version ?? undefined;
  } catch { return undefined; }
}
