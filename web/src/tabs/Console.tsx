import { useEffect, useMemo, useRef, useState } from 'react';
import { api, onSocket } from '../api';
import { useApp } from '../store';
import { Button, Card } from '../components';
import type { TabProps } from '../pages/ServerPage';

interface Line { ts: number; line: string }
interface Chat { ts: number; username: string; userId: string; message: string; channel: number }

const QUICK = ['status', 'serverinfo', 'server.save', 'server.writecfg', 'env.time 12', 'weather.load Clear', 'playerlist', 'oxide.version', 'c.version'];

function lineClass(l: string) {
  if (l.startsWith('>')) return 'cmd';
  if (l.startsWith('[panel]') || l.startsWith('[schedule]')) return 'panel';
  if (/error|exception|failed/i.test(l)) return 'err';
  if (/warn/i.test(l)) return 'warn';
  if (/\[chat\]/i.test(l)) return 'chat';
  if (/has entered the game|disconnecting/i.test(l)) return 'join';
  return '';
}

export function Console({ server }: TabProps) {
  const { run } = useApp();
  const id = server.id;
  const [lines, setLines] = useState<Line[]>([]);
  const [chat, setChat] = useState<Chat[]>([]);
  const [cmd, setCmd] = useState('');
  const [say, setSay] = useState('');
  const [filter, setFilter] = useState('');
  const [follow, setFollow] = useState(true);
  const [history, setHistory] = useState<string[]>(() => JSON.parse(localStorage.getItem('rsm.cmdhist') ?? '[]'));
  const [hIdx, setHIdx] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const chatBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api(`/servers/${id}/logs`).then((r) => { setLines(r.logs); setChat(r.chat); });
    return onSocket((ev) => {
      if (ev.serverId !== id) return;
      if (ev.type === 'log') setLines((l) => (l.length > 3000 ? [...l.slice(-2500), ev] : [...l, ev]));
      if (ev.type === 'chat') setChat((c) => [...c.slice(-499), ev]);
    });
  }, [id]);

  const shown = useMemo(() => (filter ? lines.filter((l) => l.line.toLowerCase().includes(filter.toLowerCase())) : lines), [lines, filter]);
  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight; }, [shown, follow]);
  useEffect(() => { if (chatBox.current) chatBox.current.scrollTop = chatBox.current.scrollHeight; }, [chat]);

  const send = async (c: string) => {
    if (!c.trim()) return;
    const h = [c, ...history.filter((x) => x !== c)].slice(0, 50);
    setHistory(h); localStorage.setItem('rsm.cmdhist', JSON.stringify(h)); setHIdx(-1);
    setCmd('');
    await run(() => api(`/servers/${id}/command`, { body: { command: c } }));
  };

  const running = server.runtime.running;
  return (
    <div className="console-layout">
      <Card className="console-card" title="Server console" actions={<>
        <input className="filter" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Button small kind="ghost" onClick={() => setFollow(!follow)}>{follow ? 'Pause scroll' : 'Follow'}</Button>
        <Button small kind="ghost" onClick={() => setLines([])}>Clear</Button>
      </>}>
        <div className="console" ref={box} onScroll={(e) => {
          const el = e.currentTarget;
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
          if (atBottom !== follow) setFollow(atBottom);
        }}>
          {shown.map((l, i) => <div key={i} className={`ln ${lineClass(l.line)}`}><span className="ts">{new Date(l.ts).toLocaleTimeString()}</span>{l.line}</div>)}
          {!shown.length && <div className="muted">{running ? 'Waiting for output…' : 'Server is not running. Output from the next start will appear here.'}</div>}
        </div>
        <form className="cmd-row" onSubmit={(e) => { e.preventDefault(); send(cmd); }}>
          <span className="prompt">&gt;</span>
          <input value={cmd} disabled={!running} placeholder={running ? 'Type a console command… (↑/↓ for history)' : 'Start the server to send commands'}
            onChange={(e) => setCmd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') { e.preventDefault(); const i = Math.min(hIdx + 1, history.length - 1); setHIdx(i); setCmd(history[i] ?? ''); }
              if (e.key === 'ArrowDown') { e.preventDefault(); const i = Math.max(hIdx - 1, -1); setHIdx(i); setCmd(i < 0 ? '' : history[i]); }
            }} />
          <Button kind="primary" disabled={!running} type="submit">Send</Button>
        </form>
        <div className="row gap-s wrap mt">
          {QUICK.map((q) => <Button key={q} small kind="ghost" disabled={!running} onClick={() => send(q)}>{q}</Button>)}
        </div>
      </Card>
      <Card className="chat-card" title="Chat">
        <div className="chat" ref={chatBox}>
          {chat.map((c, i) => (
            <div key={i} className="chat-line">
              <span className="ts">{new Date(c.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              {c.channel === 1 && <span className="tag">TEAM</span>}
              <strong className={c.userId === '0' ? 'server-name' : ''}>{c.username}</strong> {c.message}
            </div>
          ))}
          {!chat.length && <div className="muted small">No chat messages yet.</div>}
        </div>
        <form className="cmd-row" onSubmit={async (e) => { e.preventDefault(); if (!say.trim()) return; const m = say; setSay(''); await run(() => api(`/servers/${id}/command`, { body: { command: `say ${m}` } })); }}>
          <input value={say} disabled={!running} onChange={(e) => setSay(e.target.value)} placeholder="Message everyone as SERVER…" />
          <Button disabled={!running} type="submit">Say</Button>
        </form>
      </Card>
    </div>
  );
}
