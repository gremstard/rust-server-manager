import crypto from 'node:crypto';
import { emit } from './events.js';

export interface Job {
  id: string;
  serverId?: string;
  title: string;
  status: 'running' | 'success' | 'error';
  progress?: number;
  log: string[];
  error?: string;
  startedAt: number;
  endedAt?: number;
}

export interface JobContext {
  log: (line: string) => void;
  progress: (pct: number) => void;
  job: Job;
}

const jobs = new Map<string, Job>();
const MAX_LOG = 2000;

function publish(job: Job) {
  emit({ type: 'job', job: { ...job, log: job.log.slice(-50) } });
}

/** Run a long task in the background, streaming its log to the UI. */
export function runJob(title: string, serverId: string | undefined, fn: (ctx: JobContext) => Promise<void>): Job {
  const job: Job = { id: crypto.randomUUID(), serverId, title, status: 'running', log: [], startedAt: Date.now() };
  jobs.set(job.id, job);
  let lastPublish = 0;
  const ctx: JobContext = {
    job,
    log: (line) => {
      for (const l of String(line).split(/\r?\n/)) {
        if (!l.trim()) continue;
        job.log.push(l);
        if (job.log.length > MAX_LOG) job.log.splice(0, job.log.length - MAX_LOG);
      }
      const now = Date.now();
      if (now - lastPublish > 250) { lastPublish = now; publish(job); }
    },
    progress: (pct) => { job.progress = Math.max(0, Math.min(100, pct)); },
  };
  publish(job);
  fn(ctx)
    .then(() => { job.status = 'success'; job.progress = 100; })
    .catch((err) => { job.status = 'error'; job.error = err?.message ?? String(err); job.log.push('ERROR: ' + job.error); })
    .finally(() => { job.endedAt = Date.now(); publish(job); pruneJobs(); });
  return job;
}

/** Same as runJob but resolves when the job finishes (used by schedules). */
export function runJobAndWait(title: string, serverId: string | undefined, fn: (ctx: JobContext) => Promise<void>): Promise<Job> {
  return new Promise((resolve) => {
    const job = runJob(title, serverId, async (ctx) => { await fn(ctx); });
    const check = setInterval(() => { if (job.status !== 'running') { clearInterval(check); resolve(job); } }, 200);
  });
}

function pruneJobs() {
  const finished = [...jobs.values()].filter((j) => j.status !== 'running').sort((a, b) => b.startedAt - a.startedAt);
  for (const j of finished.slice(50)) jobs.delete(j.id);
}

export function listJobs(serverId?: string): Job[] {
  return [...jobs.values()]
    .filter((j) => !serverId || j.serverId === serverId)
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((j) => ({ ...j, log: j.log.slice(-50) }));
}
export function getJob(id: string) { return jobs.get(id); }
export function serverHasRunningJob(serverId: string) {
  return [...jobs.values()].some((j) => j.serverId === serverId && j.status === 'running');
}
