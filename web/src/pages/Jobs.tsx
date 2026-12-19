import { useApp } from '../store';
import { Empty, JobView } from '../components';
import { fmtDate } from '../api';

export function JobsPage() {
  const { jobs, servers } = useApp();
  return (
    <div className="page">
      <header className="page-head"><div><h1>Tasks</h1><p className="muted">Installs, updates, wipes, backups and other background work.</p></div></header>
      {!jobs.length && <Empty title="No tasks yet" />}
      <div className="stack">
        {jobs.map((j) => (
          <div key={j.id} className="card">
            <div className="card-body">
              <div className="muted small">{servers.find((s) => s.id === j.serverId)?.name ?? 'Panel'} · {fmtDate(j.startedAt)}</div>
              <JobView job={j} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
