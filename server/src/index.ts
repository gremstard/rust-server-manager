import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { HOST, MOCK_MODE, PORT, DATA_DIR } from './config.js';
import { api } from './api.js';
import { hub, type HubEvent } from './events.js';
import { validToken } from './auth.js';
import { db, save } from './store.js';
import { manager } from './instance.js';
import { syncSchedules } from './scheduler.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use('/api', api);

// Serve the built web UI.
const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(here, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
} else {
  app.get('/', (_req, res) => res.type('text').send('Web UI not built. Run "npm run build" or use "npm run dev" and open http://localhost:5173'));
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname !== '/ws' || !validToken(url.searchParams.get('token'))) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  // Clients can narrow log/chat traffic to a single server: {"subscribe": "<id>"}.
  let subscribed: string | null = null;
  ws.on('message', (data) => {
    try { const m = JSON.parse(data.toString()); if ('subscribe' in m) subscribed = m.subscribe; } catch { /* ignore */ }
  });
  const onEvent = (ev: HubEvent) => {
    if ((ev.type === 'log' || ev.type === 'chat') && ev.serverId !== subscribed) return;
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(ev));
  };
  hub.on('event', onEvent);
  ws.on('close', () => hub.off('event', onEvent));
});

// Mark every configured server in the manager so its state is known.
for (const s of db.servers) manager.get(s.id);
syncSchedules();

server.listen(PORT, HOST, () => {
  console.log(`Rust Server Manager listening on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Data directory: ${DATA_DIR}${MOCK_MODE ? '  (DEMO MODE – mock servers, no Steam downloads)' : ''}`);
  if (!db.auth) console.log('First run: open the panel in your browser to set the admin password.');
});

let shuttingDown = false;
async function shutdown(sig: string) {
  if (shuttingDown) process.exit(1);
  shuttingDown = true;
  console.log(`\n${sig} received – stopping all game servers (saving worlds)…`);
  await manager.stopAll();
  save(true);
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
