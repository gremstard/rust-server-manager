import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Job, OptionDef, OptionValue } from './api';
import { useApp } from './store';

export function Button({ kind = 'default', small, busy, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'default' | 'primary' | 'danger' | 'ghost' | 'success'; small?: boolean; busy?: boolean }) {
  return (
    <button {...rest} disabled={rest.disabled || busy} className={`btn btn-${kind}${small ? ' btn-sm' : ''} ${rest.className ?? ''}`}>
      {busy && <span className="spinner" />}{children}
    </button>
  );
}

/** A button that runs an async action, shows a spinner and reports errors as toasts. */
export function ActionButton({ action, ok, confirm, ...rest }: Omit<Parameters<typeof Button>[0], 'onClick'> & { action: () => Promise<unknown>; ok?: string; confirm?: string }) {
  const { run } = useApp();
  const [busy, setBusy] = useState(false);
  return <Button {...rest} busy={busy} onClick={async () => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true); await run(action, ok); setBusy(false);
  }} />;
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && <header className="card-head"><h3>{title}</h3><div className="row gap-s">{actions}</div></header>}
      <div className="card-body">{children}</div>
    </section>
  );
}

export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' modal-wide' : ''}`} role="dialog" aria-label={title}>
        <header className="card-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`toggle${disabled ? ' disabled' : ''}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track"><span className="thumb" /></span>
      {label && <span>{label}</span>}
    </label>
  );
}

export function Field({ label, hint, children, wide }: { label: ReactNode; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`field${wide ? ' field-wide' : ''}`}>
      <label className="field-label">{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

const STATE_LABEL: Record<string, string> = {
  'not-installed': 'Not installed', stopped: 'Stopped', starting: 'Starting', running: 'Online', stopping: 'Stopping', busy: 'Working',
};
export function StatusBadge({ state, detail }: { state: string; detail?: string }) {
  return <span className={`badge state-${state}`} title={detail}><span className="dot" />{STATE_LABEL[state] ?? state}{detail ? ` · ${detail}` : ''}</span>;
}

export function Progress({ value }: { value?: number }) {
  return <div className="progress"><div style={{ width: `${value ?? 0}%` }} className={value === undefined ? 'indeterminate' : ''} /></div>;
}

export function JobView({ job }: { job: Job }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [job.log.length]);
  return (
    <div className="job">
      <div className="row between">
        <strong>{job.title}</strong>
        <span className={`badge job-${job.status}`}>{job.status === 'running' ? `${Math.round(job.progress ?? 0)}%` : job.status}</span>
      </div>
      {job.status === 'running' && <Progress value={job.progress || undefined} />}
      <pre ref={ref} className="job-log">{job.log.join('\n')}</pre>
    </div>
  );
}

/** Renders the right input for a convar definition. */
export function OptionInput({ def, value, onChange }: { def: OptionDef; value: OptionValue | undefined; onChange: (v: OptionValue) => void }) {
  const v = value ?? def.default;
  const [reveal, setReveal] = useState(false);
  switch (def.type) {
    case 'boolean':
      return <Toggle checked={v === true || v === 'true'} onChange={onChange} disabled={def.managed} />;
    case 'number':
      return <input type="number" value={String(v)} min={def.min} max={def.max} step={def.step ?? 1} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />;
    case 'select':
      return <select value={String(v)} onChange={(e) => onChange(e.target.value)}>{def.choices?.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>;
    case 'text':
      return <textarea rows={4} value={String(v)} onChange={(e) => onChange(e.target.value)} />;
    case 'password':
      return (
        <div className="row gap-s">
          <input type={reveal ? 'text' : 'password'} value={String(v)} onChange={(e) => onChange(e.target.value)} autoComplete="new-password" className="grow" />
          <Button small kind="ghost" type="button" onClick={() => setReveal(!reveal)}>{reveal ? 'Hide' : 'Show'}</Button>
        </div>
      );
    default:
      return <input type={def.type === 'url' ? 'url' : 'text'} value={String(v)} readOnly={def.managed} onChange={(e) => onChange(e.target.value)} placeholder={def.type === 'url' ? 'https://…' : undefined} />;
  }
}

export function Sparkline({ data, color = 'var(--accent)', height = 36 }: { data: number[]; color?: string; height?: number }) {
  if (data.length < 2) return <div className="spark-empty" style={{ height }} />;
  const w = 200;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * w},${height - 2 - ((d - min) / (max - min || 1)) * (height - 4)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" style={{ height }}>
      <polyline points={`0,${height} ${pts} ${w},${height}`} fill={color} opacity="0.12" stroke="none" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><h4>{title}</h4>{children}</div>;
}

export function Toasts() {
  const { toasts } = useApp();
  return <div className="toasts">{toasts.map((t) => <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>)}</div>;
}

export function CodeEditor({ value, onChange, language, rows = 24, readOnly }: { value: string; onChange?: (v: string) => void; language?: string; rows?: number; readOnly?: boolean }) {
  return (
    <textarea
      className="code" spellCheck={false} rows={rows} value={value} readOnly={readOnly} data-lang={language}
      onChange={(e) => onChange?.(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Tab' && onChange) {
          e.preventDefault();
          const t = e.currentTarget; const s = t.selectionStart; const end = t.selectionEnd;
          const next = value.slice(0, s) + '  ' + value.slice(end);
          onChange(next);
          requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2; });
        }
      }}
    />
  );
}
