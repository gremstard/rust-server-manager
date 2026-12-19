// Starts the panel in demo mode: servers are simulated, nothing is downloaded from Steam.
import { fileURLToPath } from 'node:url';
process.env.RSM_MOCK = '1';
process.env.RSM_DATA_DIR ??= fileURLToPath(new URL('../data-demo', import.meta.url));
await import('../server/dist/index.js');
