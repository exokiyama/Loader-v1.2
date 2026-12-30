import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { WebSocket, WebSocketServer } from 'ws';
import type { BotSession, LogEntry } from '../src/types.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSession(id: string, ownerId = 'user_1', name = 'Bot'): BotSession {
  return {
    id,
    ownerId,
    name,
    status: 'Disconnected',
    botMode: 'all',
    botEnabled: true,
    processFromMe: true,
    delays: { ment: 10, leak: 30 },
    stats: { msgs: 0, replies: 0, cmds: 0, start: Date.now() },
    allowedGroups: null,
    responseTexts: ['hello'],
    prefix: '%',
    haterNames: [],
    owners: [],
    monitors: [],
    blocked: [],
    muted: [],
    mentUsers: [],
    leakImages: [],
    createdAt: Date.now()
  };
}

function makeLog(id: string, message: string): LogEntry {
  return {
    id,
    timestamp: Date.now(),
    level: 'info',
    message
  };
}

function runSubprocessTsx(script: string, extraEnv: Record<string, string | undefined>): string {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  for (const [k, v] of Object.entries(extraEnv)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return execFileSync(process.execPath, ['--import', 'tsx', '-e', script], {
    cwd: process.cwd(),
    env,
    encoding: 'utf-8',
    timeout: 25_000
  });
}

test('Permanent session deletion removes all 4 collections and preserves unrelated sessions', () => {
  const tmpDir = makeTempDir('haxtanx-p2-del-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import fs from 'node:fs';
      import assert from 'node:assert/strict';
      import {
        initDb, createSessionClean, saveBaileysCreds, saveBaileysKey, addLog,
        deleteSession, getSession, getBaileysCreds, getBaileysKey, getLogs
      } from './src/server/db.ts';

      await initDb();
      const base = (id) => ({
        id, ownerId: 'u1', name: id, status: 'Connected', botMode: 'all', botEnabled: true,
        processFromMe: true, delays: { ment: 10, leak: 30 }, stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%', haterNames: [], owners: [], monitors: [],
        blocked: [], muted: [], mentUsers: [], leakImages: [], createdAt: 1
      });

      assert.equal((await createSessionClean(base('s_del'))).ok, true);
      await saveBaileysCreds('s_del', { noiseKey: { pub: 'secret-del' } });
      await saveBaileysKey('s_del', 'pre-key_1', { k: 'v1' });
      await saveBaileysKey('s_del', 'session_2', { k: 'v2' });
      await addLog('s_del', { id: 'l1', timestamp: Date.now(), level: 'info', message: 'del-log' });

      assert.equal((await createSessionClean(base('s_keep'))).ok, true);
      await saveBaileysCreds('s_keep', { noiseKey: { pub: 'secret-keep' } });
      await saveBaileysKey('s_keep', 'pre-key_1', { k: 'keep-v1' });
      await addLog('s_keep', { id: 'l2', timestamp: Date.now(), level: 'info', message: 'keep-log' });

      assert.equal(await deleteSession('s_del'), true);

      assert.equal(await getSession('s_del'), null);
      assert.equal(await getBaileysCreds('s_del'), null);
      assert.equal(await getBaileysKey('s_del', 'pre-key_1'), null);
      assert.deepEqual(await getLogs('s_del'), []);

      // Verify on-disk JSON also removed all 4 collections for s_del and kept s_keep
      const raw = JSON.parse(fs.readFileSync(process.env.LOCAL_DB_PATH, 'utf-8'));
      assert.equal('s_del' in raw.bot_sessions, false);
      assert.equal('s_del' in raw.baileys_creds, false);
      assert.equal('s_del' in raw.baileys_keys, false);
      assert.equal('s_del' in raw.bot_logs, false);

      assert.equal('s_keep' in raw.bot_sessions, true);
      assert.deepEqual(raw.baileys_creds.s_keep, { noiseKey: { pub: 'secret-keep' } });
      assert.deepEqual(raw.baileys_keys.s_keep['pre-key_1'], { k: 'keep-v1' });
      assert.equal(raw.bot_logs.s_keep.length, 1);
      console.log('OK_DELETE');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_DELETE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createSessionClean purges orphaned creds/keys/logs on ID reuse', () => {
  const tmpDir = makeTempDir('haxtanx-p2-reuse-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    fs.writeFileSync(
      dbFile,
      JSON.stringify({
        users: [],
        auth_sessions: {},
        bot_sessions: {},
        baileys_creds: { s_reuse: { old: true } },
        baileys_keys: { s_reuse: { 'pre-key_9': { stale: true } } },
        bot_logs: { s_reuse: [makeLog('old_log', 'stale')] }
      }),
      'utf-8'
    );

    const out = runSubprocessTsx(
      `
      import fs from 'node:fs';
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean, getBaileysCreds, getBaileysKey, getLogs } from './src/server/db.ts';

      await initDb();
      const res = await createSessionClean({
        id: 's_reuse', ownerId: 'u1', name: 'Fresh', status: 'Disconnected', botMode: 'all',
        botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        prefix: '%', haterNames: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], createdAt: 1
      });
      assert.equal(res.ok, true);
      assert.equal(await getBaileysCreds('s_reuse'), null);
      assert.equal(await getBaileysKey('s_reuse', 'pre-key_9'), null);
      assert.deepEqual(await getLogs('s_reuse'), []);

      const dup = await createSessionClean({
        id: 's_reuse', ownerId: 'u1', name: 'Dup', status: 'Disconnected', botMode: 'all',
        botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        prefix: '%', haterNames: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], createdAt: 1
      });
      assert.equal(dup.ok, false);
      assert.equal(dup.reason, 'superseded_by_newer_version');
      console.log('OK_REUSE');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_REUSE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Lifecycle epoch prevents stale writes from resurrecting deleted sessions or overwriting recreated ones', () => {
  const tmpDir = makeTempDir('haxtanx-p2-epoch-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import {
        initDb, createSessionClean, getSessionLifecycleEpoch, saveSession, updateSessionFields,
        saveBaileysCreds, saveBaileysKey, deleteBaileysKey, addLog, deleteSession,
        getSession, getBaileysCreds, getBaileysKey, getLogs
      } from './src/server/db.ts';

      await initDb();
      const s = {
        id: 's_ep', ownerId: 'u1', name: 'Epoch1', status: 'Connected', botMode: 'all',
        botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        prefix: '%', haterNames: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], createdAt: 1
      };

      await createSessionClean(s);
      const oldEpoch = getSessionLifecycleEpoch('s_ep');
      await saveBaileysCreds('s_ep', { gen: 1 }, oldEpoch);
      await saveBaileysKey('s_ep', 'k1', { v: 1 }, oldEpoch);

      // Delete bumps epoch
      assert.equal(await deleteSession('s_ep'), true);
      const afterDeleteEpoch = getSessionLifecycleEpoch('s_ep');
      assert.ok(afterDeleteEpoch > oldEpoch);

      // Stale writes using oldEpoch must be rejected / ignored
      const staleSave = await saveSession({ ...s, name: 'Zombie' }, { expectedLifecycleEpoch: oldEpoch });
      assert.equal(staleSave.ok, false);
      assert.equal(staleSave.reason, 'stale_lifecycle_epoch');

      const staleUpd = await updateSessionFields('s_ep', { name: 'Zombie' }, { expectedLifecycleEpoch: oldEpoch });
      assert.equal(staleUpd.ok, false);
      assert.equal(staleUpd.reason, 'stale_lifecycle_epoch');

      await saveBaileysCreds('s_ep', { zombie: true }, oldEpoch);
      await saveBaileysKey('s_ep', 'k_zombie', { z: 1 }, oldEpoch);
      await addLog('s_ep', { id: 'lz', timestamp: Date.now(), level: 'warn', message: 'zombie' }, oldEpoch);

      assert.equal(await getSession('s_ep'), null);
      assert.equal(await getBaileysCreds('s_ep'), null);
      assert.equal(await getBaileysKey('s_ep', 'k_zombie'), null);
      assert.deepEqual(await getLogs('s_ep'), []);

      // Recreate with same ID; stale epoch still cannot touch or delete the new key
      await createSessionClean({ ...s, name: 'Epoch2' });
      await saveBaileysKey('s_ep', 'k_new', { v: 2 }, getSessionLifecycleEpoch('s_ep'));
      await deleteBaileysKey('s_ep', 'k_new', oldEpoch);
      assert.deepEqual(await getBaileysKey('s_ep', 'k_new'), { v: 2 });
      console.log('OK_EPOCH');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_EPOCH/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Failed local JSON delete rolls back all 4 collections and restores lifecycle epoch', () => {
  const tmpDir = makeTempDir('haxtanx-p2-rollback-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import fs from 'node:fs';
      import path from 'node:path';
      import assert from 'node:assert/strict';
      import {
        initDb, createSessionClean, saveBaileysCreds, saveBaileysKey, addLog,
        deleteSession, getSession, getBaileysCreds, getBaileysKey, getLogs,
        getSessionLifecycleEpoch
      } from './src/server/db.ts';

      await initDb();
      await createSessionClean({
        id: 's_rb', ownerId: 'u1', name: 'Rollback', status: 'Disconnected', botMode: 'all',
        botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        prefix: '%', haterNames: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], createdAt: 1
      });
      await saveBaileysCreds('s_rb', { keep: 'creds' });
      await saveBaileysKey('s_rb', 'k1', { keep: 'key' });
      await addLog('s_rb', { id: 'l1', timestamp: Date.now(), level: 'info', message: 'keep-log' });

      const epochBefore = getSessionLifecycleEpoch('s_rb');

      // Force fs.renameSync to fail with EISDIR by replacing the target file with a non-empty directory
      const dbPath = process.env.LOCAL_DB_PATH;
      fs.rmSync(dbPath, { force: true });
      fs.mkdirSync(dbPath);
      fs.writeFileSync(path.join(dbPath, 'lock'), 'x');

      const ok = await deleteSession('s_rb');
      assert.equal(ok, false);

      // Verify all 4 collections + epoch rolled back cleanly in memory
      assert.equal((await getSession('s_rb'))?.name, 'Rollback');
      assert.deepEqual(await getBaileysCreds('s_rb'), { keep: 'creds' });
      assert.deepEqual(await getBaileysKey('s_rb', 'k1'), { keep: 'key' });
      assert.equal((await getLogs('s_rb')).length, 1);
      assert.equal(getSessionLifecycleEpoch('s_rb'), epochBefore);

      // Ensure no leftover .tmp file remained
      const entries = fs.readdirSync(path.dirname(dbPath));
      assert.equal(entries.some(e => e.endsWith('.tmp')), false);
      console.log('OK_ROLLBACK');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_ROLLBACK/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateLocalDbPayload rejects malformed records and accepts valid historical stringified creds', async () => {
  const { validateLocalDbPayload } = await import('../src/server/db.js');

  // Minimal valid payload with missing optional collections + historical stringified creds
  const valid = validateLocalDbPayload({
    users: [{ id: 'u1', username: 'alice', email: 'a@example.com', password_hash: 'scrypt$x', created_at: 100 }],
    baileys_creds: { s1: JSON.stringify({ noiseKey: { pub: 'abc' } }), s2: { me: { id: '123' } } }
  });
  assert.equal(valid.users.length, 1);
  assert.deepEqual(valid.auth_sessions, {});
  assert.deepEqual(valid.bot_sessions, {});
  assert.deepEqual(valid.baileys_keys, {});
  assert.deepEqual(valid.bot_logs, {});

  // Invalid cases
  assert.throws(() => validateLocalDbPayload(null));
  assert.throws(() => validateLocalDbPayload([]));
  assert.throws(() => validateLocalDbPayload({ users: {} }));
  assert.throws(() => validateLocalDbPayload({ users: [{ id: 'u1', username: 'a', email: 'a@b.co', password_hash: 'h', created_at: 'bad' }] }));
  assert.throws(() => validateLocalDbPayload({ users: [{ id: 'u1', username: 'a', email: 'a@b.co', password_hash: 'h', created_at: 1, is_admin: 'yes' }] }));
  assert.throws(() => validateLocalDbPayload({ auth_sessions: { t1: { token_hash: 't1', user_id: 'u1', expires_at: 10, created_at: 1 } } }));
  assert.throws(() => validateLocalDbPayload({ bot_sessions: { s1: { id: 's1', ownerId: 'u1', name: 'B', status: 'Bogus' } } }));
  assert.throws(() => validateLocalDbPayload({ baileys_creds: { s1: null } }));
  assert.throws(() => validateLocalDbPayload({ baileys_creds: { s1: ['bad'] } }));
  assert.throws(() => validateLocalDbPayload({ baileys_creds: { s1: '{not-json' } }));
  assert.throws(() => validateLocalDbPayload({ baileys_creds: { s1: JSON.stringify([1, 2, 3]) } }));
  assert.throws(() => validateLocalDbPayload({ baileys_keys: { s1: { k1: null } } }));
  assert.throws(() => validateLocalDbPayload({ baileys_keys: { s1: 'not-object' } }));
  assert.throws(() => validateLocalDbPayload({ baileys_keys: { s1: { '': 'v' } } }));
  assert.throws(() => validateLocalDbPayload({ bot_logs: { s1: [{ id: 'l1', timestamp: 1, level: 'invalid', message: 'hi' }] } }));
  assert.throws(() => validateLocalDbPayload({ bot_logs: { s1: 'not-array' } }));
});

test('SESSION_SECRET validation enforces 32+ char secret in production and falls back cleanly in dev', async () => {
  const { resolveSessionSecret, validateAuthConfig } = await import('../src/server/auth.js');

  assert.throws(
    () => validateAuthConfig({ NODE_ENV: 'production', SESSION_SECRET: '' }),
    /SESSION_SECRET/
  );
  const weakSecret = 'short-secret-value';
  assert.throws(
    () => resolveSessionSecret({ NODE_ENV: 'production', SESSION_SECRET: weakSecret }),
    (err: unknown) => err instanceof Error && !err.message.includes(weakSecret)
  );

  const strongSecret = 'a'.repeat(32);
  assert.equal(resolveSessionSecret({ NODE_ENV: 'production', SESSION_SECRET: strongSecret }), strongSecret);

  const dev1 = resolveSessionSecret({ NODE_ENV: 'development' });
  const dev2 = resolveSessionSecret({ NODE_ENV: 'development' });
  assert.ok(dev1.length >= 32);
  assert.equal(dev1, dev2);
});

test('Configured but unreachable Postgres fails closed with no silent local JSON fallback', () => {
  const tmpDir = makeTempDir('haxtanx-p2-pgfail-');
  const dbFile = path.join(tmpDir, 'stale_local.json');
  fs.writeFileSync(dbFile, JSON.stringify({ users: [], bot_sessions: { s_stale: makeSession('s_stale') } }));

  try {
    for (const nodeEnv of ['production', 'development']) {
      const out = runSubprocessTsx(
        `
        import assert from 'node:assert/strict';
        import { initDb, getDatabaseStatus, checkDatabaseReadiness } from './src/server/db.ts';

        let threw = false;
        try {
          await initDb();
        } catch {
          threw = true;
        }
        assert.equal(threw, true, 'initDb must reject when Postgres is unreachable');
        const status = getDatabaseStatus();
        assert.equal(status.ready, false);
        assert.equal(status.backend, 'unavailable');
        assert.equal(status.fallbackActive, false);

        const ready = await checkDatabaseReadiness(true);
        assert.equal(ready.ready, false);
        assert.equal(ready.backend, 'unavailable');
        console.log('OK_NO_FALLBACK');
        `,
        {
          NODE_ENV: nodeEnv,
          LOCAL_DB_PATH: dbFile,
          SUPABASE_DB_URL: 'postgres://invalid:invalid@127.0.0.1:1/nonexistent',
          ALLOW_LOCAL_DB_FALLBACK: undefined
        }
      );
      assert.match(out, /OK_NO_FALLBACK/);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WebSocket upgrade returns 503 on DatabaseReadError and subscribe closes with 1013 (not 1008)', async () => {
  const { DatabaseReadError } = await import('../src/server/db.js');

  const server = http.createServer();
  const wss = new WebSocketServer({ noServer: true });
  let mode: 'db_error' | 'ok_user' | 'unauthorized' = 'db_error';
  let subMode: 'db_error' | 'forbidden' = 'db_error';

  server.on('upgrade', async (_req, socket, head) => {
    try {
      if (mode === 'db_error') {
        throw new DatabaseReadError('getAuthSession');
      }
      if (mode === 'unauthorized') {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(_req, socket, head, (ws) => {
        wss.emit('connection', ws, _req);
      });
    } catch (err) {
      if (err instanceof DatabaseReadError) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nConnection: close\r\n\r\n');
      } else {
        socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
      }
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    ws.on('message', () => {
      if (subMode === 'db_error') {
        ws.send(JSON.stringify({ type: 'error', status: 503, error: 'Database temporarily unavailable.' }));
        ws.close(1013, 'Service temporarily unavailable');
      } else {
        ws.send(JSON.stringify({ type: 'error', status: 403, error: 'Access denied for this session.' }));
        ws.close(1008, 'Unauthorized subscription');
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const baseWsUrl = `ws://127.0.0.1:${address.port}`;

  try {
    // 1. Upgrade DB outage -> HTTP 503
    const upgrade503 = await new Promise<number>((resolve) => {
      const ws = new WebSocket(baseWsUrl);
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode || 0);
        res.resume();
      });
      ws.on('error', () => {});
    });
    assert.equal(upgrade503, 503);

    // 2. Upgrade auth failure -> HTTP 401
    mode = 'unauthorized';
    const upgrade401 = await new Promise<number>((resolve) => {
      const ws = new WebSocket(baseWsUrl);
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode || 0);
        res.resume();
      });
      ws.on('error', () => {});
    });
    assert.equal(upgrade401, 401);

    // 3. Subscription DB outage -> close code 1013
    mode = 'ok_user';
    subMode = 'db_error';
    const close1013 = await new Promise<{ code: number; msg: any }>((resolve) => {
      const ws = new WebSocket(baseWsUrl);
      let msg: any = null;
      ws.on('open', () => ws.send(JSON.stringify({ type: 'subscribe', sessionId: 's1' })));
      ws.on('message', (data) => { msg = JSON.parse(data.toString()); });
      ws.on('close', (code) => resolve({ code, msg }));
    });
    assert.equal(close1013.code, 1013);
    assert.equal(close1013.msg?.status, 503);

    // 4. Subscription forbidden -> close code 1008
    subMode = 'forbidden';
    const close1008 = await new Promise<{ code: number; msg: any }>((resolve) => {
      const ws = new WebSocket(baseWsUrl);
      let msg: any = null;
      ws.on('open', () => ws.send(JSON.stringify({ type: 'subscribe', sessionId: 's1' })));
      ws.on('message', (data) => { msg = JSON.parse(data.toString()); });
      ws.on('close', (code) => resolve({ code, msg }));
    });
    assert.equal(close1008.code, 1008);
    assert.equal(close1008.msg?.status, 403);
  } finally {
    wss.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('verifyWebSocketUpgrade and verifySessionOwnership handle real DatabaseReadError from unavailable Postgres', () => {
  const out = runSubprocessTsx(
    `
    import assert from 'node:assert/strict';
    import {
      DatabaseReadError, initDb, getBaileysCreds, getBaileysKey
    } from './src/server/db.ts';
    import { verifyWebSocketUpgrade, verifySessionOwnership, SESSION_COOKIE_NAME } from './src/server/auth.ts';

    await initDb().catch(() => {});

    await assert.rejects(
      () => getBaileysCreds('s1'),
      (err) => err instanceof DatabaseReadError
    );
    await assert.rejects(
      () => getBaileysKey('s1', 'key1'),
      (err) => err instanceof DatabaseReadError
    );

    let threwDbErr = false;
    try {
      await verifyWebSocketUpgrade({
        headers: { cookie: SESSION_COOKIE_NAME + '=aaaaaaaaaaaaaaaaaaaaaaaaaaaa' }
      });
    } catch (err) {
      threwDbErr = err instanceof DatabaseReadError;
    }
    assert.equal(threwDbErr, true, 'verifyWebSocketUpgrade must propagate DatabaseReadError');

    const own = await verifySessionOwnership(
      { id: 'u1', username: 'u', email: 'u@example.com', isAdmin: false },
      's1'
    );
    assert.equal(own.ok, false);
    assert.equal(own.status, 503);
    console.log('OK_REAL_WS_DB_ERR');
    `,
    {
      NODE_ENV: 'production',
      SESSION_SECRET: 'b'.repeat(32),
      SUPABASE_DB_URL: 'postgres://invalid:invalid@127.0.0.1:1/nonexistent',
      ALLOW_LOCAL_DB_FALLBACK: undefined
    }
  );
  assert.match(out, /OK_REAL_WS_DB_ERR/);
});

test('Stop vs in-flight connection race: pending Connecting write cannot overwrite Disconnected, marker clears, runtime removed once', () => {
  const tmpDir = makeTempDir('haxtanx-p2-stop-race-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import fs from 'node:fs';
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean, getSession, updateSessionFields } from './src/server/db.ts';
      import { SessionManager } from './src/server/sessionManager.ts';

      function deferred() {
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        return { promise, resolve };
      }

      await initDb();
      const sid = 's_stop_race';
      await createSessionClean({
        id: sid, ownerId: 'u1', name: 'RaceBot', status: 'Connected', botMode: 'all',
        botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        prefix: '%', haterNames: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], createdAt: 1
      });

      const inst = SessionManager.getOrCreateInstance(sid);
      let shutdownCalls = 0;
      const origShutdown = inst.shutdown.bind(inst);
      inst.shutdown = (emitDisconnectedStatus, skipPersistence) => {
        shutdownCalls += 1;
        assert.equal(skipPersistence, true);
        return origShutdown(emitDisconnectedStatus, skipPersistence);
      };

      const gen = inst.connectGeneration;
      const stopEntered = deferred();
      const releaseStop = deferred();

      const stopPromise = SessionManager.stopSession(sid, async () => {
        stopEntered.resolve();
        await releaseStop.promise;
        return updateSessionFields(sid, { status: 'Disconnected' });
      });

      // Deterministic barrier: stop now holds the lifecycle marker, runtime not torn down yet.
      await stopEntered.promise;
      assert.equal(SessionManager.isDeleting(sid), true);
      assert.equal(SessionManager.getInstance(sid), inst);

      // A concurrent second stop must conflict cleanly.
      const dupStop = await SessionManager.stopSession(sid, async () => ({ ok: true }));
      assert.equal(dupStop.ok, false);
      assert.equal(dupStop.conflict, true);

      // An in-flight Connecting write using the STILL-CURRENT generation must be blocked by the marker.
      const blockedWrite = await inst.updateConfigFields({ status: 'Connecting' }, gen);
      assert.equal(blockedWrite, null);

      // Release stop so Disconnected commits and runtime shuts down once.
      releaseStop.resolve();
      const stopResult = await stopPromise;
      assert.equal(stopResult.ok, true);
      assert.equal(stopResult.stoppedRuntime, true);

      // Verify marker cleared, runtime removed exactly once, and durable DB state is Disconnected.
      assert.equal(SessionManager.isDeleting(sid), false);
      assert.equal(SessionManager.getInstance(sid), undefined);
      assert.equal(SessionManager.removeInstance(sid, true), false);
      assert.equal(shutdownCalls, 1);

      const raw = JSON.parse(fs.readFileSync(process.env.LOCAL_DB_PATH, 'utf-8'));
      assert.equal(raw.bot_sessions[sid].status, 'Disconnected');
      assert.equal((await getSession(sid))?.status, 'Disconnected');
      console.log('OK_STOP_RACE');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_STOP_RACE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Stale generation cannot persist or schedule reconnect after stop, even once marker clears', () => {
  const tmpDir = makeTempDir('haxtanx-p2-stale-gen-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean, getSession, updateSessionFields } from './src/server/db.ts';
      import { SessionManager } from './src/server/sessionManager.ts';

      await initDb();
      const sid = 's_stale_gen';
      await createSessionClean({
        id: sid, ownerId: 'u1', name: 'StaleBot', status: 'Connected', botMode: 'all',
        botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        prefix: '%', haterNames: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], createdAt: 1
      });

      const inst = SessionManager.getOrCreateInstance(sid);
      const staleGen = inst.connectGeneration;
      let reconnectCalled = false;
      inst.connect = async () => { reconnectCalled = true; };

      const stopResult = await SessionManager.stopSession(
        sid,
        () => updateSessionFields(sid, { status: 'Disconnected' })
      );
      assert.equal(stopResult.ok, true);
      assert.equal(SessionManager.isDeleting(sid), false);
      assert.notEqual(inst.connectGeneration, staleGen);

      // Even after unmarkDeleting has cleared the marker, stale generation writes & reconnects are rejected.
      const staleWrite = await inst.updateConfigFields({ status: 'Connecting' }, staleGen);
      assert.equal(staleWrite, null);
      assert.equal((await getSession(sid))?.status, 'Disconnected');

      inst.scheduleReconnect(0, staleGen);
      assert.equal(inst.reconnectTimer, null);
      // Let one event-loop turn flush any accidental timer.
      await new Promise((r) => setImmediate(r));
      assert.equal(reconnectCalled, false);
      console.log('OK_STALE_GEN');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_STALE_GEN/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Failed or throwing stop persistence leaves runtime intact, clears marker, and normal connect/reconnect still work', () => {
  const tmpDir = makeTempDir('haxtanx-p2-stop-fail-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean, getSession } from './src/server/db.ts';
      import { SessionManager } from './src/server/sessionManager.ts';

      await initDb();
      const sid = 's_stop_fail';
      await createSessionClean({
        id: sid, ownerId: 'u1', name: 'LiveBot', status: 'Connected', botMode: 'all',
        botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        prefix: '%', haterNames: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], createdAt: 1
      });

      const inst = SessionManager.getOrCreateInstance(sid);
      const gen = inst.connectGeneration;
      let shutdownCalls = 0;
      const origShutdown = inst.shutdown.bind(inst);
      inst.shutdown = (...args) => { shutdownCalls += 1; return origShutdown(...args); };

      // 1. Failed persistence result keeps runtime intact and clears marker.
      const failRes = await SessionManager.stopSession(sid, async () => ({
        ok: false,
        skipped: false,
        stale: false,
        reason: 'db_error'
      }));
      assert.equal(failRes.ok, false);
      assert.equal(failRes.conflict, false);
      assert.equal(shutdownCalls, 0);
      assert.equal(SessionManager.getInstance(sid), inst);
      assert.equal(SessionManager.isDeleting(sid), false);

      // 2. Throwing persistence error also keeps runtime intact and clears marker.
      await assert.rejects(
        () => SessionManager.stopSession(sid, async () => { throw new Error('db outage'); }),
        /db outage/
      );
      assert.equal(shutdownCalls, 0);
      assert.equal(SessionManager.getInstance(sid), inst);
      assert.equal(SessionManager.isDeleting(sid), false);

      // 3. Normal connection persistence still works after failed stops.
      const updated = await inst.updateConfigFields({ status: 'Connecting' }, gen);
      assert.equal(updated?.status, 'Connecting');
      assert.equal((await getSession(sid))?.status, 'Connecting');

      const connected = await inst.updateConfigFields({ status: 'Connected' }, gen);
      assert.equal(connected?.status, 'Connected');
      assert.equal((await getSession(sid))?.status, 'Connected');

      // 4. Normal reconnect callback still fires for current generation when not stopped.
      inst.isConnected = false;
      inst.isConnecting = false;
      let resolveReconnect;
      const reconnectFired = new Promise((r) => { resolveReconnect = r; });
      inst.connect = async () => { resolveReconnect(true); };
      inst.scheduleReconnect(0, gen);
      assert.equal(await reconnectFired, true);

      SessionManager.removeInstance(sid, true);
      console.log('OK_STOP_FAIL_AND_NORMAL');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_STOP_FAIL_AND_NORMAL/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
