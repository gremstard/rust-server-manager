import { useEffect, useState } from 'react';
import { api, fmtDate, type Schedule } from '../api';
import { useApp } from '../store';
import { ActionButton, Button, Card, Empty, Field, Toggle } from '../components';
import type { TabProps } from '../pages/ServerPage';

const ACTIONS: Record<string, { label: string; payload?: string; warn?: boolean }> = {
  restart: { label: 'Restart', warn: true },
  update: { label: 'Update if a new build is out', warn: true },
  'wipe-map': { label: 'Map wipe (backs up first)', warn: true },
  'wipe-full': { label: 'Full wipe (backs up first)', warn: true },
  backup: { label: 'Backup' },
  announce: { label: 'Chat announcement', payload: 'Message' },
  command: { label: 'Run console commands', payload: 'Commands (one per line)' },
  start: { label: 'Start server' },
  stop: { label: 'Stop server', warn: true },
};

const PRESETS: { label: string; s: Omit<Schedule, 'id' | 'enabled'> }[] = [
  { label: 'Daily restart at 05:00', s: { cron: '0 5 * * *', action: 'restart', warnMinutes: 10 } },
  { label: 'Backup every 6 hours', s: { cron: '0 */6 * * *', action: 'backup' } },
  { label: 'Auto-update (checked hourly)', s: { cron: '15 * * * *', action: 'update', warnMinutes: 5 } },
  { label: 'Monthly force-wipe (1st Thu, 19:00)', s: { cron: '0 19 1-7 * 4', action: 'wipe-map', warnMinutes: 15 } },
  { label: 'Weekly map wipe (Thu 18:00)', s: { cron: '0 18 * * 4', action: 'wipe-map', warnMinutes: 15 } },
  { label: 'Discord reminder every 30 min', s: { cron: '*/30 * * * *', action: 'announce', payload: 'Join our Discord: discord.gg/yourserver' } },
];

function describeCron(c: string) {
  const p = c.trim().split(/\s+/);
  if (p.length !== 5) return '';
  const [m, h, dom, mon, dow] = p;
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const time = /^\d+$/.test(m) && /^\d+$/.test(h) ? `at ${h.padStart(2, '0')}:${m.padStart(2, '0')}` : '';
  if (dom === '*' && mon === '*' && dow === '*' && time) return `Every day ${time}`;
  if (dom === '*' && mon === '*' && /^\d$/.test(dow) && time) return `Every ${days[Number(dow)]} ${time}`;
  if (dom === '1-7' && /^\d$/.test(dow) && time) return `First ${days[Number(dow)]} of the month ${time}`;
  if (/^\*\/\d+$/.test(h) && /^\d+$/.test(m)) return `Every ${h.slice(2)} hours at :${m.padStart(2, '0')}`;
  if (/^\*\/\d+$/.test(m) && h === '*') return `Every ${m.slice(2)} minutes`;
  if (/^\d+$/.test(m) && h === '*') return `Every hour at :${m.padStart(2, '0')}`;
  return '';
}

export function Schedules({ server, reload }: TabProps) {
  const { run } = useApp();
  const [list, setList] = useState<Schedule[]>(server.schedules);
  useEffect(() => { setList(server.schedules); }, [server.id, JSON.stringify(server.schedules)]);
  const dirty = JSON.stringify(list) !== JSON.stringify(server.schedules);
  const upd = (i: number, patch: Partial<Schedule>) => setList(list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const add = (s: Omit<Schedule, 'id' | 'enabled'>) => setList([...list, { ...s, id: '', enabled: true }]);

  return (
    <div className="stack">
      <Card title="Scheduled tasks" actions={<Button small onClick={() => add({ cron: '0 5 * * *', action: 'restart', warnMinutes: 5 })}>+ Add</Button>}>
        <p className="muted small mb">Times use standard cron syntax (<code>minute hour day-of-month month day-of-week</code>) in the panel machine's timezone. Countdown warnings are broadcast in chat before restarts, updates and wipes.</p>
        {!list.length && <Empty title="No schedules">Add one, or start from a preset below.</Empty>}
        {list.map((s, i) => {
          const a = ACTIONS[s.action];
          return (
            <div key={i} className={`schedule${s.enabled ? '' : ' dim'}`}>
              <Toggle checked={s.enabled} onChange={(v) => upd(i, { enabled: v })} />
              <Field label="Action">
                <select value={s.action} onChange={(e) => upd(i, { action: e.target.value })}>{Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
              </Field>
              <Field label="When (cron)" hint={describeCron(s.cron) || (s.id && server.nextRuns[s.id] ? `Next: ${fmtDate(server.nextRuns[s.id])}` : '\u00a0')}>
                <input value={s.cron} onChange={(e) => upd(i, { cron: e.target.value })} className="mono" />
              </Field>
              {a?.warn && (
                <Field label="Warn (min)">
                  <input type="number" min={0} max={60} value={s.warnMinutes ?? 0} onChange={(e) => upd(i, { warnMinutes: Number(e.target.value) })} />
                </Field>
              )}
              {a?.payload && (
                <Field label={a.payload} wide>
                  {s.action === 'command'
                    ? <textarea rows={2} value={s.payload ?? ''} onChange={(e) => upd(i, { payload: e.target.value })} className="mono" />
                    : <input value={s.payload ?? ''} onChange={(e) => upd(i, { payload: e.target.value })} />}
                </Field>
              )}
              <div className="schedule-side">
                {s.id && server.nextRuns[s.id] && <small className="muted">Next run<br />{fmtDate(server.nextRuns[s.id])}</small>}
                <Button small kind="ghost" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</Button>
              </div>
            </div>
          );
        })}
        <div className="row gap-s mt">
          <ActionButton kind="primary" disabled={!dirty} action={async () => { await api(`/servers/${server.id}`, { method: 'PUT', body: { schedules: list } }); await reload(); }} ok="Schedules saved">Save schedules</ActionButton>
          {dirty && <Button kind="ghost" onClick={() => setList(server.schedules)}>Discard</Button>}
        </div>
      </Card>
      <Card title="Presets">
        <div className="chips">{PRESETS.map((p) => <button key={p.label} className="chip" onClick={() => add(p.s)}>+ {p.label}</button>)}</div>
        <p className="hint mt">When both day-of-month and day-of-week are set, both must match – so <code>0 19 1-7 * 4</code> means "the first Thursday of the month at 19:00", Facepunch's force-wipe day. Check the time zone: the official update lands at 19:00 UK time.</p>
      </Card>
    </div>
  );
}
