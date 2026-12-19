import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import AdmZip from 'adm-zip';
import * as tar from 'tar';
import { PATHS } from './config.js';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function randomPassword(len = 20) {
  return crypto.randomBytes(len).toString('base64url').slice(0, len);
}

/** Download a URL to a temp file and return its path. */
export async function download(url: string, onProgress?: (pct: number, bytes: number) => void): Promise<string> {
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'rust-server-manager' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status} ${res.statusText}): ${url}`);
  const total = Number(res.headers.get('content-length') ?? 0);
  const name = path.basename(new URL(res.url || url).pathname) || 'download';
  const file = path.join(PATHS.tmp, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${name}`);
  let received = 0;
  const body = Readable.fromWeb(res.body as any);
  body.on('data', (chunk: Buffer) => {
    received += chunk.length;
    if (onProgress) onProgress(total ? (received / total) * 100 : 0, received);
  });
  await pipeline(body, fs.createWriteStream(file));
  return file;
}

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'rust-server-manager', Accept: 'application/json, text/plain, */*' } });
  if (!res.ok) throw new Error(`Request failed (${res.status}): ${url}`);
  return res.text();
}

/** Extract a .zip or .tar.gz archive into dest (overwriting). */
export async function extractArchive(file: string, dest: string) {
  fs.mkdirSync(dest, { recursive: true });
  if (/\.zip$/i.test(file)) {
    const zip = new AdmZip(file);
    for (const entry of zip.getEntries()) {
      const target = path.resolve(dest, entry.entryName);
      if (!isInside(dest, target)) throw new Error(`Archive entry escapes target: ${entry.entryName}`);
    }
    zip.extractAllTo(dest, true, true);
  } else if (/\.(tar\.gz|tgz|tar)$/i.test(file)) {
    await tar.extract({ file, cwd: dest });
  } else {
    throw new Error(`Unsupported archive: ${path.basename(file)}`);
  }
}

export function isInside(root: string, target: string) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Resolve a user-supplied relative path inside root or throw. */
export function safeJoin(root: string, rel: string) {
  const target = path.resolve(root, rel.replace(/^[/\\]+/, ''));
  if (!isInside(root, target)) throw new HttpError(400, 'Path escapes server directory');
  return target;
}

export function rmSafe(p: string) { fs.rmSync(p, { recursive: true, force: true }); }

export function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

/** Split a command line string into args, honoring quotes. */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] ?? m[3]);
  return out;
}
