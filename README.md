# Rust Server Manager

A self-hosted web panel for running **Rust** (Facepunch) dedicated servers. Create servers, install and update them through SteamCMD, edit every setting, manage Oxide/Carbon plugins, control how they appear in the server browser, and automate restarts, updates, wipes and backups. Everything runs from one Node.js process.

## Features

**Servers**
- Create any number of servers from presets (Vanilla, PvE, Creative/Build, Hardcore, Training), or import an existing install
- One-click install, update and validate through SteamCMD, on any branch (`public`, `staging`, `aux01`…)
- Ports, RCON password and map seed are generated for you, with port-clash detection between servers
- Start, stop, restart (with an optional in-game countdown), kill, clone and delete
- Auto-restart on crash, with crash-loop protection, and an optional update on every start
- Live dashboard: players, FPS, memory, entities and network, with history sparklines

**Configuration**
- About 40 common convars with descriptions, grouped: listing, network/RCON, world/map, gameplay, performance, security
- Your own custom convars, extra launch arguments and a preview of the full launch command
- Listing and gameplay settings are pushed to a running server over RCON, so they apply without a restart
- Built-in editors for `server.cfg`, `users.cfg`, `bans.cfg`, plus a file browser for the whole server folder

**Publicity (server browser listing)**
- Hostname, description, website, header and logo images, and the game mode
- Tag picker for game mode, wipe schedule and region
- A preview of the browser listing, a "being found" checklist and the ports you need to open

**Mods**
- Install and uninstall **Oxide (uMod)** or **Carbon**. The framework can be re-applied automatically after Steam updates.
- Browse and search the uMod catalogue and install plugins in one click
- Upload `.cs` files (drag and drop), install from any URL, or write a new plugin in the browser
- Enable and disable plugins, edit their source and JSON config (with validation), hot-reload them, and check uMod for updates

**Players & admins**
- Live console with filtering, command history and quick commands; a live chat feed and a way to broadcast messages
- Online players with kick, ban and mute; ban list with unban; ban by SteamID
- Owners and moderators (`users.cfg`), applied live

**Wipes, backups and schedules**
- Map, blueprint and full wipes, with seed options (keep, random or custom), an optional backup first, and an option to clear plugin data
- Backups (`.tar.gz`) of the save, cfg and plugin configs/data: download, restore, and keep only the newest N
- Cron schedules: restart, update only when Steam has a new build, map or full wipe, backup, announcement, console commands, start and stop. Countdowns warn players in chat. Presets include "first Thursday" force-wipe.

**Panel**
- Password login (scrypt, rate-limited), live updates over WebSocket, background task log
- Runs on Linux and Windows. Docker image and systemd unit included.

## Quick start

Requires **Node.js 20+**. For real servers you also need about 15 GB of disk per server and, on Linux, 32-bit libraries for SteamCMD (`sudo apt install lib32gcc-s1`).

```bash
git clone <this repo> rust-server-manager && cd rust-server-manager
npm install
npm run build
npm start
```

Open <http://localhost:8080>, choose an admin password, and click **New server**. The panel downloads SteamCMD and the server for you (about 10 GB the first time).

### Try it without downloading anything

```bash
npm run build && npm run demo
```

Demo mode (`RSM_MOCK=1`) swaps the game server for a tiny simulator that speaks the real WebRCON protocol, with fake players and chat. Every screen works. Demo data is kept in `data-demo/`.

### Docker

```bash
docker compose up -d --build
```

The compose file uses host networking, so every game server's ports are reachable without listing them. Data lives in `./data`.

### systemd

See [`deploy/rust-server-manager.service`](deploy/rust-server-manager.service). On `SIGTERM` the panel saves and stops every game server cleanly before it exits.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `RSM_PORT` | `8080` | Panel HTTP port |
| `RSM_HOST` | `0.0.0.0` | Bind address. Use `127.0.0.1` behind a reverse proxy. |
| `RSM_DATA_DIR` | `./data` | Database, server installs, SteamCMD, backups |
| `RSM_MOCK` | unset | `1` = demo mode |

Layout of `RSM_DATA_DIR`:

```
db.json            panel settings, servers, schedules, sessions
servers/<id>/      one RustDedicated install per server (saves in server/<identity>/)
steamcmd/          panel-managed SteamCMD
backups/<id>/      .tar.gz backups
```

## Networking

For each server, open these ports (shown on the server's **Listing** tab):

| Port | Protocol | Purpose |
| --- | --- | --- |
| `server.port` (28015) | UDP | Game traffic (required) |
| `server.queryport` (28017) | UDP | Server browser queries (required to be listed) |
| `app.port` (28082) | TCP | Rust+ companion app (optional) |
| `rcon.port` (28016) | TCP | RCON. The panel connects locally, so keep it closed to the internet unless you use outside tools. |

New servers get their own block of ports (28015, 28115, 28215, …).

**Securing the panel.** It controls processes and files on your machine. Use a strong password, and put it behind HTTPS with a reverse proxy (Caddy, nginx) if you expose it to the internet. Set `RSM_HOST=127.0.0.1` when you do. WebSocket upgrades go to `/ws`.

## Development

```bash
npm run dev        # API with hot reload (:8080) + Vite dev server (:5173, proxies /api and /ws)
RSM_MOCK=1 npm run dev
npm test           # unit tests
npm run typecheck
```

```
server/src/
  index.ts       HTTP + WebSocket entry point, graceful shutdown
  api.ts         REST API
  instance.ts    process lifecycle, logs, RCON connection, stats, countdowns, crash restarts
  rcon.ts        WebSocket RCON client
  launch.ts      builds the RustDedicated command line
  options.ts     convar catalogue, tags and presets (drives the UI forms)
  steamcmd.ts    SteamCMD install, app_update, build-id checks
  mods.ts        Oxide/Carbon install, plugin files, uMod search
  operations.ts  install/update/wipe/backup/restore jobs, scheduled actions
  scheduler.ts   cron schedules
  jobs.ts        background task runner with streamed logs
web/src/         React UI (Vite)
scripts/mock-rust-server.mjs   simulator used by demo mode
```

## Notes

- Steam updates overwrite Oxide and Carbon files. With **Re-install automatically** on (the default), the panel re-applies the framework after every update.
- On Linux, Carbon is started through its `carbon/tools/environment.sh` loader.
- On Windows, the console is read from the server's log file, because RustDedicated writes to its own console window.
- The panel talks to each server over WebRCON on `127.0.0.1`, so `rcon.web` is always forced on.

## License

MIT
