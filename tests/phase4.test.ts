import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TEMPLATE_FILES = ['hater.txt', 'lpc.txt', 'mon.txt', 'ment.txt', 'htr.txt'] as const;

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function hashGlobalDataFiles(): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const name of TEMPLATE_FILES) {
    const filePath = path.join(process.cwd(), 'data', name);
    // User-owned template files are intentionally not committed. Hash only files
    // present in this checkout so the test also runs in clean CI environments.
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath);
    hashes[name] = crypto.createHash('sha256').update(content).digest('hex');
  }
  return hashes;
}

const initialGlobalHashes = hashGlobalDataFiles();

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
    timeout: 30_000
  });
}

test('Phase 4A: tempLoopGeneration increments on stopTempLoops and shutdown and clears timers', () => {
  const tmpDir = makeTempDir('haxtanx-p4a-gen-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { WhatsAppBotInstance } from './src/server/sessionManager.ts';

      const inst = new WhatsAppBotInstance('sess_gen');
      const g0 = inst.tempLoopGeneration;

      const t1 = setInterval(() => {}, 60_000);
      inst.tempIntervals.set('chat1@g.us', t1);
      inst.stopTempLoops();
      assert.equal(inst.tempLoopGeneration, g0 + 1);
      assert.equal(inst.tempIntervals.size, 0);

      const t2 = setInterval(() => {}, 60_000);
      inst.tempIntervals.set('chat2@g.us', t2);
      inst.shutdown(false, true);
      assert.equal(inst.tempLoopGeneration, g0 + 2);
      assert.equal(inst.tempIntervals.size, 0);
      console.log('OK_GEN');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_GEN/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4A: stale async temp loop tick cannot send after stopTempLoops or shutdown', () => {
  const tmpDir = makeTempDir('haxtanx-p4a-stale-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { WhatsAppBotInstance } from './src/server/sessionManager.ts';

      const createDeferred = () => {
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        return { promise, resolve };
      };

      const originalSetInterval = globalThis.setInterval;
      const originalClearInterval = globalThis.clearInterval;
      let capturedCallback = null;
      const fakeTimer = { unref() {} };

      globalThis.setInterval = (cb) => {
        capturedCallback = cb;
        return fakeTimer;
      };
      globalThis.clearInterval = () => {};

      try {
        // Case 1: stopTempLoops (e.g. after %wipe)
        const inst1 = new WhatsAppBotInstance('sess_stale_1');
        inst1.isConnected = true;
        const gate1 = createDeferred();
        let sends1 = 0;
        inst1.getSessionConfig = () => gate1.promise;
        inst1.sendSafe = async () => { sends1++; };
        inst1.startTempLoop('111@g.us', 5);
        const tick1 = capturedCallback();
        inst1.stopTempLoops();
        gate1.resolve({ tempTexts: ['hello'] });
        await tick1;
        assert.equal(sends1, 0, 'tick suspended before stopTempLoops must not send');

        // Case 2: shutdown
        const inst2 = new WhatsAppBotInstance('sess_stale_2');
        inst2.isConnected = true;
        const gate2 = createDeferred();
        let sends2 = 0;
        inst2.getSessionConfig = () => gate2.promise;
        inst2.sendSafe = async () => { sends2++; };
        inst2.startTempLoop('222@g.us', 5);
        const tick2 = capturedCallback();
        inst2.shutdown(false, true);
        gate2.resolve({ tempTexts: ['hello'] });
        await tick2;
        assert.equal(sends2, 0, 'tick suspended before shutdown must not send');

        console.log('OK_STALE_TICK');
      } finally {
        globalThis.setInterval = originalSetInterval;
        globalThis.clearInterval = originalClearInterval;
      }
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_STALE_TICK/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4A: recoverActiveLoops normalizes legacy string tempChats and guards deleting/disconnected/stale states', () => {
  const tmpDir = makeTempDir('haxtanx-p4a-recover-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean, updateSessionFields } from './src/server/db.ts';
      import { WhatsAppBotInstance, SessionManager } from './src/server/sessionManager.ts';

      await initDb();
      const base = (id, status, tempChats) => ({
        id, ownerId: 'u1', name: id, status, botMode: 'all', botEnabled: true,
        processFromMe: true, delays: { ment: 10, leak: 30, temp: 60 }, stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%', haterNames: [], owners: [], monitors: [],
        blocked: [], muted: [], mentUsers: [], leakImages: [], tempTexts: ['line-1'],
        activeLoops: { haxChats: [], lpcChats: [], leakChats: [], mentChats: [], tempChats },
        createdAt: 1
      });

      // Valid Connected session with mixed legacy string + object + invalid entries
      await createSessionClean(base('s_mixed', 'Connected', [
        'legacy@g.us',
        { chatJid: 'modern@g.us', texts: [] },
        '',
        null,
        { chatJid: '   ', texts: [] }
      ]));

      const instMixed = new WhatsAppBotInstance('s_mixed');
      instMixed.isConnected = true;
      instMixed.addLog = async () => {};
      await instMixed.recoverActiveLoops();
      assert.deepEqual(
        Array.from(instMixed.tempIntervals.keys()).sort(),
        ['legacy@g.us', 'modern@g.us']
      );
      instMixed.shutdown(false, true);

      // Disconnected session must NOT start loops
      await createSessionClean(base('s_disc', 'Disconnected', ['chat@g.us']));
      const instDisc = new WhatsAppBotInstance('s_disc');
      instDisc.isConnected = true;
      instDisc.addLog = async () => {};
      await instDisc.recoverActiveLoops();
      assert.equal(instDisc.tempIntervals.size, 0);

      // Deleting session must NOT start loops
      await createSessionClean(base('s_del', 'Connected', ['chat@g.us']));
      const instDel = new WhatsAppBotInstance('s_del');
      instDel.isConnected = true;
      instDel.addLog = async () => {};
      SessionManager.markDeleting('s_del');
      try {
        await instDel.recoverActiveLoops();
        assert.equal(instDel.tempIntervals.size, 0);
      } finally {
        SessionManager.unmarkDeleting('s_del');
      }

      // Session whose connectGeneration changes mid-recovery must NOT start loops
      await createSessionClean(base('s_stale_rec', 'Connected', ['chat@g.us']));
      const instStale = new WhatsAppBotInstance('s_stale_rec');
      instStale.isConnected = true;
      instStale.addLog = async () => {
        instStale.connectGeneration++;
      };
      await instStale.recoverActiveLoops();
      assert.equal(instStale.tempIntervals.size, 0);

      console.log('OK_RECOVER');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_RECOVER/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4A/4C: wipe failure preserves running timers; success preserves other loops/data and uses latest locked state', () => {
  const tmpDir = makeTempDir('haxtanx-p4c-wipe-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import {
        initDb, createSessionClean, saveBaileysCreds, saveBaileysKey, addLog,
        updateSessionFields, getSession, getBaileysCreds, getBaileysKey, getLogs,
        wipeSessionTempData as dbWipeSessionTempData
      } from './src/server/db.ts';
      import { SessionManager } from './src/server/sessionManager.ts';

      await initDb();
      const base = (id) => ({
        id, ownerId: 'u1', name: id, status: 'Connected', botMode: 'all', botEnabled: true,
        processFromMe: true, delays: { ment: 10, leak: 30, temp: 60 },
        stats: { msgs: 12, replies: 5, cmds: 3, start: 100 },
        allowedGroups: null, responseTexts: ['keep'], prefix: '%', haterNames: [], owners: ['919999999999'],
        monitors: [], blocked: [], muted: [], mentUsers: [], leakImages: [],
        tempTexts: ['temp-a', 'temp-b'],
        activeLoops: {
          haxChats: ['hax@g.us'],
          lpcChats: ['lpc@g.us'],
          leakChats: ['leak-initial@g.us'],
          mentChats: ['ment@g.us'],
          tempChats: [{ chatJid: 'temp@g.us', texts: [] }]
        },
        createdAt: 1
      });

      await createSessionClean(base('s_wipe'));
      await createSessionClean(base('s_other'));
      await saveBaileysCreds('s_wipe', { creds: 'keep-me' });
      await saveBaileysKey('s_wipe', 'k1', { v: 1 });
      await addLog('s_wipe', { id: 'l1', timestamp: Date.now(), level: 'info', message: 'keep-log' });

      const inst = SessionManager.getOrCreateInstance('s_wipe');
      const timer = setInterval(() => {}, 60_000);
      inst.tempIntervals.set('temp@g.us', timer);
      const genBeforeFail = inst.tempLoopGeneration;

      // 1. Failing wipe must NOT stop timers or bump tempLoopGeneration
      const failRes = await SessionManager.wipeSessionTempData('s_wipe', async () => ({
        ok: false,
        reason: 'db_error'
      }));
      assert.equal(failRes.ok, false);
      assert.equal(inst.tempIntervals.size, 1);
      assert.equal(inst.tempLoopGeneration, genBeforeFail);
      assert.equal(SessionManager.isDeleting('s_wipe'), false);

      // 2. Concurrent conflict must return conflict: true and not stop timers
      SessionManager.markDeleting('s_wipe');
      const conflictRes = await SessionManager.wipeSessionTempData('s_wipe', async () => {
        throw new Error('must not be called during conflict');
      });
      assert.equal(conflictRes.ok, false);
      assert.equal('conflict' in conflictRes && conflictRes.conflict, true);
      SessionManager.unmarkDeleting('s_wipe');

      // 3. Throwing persistence callback must still clear deleting marker in finally
      await assert.rejects(
        () => SessionManager.wipeSessionTempData('s_wipe', async () => {
          throw new Error('boom');
        }),
        /boom/
      );
      assert.equal(SessionManager.isDeleting('s_wipe'), false);
      assert.equal(inst.tempIntervals.size, 1);

      // 4. Successful wipe racing with updateSessionFields preserves latest leakChats
      const concurrentUpdate = updateSessionFields('s_wipe', {
        activeLoops: {
          haxChats: ['hax@g.us'],
          lpcChats: ['lpc@g.us'],
          leakChats: ['leak-initial@g.us', 'leak-new@g.us'],
          mentChats: ['ment@g.us'],
          tempChats: [{ chatJid: 'temp@g.us', texts: [] }]
        }
      });
      const wipePromise = SessionManager.wipeSessionTempData('s_wipe', () => dbWipeSessionTempData('s_wipe'));
      const [updRes, okRes] = await Promise.all([concurrentUpdate, wipePromise]);
      assert.equal(updRes.ok, true);
      assert.equal(okRes.ok, true);

      assert.equal(inst.tempIntervals.size, 0);
      assert.equal(inst.tempLoopGeneration, genBeforeFail + 1);
      assert.equal(SessionManager.isDeleting('s_wipe'), false);

      const after = await getSession('s_wipe');
      assert.deepEqual(after.tempTexts, []);
      assert.deepEqual(after.activeLoops.tempChats, []);
      assert.deepEqual(after.activeLoops.leakChats, ['leak-initial@g.us', 'leak-new@g.us']);
      assert.deepEqual(after.activeLoops.mentChats, ['ment@g.us']);
      assert.deepEqual(after.activeLoops.haxChats, ['hax@g.us']);
      assert.deepEqual(after.activeLoops.lpcChats, ['lpc@g.us']);
      assert.deepEqual(after.stats, { msgs: 12, replies: 5, cmds: 3, start: 100 });
      assert.deepEqual(await getBaileysCreds('s_wipe'), { creds: 'keep-me' });
      assert.deepEqual(await getBaileysKey('s_wipe', 'k1'), { v: 1 });
      assert.equal((await getLogs('s_wipe')).length, 1);

      const other = await getSession('s_other');
      assert.deepEqual(other.tempTexts, ['temp-a', 'temp-b']);
      assert.equal(other.activeLoops.tempChats.length, 1);

      inst.shutdown(false, true);
      console.log('OK_WIPE');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_WIPE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4A: appendSessionTempText serializes atomically with concurrent wipeSessionTempData', () => {
  const tmpDir = makeTempDir('haxtanx-p4a-append-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import {
        initDb, createSessionClean, appendSessionTempText, wipeSessionTempData, getSession
      } from './src/server/db.ts';

      await initDb();
      await createSessionClean({
        id: 's_race', ownerId: 'u1', name: 'Race', status: 'Connected', botMode: 'all', botEnabled: true,
        processFromMe: true, delays: { ment: 10, leak: 30 }, stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], tempTexts: ['init'],
        activeLoops: { haxChats: [], lpcChats: [], leakChats: ['keep@g.us'], mentChats: [], tempChats: ['old@g.us'] },
        createdAt: 1
      });

      const [a1, a2, w1] = await Promise.all([
        appendSessionTempText('s_race', 'one'),
        appendSessionTempText('s_race', 'two'),
        wipeSessionTempData('s_race')
      ]);
      assert.equal(a1.result.ok, true);
      assert.equal(a2.result.ok, true);
      assert.equal(w1.ok, true);

      const final = await getSession('s_race');
      assert.deepEqual(final.tempTexts, []);
      assert.deepEqual(final.activeLoops.tempChats, []);
      assert.deepEqual(final.activeLoops.leakChats, ['keep@g.us']);
      console.log('OK_APPEND_RACE');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_APPEND_RACE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4B: WhatsApp template commands isolate per session, clear empty cleanly, and never mutate global data/*.txt', () => {
  const tmpDir = makeTempDir('haxtanx-p4b-cmds-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import {
        initDb, createSessionClean, getSession, setSessionTemplateFile, deleteSessionTemplateFile
      } from './src/server/db.ts';
      import {
        WhatsAppBotInstance, readSessionTemplateLines, readDefaultTemplateLines, resolveSessionTemplates
      } from './src/server/sessionManager.ts';

      await initDb();
      const base = (id) => ({
        id, ownerId: 'u1', name: id, status: 'Connected', botMode: 'all', botEnabled: true,
        processFromMe: true, delays: { ment: 10, leak: 30 }, stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%', haterNames: [], owners: ['911111111111'],
        monitors: [], blocked: [], muted: [], mentUsers: [], leakImages: [], createdAt: 1
      });
      await createSessionClean(base('s_a'));
      await createSessionClean(base('s_b'));

      const instA = new WhatsAppBotInstance('s_a');
      instA.isConnected = true;

      // Test mutateSessionTemplateLines across all 5 files + extraFields for hrtext
      const r1 = await instA.mutateSessionTemplateLines('hater.txt', () => ['alpha', 'beta']);
      assert.equal(r1.ok, true);
      const r2 = await instA.mutateSessionTemplateLines('hater.txt', lines => [...lines, 'gamma']);
      assert.equal(r2.ok, true);
      const r3 = await instA.mutateSessionTemplateLines('hater.txt', lines => lines.filter(l => l !== 'beta'));
      assert.equal(r3.ok, true);
      const r4 = await instA.mutateSessionTemplateLines('htr.txt', () => ['custom-htr'], { hrtext: 'custom-htr' });
      assert.equal(r4.ok, true);

      const sessA = await getSession('s_a');
      const sessB = await getSession('s_b');

      assert.deepEqual(readSessionTemplateLines(sessA, 'hater.txt'), ['alpha', 'gamma']);
      assert.equal(sessA.hrtext, 'custom-htr');
      assert.deepEqual(readSessionTemplateLines(sessA, 'htr.txt'), ['custom-htr']);

      // Session B must still see read-only defaults
      assert.deepEqual(readSessionTemplateLines(sessB, 'hater.txt'), readDefaultTemplateLines('hater.txt'));
      assert.equal(sessB.templateFiles, undefined);
      assert.equal(sessB.hrtext, undefined);

      // Removing the LAST line stores '' (empty string) and returns [] without resurrecting defaults
      await instA.mutateSessionTemplateLines('hater.txt', () => []);
      const sessAEmpty = await getSession('s_a');
      assert.equal(sessAEmpty.templateFiles['hater.txt'], '');
      assert.deepEqual(readSessionTemplateLines(sessAEmpty, 'hater.txt'), []);
      const resolvedEmpty = resolveSessionTemplates(sessAEmpty);
      assert.equal(resolvedEmpty.customized['hater.txt'], true);
      assert.equal(resolvedEmpty.templates['hater.txt'], '');
      assert.equal(resolvedEmpty.customized['mon.txt'], false);

      // setSessionTemplateFile preserves sibling keys
      await setSessionTemplateFile('s_a', 'mon.txt', 'watch-1\\nwatch-2');
      const sessAMon = await getSession('s_a');
      assert.equal(sessAMon.templateFiles['hater.txt'], '');
      assert.equal(sessAMon.templateFiles['mon.txt'], 'watch-1\\nwatch-2');

      // deleteSessionTemplateFile removes only targeted override
      await deleteSessionTemplateFile('s_a', 'hater.txt');
      const sessAReset = await getSession('s_a');
      assert.equal('hater.txt' in sessAReset.templateFiles, false);
      assert.equal(sessAReset.templateFiles['mon.txt'], 'watch-1\\nwatch-2');
      assert.deepEqual(readSessionTemplateLines(sessAReset, 'hater.txt'), readDefaultTemplateLines('hater.txt'));

      // Deleting remaining overrides removes templateFiles cleanly
      await deleteSessionTemplateFile('s_a', 'mon.txt');
      await deleteSessionTemplateFile('s_a', 'htr.txt');
      const sessAClean = await getSession('s_a');
      assert.equal(sessAClean.templateFiles, undefined);

      instA.shutdown(false, true);
      console.log('OK_TEMPLATES');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_TEMPLATES/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4B: validation helpers normalize CRLF, enforce allowed filenames, and reject >512KB payloads', () => {
  const tmpDir = makeTempDir('haxtanx-p4b-val-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import {
        MAX_TEMPLATE_CONTENT_LENGTH,
        normalizeTemplateContent,
        sanitizeTemplateFiles,
        sanitizeSessionUpdateFields,
        validateTemplateFileName
      } from './src/server/auth.ts';

      assert.equal(validateTemplateFileName('hater.txt'), 'hater.txt');
      assert.equal(validateTemplateFileName('../secret.txt'), null);
      assert.equal(validateTemplateFileName('unknown.txt'), null);

      assert.equal(normalizeTemplateContent('a\\r\\nb\\rc'), 'a\\nb\\nc');
      assert.equal(normalizeTemplateContent('x'.repeat(MAX_TEMPLATE_CONTENT_LENGTH)), 'x'.repeat(MAX_TEMPLATE_CONTENT_LENGTH));
      assert.equal(normalizeTemplateContent('x'.repeat(MAX_TEMPLATE_CONTENT_LENGTH + 1)), null);
      // Multi-byte UTF-8 exceeding byte limit
      assert.equal(normalizeTemplateContent('é'.repeat((MAX_TEMPLATE_CONTENT_LENGTH / 2) + 1)), null);

      const sanitized = sanitizeTemplateFiles({
        'hater.txt': 'line1\\r\\nline2',
        '../evil.txt': 'bad',
        'mon.txt': 'x'.repeat(MAX_TEMPLATE_CONTENT_LENGTH + 1),
        'lpc.txt': ''
      });
      assert.deepEqual(sanitized, { 'hater.txt': 'line1\\nline2', 'lpc.txt': '' });

      const fields = sanitizeSessionUpdateFields({
        templateFiles: { 'ment.txt': 'm1\\r\\nm2', 'hack.txt': 'no' }
      });
      assert.deepEqual(fields, { templateFiles: { 'ment.txt': 'm1\\nm2' } });
      console.log('OK_VALIDATE');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_VALIDATE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4B/4C: HTTP route enforcement for ownership, CSRF, 400, 404, 409, and admin-only global upload', () => {
  const tmpDir = makeTempDir('haxtanx-p4-http-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import express from 'express';
      import http from 'node:http';
      import {
        initDb, registerUser, createSessionClean,
        setSessionTemplateFile, deleteSessionTemplateFile,
        wipeSessionTempData as dbWipeSessionTempData
      } from './src/server/db.ts';
      import {
        createServerSession, requireAuth, requireCsrf, requireAdmin,
        verifySessionOwnership, validateSessionId, validateTemplateFileName,
        normalizeTemplateContent, hashPassword
      } from './src/server/auth.ts';
      import {
        SessionManager, resolveSessionTemplates, readDefaultTemplateContent
      } from './src/server/sessionManager.ts';

      await initDb();
      const pw = await hashPassword('Password123!');
      const userA = await registerUser('usera', 'a@example.com', pw, false);
      const userB = await registerUser('userb', 'b@example.com', pw, false);
      const admin = await registerUser('adminu', 'admin@example.com', pw, true);

      const sessA = await createServerSession(userA.id);
      const sessB = await createServerSession(userB.id);
      const sessAdmin = await createServerSession(admin.id);

      await createSessionClean({
        id: 'sess_owner_a', ownerId: userA.id, name: 'A Bot', status: 'Connected',
        botMode: 'all', botEnabled: true, processFromMe: true, delays: { ment: 10, leak: 30 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 }, allowedGroups: null, responseTexts: [],
        owners: [], monitors: [], blocked: [], muted: [], mentUsers: [], leakImages: [],
        tempTexts: ['tmp'], activeLoops: { haxChats: [], lpcChats: [], leakChats: ['keep@g.us'], mentChats: [], tempChats: ['tmp@g.us'] },
        createdAt: 1
      });

      const app = express();
      app.use(express.json({ limit: '2mb' }));

      app.get('/api/sessions/:id/templates', requireAuth, async (req, res) => {
        const sid = validateSessionId(req.params.id);
        if (!sid) return res.status(400).json({ error: 'bad id' });
        const access = await verifySessionOwnership(req.authUser, sid);
        if (!access.ok) return res.status(access.status).json({ error: access.error });
        const { templates, customized } = resolveSessionTemplates(access.session);
        res.json({ success: true, templates, customized });
      });

      app.post('/api/sessions/:id/templates/upload', requireAuth, requireCsrf, async (req, res) => {
        const sid = validateSessionId(req.params.id);
        if (!sid) return res.status(400).json({ error: 'bad id' });
        const fileName = validateTemplateFileName(req.body?.fileName);
        if (!fileName || typeof req.body?.content !== 'string') return res.status(400).json({ error: 'bad file' });
        const content = normalizeTemplateContent(req.body.content);
        if (content === null) return res.status(400).json({ error: 'too large' });
        const access = await verifySessionOwnership(req.authUser, sid);
        if (!access.ok) return res.status(access.status).json({ error: access.error });
        const saveRes = await setSessionTemplateFile(sid, fileName, content);
        if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
          return res.status(saveRes.reason === 'not_found' ? 404 : saveRes.reason === 'deleting' ? 409 : 503).json({ error: 'save fail' });
        }
        res.json({ success: true, content, customized: true });
      });

      app.post('/api/sessions/:id/templates/delete', requireAuth, requireCsrf, async (req, res) => {
        const sid = validateSessionId(req.params.id);
        if (!sid) return res.status(400).json({ error: 'bad id' });
        const fileName = validateTemplateFileName(req.body?.fileName);
        if (!fileName) return res.status(400).json({ error: 'bad file' });
        const access = await verifySessionOwnership(req.authUser, sid);
        if (!access.ok) return res.status(access.status).json({ error: access.error });
        const delRes = await deleteSessionTemplateFile(sid, fileName);
        if (!delRes.ok || delRes.skipped || delRes.stale) {
          return res.status(delRes.reason === 'not_found' ? 404 : delRes.reason === 'deleting' ? 409 : 503).json({ error: 'del fail' });
        }
        res.json({ success: true, content: readDefaultTemplateContent(fileName), customized: false });
      });

      app.post('/api/sessions/wipe', requireAuth, requireCsrf, async (req, res) => {
        const sid = validateSessionId(req.body?.sessionId);
        if (!sid) return res.status(400).json({ error: 'bad id' });
        const access = await verifySessionOwnership(req.authUser, sid);
        if (!access.ok) return res.status(access.status).json({ error: access.error });
        const wipeRes = await SessionManager.wipeSessionTempData(sid, () => dbWipeSessionTempData(sid));
        if (wipeRes.ok === false) {
          if ('conflict' in wipeRes && wipeRes.conflict) return res.status(409).json({ error: 'conflict' });
          const r = 'result' in wipeRes ? wipeRes.result : undefined;
          return res.status(r?.reason === 'not_found' ? 404 : r?.reason === 'deleting' ? 409 : 503).json({ error: 'fail' });
        }
        res.json({ success: true });
      });

      // Mock global write route with exact requireAuth + requireCsrf + requireAdmin guard (no disk mutation!)
      app.post('/api/templates/upload', requireAuth, requireCsrf, requireAdmin, (_req, res) => {
        res.json({ success: true });
      });

      const server = http.createServer(app);
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const { port } = server.address();
      const baseUrl = 'http://127.0.0.1:' + port;

      const req = async (method, p, session, body, includeCsrf = true) => {
        const headers = {};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (session) headers['Cookie'] = 'haxtanx_session=' + session.rawToken;
        if (session && includeCsrf && method !== 'GET') headers['X-CSRF-Token'] = session.record.csrf_token;
        const r = await fetch(baseUrl + p, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined
        });
        return { status: r.status, json: await r.json().catch(() => null) };
      };

      try {
        // Owner can read defaults
        const g1 = await req('GET', '/api/sessions/sess_owner_a/templates', sessA);
        assert.equal(g1.status, 200);
        assert.equal(g1.json.customized['hater.txt'], false);

        // Non-owner blocked with 403
        assert.equal((await req('GET', '/api/sessions/sess_owner_a/templates', sessB)).status, 403);
        assert.equal((await req('POST', '/api/sessions/sess_owner_a/templates/upload', sessB, { fileName: 'hater.txt', content: 'x' })).status, 403);
        assert.equal((await req('POST', '/api/sessions/sess_owner_a/templates/delete', sessB, { fileName: 'hater.txt' })).status, 403);
        assert.equal((await req('POST', '/api/sessions/wipe', sessB, { sessionId: 'sess_owner_a' })).status, 403);

        // Missing CSRF blocked with 403
        assert.equal((await req('POST', '/api/sessions/sess_owner_a/templates/upload', sessA, { fileName: 'hater.txt', content: 'x' }, false)).status, 403);
        assert.equal((await req('POST', '/api/sessions/sess_owner_a/templates/delete', sessA, { fileName: 'hater.txt' }, false)).status, 403);
        assert.equal((await req('POST', '/api/sessions/wipe', sessA, { sessionId: 'sess_owner_a' }, false)).status, 403);

        // Validation errors -> 400
        assert.equal((await req('GET', '/api/sessions/bad%20id!/templates', sessA)).status, 400);
        assert.equal((await req('POST', '/api/sessions/sess_owner_a/templates/upload', sessA, { fileName: '../etc/passwd', content: 'x' })).status, 400);
        assert.equal((await req('POST', '/api/sessions/sess_owner_a/templates/upload', sessA, { fileName: 'hater.txt', content: 'a'.repeat(512 * 1024 + 1) })).status, 400);

        // Missing session -> 404
        assert.equal((await req('GET', '/api/sessions/does_not_exist/templates', sessA)).status, 404);

        // Owner upload -> 200 and normalized CRLF
        const up = await req('POST', '/api/sessions/sess_owner_a/templates/upload', sessA, { fileName: 'hater.txt', content: 'l1\\r\\nl2' });
        assert.equal(up.status, 200);
        assert.equal(up.json.content, 'l1\\nl2');

        // Owner read reflects customized flag
        const g2 = await req('GET', '/api/sessions/sess_owner_a/templates', sessA);
        assert.equal(g2.json.customized['hater.txt'], true);
        assert.equal(g2.json.templates['hater.txt'], 'l1\\nl2');

        // Owner delete restores default
        const del = await req('POST', '/api/sessions/sess_owner_a/templates/delete', sessA, { fileName: 'hater.txt' });
        assert.equal(del.status, 200);
        assert.equal(del.json.customized, false);

        // Wipe conflict -> 409 when lifecycle marker is held
        SessionManager.markDeleting('sess_owner_a');
        assert.equal((await req('POST', '/api/sessions/wipe', sessA, { sessionId: 'sess_owner_a' })).status, 409);
        SessionManager.unmarkDeleting('sess_owner_a');

        // Wipe succeeds -> 200
        assert.equal((await req('POST', '/api/sessions/wipe', sessA, { sessionId: 'sess_owner_a' })).status, 200);

        // Global template write remains strictly admin-only
        assert.equal((await req('POST', '/api/templates/upload', sessA, { fileName: 'hater.txt', content: 'nope' })).status, 403);
        assert.equal((await req('POST', '/api/templates/upload', sessAdmin, { fileName: 'hater.txt', content: 'ok' })).status, 200);

        console.log('OK_HTTP');
      } finally {
        server.close();
      }
      `,
      { LOCAL_DB_PATH: dbFile, SESSION_SECRET: 'test-secret-for-phase4-routes-0123456789abcdef', SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_HTTP/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4B/4C: unwritable database path fails closed with db_error and leaves state unchanged', () => {
  const tmpDir = makeTempDir('haxtanx-p4-dberr-');
  const dbDirAsPath = path.join(tmpDir, 'db_is_a_directory.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import {
        initDb, createSessionClean, setSessionTemplateFile, deleteSessionTemplateFile,
        wipeSessionTempData, getSession
      } from './src/server/db.ts';

      await initDb();
      await createSessionClean({
        id: 's_err', ownerId: 'u1', name: 'Err', status: 'Connected', botMode: 'all', botEnabled: true,
        processFromMe: true, delays: { ment: 10, leak: 30 }, stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], owners: [], monitors: [], blocked: [], muted: [],
        mentUsers: [], leakImages: [], tempTexts: ['keep'], templateFiles: { 'hater.txt': 'orig' },
        activeLoops: { haxChats: [], lpcChats: [], leakChats: [], mentChats: [], tempChats: ['c@g.us'] },
        createdAt: 1
      });

      // Replace the file path with a directory so renameSync fails deterministically
      const target = process.env.LOCAL_DB_PATH;
      fs.rmSync(target, { force: true });
      fs.mkdirSync(target);

      const rSet = await setSessionTemplateFile('s_err', 'hater.txt', 'changed');
      assert.equal(rSet.ok, false);
      assert.equal(rSet.reason, 'db_error');

      const rDel = await deleteSessionTemplateFile('s_err', 'hater.txt');
      assert.equal(rDel.ok, false);
      assert.equal(rDel.reason, 'db_error');

      const rWipe = await wipeSessionTempData('s_err');
      assert.equal(rWipe.ok, false);
      assert.equal(rWipe.reason, 'db_error');

      // In-memory state must remain rolled back
      const after = await getSession('s_err');
      assert.equal(after.templateFiles['hater.txt'], 'orig');
      assert.deepEqual(after.tempTexts, ['keep']);
      assert.deepEqual(after.activeLoops.tempChats, ['c@g.us']);
      console.log('OK_DB_ERR');
      `,
      { LOCAL_DB_PATH: dbDirAsPath, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_DB_ERR/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4 verification: global data/*.txt files are untouched', () => {
  const afterHashes = hashGlobalDataFiles();
  const originalFileHashes = Object.fromEntries(
    Object.keys(initialGlobalHashes).map(name => [name, afterHashes[name]])
  );
  assert.deepEqual(originalFileHashes, initialGlobalHashes);
});
