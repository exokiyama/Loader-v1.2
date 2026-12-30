import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { retainOperationalLogs } from '../src/server/logRetention.js';
import { LogEntry } from '../src/types.js';

const now = Date.now();
const entry = (id: string, level: LogEntry['level'], ageMs = 0): LogEntry => ({
  id, level, timestamp: now - ageMs, message: id
});

test('Phase 7 retention keeps critical operational events ahead of routine info logs', () => {
  const logs = [
    ...Array.from({ length: 120 }, (_, i) => entry('info-' + i, 'info', i * 10)),
    entry('old-error', 'error', 60_000),
    entry('old-warning', 'warn', 50_000),
    entry('old-connected', 'success', 40_000),
    entry('expired-error', 'error', 13 * 60 * 60 * 1000)
  ];
  const kept = retainOperationalLogs(logs, 50, now);
  assert.equal(kept.length, 50);
  assert.ok(kept.some(log => log.id === 'old-error'));
  assert.ok(kept.some(log => log.id === 'old-warning'));
  assert.ok(kept.some(log => log.id === 'old-connected'));
  assert.ok(!kept.some(log => log.id === 'expired-error'));
  assert.deepEqual(kept, [...kept].sort((a, b) => a.timestamp - b.timestamp));
});

test('Phase 7 retention is deterministic at the exact cutoff and enforces hard caps', () => {
  const kept = retainOperationalLogs([
    entry('cutoff', 'error', 12 * 60 * 60 * 1000),
    entry('expired', 'error', 12 * 60 * 60 * 1000 + 1),
    ...Array.from({ length: 105 }, (_, i) => entry('info-' + i, 'info', i))
  ], 100, now);
  assert.equal(kept.length, 100);
  assert.ok(kept.some(log => log.id === 'cutoff'));
  assert.ok(!kept.some(log => log.id === 'expired'));
  assert.equal(retainOperationalLogs(kept, 0, now).length, 0);
});

test('Phase 7 DB cleanup rechecks the expected expiry and removes session-owned records atomically', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haxtanx-phase7-retention-'));
  const dbPath = path.join(tempDir, 'db.json');
  const previous = {
    local: process.env.LOCAL_DB_PATH,
    supabase: process.env.SUPABASE_DB_URL,
    database: process.env.DATABASE_URL
  };
  process.env.LOCAL_DB_PATH = dbPath;
  delete process.env.SUPABASE_DB_URL;
  delete process.env.DATABASE_URL;
  try {
    const db = await import('../src/server/db.js?phase7_retention=' + Date.now());
    await db.initDb();
    const cleanupAfter = Date.now() - 1;
    await db.createSessionClean({
      id: 'retention-session', ownerId: 'owner', name: 'Retention test',
      status: 'Disconnected', botMode: 'all', botEnabled: true, processFromMe: true,
      delays: { ment: 10, leak: 30 }, stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
      allowedGroups: null, responseTexts: [], owners: [], monitors: [], blocked: [],
      muted: [], mentUsers: [], leakImages: [], createdAt: 1,
      disconnectedAt: cleanupAfter - 12 * 60 * 60 * 1000, cleanupAfter
    });
    await db.saveBaileysCreds('retention-session', { marker: 'credentials' });
    await db.saveBaileysKey('retention-session', 'key-1', { marker: 'signal-key' });
    await db.addLog('retention-session', entry('retention-log', 'error'));
    await db.addLog('retention-session', entry('expired-retention-log', 'error', 13 * 60 * 60 * 1000));
    for (let i = 0; i < 110; i++) {
      await db.addLog('retention-session', entry('routine-' + i, 'info', i));
    }
    const retained = await db.getLogs('retention-session', 100);
    assert.equal(retained.length, 100);
    assert.ok(retained.some(log => log.id === 'retention-log'),
      'older critical records must survive routine info-log volume');
    assert.ok(!retained.some(log => log.id === 'expired-retention-log'),
      'critical logs outside the 12-hour window must be excluded from API snapshots');

    assert.equal(await db.deleteSession('retention-session', cleanupAfter + 1), false,
      'a stale cleanup snapshot must not delete a session with a changed expiry');
    assert.ok(await db.getSession('retention-session'));
    assert.ok(await db.getBaileysCreds('retention-session'));
    assert.ok(await db.getBaileysKey('retention-session', 'key-1'));

    assert.equal(await db.deleteSession('retention-session', cleanupAfter), true);
    assert.equal(await db.getSession('retention-session'), null);
    assert.equal(await db.getBaileysCreds('retention-session'), null);
    assert.equal(await db.getBaileysKey('retention-session', 'key-1'), null);
    assert.equal((await db.getLogs('retention-session')).length, 0);
  } finally {
    if (previous.local === undefined) delete process.env.LOCAL_DB_PATH;
    else process.env.LOCAL_DB_PATH = previous.local;
    if (previous.supabase === undefined) delete process.env.SUPABASE_DB_URL;
    else process.env.SUPABASE_DB_URL = previous.supabase;
    if (previous.database === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous.database;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
