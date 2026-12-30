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
    // Default templates are user-provided and may be absent in a clean checkout.
    if (!fs.existsSync(filePath)) continue;
    hashes[name] = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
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

test('Phase 4D: %stopall stops all loop types simultaneously, clears persisted state, and reports accurately', () => {
  const tmpDir = makeTempDir('haxtanx-p4d-all-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean, getSession } from './src/server/db.ts';
      import { WhatsAppBotInstance } from './src/server/sessionManager.ts';

      await initDb();
      const baseConfig = {
        id: 's_all', ownerId: 'u1', name: 'AllLoops', status: 'Connected',
        botMode: 'all', botEnabled: true, processFromMe: true,
        delays: { ment: 60, leak: 60, temp: 60, hx: 60 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%',
        haterNames: [], owners: ['919999999999'], monitors: [], blocked: [],
        muted: [], mentUsers: ['918888888888'], leakImages: [{ id: 1, url: 'https://example.com/a.jpg', text: 't', added: 1 }],
        tempTexts: ['tmp'],
        activeLoops: {
          haxChats: ['hax@g.us'],
          lpcChats: ['lpc@g.us'],
          leakChats: ['leak1@g.us', 'leak2@g.us'],
          mentChats: ['ment1@g.us'],
          tempChats: ['temp1@g.us', { chatJid: 'temp2@g.us', texts: [] }]
        },
        createdAt: 1
      };
      await createSessionClean(baseConfig);

      const inst = new WhatsAppBotInstance('s_all');
      inst.isConnected = true;
      inst.sock = { user: { id: '919999999999@s.whatsapp.net' } };
      inst.addLog = async () => {};
      const replies = [];
      inst.sendSafe = async (_jid, content) => {
        if (content?.text) replies.push(content.text);
      };

      // Populate every supported loop type simultaneously
      inst.isHaxRunning = true;
      inst.haxChatJid = 'hax@g.us';
      inst.haxTimer = setTimeout(() => {}, 60_000);

      const ac = new AbortController();
      inst.lpcAbortController = ac;
      inst.lpcActiveChatJid = 'lpc@g.us';

      inst.hxActive = true;
      inst.hxChatJid = 'hx@g.us';
      inst.hxGeneration = 3;
      inst.hxTimer = setTimeout(() => {}, 60_000);
      const hxGenBefore = inst.hxGeneration;

      inst.leakChats.add('leak1@g.us');
      inst.leakChats.add('leak2@g.us');
      inst.leakIntervals.set('leak1@g.us', setInterval(() => {}, 60_000));
      inst.leakIntervals.set('leak2@g.us', setInterval(() => {}, 60_000));

      inst.mentChats.add('ment1@g.us');
      inst.mentIntervals.set('ment1@g.us', setInterval(() => {}, 60_000));

      inst.tempIntervals.set('temp1@g.us', setInterval(() => {}, 60_000));
      inst.tempIntervals.set('temp2@g.us', setInterval(() => {}, 60_000));

      const leakGenBefore = inst.leakLoopGeneration;
      const mentGenBefore = inst.mentLoopGeneration;
      const tempGenBefore = inst.tempLoopGeneration;

      await inst.handleCommand('%stopall', '%', 'chat@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);

      assert.equal(inst.isHaxRunning, false);
      assert.equal(inst.haxChatJid, null);
      assert.equal(inst.haxTimer, null);
      assert.equal(ac.signal.aborted, true);
      assert.equal(inst.lpcAbortController, null);
      assert.equal(inst.hxActive, false);
      assert.equal(inst.hxChatJid, null);
      assert.equal(inst.hxTimer, null);
      assert.equal(inst.hxGeneration, hxGenBefore + 1);
      assert.equal(inst.leakChats.size, 0);
      assert.equal(inst.leakIntervals.size, 0);
      assert.equal(inst.mentChats.size, 0);
      assert.equal(inst.mentIntervals.size, 0);
      assert.equal(inst.tempIntervals.size, 0);
      assert.equal(inst.leakLoopGeneration, leakGenBefore + 1);
      assert.equal(inst.mentLoopGeneration, mentGenBefore + 1);
      assert.equal(inst.tempLoopGeneration, tempGenBefore + 1);

      const saved = await getSession('s_all');
      assert.deepEqual(saved.activeLoops, {
        haxChats: [],
        lpcChats: [],
        leakChats: [],
        mentChats: [],
        tempChats: []
      });

      assert.equal(replies.length, 1);
      assert.match(replies[0], /Hax/);
      assert.match(replies[0], /LPC/);
      assert.match(replies[0], /HX/);
      assert.match(replies[0], /Leak \\(2\\)/);
      assert.match(replies[0], /Ment \\(1\\)/);
      assert.match(replies[0], /Temp \\(2\\)/);

      // Repeated %stopall must be safe and report no active loops
      await inst.handleCommand('%stopall', '%', 'chat@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);
      assert.equal(replies.length, 2);
      assert.match(replies[1], /No active loops were running/i);

      inst.shutdown(false, true);
      console.log('OK_STOPALL_ALL');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_STOPALL_ALL/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4D: %stopall handles single active loop and no active loops cleanly', () => {
  const tmpDir = makeTempDir('haxtanx-p4d-single-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean } from './src/server/db.ts';
      import { WhatsAppBotInstance } from './src/server/sessionManager.ts';

      await initDb();
      const baseConfig = {
        id: 's_single', ownerId: 'u1', name: 'Single', status: 'Connected',
        botMode: 'all', botEnabled: true, processFromMe: true,
        delays: { ment: 60, leak: 60, temp: 60, hx: 60 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%',
        haterNames: [], owners: ['919999999999'], monitors: [], blocked: [],
        muted: [], mentUsers: [], leakImages: [], tempTexts: [],
        createdAt: 1
      };
      await createSessionClean(baseConfig);

      const inst = new WhatsAppBotInstance('s_single');
      inst.isConnected = true;
      inst.addLog = async () => {};
      const replies = [];
      inst.sendSafe = async (_jid, content) => { if (content?.text) replies.push(content.text); };

      // No active loops
      await inst.handleCommand('%stopall', '%', 'c@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);
      assert.match(replies[0], /No active loops were running/i);

      // Single leak loop only
      inst.leakChats.add('leak@g.us');
      inst.leakIntervals.set('leak@g.us', setInterval(() => {}, 60_000));
      await inst.handleCommand('%stopall', '%', 'c@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);
      assert.match(replies[1], /Leak \\(1\\)/);
      assert.doesNotMatch(replies[1], /Ment|Temp|HX|LPC|Hax/);

      // Orphaned hxTimer (hxActive already false)
      inst.hxTimer = setTimeout(() => {}, 60_000);
      await inst.handleCommand('%stopall', '%', 'c@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);
      assert.equal(inst.hxTimer, null);
      assert.match(replies[2], /HX/);

      inst.shutdown(false, true);
      console.log('OK_STOPALL_SINGLE');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_STOPALL_SINGLE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4D: %stopall on Session A never affects Session B', () => {
  const tmpDir = makeTempDir('haxtanx-p4d-isolation-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean } from './src/server/db.ts';
      import { SessionManager } from './src/server/sessionManager.ts';

      await initDb();
      const mk = (id) => ({
        id, ownerId: 'u1', name: id, status: 'Connected',
        botMode: 'all', botEnabled: true, processFromMe: true,
        delays: { ment: 60, leak: 60, temp: 60, hx: 60 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%',
        haterNames: [], owners: ['919999999999'], monitors: [], blocked: [],
        muted: [], mentUsers: ['918888888888'], leakImages: [], tempTexts: ['x'],
        createdAt: 1
      });
      await createSessionClean(mk('s_a'));
      await createSessionClean(mk('s_b'));

      const instA = SessionManager.getOrCreateInstance('s_a');
      const instB = SessionManager.getOrCreateInstance('s_b');
      instA.isConnected = true;
      instB.isConnected = true;
      instA.addLog = async () => {};
      instB.addLog = async () => {};
      instA.sendSafe = async () => {};
      instB.sendSafe = async () => {};

      for (const inst of [instA, instB]) {
        inst.hxActive = true;
        inst.hxChatJid = 'hx@g.us';
        inst.hxTimer = setTimeout(() => {}, 60_000);
        inst.leakChats.add('leak@g.us');
        inst.leakIntervals.set('leak@g.us', setInterval(() => {}, 60_000));
        inst.mentChats.add('ment@g.us');
        inst.mentIntervals.set('ment@g.us', setInterval(() => {}, 60_000));
        inst.tempIntervals.set('temp@g.us', setInterval(() => {}, 60_000));
      }

      const bHxGen = instB.hxGeneration;
      const bLeakGen = instB.leakLoopGeneration;
      const bMentGen = instB.mentLoopGeneration;
      const bTempGen = instB.tempLoopGeneration;

      await instA.handleCommand('%stopall', '%', 'c@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', mk('s_a'));

      assert.equal(instA.hxActive, false);
      assert.equal(instA.leakIntervals.size, 0);
      assert.equal(instA.mentIntervals.size, 0);
      assert.equal(instA.tempIntervals.size, 0);

      assert.equal(instB.hxActive, true);
      assert.notEqual(instB.hxTimer, null);
      assert.equal(instB.leakChats.has('leak@g.us'), true);
      assert.equal(instB.leakIntervals.size, 1);
      assert.equal(instB.mentChats.has('ment@g.us'), true);
      assert.equal(instB.mentIntervals.size, 1);
      assert.equal(instB.tempIntervals.size, 1);
      assert.equal(instB.hxGeneration, bHxGen);
      assert.equal(instB.leakLoopGeneration, bLeakGen);
      assert.equal(instB.mentLoopGeneration, bMentGen);
      assert.equal(instB.tempLoopGeneration, bTempGen);

      instA.shutdown(false, true);
      instB.shutdown(false, true);
      console.log('OK_ISOLATION');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_ISOLATION/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4D: delayed leak, ment, temp, and HX callbacks cannot send or reschedule after %stopall', () => {
  const tmpDir = makeTempDir('haxtanx-p4d-async-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean } from './src/server/db.ts';
      import { WhatsAppBotInstance } from './src/server/sessionManager.ts';

      await initDb();
      const baseConfig = {
        id: 's_async', ownerId: 'u1', name: 'Async', status: 'Connected',
        botMode: 'all', botEnabled: true, processFromMe: true,
        delays: { ment: 60, leak: 60, temp: 60, hx: 60 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%',
        haterNames: [], owners: ['919999999999'], monitors: [], blocked: [],
        muted: [], mentUsers: ['918888888888'], leakImages: [{ id: 1, url: 'https://example.com/a.jpg', text: 't', added: 1 }],
        tempTexts: ['tmp'],
        createdAt: 1
      };
      await createSessionClean(baseConfig);

      const createDeferred = () => {
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        return { promise, resolve };
      };

      const origSetInterval = globalThis.setInterval;
      const origClearInterval = globalThis.clearInterval;
      const origSetTimeout = globalThis.setTimeout;
      const origClearTimeout = globalThis.clearTimeout;
      const callbacks = new Map();
      let nextId = 1;
      const createdTimeouts = [];

      globalThis.setInterval = (cb) => {
        const handle = { id: nextId++, unref() {} };
        callbacks.set(handle.id, cb);
        return handle;
      };
      globalThis.clearInterval = () => {};
      globalThis.setTimeout = (cb, ms) => {
        const handle = { id: nextId++, ms, unref() {} };
        createdTimeouts.push(handle);
        return handle;
      };
      globalThis.clearTimeout = () => {};

      try {
        const inst = new WhatsAppBotInstance('s_async');
        inst.isConnected = true;
        inst.sock = { user: { id: '919999999999@s.whatsapp.net' } };
        inst.addLog = async () => {};

        const configGate = createDeferred();
        let sends = 0;
        inst.getSessionConfig = () => configGate.promise;
        inst.sendSafe = async () => { sends++; };

        inst.leakChats.add('l@g.us');
        const lHandle = inst.startLeakLoop('l@g.us', 60);
        inst.mentChats.add('m@g.us');
        const mHandle = inst.startMentLoop('m@g.us', 60, baseConfig);
        const tHandle = inst.startTempLoop('t@g.us', 60);

        const lTick = callbacks.get(lHandle.id)();
        const mTick = callbacks.get(mHandle.id)();
        const tTick = callbacks.get(tHandle.id)();

        inst.stopAllLoops();
        configGate.resolve(baseConfig);
        await Promise.all([lTick, mTick, tTick]);
        assert.equal(sends, 0, 'cancelled leak/ment/temp ticks must never send');

        // Test HX cancelled while sendSafe is suspended: must NOT schedule next hxTimer
        const hxEntered = createDeferred();
        const hxGate = createDeferred();
        let hxSends = 0;
        inst.sendSafe = async (_jid, content) => {
          if (content?.text?.includes('_乂 ❥ 1 父 ✧_')) {
            hxSends++;
            hxEntered.resolve();
            await hxGate.promise;
          }
        };
        createdTimeouts.length = 0;
        const hxCmdPromise = inst.handleCommand('%hx hello', '%', 'hx@g.us', { message: { conversation: '%hx hello' } }, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);
        await hxEntered.promise;
        inst.stopAllLoops();
        hxGate.resolve();
        await hxCmdPromise;

        assert.equal(inst.hxActive, false);
        assert.equal(inst.hxTimer, null);
        assert.equal(createdTimeouts.length, 0, 'cancelled HX run must not schedule another timeout');
        assert.equal(hxSends, 1);

        console.log('OK_ASYNC_CANCEL');
      } finally {
        globalThis.setInterval = origSetInterval;
        globalThis.clearInterval = origClearInterval;
        globalThis.setTimeout = origSetTimeout;
        globalThis.clearTimeout = origClearTimeout;
      }
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_ASYNC_CANCEL/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4D: stale recoverActiveLoops and %leak/%ment start cannot restart loops after %stopall', () => {
  const tmpDir = makeTempDir('haxtanx-p4d-stale-start-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean } from './src/server/db.ts';
      import { WhatsAppBotInstance } from './src/server/sessionManager.ts';

      await initDb();
      const baseConfig = {
        id: 's_race', ownerId: 'u1', name: 'Race', status: 'Connected',
        botMode: 'all', botEnabled: true, processFromMe: true,
        delays: { ment: 60, leak: 60, temp: 60, hx: 60 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%',
        haterNames: [], owners: ['919999999999'], monitors: [], blocked: [],
        muted: [], mentUsers: ['918888888888'], leakImages: [{ id: 1, url: 'https://example.com/a.jpg', text: 't', added: 1 }],
        tempTexts: ['tmp'],
        activeLoops: {
          haxChats: [],
          lpcChats: [],
          leakChats: ['leak@g.us'],
          mentChats: ['ment@g.us'],
          tempChats: ['temp@g.us']
        },
        createdAt: 1
      };
      await createSessionClean(baseConfig);

      // Case 1: recoverActiveLoops interrupted by stopAllLoops during addLog
      const inst1 = new WhatsAppBotInstance('s_race');
      inst1.isConnected = true;
      inst1.addLog = async () => {
        inst1.stopAllLoops();
      };
      await inst1.recoverActiveLoops();
      assert.equal(inst1.leakIntervals.size, 0);
      assert.equal(inst1.mentIntervals.size, 0);
      assert.equal(inst1.tempIntervals.size, 0);
      inst1.shutdown(false, true);

      // Case 2: %leak start and %ment start interrupted by stopAllLoops during persistActiveLoopsState
      const inst2 = new WhatsAppBotInstance('s_race');
      inst2.isConnected = true;
      inst2.addLog = async () => {};
      inst2.sendSafe = async () => {};
      inst2.persistActiveLoopsState = async () => {
        inst2.stopAllLoops();
        return true;
      };
      await inst2.handleCommand('%leak start', '%', 'leak@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);
      await inst2.handleCommand('%ment start', '%', 'ment@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', baseConfig);
      assert.equal(inst2.leakIntervals.size, 0);
      assert.equal(inst2.mentIntervals.size, 0);
      assert.equal(inst2.leakChats.size, 0);
      assert.equal(inst2.mentChats.size, 0);
      inst2.shutdown(false, true);

      console.log('OK_STALE_START');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_STALE_START/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4D: wipe stops only temp loops, shutdown stops all loops, and %stopall reports persistence failures accurately', () => {
  const tmpDir = makeTempDir('haxtanx-p4d-integ-');
  const dbFile = path.join(tmpDir, 'test_db.json');
  try {
    const out = runSubprocessTsx(
      `
      import assert from 'node:assert/strict';
      import { initDb, createSessionClean, wipeSessionTempData as dbWipeSessionTempData } from './src/server/db.ts';
      import { SessionManager } from './src/server/sessionManager.ts';

      await initDb();
      const cfg = {
        id: 's_integ', ownerId: 'u1', name: 'Integ', status: 'Connected',
        botMode: 'all', botEnabled: true, processFromMe: true,
        delays: { ment: 60, leak: 60, temp: 60, hx: 60 },
        stats: { msgs: 0, replies: 0, cmds: 0, start: 1 },
        allowedGroups: null, responseTexts: [], prefix: '%',
        haterNames: [], owners: ['919999999999'], monitors: [], blocked: [],
        muted: [], mentUsers: ['918888888888'], leakImages: [], tempTexts: ['tmp'],
        activeLoops: {
          haxChats: [], lpcChats: [], leakChats: ['l@g.us'], mentChats: ['m@g.us'], tempChats: ['t@g.us']
        },
        createdAt: 1
      };
      await createSessionClean(cfg);

      const inst = SessionManager.getOrCreateInstance('s_integ');
      inst.isConnected = true;
      inst.addLog = async () => {};
      const replies = [];
      inst.sendSafe = async (_jid, content) => { if (content?.text) replies.push(content.text); };

      inst.hxActive = true;
      inst.hxChatJid = 'hx@g.us';
      inst.hxTimer = setTimeout(() => {}, 60_000);
      inst.leakChats.add('l@g.us');
      inst.leakIntervals.set('l@g.us', setInterval(() => {}, 60_000));
      inst.mentChats.add('m@g.us');
      inst.mentIntervals.set('m@g.us', setInterval(() => {}, 60_000));
      inst.tempIntervals.set('t@g.us', setInterval(() => {}, 60_000));

      // Wipe clears temp only
      const wRes = await SessionManager.wipeSessionTempData('s_integ', () => dbWipeSessionTempData('s_integ'));
      assert.equal(wRes.ok, true);
      assert.equal(inst.tempIntervals.size, 0);
      assert.equal(inst.leakIntervals.size, 1);
      assert.equal(inst.mentIntervals.size, 1);
      assert.equal(inst.hxActive, true);

      // Simulate persistence failure during %stopall: in-memory loops still stop and reply discloses failure
      inst.persistActiveLoopsState = async () => false;
      await inst.handleCommand('%stopall', '%', 'c@g.us', {}, '919999999999', true, '919999999999@s.whatsapp.net', cfg);
      assert.equal(inst.leakIntervals.size, 0);
      assert.equal(inst.mentIntervals.size, 0);
      assert.equal(inst.hxActive, false);
      assert.match(replies[0], /Saved loop state could not be persisted/i);

      // Re-add loops and verify shutdown clears everything via stopAllLoops
      inst.isConnected = true;
      inst.hxActive = true;
      inst.hxChatJid = 'hx@g.us';
      inst.hxTimer = setTimeout(() => {}, 60_000);
      inst.leakChats.add('l@g.us');
      inst.leakIntervals.set('l@g.us', setInterval(() => {}, 60_000));
      inst.mentChats.add('m@g.us');
      inst.mentIntervals.set('m@g.us', setInterval(() => {}, 60_000));
      inst.tempIntervals.set('t@g.us', setInterval(() => {}, 60_000));
      inst.shutdown(false, true);
      assert.equal(inst.hxActive, false);
      assert.equal(inst.hxTimer, null);
      assert.equal(inst.leakIntervals.size, 0);
      assert.equal(inst.mentIntervals.size, 0);
      assert.equal(inst.tempIntervals.size, 0);

      console.log('OK_INTEG');
      `,
      { LOCAL_DB_PATH: dbFile, SUPABASE_DB_URL: undefined, DATABASE_URL: undefined }
    );
    assert.match(out, /OK_INTEG/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 4D verification: global data/*.txt files remain unchanged', () => {
  const afterHashes = hashGlobalDataFiles();
  const originalFileHashes = Object.fromEntries(
    Object.keys(initialGlobalHashes).map(name => [name, afterHashes[name]])
  );
  assert.deepEqual(originalFileHashes, initialGlobalHashes);
});
