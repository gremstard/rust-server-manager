export type OptionValue = string | number | boolean;
export type Framework = 'vanilla' | 'oxide' | 'carbon';
export type ScheduleAction =
  | 'restart' | 'update' | 'wipe-map' | 'wipe-full' | 'backup' | 'command' | 'announce' | 'start' | 'stop';

export interface Schedule {
  id: string;
  cron: string;
  action: ScheduleAction;
  /** Command text, announcement text, etc. */
  payload?: string;
  /** For restart/update/wipe: minutes of in-game countdown warnings before acting. */
  warnMinutes?: number;
  enabled: boolean;
}

export interface ServerConfig {
  id: string;
  name: string;
  createdAt: string;
  installDir: string;
  branch: string;
  framework: Framework;
  /** Startup convars, keyed by convar name (e.g. "server.hostname"). Passed as +key value. */
  options: Record<string, OptionValue>;
  /** Additional convars added by the user that are not in the built-in catalog. */
  customConvars: { key: string; value: string }[];
  /** Raw extra command-line arguments appended at the end. */
  extraArgs: string;
  autoRestart: boolean;
  updateOnStart: boolean;
  /** Re-apply Oxide/Carbon after a Steam update (updates overwrite the framework files). */
  reinstallFrameworkOnUpdate: boolean;
  randomizeSeedOnWipe: boolean;
  backupRetention: number;
  schedules: Schedule[];
  installed: boolean;
  buildId?: string;
  lastWipe?: string;
  lastUpdate?: string;
}

export interface Settings {
  steamcmdPath: string;
  publicIp: string;
}

export interface Database {
  version: 1;
  auth: { salt: string; hash: string } | null;
  sessions: Record<string, { created: number; expires: number }>;
  settings: Settings;
  servers: ServerConfig[];
}

export type ServerState = 'not-installed' | 'stopped' | 'starting' | 'running' | 'stopping' | 'busy';

export interface ServerInfo {
  Hostname?: string;
  MaxPlayers?: number;
  Players?: number;
  Queued?: number;
  Joining?: number;
  EntityCount?: number;
  GameTime?: string;
  Uptime?: number;
  Map?: string;
  Framerate?: number;
  Memory?: number;
  NetworkIn?: number;
  NetworkOut?: number;
}
