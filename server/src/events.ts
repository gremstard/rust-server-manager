import { EventEmitter } from 'node:events';

/** Messages pushed to connected browsers over the WebSocket. */
export type HubEvent =
  | { type: 'log'; serverId: string; line: string; ts: number }
  | { type: 'chat'; serverId: string; username: string; userId: string; message: string; channel: number; ts: number }
  | { type: 'state'; serverId: string; state: string; detail?: string }
  | { type: 'stats'; serverId: string; stats: unknown }
  | { type: 'job'; job: unknown }
  | { type: 'servers' };

export const hub = new EventEmitter();
hub.setMaxListeners(0);
export function emit(ev: HubEvent) { hub.emit('event', ev); }
