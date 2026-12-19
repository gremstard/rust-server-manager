import type { OptionValue } from './types.js';

export type OptionType = 'string' | 'text' | 'number' | 'boolean' | 'select' | 'password' | 'tags' | 'url';

export interface OptionDef {
  key: string;
  label: string;
  group: 'listing' | 'network' | 'world' | 'gameplay' | 'performance' | 'security';
  type: OptionType;
  default: OptionValue;
  description?: string;
  choices?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  /** Managed by the panel; shown read-only or hidden from the generic form. */
  managed?: boolean;
}

export const OPTION_GROUPS: { id: OptionDef['group']; label: string; description: string }[] = [
  { id: 'listing', label: 'Listing & Publicity', description: 'How your server appears in the in-game server browser.' },
  { id: 'network', label: 'Network & RCON', description: 'Ports, bind addresses, remote console and Rust+ companion.' },
  { id: 'world', label: 'World & Map', description: 'Map type, seed and size. Changing these requires a map wipe.' },
  { id: 'gameplay', label: 'Gameplay', description: 'Rules that shape how the game plays.' },
  { id: 'performance', label: 'Performance & Saving', description: 'Tick rate, frame limits and save cadence.' },
  { id: 'security', label: 'Security & Players', description: 'Anti-cheat, encryption, player limits and idle rules.' },
];

export const SERVER_TAGS = {
  gamemode: [
    { value: 'vanilla', label: 'Vanilla' },
    { value: 'pve', label: 'PvE' },
    { value: 'roleplay', label: 'Roleplay' },
    { value: 'creative', label: 'Creative' },
    { value: 'minigame', label: 'Minigame' },
    { value: 'training', label: 'Training' },
    { value: 'battlefield', label: 'Battlefield' },
    { value: 'broyale', label: 'Battle Royale' },
    { value: 'builds', label: 'Build Server' },
  ],
  wipe: [
    { value: 'weekly', label: 'Weekly' },
    { value: 'biweekly', label: 'Bi-weekly' },
    { value: 'monthly', label: 'Monthly' },
  ],
  region: [
    { value: 'NA', label: 'North America' },
    { value: 'SA', label: 'South America' },
    { value: 'EU', label: 'Europe' },
    { value: 'WA', label: 'West Asia' },
    { value: 'EA', label: 'East Asia' },
    { value: 'OC', label: 'Oceania' },
    { value: 'AF', label: 'Africa' },
  ],
};

export const MAPS = [
  { value: 'Procedural Map', label: 'Procedural Map' },
  { value: 'Barren', label: 'Barren' },
  { value: 'HapisIsland', label: 'Hapis Island' },
  { value: 'CraggyIsland', label: 'Craggy Island' },
  { value: 'SavasIsland', label: 'Savas Island' },
  { value: 'SavasIsland_koth', label: 'Savas Island (KOTH)' },
];

export const OPTIONS: OptionDef[] = [
  // ---- Listing ----
  { key: 'server.hostname', label: 'Server name', group: 'listing', type: 'string', default: 'My Rust Server', description: 'Name shown in the server browser.' },
  { key: 'server.description', label: 'Description', group: 'listing', type: 'text', default: 'Welcome to my server!', description: 'Shown when players select your server. New lines are supported.' },
  { key: 'server.url', label: 'Website URL', group: 'listing', type: 'url', default: '', description: 'Opened by the "Visit website" button in the browser.' },
  { key: 'server.headerimage', label: 'Header image URL', group: 'listing', type: 'url', default: '', description: '512×256 PNG/JPG shown at the top of the server info panel.' },
  { key: 'server.logoimage', label: 'Logo image URL', group: 'listing', type: 'url', default: '', description: 'Square logo used in the browser and on the loading screen.' },
  { key: 'server.tags', label: 'Browser tags', group: 'listing', type: 'tags', default: 'vanilla,monthly', description: 'Comma-separated tags: game mode, wipe schedule and region.' },
  { key: 'server.gamemode', label: 'Game mode', group: 'listing', type: 'select', default: 'vanilla', description: 'Official game mode, affects some rules and the browser filter.',
    choices: [
      { value: 'vanilla', label: 'Vanilla (Survival)' },
      { value: 'softcore', label: 'Softcore' },
      { value: 'hardcore', label: 'Hardcore' },
      { value: 'weapontest', label: 'Weapon test' },
      { value: 'primitive', label: 'Primitive' },
    ] },

  // ---- Network ----
  { key: 'server.ip', label: 'Bind IP', group: 'network', type: 'string', default: '0.0.0.0', description: 'Address the game listens on. 0.0.0.0 = all interfaces.' },
  { key: 'server.port', label: 'Game port (UDP)', group: 'network', type: 'number', default: 28015, min: 1, max: 65535 },
  { key: 'server.queryport', label: 'Query port (UDP)', group: 'network', type: 'number', default: 28017, min: 1, max: 65535, description: 'Steam query port used by the server browser. Must be open for your server to be listed.' },
  { key: 'rcon.ip', label: 'RCON bind IP', group: 'network', type: 'string', default: '0.0.0.0' },
  { key: 'rcon.port', label: 'RCON port (TCP)', group: 'network', type: 'number', default: 28016, min: 1, max: 65535 },
  { key: 'rcon.password', label: 'RCON password', group: 'network', type: 'password', default: '', description: 'The panel uses RCON to talk to the server. Generated automatically.' },
  { key: 'rcon.web', label: 'WebSocket RCON', group: 'network', type: 'boolean', default: true, managed: true, description: 'Required by the panel.' },
  { key: 'app.port', label: 'Rust+ companion port (TCP)', group: 'network', type: 'number', default: 28082, min: -1, max: 65535, description: 'Set to -1 to disable the Rust+ companion app.' },
  { key: 'app.publicip', label: 'Rust+ public IP', group: 'network', type: 'string', default: '', description: 'Only needed if auto-detection picks the wrong address.' },

  // ---- World ----
  { key: 'server.level', label: 'Map', group: 'world', type: 'select', default: 'Procedural Map', choices: MAPS },
  { key: 'server.seed', label: 'Map seed', group: 'world', type: 'number', default: 1337, min: 0, max: 2147483647, description: 'Procedural maps only. Same seed + size = same map.' },
  { key: 'server.worldsize', label: 'World size', group: 'world', type: 'number', default: 3500, min: 1000, max: 6000, step: 250, description: '1000–6000. Official servers are typically 3500–4500.' },
  { key: 'server.levelurl', label: 'Custom map URL', group: 'world', type: 'url', default: '', description: 'Direct download link to a custom .map file. Overrides map/seed/size.' },

  // ---- Gameplay ----
  { key: 'server.pve', label: 'PvE mode', group: 'gameplay', type: 'boolean', default: false, description: 'Players cannot damage each other.' },
  { key: 'server.radiation', label: 'Radiation', group: 'gameplay', type: 'boolean', default: true },
  { key: 'server.stability', label: 'Building stability', group: 'gameplay', type: 'boolean', default: true },
  { key: 'decay.scale', label: 'Decay scale', group: 'gameplay', type: 'number', default: 1, min: 0, max: 10, step: 0.1, description: '0 disables decay, 1 = normal, 2 = twice as fast.' },
  { key: 'decay.upkeep', label: 'Upkeep', group: 'gameplay', type: 'boolean', default: true },
  { key: 'server.globalchat', label: 'Global chat', group: 'gameplay', type: 'boolean', default: true, description: 'If off, chat is proximity-based.' },
  { key: 'server.events', label: 'World events', group: 'gameplay', type: 'boolean', default: true, description: 'Cargo ship, patrol helicopter, airdrops, etc.' },
  { key: 'server.itemdespawn', label: 'Dropped item despawn (s)', group: 'gameplay', type: 'number', default: 300, min: 0 },
  { key: 'server.corpsedespawn', label: 'Corpse despawn (s)', group: 'gameplay', type: 'number', default: 300, min: 0 },
  { key: 'server.respawnresetrange', label: 'Respawn reset range', group: 'gameplay', type: 'number', default: 50, min: 0 },
  { key: 'craft.instant', label: 'Instant crafting', group: 'gameplay', type: 'boolean', default: false },
  { key: 'ai.think', label: 'AI enabled', group: 'gameplay', type: 'boolean', default: true, description: 'Animals and NPCs.' },

  // ---- Performance ----
  { key: 'server.tickrate', label: 'Tick rate', group: 'performance', type: 'number', default: 10, min: 1, max: 100 },
  { key: 'fps.limit', label: 'Server FPS limit', group: 'performance', type: 'number', default: 256, min: 15, max: 1000 },
  { key: 'server.saveinterval', label: 'Save interval (s)', group: 'performance', type: 'number', default: 600, min: 60 },
  { key: 'server.savebackupcount', label: 'Save backups kept', group: 'performance', type: 'number', default: 2, min: 0, max: 50 },

  // ---- Security & players ----
  { key: 'server.maxplayers', label: 'Max players', group: 'security', type: 'number', default: 100, min: 1, max: 1000 },
  { key: 'server.secure', label: 'Easy Anti-Cheat (secure)', group: 'security', type: 'boolean', default: true, description: 'Disabling hides you from most browser filters and lets unprotected clients in.' },
  { key: 'server.encryption', label: 'Network encryption', group: 'security', type: 'select', default: '2',
    choices: [{ value: '0', label: 'Off' }, { value: '1', label: 'Light' }, { value: '2', label: 'Full (default)' }] },
  { key: 'server.idlekick', label: 'Idle kick (minutes)', group: 'security', type: 'number', default: 30, min: 0, description: '0 disables idle kicking.' },
  { key: 'server.idlekickmode', label: 'Idle kick mode', group: 'security', type: 'select', default: '1',
    choices: [{ value: '0', label: 'Off' }, { value: '1', label: 'Only when server is full' }, { value: '2', label: 'Always' }] },
  { key: 'server.idlekickadmins', label: 'Idle-kick admins', group: 'security', type: 'boolean', default: false },
  { key: 'server.maxconnectionsperip', label: 'Max connections per IP', group: 'security', type: 'number', default: 5, min: 1, max: 100 },
  { key: 'server.identity', label: 'Identity folder', group: 'security', type: 'string', default: 'main', managed: true, description: 'Folder under server/ that holds saves and cfg. Changing it starts a fresh world.' },
];

export function defaultOptions(): Record<string, OptionValue> {
  const out: Record<string, OptionValue> = {};
  for (const o of OPTIONS) out[o.key] = o.default;
  return out;
}

export const PRESETS: Record<string, { label: string; description: string; options: Record<string, OptionValue> }> = {
  vanilla: { label: 'Vanilla', description: 'Standard survival, monthly wipes.', options: { 'server.tags': 'vanilla,monthly', 'server.gamemode': 'vanilla' } },
  pve: { label: 'PvE', description: 'No player damage, slower decay.', options: { 'server.pve': true, 'decay.scale': 0.5, 'server.tags': 'pve,monthly' } },
  creative: { label: 'Creative / Build', description: 'No decay, no radiation, instant craft, small map.', options: { 'decay.scale': 0, 'server.radiation': false, 'craft.instant': true, 'server.worldsize': 2000, 'server.tags': 'builds,creative', 'server.maxplayers': 50 } },
  hardcore: { label: 'Hardcore', description: 'Official hardcore rule set.', options: { 'server.gamemode': 'hardcore', 'server.tags': 'monthly' } },
  training: { label: 'Training / Aim', description: 'Small map, fast wipes.', options: { 'server.worldsize': 1500, 'server.tags': 'training,weekly', 'server.maxplayers': 30 } },
};
