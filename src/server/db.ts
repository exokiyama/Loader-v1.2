import pg from 'pg';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { BotSession, LogEntry } from '../types.js';

const { Pool } = pg;

export interface DbUserRecord {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  is_admin: boolean;
  created_at: number;
}

export interface AuthSessionRecord {
  token_hash: string;
  user_id: string;
  csrf_token: string;
  expires_at: number;
  created_at: number;
}

const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const LOCAL_DB_PATH = path.join(DATA_DIR, 'supabase_db.json');

interface LocalDbSchema {
  users: Array<{
    id: string;
    username: string;
    email: string;
    password_hash: string;
    is_admin?: boolean;
    created_at: number;
  }>;
  auth_sessions: Record<string, AuthSessionRecord>;
  bot_sessions: Record<string, BotSession>;
  baileys_creds: Record<string, any>;
  baileys_keys: Record<string, Record<string, any>>;
  bot_logs: Record<string, LogEntry[]>;
}

let localDb: LocalDbSchema = {
  users: [],
  auth_sessions: {},
  bot_sessions: {},
  baileys_creds: {},
  baileys_keys: {},
  bot_logs: {}
};

const pgConnString = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
let pgPool: pg.Pool | null = null;

if (pgConnString) {
  console.log('[DB] Found Postgres Connection string. Initializing Postgres Client Pool...');
  pgPool = new Pool({
    connectionString: pgConnString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 30000,
    idleTimeoutMillis: 60000,
    max: 5,
    allowExitOnIdle: false,
  });
  pgPool.on('error', (err) => {
    console.error('[DB] Unexpected error on Postgres client pool:', err);
  });
} else {
  console.log('[DB] No Postgres Connection string found. Using local JSON database cache fallback.');
  if (fs.existsSync(LOCAL_DB_PATH)) {
    try {
      const content = fs.readFileSync(LOCAL_DB_PATH, 'utf-8');
      const parsed = JSON.parse(content);
      localDb = {
        ...localDb,
        ...parsed,
        auth_sessions: parsed.auth_sessions || {},
        bot_sessions: parsed.bot_sessions || {},
        baileys_creds: parsed.baileys_creds || {},
        baileys_keys: parsed.baileys_keys || {},
        bot_logs: parsed.bot_logs || {},
        users: Array.isArray(parsed.users) ? parsed.users : []
      };
      console.log(`[DB] Loaded local database: ${localDb.users.length} users, ${Object.keys(localDb.bot_sessions).length} sessions.`);
    } catch (err) {
      console.error('[DB] Failed to read local database. Starting fresh:', err);
    }
  }
}

function saveLocalDb() {
  if (pgPool) return;
  try {
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(localDb, null, 2), 'utf-8');
  } catch (err) {
    console.error('[DB] Failed to persist local JSON database:', err);
  }
}

async function withRetry<T>(fn: () => Promise<T>, label: string, maxAttempts = 3): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const isRetryable =
        err.message?.includes('timeout') ||
        err.message?.includes('Connection terminated') ||
        err.message?.includes('connect') ||
        err.code === 'ECONNRESET' ||
        err.code === 'ETIMEDOUT';
      if (!isRetryable || attempt === maxAttempts) break;
      const backoff = attempt * 1500;
      console.warn(`[DB] ${label} attempt ${attempt} failed (${err.message}). Retrying in ${backoff}ms...`);
      await new Promise(r => setTimeout(r, backoff));
    }
  }
  throw lastErr;
}

export async function initDb() {
  if (pgPool) {
    try {
      const client = await pgPool.connect();
      console.log('[DB] Connecting to Postgres successfully. Verifying database tables schema...');
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS users (
            id VARCHAR PRIMARY KEY,
            username VARCHAR UNIQUE NOT NULL,
            email VARCHAR UNIQUE NOT NULL,
            password_hash VARCHAR NOT NULL,
            is_admin BOOLEAN NOT NULL DEFAULT FALSE,
            created_at BIGINT NOT NULL
          );
        `);
        await client.query(`
          ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS auth_sessions (
            token_hash VARCHAR PRIMARY KEY,
            user_id VARCHAR NOT NULL,
            csrf_token VARCHAR NOT NULL,
            expires_at BIGINT NOT NULL,
            created_at BIGINT NOT NULL
          );
        `);
        await client.query(`
          CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions (user_id);
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS bot_sessions (
            id VARCHAR PRIMARY KEY,
            owner_id VARCHAR NOT NULL,
            name VARCHAR NOT NULL,
            status VARCHAR NOT NULL,
            payload TEXT NOT NULL,
            created_at BIGINT NOT NULL
          );
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS baileys_creds (
            session_id VARCHAR PRIMARY KEY,
            data TEXT NOT NULL
          );
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS baileys_keys (
            session_id VARCHAR NOT NULL,
            key_id VARCHAR NOT NULL,
            val TEXT NOT NULL,
            PRIMARY KEY (session_id, key_id)
          );
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS bot_logs (
            id VARCHAR PRIMARY KEY,
            session_id VARCHAR NOT NULL,
            level VARCHAR NOT NULL,
            message TEXT NOT NULL,
            timestamp BIGINT NOT NULL
          );
        `);
        console.log('[DB] Postgres database tables validated and synchronized.');
      } finally {
        client.release();
      }
    } catch (err) {
      console.error('[DB] Failed to connect or initialize Postgres tables. Falling back to local file!', err);
      pgPool = null;
    }
  }
}

// ============================================
// Auth & User Database Handlers
// ============================================

function mapDbUser(u: any): DbUserRecord {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    password_hash: u.password_hash,
    is_admin: Boolean(u.is_admin),
    created_at: Number(u.created_at)
  };
}

export async function getUser(usernameOrEmail: string): Promise<DbUserRecord | null> {
  const normalized = usernameOrEmail.toLowerCase().trim();
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query(
          'SELECT * FROM users WHERE LOWER(username) = $1 OR LOWER(email) = $2 LIMIT 1',
          [normalized, normalized]
        ),
        'getUser'
      );
      if (res.rows.length > 0) {
        return mapDbUser(res.rows[0]);
      }
      return null;
    } catch (err) {
      console.error('[DB] getUser failed:', err);
      return null;
    }
  } else {
    const found = localDb.users.find(
      u => u.username.toLowerCase() === normalized || u.email.toLowerCase() === normalized
    );
    return found ? mapDbUser(found) : null;
  }
}

export async function getUserById(userId: string): Promise<DbUserRecord | null> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]),
        'getUserById'
      );
      if (res.rows.length > 0) {
        return mapDbUser(res.rows[0]);
      }
      return null;
    } catch (err) {
      console.error('[DB] getUserById failed:', err);
      return null;
    }
  } else {
    const found = localDb.users.find(u => u.id === userId);
    return found ? mapDbUser(found) : null;
  }
}

export async function registerUser(
  username: string,
  email: string,
  password_hash: string,
  isAdmin = false
): Promise<{ id: string; username: string; email: string; isAdmin: boolean }> {
  const cleanedUsername = username.trim();
  const cleanedEmail = email.toLowerCase().trim();
  const newUserId = 'user_' + crypto.randomBytes(8).toString('hex');
  const now = Date.now();

  if (pgPool) {
    try {
      await withRetry(
        () => pgPool!.query(
          'INSERT INTO users (id, username, email, password_hash, is_admin, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
          [newUserId, cleanedUsername, cleanedEmail, password_hash, isAdmin, now]
        ),
        'registerUser'
      );
      return { id: newUserId, username: cleanedUsername, email: cleanedEmail, isAdmin };
    } catch (err: any) {
      console.error('[DB] registerUser failed:', err.code || err.message);
      if (err.code === '23505') {
        throw new Error('Username or Email already registered');
      }
      throw new Error('Registration failed');
    }
  } else {
    const duplicate = localDb.users.find(
      u => u.username.toLowerCase() === cleanedUsername.toLowerCase() || u.email.toLowerCase() === cleanedEmail
    );
    if (duplicate) throw new Error('Username or Email already registered');
    localDb.users.push({
      id: newUserId,
      username: cleanedUsername,
      email: cleanedEmail,
      password_hash,
      is_admin: isAdmin,
      created_at: now
    });
    saveLocalDb();
    return { id: newUserId, username: cleanedUsername, email: cleanedEmail, isAdmin };
  }
}

export async function updateUserPasswordHash(userId: string, passwordHash: string): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]),
      'updateUserPasswordHash'
    );
  } else {
    const user = localDb.users.find(u => u.id === userId);
    if (user) {
      user.password_hash = passwordHash;
      saveLocalDb();
    }
  }
}

export async function setUserAdminAndPassword(
  userId: string,
  passwordHash: string,
  isAdmin: boolean
): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query(
        'UPDATE users SET password_hash = $1, is_admin = $2 WHERE id = $3',
        [passwordHash, isAdmin, userId]
      ),
      'setUserAdminAndPassword'
    );
  } else {
    const user = localDb.users.find(u => u.id === userId);
    if (user) {
      user.password_hash = passwordHash;
      user.is_admin = isAdmin;
      saveLocalDb();
    }
  }
}

// ============================================
// Server-Side Auth Sessions Database Handlers
// ============================================

export async function createAuthSession(record: AuthSessionRecord): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query(
        'INSERT INTO auth_sessions (token_hash, user_id, csrf_token, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)',
        [record.token_hash, record.user_id, record.csrf_token, record.expires_at, record.created_at]
      ),
      'createAuthSession'
    );
  } else {
    localDb.auth_sessions[record.token_hash] = { ...record };
    saveLocalDb();
  }
}

export async function getAuthSession(tokenHash: string): Promise<AuthSessionRecord | null> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query('SELECT * FROM auth_sessions WHERE token_hash = $1 LIMIT 1', [tokenHash]),
        'getAuthSession'
      );
      if (res.rows.length > 0) {
        const s = res.rows[0];
        return {
          token_hash: s.token_hash,
          user_id: s.user_id,
          csrf_token: s.csrf_token,
          expires_at: Number(s.expires_at),
          created_at: Number(s.created_at)
        };
      }
      return null;
    } catch (err) {
      console.error('[DB] getAuthSession failed:', err);
      return null;
    }
  } else {
    return localDb.auth_sessions[tokenHash] || null;
  }
}

export async function deleteAuthSession(tokenHash: string): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query('DELETE FROM auth_sessions WHERE token_hash = $1', [tokenHash]),
      'deleteAuthSession'
    );
  } else {
    if (localDb.auth_sessions[tokenHash]) {
      delete localDb.auth_sessions[tokenHash];
      saveLocalDb();
    }
  }
}

export async function purgeExpiredAuthSessions(now = Date.now()): Promise<void> {
  if (pgPool) {
    try {
      await pgPool.query('DELETE FROM auth_sessions WHERE expires_at <= $1', [now]);
    } catch (err) {
      console.error('[DB] purgeExpiredAuthSessions failed:', err);
    }
  } else {
    let changed = false;
    for (const [key, session] of Object.entries(localDb.auth_sessions)) {
      if (session.expires_at <= now) {
        delete localDb.auth_sessions[key];
        changed = true;
      }
    }
    if (changed) saveLocalDb();
  }
}

// ============================================
// Bot Sessions Database Handlers
// ============================================

export async function getSessions(ownerId: string): Promise<BotSession[]> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query('SELECT payload FROM bot_sessions WHERE owner_id = $1', [ownerId]),
        'getSessions'
      );
      return res.rows.map(row => JSON.parse(row.payload) as BotSession);
    } catch (err) {
      console.error('[DB] getSessions failed:', err);
      return [];
    }
  } else {
    return Object.values(localDb.bot_sessions).filter(s => s.ownerId === ownerId);
  }
}

export async function getAllSessions(): Promise<BotSession[]> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query('SELECT payload FROM bot_sessions'),
        'getAllSessions'
      );
      return res.rows.map(row => JSON.parse(row.payload) as BotSession);
    } catch (err) {
      console.error('[DB] getAllSessions failed:', err);
      return [];
    }
  } else {
    return Object.values(localDb.bot_sessions);
  }
}

export async function getAllActiveSessions(): Promise<BotSession[]> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query("SELECT payload FROM bot_sessions WHERE status IN ('Connected', 'Connecting')"),
        'getAllActiveSessions'
      );
      return res.rows.map(row => JSON.parse(row.payload) as BotSession);
    } catch (err) {
      console.error('[DB] getAllActiveSessions failed:', err);
      return [];
    }
  } else {
    return Object.values(localDb.bot_sessions).filter(s => s.status === 'Connected' || s.status === 'Connecting');
  }
}

export async function getSession(sessionId: string): Promise<BotSession | null> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query('SELECT payload FROM bot_sessions WHERE id = $1 LIMIT 1', [sessionId]),
        'getSession'
      );
      if (res.rows.length > 0) return JSON.parse(res.rows[0].payload) as BotSession;
      return null;
    } catch (err) {
      console.error('[DB] getSession failed:', err);
      return null;
    }
  } else {
    return localDb.bot_sessions[sessionId] || null;
  }
}

export interface SessionWriteOptions {
  /**
   * Optional synchronous guard checked inside the per-session write queue
   * immediately before reading/mutating localDb or executing a Postgres write/retry.
   * When it returns false, the stale write is skipped cleanly.
   */
  shouldCommit?: () => boolean;
}

const sessionWriteQueues = new Map<string, Promise<void>>();

function enqueueSessionWrite<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
  const prev = sessionWriteQueues.get(sessionId) || Promise.resolve();
  const run = prev.catch(() => {}).then(task);
  const tail = run.then(() => undefined, () => undefined);
  sessionWriteQueues.set(sessionId, tail);
  tail.finally(() => {
    if (sessionWriteQueues.get(sessionId) === tail) {
      sessionWriteQueues.delete(sessionId);
    }
  });
  return run;
}

async function saveSessionUnlocked(session: BotSession, options?: SessionWriteOptions): Promise<boolean> {
  const shouldCommit = options?.shouldCommit;
  if (shouldCommit && !shouldCommit()) return false;
  if (pgPool) {
    try {
      const payloadStr = JSON.stringify(session);
      let committed = false;
      await withRetry(
        async () => {
          if (shouldCommit && !shouldCommit()) return;
          await pgPool!.query(
            `INSERT INTO bot_sessions (id, owner_id, name, status, payload, created_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO UPDATE SET owner_id = $2, name = $3, status = $4, payload = $5`,
            [session.id, session.ownerId, session.name, session.status, payloadStr, session.createdAt || Date.now()]
          );
          committed = true;
        },
        'saveSession'
      );
      return committed;
    } catch (err) {
      console.error('[DB] saveSession failed:', err);
      return false;
    }
  } else {
    if (shouldCommit && !shouldCommit()) return false;
    localDb.bot_sessions[session.id] = { ...session };
    saveLocalDb();
    return true;
  }
}

export async function saveSession(session: BotSession, options?: SessionWriteOptions): Promise<void> {
  await enqueueSessionWrite(session.id, () => saveSessionUnlocked(session, options));
}

export async function updateSessionFields(
  sessionId: string,
  fields: Partial<BotSession>,
  options?: SessionWriteOptions
): Promise<void> {
  await enqueueSessionWrite(sessionId, async () => {
    const shouldCommit = options?.shouldCommit;
    if (shouldCommit && !shouldCommit()) return;
    const current = await getSession(sessionId);
    if (shouldCommit && !shouldCommit()) return;
    if (!current) return;
    const merged = { ...current, ...fields };
    await saveSessionUnlocked(merged, options);
  });
}

export async function deleteSession(sessionId: string): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(() => pgPool!.query('DELETE FROM bot_sessions WHERE id = $1', [sessionId]), 'deleteSession');
    } catch (err) {
      console.error('[DB] deleteSession failed:', err);
    }
  } else {
    delete localDb.bot_sessions[sessionId];
    saveLocalDb();
  }
}

// ============================================
// Baileys Authentication Credentials Handlers
// ============================================

export async function getBaileysCreds(sessionId: string): Promise<any | null> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query('SELECT data FROM baileys_creds WHERE session_id = $1 LIMIT 1', [sessionId]),
        'getBaileysCreds'
      );
      if (res.rows.length > 0) return JSON.parse(res.rows[0].data);
      return null;
    } catch (err) {
      console.error('[DB] getBaileysCreds failed:', err);
      return null;
    }
  } else {
    return localDb.baileys_creds[sessionId] || null;
  }
}

export async function saveBaileysCreds(sessionId: string, data: any): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(
        () => pgPool!.query(
          `INSERT INTO baileys_creds (session_id, data) VALUES ($1, $2)
           ON CONFLICT (session_id) DO UPDATE SET data = $2`,
          [sessionId, JSON.stringify(data)]
        ),
        'saveBaileysCreds'
      );
    } catch (err) {
      console.error('[DB] saveBaileysCreds failed (non-fatal):', err);
    }
  } else {
    localDb.baileys_creds[sessionId] = data;
    saveLocalDb();
  }
}

export async function deleteBaileysCreds(sessionId: string): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(() => pgPool!.query('DELETE FROM baileys_creds WHERE session_id = $1', [sessionId]), 'deleteBaileysCreds');
    } catch (err) {
      console.error('[DB] deleteBaileysCreds failed:', err);
    }
  } else {
    delete localDb.baileys_creds[sessionId];
    saveLocalDb();
  }
}

// ============================================
// Baileys Keys Authentication Handlers
// ============================================

export async function getBaileysKey(sessionId: string, keyId: string): Promise<any | null> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query(
          'SELECT val FROM baileys_keys WHERE session_id = $1 AND key_id = $2 LIMIT 1',
          [sessionId, keyId]
        ),
        'getBaileysKey'
      );
      if (res.rows.length > 0) return JSON.parse(res.rows[0].val);
      return null;
    } catch (err) {
      console.error('[DB] getBaileysKey failed:', err);
      return null;
    }
  } else {
    const sessKeys = localDb.baileys_keys[sessionId];
    return sessKeys ? (sessKeys[keyId] || null) : null;
  }
}

export async function saveBaileysKey(sessionId: string, keyId: string, val: any): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(
        () => pgPool!.query(
          `INSERT INTO baileys_keys (session_id, key_id, val) VALUES ($1, $2, $3)
           ON CONFLICT (session_id, key_id) DO UPDATE SET val = $3`,
          [sessionId, keyId, JSON.stringify(val)]
        ),
        'saveBaileysKey'
      );
    } catch (err) {
      console.error(`[DB] saveBaileysKey failed for ${sessionId}/${keyId} (non-fatal):`, err);
    }
  } else {
    if (!localDb.baileys_keys[sessionId]) localDb.baileys_keys[sessionId] = {};
    localDb.baileys_keys[sessionId][keyId] = val;
    saveLocalDb();
  }
}

export async function deleteBaileysKey(sessionId: string, keyId: string): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(
        () => pgPool!.query('DELETE FROM baileys_keys WHERE session_id = $1 AND key_id = $2', [sessionId, keyId]),
        'deleteBaileysKey'
      );
    } catch (err) {
      console.error('[DB] deleteBaileysKey failed (non-fatal):', err);
    }
  } else {
    if (localDb.baileys_keys[sessionId]) {
      delete localDb.baileys_keys[sessionId][keyId];
      saveLocalDb();
    }
  }
}

export async function clearBaileysKeys(sessionId: string): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(() => pgPool!.query('DELETE FROM baileys_keys WHERE session_id = $1', [sessionId]), 'clearBaileysKeys');
    } catch (err) {
      console.error('[DB] clearBaileysKeys failed:', err);
    }
  } else {
    delete localDb.baileys_keys[sessionId];
    saveLocalDb();
  }
}

// ============================================
// Bot Operational Logs Database Handlers
// ============================================

export async function getLogs(sessionId: string, limitAmount = 50): Promise<LogEntry[]> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query(
          'SELECT * FROM bot_logs WHERE session_id = $1 ORDER BY timestamp DESC LIMIT $2',
          [sessionId, limitAmount]
        ),
        'getLogs'
      );
      return res.rows.map(row => ({
        id: row.id,
        timestamp: Number(row.timestamp),
        level: row.level as any,
        message: row.message
      }));
    } catch (err) {
      console.error('[DB] getLogs failed:', err);
      return [];
    }
  } else {
    const list = localDb.bot_logs[sessionId] || [];
    return list.slice(-limitAmount);
  }
}

export async function addLog(sessionId: string, entry: LogEntry): Promise<void> {
  if (pgPool) {
    try {
      pgPool.query(
        'INSERT INTO bot_logs (id, session_id, level, message, timestamp) VALUES ($1, $2, $3, $4, $5)',
        [entry.id, sessionId, entry.level, entry.message, entry.timestamp]
      ).catch(err => console.warn('[DB] addLog fire-and-forget failed:', err));
    } catch {
      // Silently ignore log write failures
    }
  } else {
    if (!localDb.bot_logs[sessionId]) localDb.bot_logs[sessionId] = [];
    const list = localDb.bot_logs[sessionId];
    list.push(entry);
    if (list.length > 100) localDb.bot_logs[sessionId] = list.slice(-100);
    saveLocalDb();
  }
}

export async function clearLogs(sessionId: string): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(() => pgPool!.query('DELETE FROM bot_logs WHERE session_id = $1', [sessionId]), 'clearLogs');
    } catch (err) {
      console.error('[DB] clearLogs failed:', err);
    }
  } else {
    delete localDb.bot_logs[sessionId];
    saveLocalDb();
  }
}
