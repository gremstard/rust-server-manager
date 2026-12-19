import WebSocket from 'ws';
import { EventEmitter } from 'node:events';

export interface RconMessage { Message: string; Identifier: number; Type: string; Stacktrace?: string }

/**
 * Client for Rust's WebSocket RCON (rcon.web 1).
 * Emits 'message' for broadcasts (Identifier <= 0), 'open' and 'close'.
 */
export class RconClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private nextId = 1000;
  private pending = new Map<number, { resolve: (m: RconMessage) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  connected = false;

  constructor(private host: string, private port: number, private password: string) { super(); }

  connect(timeoutMs = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `ws://${this.host}:${this.port}/${encodeURIComponent(this.password)}`;
      const ws = new WebSocket(url, { handshakeTimeout: timeoutMs });
      this.ws = ws;
      let settled = false;
      ws.on('open', () => { this.connected = true; settled = true; this.emit('open'); resolve(); });
      ws.on('message', (data) => {
        let msg: RconMessage;
        try { msg = JSON.parse(data.toString()); } catch { return; }
        const p = this.pending.get(msg.Identifier);
        if (p) { clearTimeout(p.timer); this.pending.delete(msg.Identifier); p.resolve(msg); }
        else this.emit('message', msg);
      });
      ws.on('error', (err) => { if (!settled) { settled = true; reject(err); } });
      ws.on('close', () => {
        this.connected = false;
        for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('RCON connection closed')); }
        this.pending.clear();
        this.emit('close');
        if (!settled) { settled = true; reject(new Error('RCON connection closed')); }
      });
    });
  }

  send(command: string, timeoutMs = 10000): Promise<RconMessage> {
    if (!this.ws || !this.connected) return Promise.reject(new Error('RCON not connected'));
    const id = this.nextId++;
    if (this.nextId > 2_000_000_000) this.nextId = 1000;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`RCON timeout: ${command}`)); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws!.send(JSON.stringify({ Identifier: id, Message: command, Name: 'WebRcon' }));
    });
  }

  close() { try { this.ws?.close(); } catch { /* ignore */ } this.ws = null; this.connected = false; }
}
