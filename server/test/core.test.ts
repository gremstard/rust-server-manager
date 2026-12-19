import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.RSM_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rsm-test-'));

const { buildLaunchArgs } = await import('../src/launch.js');
const { defaultOptions } = await import('../src/options.js');
const { splitArgs, safeJoin } = await import('../src/util.js');
const { parsePluginHeader } = await import('../src/mods.js');
const { readUsers, writeUsers } = await import('../src/usersCfg.js');
const { wipeFiles } = await import('../src/operations.js');
import type { ServerConfig } from '../src/types.js';

function cfg(over: Partial<ServerConfig> = {}): ServerConfig {
  return {
    id: 't', name: 'T', createdAt: '', installDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rsm-srv-')), branch: 'public', framework: 'vanilla',
    options: defaultOptions(), customConvars: [], extraArgs: '', autoRestart: true, updateOnStart: false,
    reinstallFrameworkOnUpdate: true, randomizeSeedOnWipe: false, backupRetention: 10, schedules: [], installed: true, ...over,
  };
}
const ctx = { log: () => {}, progress: () => {}, job: {} as any };

test('launch args include convars, force rcon.web and escape newlines', () => {
  const c = cfg();
  c.options['server.description'] = 'line one\nline two';
  c.options['rcon.web'] = false;
  c.customConvars = [{ key: '+server.pvp', value: 'false' }];
  c.extraArgs = '-foo "bar baz"';
  const args = buildLaunchArgs(c);
  const val = (k: string) => args[args.indexOf(`+${k}`) + 1];
  assert.equal(args[0], '-batchmode');
  assert.equal(val('server.description'), 'line one\\nline two');
  assert.equal(val('rcon.web'), 'true');
  assert.equal(val('server.pvp'), 'false');
  assert.deepEqual(args.slice(-2), ['-foo', 'bar baz']);
  assert.ok(!args.includes('+server.url'), 'empty values are skipped');
});

test('custom map URL replaces procedural world settings', () => {
  const c = cfg();
  c.options['server.levelurl'] = 'https://example.com/my.map';
  const args = buildLaunchArgs(c);
  assert.ok(args.includes('+server.levelurl'));
  assert.ok(!args.includes('+server.seed') && !args.includes('+server.worldsize') && !args.includes('+server.level'));
});

test('splitArgs honours quotes', () => {
  assert.deepEqual(splitArgs(`a "b c" 'd e' f\\"g`), ['a', 'b c', 'd e', 'f\\"g']);
});

test('safeJoin blocks path traversal', () => {
  assert.throws(() => safeJoin('/srv/rust', '../etc/passwd'));
  assert.equal(safeJoin('/srv/rust', '/server/main'), path.resolve('/srv/rust/server/main'));
});

test('plugin header parsing', () => {
  const h = parsePluginHeader('[Info("Better Chat", "LaserHydra", "5.2.14")]\n[Description("Chat tags")]\nclass BetterChat : CovalencePlugin {}');
  assert.deepEqual(h, { title: 'Better Chat', author: 'LaserHydra', version: '5.2.14', description: 'Chat tags' });
});

test('users.cfg round trip', () => {
  const c = cfg();
  writeUsers(c, [
    { role: 'owner', steamId: '76561198000000001', name: 'Alice "A"', reason: 'boss' },
    { role: 'moderator', steamId: '76561198000000002', name: 'Bob', reason: '' },
    { role: 'moderator', steamId: 'bad', name: 'x', reason: '' },
  ]);
  const users = readUsers(c);
  assert.equal(users.length, 2);
  assert.deepEqual(users[0], { role: 'owner', steamId: '76561198000000001', name: 'Alice A', reason: 'boss' });
  assert.equal(users[1].role, 'moderator');
});

test('map wipe keeps blueprints, full wipe removes them', () => {
  const c = cfg();
  const dir = path.join(c.installDir, 'server', 'main');
  fs.mkdirSync(path.join(dir, 'cfg'), { recursive: true });
  const files = ['proceduralmap.3500.1.map', 'proceduralmap.3500.1.sav', 'proceduralmap.3500.1.sav.1', 'player.blueprints.5.db', 'player.states.250.db', 'player.deaths.5.db'];
  const make = () => files.forEach((f) => fs.writeFileSync(path.join(dir, f), 'x'));
  make();
  wipeFiles(c, 'map', ctx);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['cfg', 'player.blueprints.5.db', 'player.deaths.5.db']);
  make();
  wipeFiles(c, 'full', ctx);
  assert.deepEqual(fs.readdirSync(dir), ['cfg']);
});
