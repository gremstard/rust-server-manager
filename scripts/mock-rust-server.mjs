#!/usr/bin/env node
// A tiny stand-in for RustDedicated used by demo mode (RSM_MOCK=1) and tests.
// It accepts the same +convar arguments, prints Rust-like console output and
// speaks the WebSocket RCON protocol, so the whole panel can be exercised
// without downloading the real ~10 GB server.
import { WebSocketServer } from 'ws';
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const cv = {};
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('+')) { cv[argv[i].slice(1)] = argv[i + 1]; i++; }
}
const port = Number(cv['rcon.port'] ?? 28016);
const password = cv['rcon.password'] ?? '';
const identity = cv['server.identity'] ?? 'main';
const start = Date.now();
const log = (m) => process.stdout.write(m + '\n');

const names = ['Bushwookie', 'NakedBob', 'RockMan', 'Gr1nder', 'Twiggy', 'Ab0ss', 'SheetMetalSam', 'ToolCupboard'];
const players = new Map();

log(`Loading Prefab Bundles…`);
log(`Server: ${cv['server.hostname'] ?? 'Rust Server'}  map=${cv['server.level'] ?? 'Procedural Map'} size=${cv['server.worldsize']} seed=${cv['server.seed']}`);
const saveDir = path.join(process.cwd(), 'server', identity);
fs.mkdirSync(path.join(saveDir, 'cfg'), { recursive: true });
const mapFile = path.join(saveDir, `proceduralmap.${cv['server.worldsize']}.${cv['server.seed']}.map`);
if (!fs.existsSync(mapFile)) { log('Generating procedural map…'); fs.writeFileSync(mapFile, 'mock map'); }
for (const fw of ['oxide', 'carbon']) {
  const dir = path.join(process.cwd(), fw, 'plugins');
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith('.cs')) log(`Loaded plugin ${f.slice(0, -3)} v1.0.0 by mock`);
}

const wss = new WebSocketServer({ port, host: '127.0.0.1' });
const clients = new Set();
const broadcast = (Message, Type = 'Generic') => {
  for (const ws of clients) ws.send(JSON.stringify({ Message, Identifier: 0, Type, Stacktrace: '' }));
};
wss.on('connection', (ws, req) => {
  if (decodeURIComponent((req.url ?? '/').slice(1)) !== password) { ws.close(); return; }
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
    const reply = (Message) => ws.send(JSON.stringify({ Message, Identifier: msg.Identifier, Type: 'Generic', Stacktrace: '' }));
    reply(handle(String(msg.Message ?? '')));
  });
});

function handle(cmd) {
  const [name, ...rest] = cmd.trim().split(/\s+/);
  const arg = rest.join(' ');
  switch (name.toLowerCase()) {
    case 'serverinfo':
      return JSON.stringify({
        Hostname: cv['server.hostname'], MaxPlayers: Number(cv['server.maxplayers'] ?? 100), Players: players.size, Queued: 0, Joining: 0,
        EntityCount: 120000 + Math.floor(Math.random() * 5000), GameTime: new Date().toISOString(), Uptime: Math.floor((Date.now() - start) / 1000),
        Map: cv['server.level'] ?? 'Procedural Map', Framerate: 240 + Math.floor(Math.random() * 16), Memory: 4200 + Math.floor(Math.random() * 300),
        Collections: 0, NetworkIn: 20000 + Math.floor(Math.random() * 5000), NetworkOut: 80000 + Math.floor(Math.random() * 20000), Restarting: false,
      });
    case 'playerlist':
      return JSON.stringify([...players.values()].map((p) => ({ ...p, ConnectedSeconds: Math.floor((Date.now() - p.joined) / 1000), Ping: 30 + Math.floor(Math.random() * 40) })));
    case 'say': broadcast(JSON.stringify({ Channel: 0, Message: arg.replace(/^"|"$/g, ''), UserId: '0', Username: 'SERVER', Color: '#eee', Time: Date.now() / 1000 }), 'Chat'); log(`[CHAT] SERVER : ${arg}`); return '';
    case 'kick': { const id = rest[0]; const p = players.get(id); if (p) { players.delete(id); log(`Kicked ${p.DisplayName}`); } return p ? `Kicked ${p.DisplayName}` : 'Player not found'; }
    case 'server.save': log('Saving complete'); return 'Saved';
    case 'status': return `hostname: ${cv['server.hostname']}\nplayers : ${players.size} (${cv['server.maxplayers']} max)`;
    case 'quit': log('Quitting…'); setTimeout(() => process.exit(0), 300); return 'Quitting';
    default:
      if (cv[name] !== undefined && rest.length) { cv[name] = arg.replace(/^"|"$/g, ''); return `${name}: "${cv[name]}"`; }
      if (cv[name] !== undefined) return `${name}: "${cv[name]}"`;
      return `Command '${name}' executed (mock)`;
  }
}

setTimeout(() => log('Server startup complete'), 1500);

// Simulate players joining, chatting and leaving.
setInterval(() => {
  if (players.size < 5 && Math.random() < 0.6) {
    const id = '7656119' + String(Math.floor(Math.random() * 1e10)).padStart(10, '0');
    const n = names[Math.floor(Math.random() * names.length)];
    players.set(id, { SteamID: id, OwnerSteamID: '0', DisplayName: n, Ping: 40, Address: `10.0.0.${players.size + 2}:5000`, joined: Date.now(), Health: 100, ViolationLevel: 0 });
    log(`${n}[${id}] has entered the game`);
  } else if (players.size) {
    const p = [...players.values()][Math.floor(Math.random() * players.size)];
    const msgs = ['anyone got a hatchet?', 'raid at oxum?', 'nice base lol', 'gg', 'outpost trade?'];
    const m = msgs[Math.floor(Math.random() * msgs.length)];
    broadcast(JSON.stringify({ Channel: 0, Message: m, UserId: p.SteamID, Username: p.DisplayName, Color: '#5af', Time: Date.now() / 1000 }), 'Chat');
    log(`[CHAT] ${p.DisplayName}[${p.SteamID}] : ${m}`);
  }
}, 6000);

readline.createInterface({ input: process.stdin }).on('line', (l) => { const out = handle(l); if (out) log(out); });
process.on('SIGTERM', () => process.exit(0));
