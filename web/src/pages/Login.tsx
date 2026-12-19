import { useState } from 'react';
import { api, auth } from '../api';
import { Button } from '../components';

export function Login({ firstRun, onDone }: { firstRun: boolean; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (firstRun && password !== confirm) { setError('Passwords do not match'); return; }
    setBusy(true);
    try {
      const { token } = await api<{ token: string }>(firstRun ? '/auth/setup' : '/auth/login', { body: { password } });
      auth.set(token);
      onDone();
    } catch (err: any) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div className="center-screen">
      <form className="card login" onSubmit={submit}>
        <div className="brand big"><span className="logo">R</span><div><strong>Rust Server Manager</strong><small>{firstRun ? 'First-time setup' : 'Sign in'}</small></div></div>
        {firstRun && <p className="muted">Choose an admin password. Anyone who can reach this panel and knows it can control your servers.</p>}
        <label className="field-label">Password</label>
        <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={firstRun ? 'new-password' : 'current-password'} />
        {firstRun && <><label className="field-label">Confirm password</label><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></>}
        {error && <div className="error">{error}</div>}
        <Button kind="primary" busy={busy} type="submit">{firstRun ? 'Create admin password' : 'Sign in'}</Button>
      </form>
    </div>
  );
}
