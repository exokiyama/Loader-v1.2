import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  BOT_BRAND_NAME,
  BRANDING_ARTWORK_PATHS,
  KNOWN_COMMANDS,
  formatHelpMessage,
  formatMenuMessage,
  formatNodePairingCard,
  formatPingCard,
  formatStatsMessage,
  formatUptime,
  formatUnknownCommandMessage,
  suggestClosestCommand
} from '../src/server/botFormatter.js';
import { sanitizeSessionUpdateFields } from '../src/server/auth.js';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

test('Phase 6: botFormatter renders clean Haxtanx-Loader V1.2 cards with zero third-party credits', () => {
  const ping = formatPingCard({
    isConnected: true,
    sessionName: 'Alpha Node',
    sessionId: 'sess_1',
    latencyMs: 12.7,
    activeLoops: 2,
    mode: 'group',
    prefix: '!'
  });
  assert.match(ping, /ONLINE/);
  assert.match(ping, /13 ms/);
  assert.match(ping, /Alpha Node \(sess_1\)/);
  assert.match(ping, /Active loops: 2/);
  assert.match(ping, /GROUP/);
  assert.ok(!ping.includes('`!'));
  assert.ok(!ping.includes('╭━━'));

  const menu = formatMenuMessage({
    prefix: '!',
    sessionName: 'Alpha Node',
    activeLoops: 1
  });
  assert.ok(menu.caption.includes(BOT_BRAND_NAME));
  assert.ok(menu.body.includes('!𝐡𝐞𝐥𝐩'));
  assert.ok(menu.body.includes('!𝐬𝐭𝐨𝐩𝐚𝐥𝐥'));
  assert.ok(!menu.body.includes('`!'));
  assert.ok(!menu.body.includes('╭━━'));
  assert.ok(menu.body.includes('Active loops: 1'));

  const stats = formatStatsMessage({
    sessionName: 'Alpha Node',
    sessionId: 'sess_1',
    prefix: '%',
    mode: 'all',
    isConnected: false,
    startMs: 1_000,
    nowMs: 1_000 + (3665 * 1000),
    msgs: 42,
    replies: 17,
    cmds: 9,
    ownersCount: 2,
    textsCount: 5,
    hatersCount: 1,
    activeLoops: 0
  });
  assert.match(stats.body, /OFFLINE/);
  assert.match(stats.body, /1h 1m/);
  assert.match(stats.body, /Messages received: 42/);
  assert.match(stats.body, /Replies dispatched: 17/);
  assert.match(stats.body, /Commands processed: 9/);

  const pairing = formatNodePairingCard('Bot_2_abcd', '923001234567', '1234-5678');
  assert.match(pairing, /NODE ACTIVATED/);
  assert.doesNotMatch(pairing, /🇩/);
  assert.ok(pairing.includes('1234-5678'));

  assert.equal(formatUptime(10_000, 10_000), '0s');
  assert.equal(formatUptime(0, 90_000_000), '0s');

  const combined = [ping, menu.caption, menu.body, stats.caption, stats.body, pairing].join('\n').toLowerCase();
  for (const forbidden of ['glorpagus', 'maryvee', 'newcreator', 'f_marie', 'haxtann']) {
    assert.ok(!combined.includes(forbidden), `Unexpected third-party credit/typo found: ${forbidden}`);
  }
});

test('Phase 6: help supports overview, topic filtering, aliases, and unknown-topic fallback', () => {
  const overview = formatHelpMessage({ prefix: '$', maxLpcTargets: 5 });
  assert.ok(overview.body.includes('$𝐡𝐞𝐥𝐩'));
  assert.ok(overview.body.includes('$𝐥𝐩𝐜'));
  assert.ok(overview.body.includes('$𝐚𝐮𝐭𝐨𝐫𝐞𝐚𝐝 𝐨𝐧'));
  assert.ok(!overview.body.includes(' — '));

  const hxTopic = formatHelpMessage({ prefix: '!', topic: 'hx', maxLpcTargets: 5 });
  assert.ok(hxTopic.caption.includes('HELP (HX)'));
  assert.ok(hxTopic.body.includes('!𝐡𝐱 𝐬𝐭𝐨𝐩'));
  assert.ok(!hxTopic.body.includes('!addowner'));

  const aliasTopic = formatHelpMessage({ prefix: '%', topic: 'wipe', maxLpcTargets: 5 });
  assert.ok(aliasTopic.caption.includes('HELP (TEMP)'));
  assert.ok(aliasTopic.body.includes('%𝐰𝐢𝐩𝐞'));

  const missingTopic = formatHelpMessage({ prefix: '%', topic: 'nonexistent', maxLpcTargets: 5 });
  assert.ok(missingTopic.body.includes('Unknown topic "nonexistent"'));
  assert.ok(missingTopic.body.includes('%𝐨𝐰𝐧𝐞𝐫𝐬'));
  assert.ok(!missingTopic.body.includes(' — '));
});

test('Phase 6: unknown command suggests closest match and all branding artwork exists', () => {
  assert.equal(suggestClosestCommand('pign'), 'ping');
  assert.equal(suggestClosestCommand('stts'), 'stats');
  assert.equal(suggestClosestCommand('stopal'), 'stopall');
  assert.equal(suggestClosestCommand('zzzzzzzzzz'), null);
  assert.ok(KNOWN_COMMANDS.includes('hax'));
  assert.ok(KNOWN_COMMANDS.includes('stop'));
  assert.ok(KNOWN_COMMANDS.includes('stoplpc'));
  assert.ok(KNOWN_COMMANDS.includes('banchk'));
  assert.ok(KNOWN_COMMANDS.includes('addtext'));
  assert.ok(KNOWN_COMMANDS.includes('rmtext'));
  assert.ok(BRANDING_ARTWORK_PATHS.includes('public/assets/branding/toji-hero.webp' as any));

  const unknown = formatUnknownCommandMessage('%pign', 'pign', '%');
  assert.ok(unknown.includes('Did you mean: %𝐩𝐢𝐧𝐠?'));
  assert.ok(unknown.includes('%𝐦𝐞𝐧𝐮'));
  assert.ok(unknown.includes('%𝐬𝐭𝐨𝐩𝐚𝐥𝐥'));
  assert.ok(!unknown.includes('`%'));
  assert.ok(!unknown.includes('╭━━'));

  for (const rel of BRANDING_ARTWORK_PATHS) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing branding artwork: ${rel}`);
    assert.ok(fs.statSync(abs).size > 0, `Empty branding artwork: ${rel}`);
  }
});

test('Phase 7: sanitizeSessionUpdateFields preserves and clamps delays.hx', () => {
  const normal = sanitizeSessionUpdateFields({ delays: { ment: 12, leak: 35, hx: 45 } });
  assert.deepEqual(normal?.delays, { ment: 12, leak: 35, hx: 45 });

  const tooLow = sanitizeSessionUpdateFields({ delays: { ment: 10, leak: 30, hx: 2 } });
  assert.equal(tooLow?.delays?.hx, 10);

  const tooHigh = sanitizeSessionUpdateFields({ delays: { ment: 10, leak: 30, hx: 99999 } });
  assert.equal(tooHigh?.delays?.hx, 3600);

  const invalid = sanitizeSessionUpdateFields({ delays: { ment: 10, leak: 30, hx: 'abc' } });
  assert.equal(invalid?.delays?.hx, 30);
});

test('Phase 7: local JSON getLogs returns newest-first matching Postgres ordering', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hax-phase6-10-'));
  const tmpDb = path.join(tmpDir, 'test_db.json');
  const prevLocalPath = process.env.LOCAL_DB_PATH;
  const prevPg = process.env.SUPABASE_DB_URL;
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.LOCAL_DB_PATH = tmpDb;
  delete process.env.SUPABASE_DB_URL;
  delete process.env.DATABASE_URL;

  try {
    const dbMod = await import(`../src/server/db.js?phase6_10=${Date.now()}`);
    await dbMod.initDb();
    await dbMod.addLog('log_order_sess', { id: 'l1', timestamp: Date.now() - 3000, level: 'info', message: 'first' });
    await dbMod.addLog('log_order_sess', { id: 'l2', timestamp: Date.now() - 2000, level: 'info', message: 'second' });
    await dbMod.addLog('log_order_sess', { id: 'l3', timestamp: Date.now() - 1000, level: 'info', message: 'third' });

    const logs = await dbMod.getLogs('log_order_sess', 2);
    assert.equal(logs.length, 2);
    assert.equal(logs[0].id, 'l3');
    assert.equal(logs[1].id, 'l2');
  } finally {
    if (prevLocalPath === undefined) delete process.env.LOCAL_DB_PATH;
    else process.env.LOCAL_DB_PATH = prevLocalPath;
    if (prevPg !== undefined) process.env.SUPABASE_DB_URL = prevPg;
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 7 & 8: server hardening, DB atomic tmp suffix, connection engine guards, and protected files', () => {
  const serverSrc = read('server.ts');
  assert.ok(serverSrc.includes("res.setHeader('Cache-Control', 'no-store')"));
  assert.ok(serverSrc.includes("parsed.protocol !== 'http:' && parsed.protocol !== 'https:'"));
  assert.ok((serverSrc.match(/instanceof DatabaseReadError \? 503 : 500/g) || []).length >= 5);

  const dbSrc = read('src/server/db.ts');
  assert.ok(dbSrc.includes('crypto.randomBytes(6).toString(\'hex\')'));
  assert.ok(dbSrc.includes("process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true'"));

  const smSrc = read('src/server/sessionManager.ts');
  assert.ok(smSrc.includes('this.reconnectTimer.unref?.()'));
  assert.ok(smSrc.includes('DisconnectReason.forbidden'));
  assert.ok(smSrc.includes('DisconnectReason.multideviceMismatch'));
  assert.ok(smSrc.includes('DisconnectReason.badSession'));
  assert.ok(smSrc.includes('interval.unref?.()'));
  assert.ok(smSrc.includes('timer.unref?.()'));
  assert.ok(!smSrc.includes('HAXTANN Bot Dashboard'));
  assert.ok(!smSrc.includes('Use %hax stop'));
  assert.ok(!smSrc.includes('Use %addhater'));
  assert.ok(!smSrc.includes('𝐍𝐎𝐃𝐄  𝐀𝐂𝐓𝐈𝐕𝐀𝐓𝐄🇩'));

  // Protected assets and workspace invariants
  assert.equal(fs.existsSync(path.join(ROOT, 'data/supabase_db.json')), false);
  const dataDir = path.join(ROOT, 'data');
  const dataFiles = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).sort() : [];
  assert.ok(dataFiles.every(name => ['hater.txt', 'htr.txt', 'lpc.txt', 'ment.txt', 'mon.txt'].includes(name)));
  assert.ok(fs.statSync(path.join(ROOT, 'pnpm-lock.yaml')).size > 0, 'pnpm-lock.yaml must not be empty');
  const baileysPkg = JSON.parse(read('node_modules/@whiskeysockets/baileys/package.json'));
  assert.equal(baileysPkg.version, '7.3.1');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/aistudio/styles_9d2ae2e7.txt')));
});
