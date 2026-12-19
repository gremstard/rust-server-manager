import { Cron } from 'croner';
import { db } from './store.js';
import { runScheduledAction } from './operations.js';
import { manager } from './instance.js';

const crons = new Map<string, Cron>();

/** (Re)build all cron jobs from the stored schedules. Call after any schedule change. */
export function syncSchedules() {
  for (const c of crons.values()) c.stop();
  crons.clear();
  for (const s of db.servers) {
    for (const sch of s.schedules ?? []) {
      if (!sch.enabled) continue;
      try {
        const job = new Cron(sch.cron, { protect: true, domAndDow: true }, async () => {
          try {
            manager.get(s.id).log(`[schedule] Running "${sch.action}"`);
            await runScheduledAction(s.id, sch.action, sch.payload, sch.warnMinutes ?? 0);
          } catch (e: any) {
            manager.get(s.id).log(`[schedule] ${sch.action} failed: ${e.message}`);
          }
        });
        crons.set(`${s.id}:${sch.id}`, job);
      } catch (e: any) {
        console.error(`[scheduler] invalid cron "${sch.cron}" for ${s.name}: ${e.message}`);
      }
    }
  }
}

export function nextRuns(serverId: string): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, job] of crons) {
    const [sid, schId] = key.split(':');
    if (sid === serverId) out[schId] = job.nextRun()?.toISOString() ?? null;
  }
  return out;
}

export function validateCron(expr: string): string | null {
  try { const c = new Cron(expr, { paused: true, domAndDow: true }); const n = c.nextRun(); c.stop(); return n ? null : 'Never fires'; }
  catch (e: any) { return e.message; }
}
