import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, save } from './store.js';

const SESSION_TTL = 30 * 24 * 3600 * 1000;

function hash(password: string, salt: string) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function isSetup() { return db.auth !== null; }

export function setPassword(password: string) {
  if (password.length < 8) throw Object.assign(new Error('Password must be at least 8 characters'), { status: 400 });
  const salt = crypto.randomBytes(16).toString('hex');
  db.auth = { salt, hash: hash(password, salt) };
  db.sessions = {};
  save(true);
}

export function checkPassword(password: string) {
  if (!db.auth) return false;
  const a = Buffer.from(hash(password, db.auth.salt), 'hex');
  const b = Buffer.from(db.auth.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createSession() {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  for (const [t, s] of Object.entries(db.sessions)) if (s.expires < now) delete db.sessions[t];
  db.sessions[token] = { created: now, expires: now + SESSION_TTL };
  save();
  return token;
}

export function validToken(token: string | undefined | null) {
  if (!token) return false;
  const s = db.sessions[token];
  return !!s && s.expires > Date.now();
}

export function revoke(token: string) { delete db.sessions[token]; save(); }

export function tokenFrom(req: Request) {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7);
  return (req.query.token as string) || undefined;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (validToken(tokenFrom(req))) return next();
  res.status(401).json({ error: 'Not signed in' });
}

// Basic brute-force protection for the login endpoint.
const attempts = new Map<string, { n: number; until: number }>();
export function loginRateLimit(ip: string) {
  const a = attempts.get(ip);
  if (a && a.until > Date.now() && a.n >= 5) return false;
  return true;
}
export function loginFailed(ip: string) {
  const a = attempts.get(ip) ?? { n: 0, until: 0 };
  a.n = a.until > Date.now() ? a.n + 1 : 1;
  a.until = Date.now() + 5 * 60000;
  attempts.set(ip, a);
}
export function loginOk(ip: string) { attempts.delete(ip); }
