import pg from 'pg';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { BotSession, LogEntry, TemplateFileName } from '../types.js';
import { retainOperationalLogs } from './logRetention.js';

const { Pool } = pg;

export class DatabaseReadError extends Error {
  readonly operation: string;

  constructor(operation: string) {
    super(`Database read failed: ${operation}`);
    this.name = 'DatabaseReadError';
    this.operation = operation;
  }
}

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
function resolveLocalDbPath(): string {
  const custom = process.env.LOCAL_DB_PATH?.trim();
  return custom ? path.resolve(custom) : path.join(DATA_DIR, 'supabase_db.json');
}
const LOCAL_DB_PATH = resolveLocalDbPath();
if (!process.env.LOCAL_DB_PATH && !fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export interface LocalDbSchema {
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

const VALID_BOT_STATUSES = new Set(['Disconnected', 'Connecting', 'Connected', 'Error']);
const VALID_LOG_LEVELS = new Set(['info', 'success', 'warn', 'error', 'cmd', 'msg', 'sys']);

let localDb: LocalDbSchema = {
  users: [],
  auth_sessions: {},
  bot_sessions: {},
  baileys_creds: {},
  baileys_keys: {},
  bot_logs: {}
};
let localDbLoadError: Error | null = null;

function isRecord(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Validates the root shape, collection shapes, and critical individual records
 * of a local JSON database payload. Rejects malformed critical data instead of
 * silently discarding it, while allowing missing optional collections to default.
 */
export function validateLocalDbPayload(parsed: unknown): LocalDbSchema {
  if (!isRecord(parsed)) {
    throw new Error('Local database root must be a JSON object');
  }

  const collectionShapes: Array<[string, (value: unknown) => boolean]> = [
    ['users', Array.isArray],
    ['auth_sessions', isRecord],
    ['bot_sessions', isRecord],
    ['baileys_creds', isRecord],
    ['baileys_keys', isRecord],
    ['bot_logs', isRecord]
  ];
  for (const [key, isValid] of collectionShapes) {
    if (Object.prototype.hasOwnProperty.call(parsed, key) && !isValid(parsed[key])) {
      throw new Error(`Local database collection "${key}" has an invalid shape`);
    }
  }

  // Validate users
  const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
  for (let i = 0; i < rawUsers.length; i++) {
    const user = rawUsers[i];
    if (!isRecord(user)) {
      throw new Error(`Local database users[${i}] is not an object`);
    }
    if (
      !isNonEmptyString(user.id) ||
      !isNonEmptyString(user.username) ||
      !isNonEmptyString(user.email) ||
      !isNonEmptyString(user.password_hash) ||
      !isFiniteNumber(user.created_at)
    ) {
      throw new Error(`Local database users[${i}] is missing required valid fields`);
    }
    if (user.is_admin !== undefined && typeof user.is_admin !== 'boolean') {
      throw new Error(`Local database users[${i}].is_admin must be a boolean`);
    }
  }

  // Validate auth_sessions
  const rawAuthSessions = isRecord(parsed.auth_sessions) ? parsed.auth_sessions : {};
  for (const [key, sess] of Object.entries(rawAuthSessions)) {
    if (!isRecord(sess)) {
      throw new Error(`Local database auth_sessions["${key}"] is not an object`);
    }
    if (
      !isNonEmptyString(sess.token_hash) ||
      !isNonEmptyString(sess.user_id) ||
      !isNonEmptyString(sess.csrf_token) ||
      !isFiniteNumber(sess.expires_at) ||
      !isFiniteNumber(sess.created_at)
    ) {
      throw new Error(`Local database auth_sessions["${key}"] is missing required valid fields`);
    }
  }

  // Validate bot_sessions
  const rawBotSessions = isRecord(parsed.bot_sessions) ? parsed.bot_sessions : {};
  for (const [key, bot] of Object.entries(rawBotSessions)) {
    if (!isRecord(bot)) {
      throw new Error(`Local database bot_sessions["${key}"] is not an object`);
    }
    if (
      !isNonEmptyString(bot.id) ||
      !isNonEmptyString(bot.ownerId) ||
      !isNonEmptyString(bot.name) ||
      typeof bot.status !== 'string' ||
      !VALID_BOT_STATUSES.has(bot.status)
    ) {
      throw new Error(`Local database bot_sessions["${key}"] is missing required valid fields`);
    }
  }

  // Validate baileys_creds (accept plain object or JSON-serialized plain object string for historical compat)
  const rawCreds = isRecord(parsed.baileys_creds) ? parsed.baileys_creds : {};
  for (const [sessionId, cred] of Object.entries(rawCreds)) {
    if (!isNonEmptyString(sessionId)) {
      throw new Error('Local database baileys_creds contains an empty session ID key');
    }
    if (isRecord(cred)) {
      continue;
    }
    if (typeof cred === 'string') {
      try {
        const reparsed = JSON.parse(cred);
        if (!isRecord(reparsed)) {
          throw new Error('serialized creds did not parse to an object');
        }
        continue;
      } catch {
        throw new Error(`Local database baileys_creds["${sessionId}"] is malformed serialized JSON`);
      }
    }
    throw new Error(`Local database baileys_creds["${sessionId}"] must be an object record`);
  }

  // Validate baileys_keys
  const rawKeys = isRecord(parsed.baileys_keys) ? parsed.baileys_keys : {};
  for (const [sessionId, sessionKeys] of Object.entries(rawKeys)) {
    if (!isRecord(sessionKeys)) {
      throw new Error(`Local database baileys_keys["${sessionId}"] is not an object`);
    }
    for (const [keyId, val] of Object.entries(sessionKeys)) {
      if (!isNonEmptyString(keyId)) {
        throw new Error(`Local database baileys_keys["${sessionId}"] contains an empty key ID`);
      }
      if (val === null || val === undefined || typeof val === 'function' || typeof val === 'symbol') {
        throw new Error(`Local database baileys_keys["${sessionId}"]["${keyId}"] has an invalid value`);
      }
      const validPrimitive = typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean';
      if (!validPrimitive && typeof val !== 'object') {
        throw new Error(`Local database baileys_keys["${sessionId}"]["${keyId}"] has an unsupported value type`);
      }
    }
  }

  // Validate bot_logs
  const rawLogs = isRecord(parsed.bot_logs) ? parsed.bot_logs : {};
  for (const [sessionId, entries] of Object.entries(rawLogs)) {
    if (!Array.isArray(entries)) {
      throw new Error(`Local database bot_logs["${sessionId}"] is not an array`);
    }
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!isRecord(entry)) {
        throw new Error(`Local database bot_logs["${sessionId}"][${i}] is not an object`);
      }
      if (
        !isNonEmptyString(entry.id) ||
        !isFiniteNumber(entry.timestamp) ||
        typeof entry.level !== 'string' ||
        !VALID_LOG_LEVELS.has(entry.level) ||
        typeof entry.message !== 'string'
      ) {
        throw new Error(`Local database bot_logs["${sessionId}"][${i}] is missing required valid fields`);
      }
    }
  }

  return {
    users: rawUsers,
    auth_sessions: rawAuthSessions,
    bot_sessions: rawBotSessions,
    baileys_creds: rawCreds,
    baileys_keys: rawKeys,
    bot_logs: rawLogs
  };
}

function loadLocalDbFromDisk(): boolean {
  const dbPath = resolveLocalDbPath();
  if (!fs.existsSync(dbPath)) {
    localDb = {
      users: [],
      auth_sessions: {},
      bot_sessions: {},
      baileys_creds: {},
      baileys_keys: {},
      bot_logs: {}
    };
    localDbLoadError = null;
    return true;
  }

  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
    localDb = validateLocalDbPayload(parsed);
    localDbLoadError = null;
    console.log(`[DB] Loaded local database: ${localDb.users.length} users, ${Object.keys(localDb.bot_sessions).length} sessions.`);
    return true;
  } catch (err) {
    localDbLoadError = err instanceof Error ? err : new Error('Unknown local database read error');
    console.error('[DB] Failed to read local database; writes are disabled to protect existing data:', localDbLoadError.message);
    return false;
  }
}

export type DatabaseBackend = 'postgres' | 'local' | 'unavailable';

export interface DatabaseStatus {
  ready: boolean;
  backend: DatabaseBackend;
  fallbackActive: boolean;
  error?: string;
}

const pgConnString = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
const dbConfiguredPostgres = Boolean(pgConnString);
let pgPool: pg.Pool | null = null;
let dbBackend: DatabaseBackend = dbConfiguredPostgres ? 'unavailable' : 'local';
let dbFallbackActive = false;
let dbInitError: string | null = null;

// Cached readiness probe to avoid hammering Postgres on frequent probe calls
const READINESS_CACHE_TTL_MS = 10_000;
let cachedReadiness: { result: DatabaseStatus; checkedAt: number } | null = null;

if (pgConnString) {
  console.log('[DB] Found Postgres connection string. Initializing Postgres client pool...');
  pgPool = new Pool({
    connectionString: pgConnString,
    ssl: { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' },
    connectionTimeoutMillis: 30000,
    idleTimeoutMillis: 60000,
    max: 5,
    allowExitOnIdle: false,
  });
  pgPool.on('error', (err) => {
    console.error('[DB] Unexpected error on Postgres client pool:', err?.message || 'unknown');
    cachedReadiness = null;
  });
} else {
  console.log('[DB] No Postgres connection string configured. Using local JSON database.');
  loadLocalDbFromDisk();
  dbBackend = localDbLoadError ? 'unavailable' : 'local';
  dbInitError = localDbLoadError ? localDbLoadError.message : null;
}

export function getDatabaseStatus(): DatabaseStatus {
  if (dbBackend === 'postgres' && pgPool) {
    return { ready: !dbInitError, backend: 'postgres', fallbackActive: false, ...(dbInitError ? { error: dbInitError } : {}) };
  }
  if (dbBackend === 'local') {
    if (localDbLoadError) {
      return {
        ready: false,
        backend: 'unavailable',
        fallbackActive: dbFallbackActive,
        error: 'Local database failed validation.'
      };
    }
    return { ready: true, backend: 'local', fallbackActive: dbFallbackActive };
  }
  return {
    ready: false,
    backend: 'unavailable',
    fallbackActive: dbFallbackActive,
    error: dbInitError || 'Database storage is unavailable.'
  };
}

export async function checkDatabaseReadiness(forceRefresh = false): Promise<DatabaseStatus> {
  const now = Date.now();
  if (!forceRefresh && cachedReadiness && now - cachedReadiness.checkedAt < READINESS_CACHE_TTL_MS) {
    return cachedReadiness.result;
  }

  let result: DatabaseStatus;
  if (pgPool && dbBackend === 'postgres') {
    try {
      await pgPool.query('SELECT 1');
      result = { ready: true, backend: 'postgres', fallbackActive: false };
    } catch {
      result = {
        ready: false,
        backend: 'unavailable',
        fallbackActive: false,
        error: 'Configured database is temporarily unreachable.'
      };
    }
  } else {
    result = getDatabaseStatus();
  }

  cachedReadiness = { result, checkedAt: now };
  return result;
}

function saveLocalDb(): boolean {
  if (pgPool) return true;
  if (dbBackend !== 'local') {
    console.error('[DB] Refusing local write while active storage backend is not local.');
    return false;
  }
  if (localDbLoadError) {
    console.error('[DB] Refusing to overwrite an unreadable local database.');
    return false;
  }

  const dbPath = resolveLocalDbPath();
  const parentDir = path.dirname(dbPath);
  const temporaryPath = `${dbPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }
    fs.writeFileSync(temporaryPath, JSON.stringify(localDb, null, 2), 'utf-8');
    fs.renameSync(temporaryPath, dbPath);
    return true;
  } catch (err) {
    try {
      fs.rmSync(temporaryPath, { force: true });
    } catch {
      // Preserve the original persistence error.
    }
    console.error('[DB] Failed to persist local JSON database:', err instanceof Error ? err.message : 'unknown');
    return false;
  }
}

export interface SaveSessionOptions {
  /** Checked before acquiring/running writes, before each retry, and after query completion. */
  shouldCommit?: () => boolean;
  /** Optional explicit monotonic write version (otherwise allocated automatically per session). */
  writeVersion?: number;
  /** Optional lifecycle epoch captured when the session work began; stale epochs are rejected. */
  expectedLifecycleEpoch?: number;
}

export type SaveSessionFailureReason =
  | 'stale_before_write'
  | 'stale_before_retry'
  | 'stale_after_query'
  | 'stale_lifecycle_epoch'
  | 'deleting'
  | 'superseded_by_newer_version'
  | 'not_found'
  | 'db_error';

export interface SaveSessionResult {
  ok: boolean;
  skipped?: boolean;
  stale?: boolean;
  committed?: boolean;
  rowCount?: number;
  writeVersion?: number;
  reason?: SaveSessionFailureReason;
  error?: unknown;
}

class StaleWriteAbortError extends Error {
  constructor(message = 'Session write became stale before execution') {
    super(message);
    this.name = 'StaleWriteAbortError';
  }
}

// Per-session write/delete serialization queue, monotonic write version tracker, and lifecycle epochs
const sessionWriteQueues = new Map<string, Promise<void>>();
const sessionWriteVersions = new Map<string, number>();
const sessionLifecycleEpochs = new Map<string, number>();
const sessionDeleting = new Set<string>();

export function getSessionLifecycleEpoch(sessionId: string): number {
  return sessionLifecycleEpochs.get(sessionId) ?? 0;
}

export function isSessionDeleting(sessionId: string): boolean {
  return sessionDeleting.has(sessionId);
}

function isLifecycleStale(sessionId: string, expectedLifecycleEpoch?: number): boolean {
  if (expectedLifecycleEpoch === undefined) return false;
  return expectedLifecycleEpoch !== getSessionLifecycleEpoch(sessionId);
}

function recordObservedWriteVersion(sessionId: string, rawVersion: unknown): void {
  const version = Number(rawVersion);
  if (!Number.isFinite(version) || version <= 0) return;
  const current = sessionWriteVersions.get(sessionId) ?? 0;
  if (version > current) {
    sessionWriteVersions.set(sessionId, version);
  }
}

async function withSessionWriteLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  const previous = sessionWriteQueues.get(sessionId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.catch(() => {}).then(() => gate);
  sessionWriteQueues.set(sessionId, chained);

  await previous.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (sessionWriteQueues.get(sessionId) === chained) {
      sessionWriteQueues.delete(sessionId);
    }
  }
}

async function withRetry<T>(
  fn: () => Promise<T>,
  label: string,
  maxAttempts = 3,
  shouldContinue?: () => boolean
): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (shouldContinue && !shouldContinue()) {
      throw new StaleWriteAbortError(`${label} aborted before attempt ${attempt}`);
    }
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
  cachedReadiness = null;

  if (!pgPool) {
    if (!loadLocalDbFromDisk()) {
      dbBackend = 'unavailable';
      dbInitError = 'Local JSON database failed validation.';
      throw new Error('Local JSON database could not be loaded. Refusing to start with empty data.');
    }
    dbBackend = 'local';
    dbFallbackActive = false;
    dbInitError = null;
    return;
  }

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
          created_at BIGINT NOT NULL,
          write_version BIGINT NOT NULL DEFAULT 0
        );
      `);
      await client.query(`
        ALTER TABLE bot_sessions ADD COLUMN IF NOT EXISTS write_version BIGINT NOT NULL DEFAULT 0;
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
    dbBackend = 'postgres';
    dbFallbackActive = false;
    dbInitError = null;
  } catch (err) {
    const isProd = process.env.NODE_ENV === 'production';
    const allowExplicitDevFallback = !isProd && process.env.ALLOW_LOCAL_DB_FALLBACK === 'true';
    const failedPool = pgPool;

    if (!allowExplicitDevFallback) {
      dbBackend = 'unavailable';
      dbFallbackActive = false;
      dbInitError = 'Configured PostgreSQL database is unavailable.';
      console.error(
        '[DB] Configured PostgreSQL database failed to initialize. Refusing silent fallback to local JSON to prevent stale/split-brain data.',
        err instanceof Error ? err.message : 'unknown'
      );
      if (failedPool) {
        await failedPool.end().catch(() => {});
      }
      pgPool = null;
      throw new Error('Configured PostgreSQL database is unavailable.');
    }

    console.warn(
      '[DB] PostgreSQL unavailable in non-production with ALLOW_LOCAL_DB_FALLBACK=true; attempting local JSON fallback.',
      err instanceof Error ? err.message : 'unknown'
    );
    pgPool = null;
    if (failedPool) {
      await failedPool.end().catch(() => {});
    }

    if (!loadLocalDbFromDisk()) {
      dbBackend = 'unavailable';
      dbInitError = 'PostgreSQL is unavailable and local JSON fallback failed validation.';
      throw new Error('Postgres is unavailable and the local JSON database could not be loaded. Refusing to start with empty data.');
    }
    dbBackend = 'local';
    dbFallbackActive = true;
    dbInitError = null;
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

function assertLocalDbReadable(operation: string): void {
  if (dbBackend !== 'local' || localDbLoadError) {
    throw new DatabaseReadError(operation);
  }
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
      throw new DatabaseReadError('getUser');
    }
  } else {
    assertLocalDbReadable('getUser');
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
      throw new DatabaseReadError('getUserById');
    }
  } else {
    assertLocalDbReadable('getUserById');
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
      if (err.code === '23505') throw new Error('Username or Email already registered');
      throw new Error('Registration failed');
    }
  }

  const duplicate = localDb.users.find(
    u => u.username.toLowerCase() === cleanedUsername.toLowerCase() || u.email.toLowerCase() === cleanedEmail
  );
  if (duplicate) throw new Error('Username or Email already registered');

  const newUser = {
    id: newUserId,
    username: cleanedUsername,
    email: cleanedEmail,
    password_hash,
    is_admin: isAdmin,
    created_at: now
  };
  localDb.users.push(newUser);
  if (!saveLocalDb()) {
    localDb.users.pop();
    throw new Error('Failed to persist local user registration');
  }
  return { id: newUserId, username: cleanedUsername, email: cleanedEmail, isAdmin };
}

export async function updateUserPasswordHash(userId: string, passwordHash: string): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]),
      'updateUserPasswordHash'
    );
    return;
  }

  const user = localDb.users.find(u => u.id === userId);
  if (!user) return;
  const previous = user.password_hash;
  user.password_hash = passwordHash;
  if (!saveLocalDb()) {
    user.password_hash = previous;
    throw new Error('Failed to persist local password update');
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
    return;
  }

  const user = localDb.users.find(u => u.id === userId);
  if (!user) return;
  const previousHash = user.password_hash;
  const previousAdmin = user.is_admin;
  user.password_hash = passwordHash;
  user.is_admin = isAdmin;
  if (!saveLocalDb()) {
    user.password_hash = previousHash;
    user.is_admin = previousAdmin;
    throw new Error('Failed to persist local admin/password update');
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
    return;
  }

  const previous = localDb.auth_sessions[record.token_hash];
  localDb.auth_sessions[record.token_hash] = { ...record };
  if (!saveLocalDb()) {
    if (previous) localDb.auth_sessions[record.token_hash] = previous;
    else delete localDb.auth_sessions[record.token_hash];
    throw new Error('Failed to persist local auth session');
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
      throw new DatabaseReadError('getAuthSession');
    }
  } else {
    assertLocalDbReadable('getAuthSession');
    return localDb.auth_sessions[tokenHash] || null;
  }
}

export async function deleteAuthSession(tokenHash: string): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query('DELETE FROM auth_sessions WHERE token_hash = $1', [tokenHash]),
      'deleteAuthSession'
    );
    return;
  }

  const previous = localDb.auth_sessions[tokenHash];
  if (!previous) return;
  delete localDb.auth_sessions[tokenHash];
  if (!saveLocalDb()) {
    localDb.auth_sessions[tokenHash] = previous;
    throw new Error('Failed to persist local auth session deletion');
  }
}

export async function purgeExpiredAuthSessions(now = Date.now()): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query('DELETE FROM auth_sessions WHERE expires_at <= $1', [now]),
      'purgeExpiredAuthSessions'
    );
    return;
  }

  const expired = Object.entries(localDb.auth_sessions)
    .filter(([, session]) => session.expires_at <= now);
  if (expired.length === 0) return;
  for (const [key] of expired) delete localDb.auth_sessions[key];
  if (!saveLocalDb()) {
    for (const [key, session] of expired) localDb.auth_sessions[key] = session;
    throw new Error('Failed to persist expired auth session cleanup');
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
      throw new DatabaseReadError('getSessions');
    }
  } else {
    assertLocalDbReadable('getSessions');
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
      throw new DatabaseReadError('getAllSessions');
    }
  } else {
    assertLocalDbReadable('getAllSessions');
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
      throw new DatabaseReadError('getAllActiveSessions');
    }
  } else {
    assertLocalDbReadable('getAllActiveSessions');
    return Object.values(localDb.bot_sessions).filter(s => s.status === 'Connected' || s.status === 'Connecting');
  }
}

async function getSessionUnlocked(sessionId: string): Promise<BotSession | null> {
  if (pgPool) {
    try {
      const res = await withRetry(
        () => pgPool!.query('SELECT payload, write_version FROM bot_sessions WHERE id = $1 LIMIT 1', [sessionId]),
        'getSession'
      );
      if (res.rows.length > 0) {
        const row = res.rows[0];
        recordObservedWriteVersion(sessionId, row.write_version);
        return JSON.parse(row.payload) as BotSession;
      }
      return null;
    } catch (err) {
      console.error('[DB] getSession failed:', err);
      throw new DatabaseReadError('getSession');
    }
  } else {
    assertLocalDbReadable('getSession');
    return localDb.bot_sessions[sessionId] || null;
  }
}

export async function getSession(sessionId: string): Promise<BotSession | null> {
  return getSessionUnlocked(sessionId);
}

function peekWriteVersion(sessionId: string, explicitVersion?: number): number {
  const prev = sessionWriteVersions.get(sessionId) ?? 0;
  if (typeof explicitVersion === 'number' && Number.isFinite(explicitVersion) && explicitVersion > 0) {
    return Math.trunc(explicitVersion);
  }
  return Math.max(Date.now(), prev + 1);
}

/**
 * Persists a bot session with pre-query, pre-retry, and post-query stale checks.
 *
 * NOTE on in-flight Postgres queries:
 * Standard `pg.Pool.query()` cannot guarantee cancellation of a statement that has
 * already been dispatched to PostgreSQL. For the supported single-process deployment:
 * 1) All saves, updates, and deletes for a sessionId are serialized via `withSessionWriteLock`.
 * 2) Postgres writes use a conditional UPSERT guarded by `WHERE EXCLUDED.write_version > bot_sessions.write_version`
 *    so a lower-version write can never overwrite a higher-version committed row even if executed out of order.
 * 3) If `shouldCommit()` becomes false while a query is in flight, this function returns
 *    `{ ok: false, stale: true, committed: rowCount > 0, reason: 'stale_after_query' }` so callers
 *    never treat a stale write as a successful current-generation commit.
 */
async function saveSessionUnlocked(
  session: BotSession,
  options?: SaveSessionOptions
): Promise<SaveSessionResult> {
  const shouldCommit = options?.shouldCommit;

  if (sessionDeleting.has(session.id)) {
    return {
      ok: false,
      skipped: true,
      stale: true,
      committed: false,
      reason: 'deleting'
    };
  }

  if (isLifecycleStale(session.id, options?.expectedLifecycleEpoch)) {
    return {
      ok: false,
      skipped: true,
      stale: true,
      committed: false,
      reason: 'stale_lifecycle_epoch'
    };
  }

  if (shouldCommit && !shouldCommit()) {
    return {
      ok: false,
      skipped: true,
      stale: true,
      committed: false,
      reason: 'stale_before_write'
    };
  }

  const prevVersion = sessionWriteVersions.get(session.id) ?? 0;
  const writeVersion = peekWriteVersion(session.id, options?.writeVersion);

  if (pgPool) {
    try {
      const payloadStr = JSON.stringify(session);
      const res = await withRetry(
        () => pgPool!.query(
          `INSERT INTO bot_sessions (id, owner_id, name, status, payload, created_at, write_version)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO UPDATE SET
             owner_id = EXCLUDED.owner_id,
             name = EXCLUDED.name,
             status = EXCLUDED.status,
             payload = EXCLUDED.payload,
             write_version = EXCLUDED.write_version
           WHERE EXCLUDED.write_version > bot_sessions.write_version`,
          [
            session.id,
            session.ownerId,
            session.name,
            session.status,
            payloadStr,
            session.createdAt || Date.now(),
            writeVersion
          ]
        ),
        'saveSession',
        3,
        shouldCommit
      );

      const affectedRows = typeof res?.rowCount === 'number' ? res.rowCount : 1;

      if (affectedRows === 0) {
        return {
          ok: false,
          skipped: false,
          stale: true,
          committed: false,
          rowCount: 0,
          writeVersion,
          reason: 'superseded_by_newer_version'
        };
      }

      recordObservedWriteVersion(session.id, writeVersion);

      if (shouldCommit && !shouldCommit()) {
        return {
          ok: false,
          skipped: false,
          stale: true,
          committed: true,
          rowCount: affectedRows,
          writeVersion,
          reason: 'stale_after_query'
        };
      }

      return {
        ok: true,
        skipped: false,
        stale: false,
        committed: true,
        rowCount: affectedRows,
        writeVersion
      };
    } catch (err) {
      if (err instanceof StaleWriteAbortError) {
        return {
          ok: false,
          skipped: true,
          stale: true,
          committed: false,
          writeVersion,
          reason: 'stale_before_retry'
        };
      }
      console.error('[DB] saveSession failed:', err);
      return {
        ok: false,
        skipped: false,
        stale: false,
        committed: false,
        writeVersion,
        reason: 'db_error',
        error: err
      };
    }
  } else {
    const existing = localDb.bot_sessions[session.id];
    if (existing && options?.writeVersion !== undefined && writeVersion <= prevVersion) {
      return {
        ok: false,
        skipped: false,
        stale: true,
        committed: false,
        rowCount: 0,
        writeVersion,
        reason: 'superseded_by_newer_version'
      };
    }
    const previousSnapshot = existing ? { ...existing } : undefined;
    localDb.bot_sessions[session.id] = { ...session };
    const persisted = saveLocalDb();
    if (!persisted) {
      if (previousSnapshot) {
        localDb.bot_sessions[session.id] = previousSnapshot;
      } else {
        delete localDb.bot_sessions[session.id];
      }
      return {
        ok: false,
        skipped: false,
        stale: false,
        committed: false,
        writeVersion,
        reason: 'db_error',
        error: new Error('Failed to persist local JSON database')
      };
    }
    recordObservedWriteVersion(session.id, writeVersion);
    return {
      ok: true,
      skipped: false,
      stale: false,
      committed: true,
      rowCount: 1,
      writeVersion
    };
  }
}

export async function saveSession(
  session: BotSession,
  options?: SaveSessionOptions
): Promise<SaveSessionResult> {
  if (sessionDeleting.has(session.id)) {
    return { ok: false, skipped: true, stale: true, committed: false, reason: 'deleting' };
  }
  if (isLifecycleStale(session.id, options?.expectedLifecycleEpoch)) {
    return { ok: false, skipped: true, stale: true, committed: false, reason: 'stale_lifecycle_epoch' };
  }
  if (options?.shouldCommit && !options.shouldCommit()) {
    return {
      ok: false,
      skipped: true,
      stale: true,
      committed: false,
      reason: 'stale_before_write'
    };
  }

  return withSessionWriteLock(session.id, () => saveSessionUnlocked(session, options));
}

/**
 * Creates a brand-new bot session atomically and purges any stale orphaned
 * Baileys credentials, Signal keys, or logs that may have existed under the
 * same session ID, preventing credential reuse after delete+recreate.
 */
export async function createSessionClean(session: BotSession): Promise<SaveSessionResult> {
  return withSessionWriteLock(session.id, async () => {
    if (sessionDeleting.has(session.id)) {
      return { ok: false, skipped: true, stale: true, committed: false, reason: 'deleting' };
    }

    const writeVersion = peekWriteVersion(session.id);
    if (pgPool) {
      const client = await pgPool.connect();
      try {
        await client.query('BEGIN');
        const existing = await client.query('SELECT id FROM bot_sessions WHERE id = $1 FOR UPDATE', [session.id]);
        if (existing.rows.length > 0) {
          await client.query('ROLLBACK');
          return { ok: false, skipped: true, stale: false, committed: false, reason: 'superseded_by_newer_version' };
        }
        await client.query('DELETE FROM bot_logs WHERE session_id = $1', [session.id]);
        await client.query('DELETE FROM baileys_keys WHERE session_id = $1', [session.id]);
        await client.query('DELETE FROM baileys_creds WHERE session_id = $1', [session.id]);
        await client.query(
          `INSERT INTO bot_sessions (id, owner_id, name, status, payload, created_at, write_version)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            session.id,
            session.ownerId,
            session.name,
            session.status,
            JSON.stringify(session),
            session.createdAt || Date.now(),
            writeVersion
          ]
        );
        await client.query('COMMIT');
        recordObservedWriteVersion(session.id, writeVersion);
        sessionLifecycleEpochs.set(session.id, (sessionLifecycleEpochs.get(session.id) ?? 0) + 1);
        return { ok: true, skipped: false, stale: false, committed: true, rowCount: 1, writeVersion };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('[DB] createSessionClean failed:', err instanceof Error ? err.message : 'unknown');
        return { ok: false, skipped: false, stale: false, committed: false, writeVersion, reason: 'db_error', error: err };
      } finally {
        client.release();
      }
    }

    if (localDb.bot_sessions[session.id]) {
      return { ok: false, skipped: true, stale: false, committed: false, reason: 'superseded_by_newer_version' };
    }

    const prevCreds = localDb.baileys_creds[session.id];
    const hasPrevCreds = Object.prototype.hasOwnProperty.call(localDb.baileys_creds, session.id);
    const prevKeys = localDb.baileys_keys[session.id];
    const hasPrevKeys = Object.prototype.hasOwnProperty.call(localDb.baileys_keys, session.id);
    const prevLogs = localDb.bot_logs[session.id];
    const hasPrevLogs = Object.prototype.hasOwnProperty.call(localDb.bot_logs, session.id);

    delete localDb.baileys_creds[session.id];
    delete localDb.baileys_keys[session.id];
    delete localDb.bot_logs[session.id];
    localDb.bot_sessions[session.id] = { ...session };

    if (!saveLocalDb()) {
      delete localDb.bot_sessions[session.id];
      if (hasPrevCreds) localDb.baileys_creds[session.id] = prevCreds;
      if (hasPrevKeys) localDb.baileys_keys[session.id] = prevKeys;
      if (hasPrevLogs) localDb.bot_logs[session.id] = prevLogs;
      return {
        ok: false,
        skipped: false,
        stale: false,
        committed: false,
        writeVersion,
        reason: 'db_error',
        error: new Error('Failed to persist local JSON database')
      };
    }

    recordObservedWriteVersion(session.id, writeVersion);
    sessionLifecycleEpochs.set(session.id, (sessionLifecycleEpochs.get(session.id) ?? 0) + 1);
    return { ok: true, skipped: false, stale: false, committed: true, rowCount: 1, writeVersion };
  });
}

export async function updateSessionFields(
  sessionId: string,
  fields: Partial<BotSession>,
  options?: SaveSessionOptions
): Promise<SaveSessionResult> {
  if (sessionDeleting.has(sessionId)) {
    return { ok: false, skipped: true, stale: true, committed: false, reason: 'deleting' };
  }
  if (isLifecycleStale(sessionId, options?.expectedLifecycleEpoch)) {
    return { ok: false, skipped: true, stale: true, committed: false, reason: 'stale_lifecycle_epoch' };
  }
  if (options?.shouldCommit && !options.shouldCommit()) {
    return {
      ok: false,
      skipped: true,
      stale: true,
      committed: false,
      reason: 'stale_before_write'
    };
  }

  return withSessionWriteLock(sessionId, async () => {
    if (sessionDeleting.has(sessionId)) {
      return { ok: false, skipped: true, stale: true, committed: false, reason: 'deleting' };
    }
    if (isLifecycleStale(sessionId, options?.expectedLifecycleEpoch)) {
      return { ok: false, skipped: true, stale: true, committed: false, reason: 'stale_lifecycle_epoch' };
    }
    if (options?.shouldCommit && !options.shouldCommit()) {
      return {
        ok: false,
        skipped: true,
        stale: true,
        committed: false,
        reason: 'stale_before_write'
      };
    }

    const current = await getSessionUnlocked(sessionId);
    if (!current) {
      return {
        ok: false,
        skipped: true,
        stale: false,
        committed: false,
        reason: 'not_found'
      };
    }

    const merged = { ...current, ...fields };
    return saveSessionUnlocked(merged, options);
  });
}

function checkSessionMutationPreconditions(
  sessionId: string,
  options?: SaveSessionOptions
): SaveSessionResult | null {
  if (sessionDeleting.has(sessionId)) {
    return { ok: false, skipped: true, stale: true, committed: false, reason: 'deleting' };
  }
  if (isLifecycleStale(sessionId, options?.expectedLifecycleEpoch)) {
    return { ok: false, skipped: true, stale: true, committed: false, reason: 'stale_lifecycle_epoch' };
  }
  if (options?.shouldCommit && !options.shouldCommit()) {
    return {
      ok: false,
      skipped: true,
      stale: true,
      committed: false,
      reason: 'stale_before_write'
    };
  }
  return null;
}

/**
 * Atomically clears only a session's temporary templates (`tempTexts`) and
 * active temp loops (`activeLoops.tempChats`) using the latest persisted record
 * inside `withSessionWriteLock`, preserving all other loop types and fields.
 */
export async function wipeSessionTempData(
  sessionId: string,
  options?: SaveSessionOptions
): Promise<SaveSessionResult> {
  const preFail = checkSessionMutationPreconditions(sessionId, options);
  if (preFail) return preFail;

  return withSessionWriteLock(sessionId, async () => {
    const lockFail = checkSessionMutationPreconditions(sessionId, options);
    if (lockFail) return lockFail;

    const current = await getSessionUnlocked(sessionId);
    if (!current) {
      return {
        ok: false,
        skipped: true,
        stale: false,
        committed: false,
        reason: 'not_found'
      };
    }

    const currentLoops = current.activeLoops && typeof current.activeLoops === 'object'
      ? current.activeLoops
      : undefined;

    const nextActiveLoops = {
      haxChats: Array.isArray(currentLoops?.haxChats) ? currentLoops.haxChats : [],
      lpcChats: Array.isArray(currentLoops?.lpcChats) ? currentLoops.lpcChats : [],
      leakChats: Array.isArray(currentLoops?.leakChats) ? currentLoops.leakChats : [],
      mentChats: Array.isArray(currentLoops?.mentChats) ? currentLoops.mentChats : [],
      tempChats: []
    };

    return saveSessionUnlocked(
      {
        ...current,
        tempTexts: [],
        activeLoops: nextActiveLoops
      },
      options
    );
  });
}

/**
 * Atomically appends a temporary template string to `tempTexts` under
 * `withSessionWriteLock` so concurrent wipes cannot race with stale snapshots.
 */
export async function appendSessionTempText(
  sessionId: string,
  text: string,
  options?: SaveSessionOptions
): Promise<{ result: SaveSessionResult; total: number }> {
  const preFail = checkSessionMutationPreconditions(sessionId, options);
  if (preFail) return { result: preFail, total: 0 };

  return withSessionWriteLock(sessionId, async () => {
    const lockFail = checkSessionMutationPreconditions(sessionId, options);
    if (lockFail) return { result: lockFail, total: 0 };

    const current = await getSessionUnlocked(sessionId);
    if (!current) {
      return {
        result: {
          ok: false,
          skipped: true,
          stale: false,
          committed: false,
          reason: 'not_found'
        },
        total: 0
      };
    }

    const existing = Array.isArray(current.tempTexts) ? current.tempTexts : [];
    const clipped = text.slice(0, 4000);
    const nextTexts = [...existing, clipped].slice(-200);
    const result = await saveSessionUnlocked({ ...current, tempTexts: nextTexts }, options);
    return { result, total: nextTexts.length };
  });
}

/**
 * Atomically stores normalized per-session template content for a single file
 * without overwriting other template files or concurrent session fields.
 */
export async function setSessionTemplateFile(
  sessionId: string,
  fileName: TemplateFileName,
  normalizedContent: string,
  options?: SaveSessionOptions
): Promise<SaveSessionResult> {
  const preFail = checkSessionMutationPreconditions(sessionId, options);
  if (preFail) return preFail;

  return withSessionWriteLock(sessionId, async () => {
    const lockFail = checkSessionMutationPreconditions(sessionId, options);
    if (lockFail) return lockFail;

    const current = await getSessionUnlocked(sessionId);
    if (!current) {
      return {
        ok: false,
        skipped: true,
        stale: false,
        committed: false,
        reason: 'not_found'
      };
    }

    const prevTemplates = current.templateFiles && typeof current.templateFiles === 'object'
      ? current.templateFiles
      : {};
    const nextTemplates: Partial<Record<TemplateFileName, string>> = {
      ...prevTemplates,
      [fileName]: normalizedContent
    };

    return saveSessionUnlocked({ ...current, templateFiles: nextTemplates }, options);
  });
}

/**
 * Atomically removes a single per-session template override so that the
 * session falls back to the read-only global default file.
 */
export async function deleteSessionTemplateFile(
  sessionId: string,
  fileName: TemplateFileName,
  options?: SaveSessionOptions
): Promise<SaveSessionResult> {
  const preFail = checkSessionMutationPreconditions(sessionId, options);
  if (preFail) return preFail;

  return withSessionWriteLock(sessionId, async () => {
    const lockFail = checkSessionMutationPreconditions(sessionId, options);
    if (lockFail) return lockFail;

    const current = await getSessionUnlocked(sessionId);
    if (!current) {
      return {
        ok: false,
        skipped: true,
        stale: false,
        committed: false,
        reason: 'not_found'
      };
    }

    const prevTemplates = current.templateFiles && typeof current.templateFiles === 'object'
      ? { ...current.templateFiles }
      : {};
    delete prevTemplates[fileName];

    const updated: BotSession = { ...current };
    if (Object.keys(prevTemplates).length > 0) {
      updated.templateFiles = prevTemplates;
    } else {
      delete updated.templateFiles;
    }

    return saveSessionUnlocked(updated, options);
  });
}

/**
 * Atomically transforms lines of a session-scoped template file inside
 * `withSessionWriteLock`, falling back read-only to default lines when the
 * session has not yet customized the file.
 */
export async function updateSessionTemplateLines(
  sessionId: string,
  fileName: TemplateFileName,
  mutator: (currentLines: string[]) => string[],
  fallbackDefaultLines: () => string[],
  options?: SaveSessionOptions & { extraFields?: Partial<BotSession> }
): Promise<{ result: SaveSessionResult; content: string }> {
  const preFail = checkSessionMutationPreconditions(sessionId, options);
  if (preFail) return { result: preFail, content: '' };

  return withSessionWriteLock(sessionId, async () => {
    const lockFail = checkSessionMutationPreconditions(sessionId, options);
    if (lockFail) return { result: lockFail, content: '' };

    const current = await getSessionUnlocked(sessionId);
    if (!current) {
      return {
        result: {
          ok: false,
          skipped: true,
          stale: false,
          committed: false,
          reason: 'not_found'
        },
        content: ''
      };
    }

    const prevTemplates = current.templateFiles && typeof current.templateFiles === 'object'
      ? current.templateFiles
      : {};
    const hasCustom = Object.prototype.hasOwnProperty.call(prevTemplates, fileName)
      && typeof prevTemplates[fileName] === 'string';
    const baseLines = hasCustom
      ? String(prevTemplates[fileName])
          .replace(/\r\n/g, '\n')
          .replace(/\r/g, '\n')
          .split('\n')
          .map(line => line.trim())
          .filter(line => line.length > 0)
      : fallbackDefaultLines();

    const nextLines = mutator(baseLines)
      .flatMap(entry => String(entry).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n'))
      .map(line => line.trim())
      .filter(line => line.length > 0);
    const nextContent = nextLines.join('\n');

    const updated: BotSession = {
      ...current,
      ...(options?.extraFields || {}),
      templateFiles: {
        ...prevTemplates,
        [fileName]: nextContent
      }
    };

    const result = await saveSessionUnlocked(updated, options);
    return { result, content: nextContent };
  });
}

/**
 * Permanently and atomically removes a bot session along with all associated
 * Baileys credentials, Signal keys, and session logs.
 */
export async function deleteSession(sessionId: string, expectedCleanupAfter?: number): Promise<boolean> {
  sessionDeleting.add(sessionId);
  try {
    return await withSessionWriteLock(sessionId, async () => {
      if (expectedCleanupAfter !== undefined) {
        const current = await getSessionUnlocked(sessionId);
        if (!current || current.status !== 'Disconnected' || current.cleanupAfter !== expectedCleanupAfter || current.cleanupAfter > Date.now()) return false;
      }
      const hasPrevEpoch = sessionLifecycleEpochs.has(sessionId);
      const prevEpoch = sessionLifecycleEpochs.get(sessionId) ?? 0;
      const nextEpoch = prevEpoch + 1;
      sessionLifecycleEpochs.set(sessionId, nextEpoch);

      if (pgPool) {
        const client = await pgPool.connect();
        try {
          await client.query('BEGIN');
          await client.query('DELETE FROM bot_logs WHERE session_id = $1', [sessionId]);
          await client.query('DELETE FROM baileys_keys WHERE session_id = $1', [sessionId]);
          await client.query('DELETE FROM baileys_creds WHERE session_id = $1', [sessionId]);
          await client.query('DELETE FROM bot_sessions WHERE id = $1', [sessionId]);
          await client.query('COMMIT');
          return true;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          if (hasPrevEpoch) sessionLifecycleEpochs.set(sessionId, prevEpoch);
          else sessionLifecycleEpochs.delete(sessionId);
          console.error('[DB] deleteSession transaction failed and rolled back:', err instanceof Error ? err.message : 'unknown');
          return false;
        } finally {
          client.release();
        }
      }

      const hasSession = Object.prototype.hasOwnProperty.call(localDb.bot_sessions, sessionId);
      const prevSession = localDb.bot_sessions[sessionId];
      const hasCreds = Object.prototype.hasOwnProperty.call(localDb.baileys_creds, sessionId);
      const prevCreds = localDb.baileys_creds[sessionId];
      const hasKeys = Object.prototype.hasOwnProperty.call(localDb.baileys_keys, sessionId);
      const prevKeys = localDb.baileys_keys[sessionId];
      const hasLogs = Object.prototype.hasOwnProperty.call(localDb.bot_logs, sessionId);
      const prevLogs = localDb.bot_logs[sessionId];

      delete localDb.bot_sessions[sessionId];
      delete localDb.baileys_creds[sessionId];
      delete localDb.baileys_keys[sessionId];
      delete localDb.bot_logs[sessionId];

      if (!saveLocalDb()) {
        if (hasSession) localDb.bot_sessions[sessionId] = prevSession;
        if (hasCreds) localDb.baileys_creds[sessionId] = prevCreds;
        if (hasKeys) localDb.baileys_keys[sessionId] = prevKeys;
        if (hasLogs) localDb.bot_logs[sessionId] = prevLogs;
        if (hasPrevEpoch) sessionLifecycleEpochs.set(sessionId, prevEpoch);
        else sessionLifecycleEpochs.delete(sessionId);
        return false;
      }
      return true;
    });
  } finally {
    sessionDeleting.delete(sessionId);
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
      if (err instanceof DatabaseReadError) throw err;
      console.error('[DB] getBaileysCreds failed:', err instanceof Error ? err.message : 'unknown');
      throw new DatabaseReadError('getBaileysCreds');
    }
  }
  assertLocalDbReadable('getBaileysCreds');
  return localDb.baileys_creds[sessionId] ?? null;
}

export async function saveBaileysCreds(
  sessionId: string,
  data: any,
  expectedLifecycleEpoch?: number
): Promise<void> {
  return withSessionWriteLock(sessionId, async () => {
    if (sessionDeleting.has(sessionId) || isLifecycleStale(sessionId, expectedLifecycleEpoch)) {
      return;
    }
    if (pgPool) {
      await withRetry(
        () => pgPool!.query(
          `INSERT INTO baileys_creds (session_id, data) VALUES ($1, $2)
           ON CONFLICT (session_id) DO UPDATE SET data = $2`,
          [sessionId, JSON.stringify(data)]
        ),
        'saveBaileysCreds',
        3,
        () => !sessionDeleting.has(sessionId) && !isLifecycleStale(sessionId, expectedLifecycleEpoch)
      );
      return;
    }

    const hadPrevious = Object.prototype.hasOwnProperty.call(localDb.baileys_creds, sessionId);
    const previous = localDb.baileys_creds[sessionId];
    localDb.baileys_creds[sessionId] = data;
    if (!saveLocalDb()) {
      if (hadPrevious) localDb.baileys_creds[sessionId] = previous;
      else delete localDb.baileys_creds[sessionId];
      throw new Error('Failed to persist local Baileys credentials');
    }
  });
}

export async function deleteBaileysCreds(sessionId: string): Promise<void> {
  return withSessionWriteLock(sessionId, async () => {
    if (pgPool) {
      try {
        await withRetry(() => pgPool!.query('DELETE FROM baileys_creds WHERE session_id = $1', [sessionId]), 'deleteBaileysCreds');
        return;
      } catch (err) {
        console.error('[DB] deleteBaileysCreds failed:', err);
        throw err;
      }
    }

    const hadPrevious = Object.prototype.hasOwnProperty.call(localDb.baileys_creds, sessionId);
    if (!hadPrevious) return;
    const previous = localDb.baileys_creds[sessionId];
    delete localDb.baileys_creds[sessionId];
    if (!saveLocalDb()) {
      localDb.baileys_creds[sessionId] = previous;
      throw new Error('Failed to persist local Baileys credential deletion');
    }
  });
}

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
      if (err instanceof DatabaseReadError) throw err;
      console.error('[DB] getBaileysKey failed:', err instanceof Error ? err.message : 'unknown');
      throw new DatabaseReadError('getBaileysKey');
    }
  }

  assertLocalDbReadable('getBaileysKey');
  const sessKeys = localDb.baileys_keys[sessionId];
  return sessKeys ? (sessKeys[keyId] ?? null) : null;
}

export async function saveBaileysKey(
  sessionId: string,
  keyId: string,
  val: any,
  expectedLifecycleEpoch?: number
): Promise<void> {
  return withSessionWriteLock(sessionId, async () => {
    if (sessionDeleting.has(sessionId) || isLifecycleStale(sessionId, expectedLifecycleEpoch)) {
      return;
    }
    if (pgPool) {
      try {
        await withRetry(
          () => pgPool!.query(
            `INSERT INTO baileys_keys (session_id, key_id, val) VALUES ($1, $2, $3)
             ON CONFLICT (session_id, key_id) DO UPDATE SET val = $3`,
            [sessionId, keyId, JSON.stringify(val)]
          ),
          'saveBaileysKey',
          3,
          () => !sessionDeleting.has(sessionId) && !isLifecycleStale(sessionId, expectedLifecycleEpoch)
        );
        return;
      } catch (err) {
        if (err instanceof StaleWriteAbortError) return;
        console.error(`[DB] saveBaileysKey failed for ${sessionId}/${keyId}:`, err);
        throw err;
      }
    }

    const hadSession = Object.prototype.hasOwnProperty.call(localDb.baileys_keys, sessionId);
    if (!hadSession) localDb.baileys_keys[sessionId] = {};
    const hadKey = Object.prototype.hasOwnProperty.call(localDb.baileys_keys[sessionId], keyId);
    const previous = localDb.baileys_keys[sessionId][keyId];
    localDb.baileys_keys[sessionId][keyId] = val;
    if (!saveLocalDb()) {
      if (hadKey) localDb.baileys_keys[sessionId][keyId] = previous;
      else delete localDb.baileys_keys[sessionId][keyId];
      if (!hadSession && Object.keys(localDb.baileys_keys[sessionId]).length === 0) delete localDb.baileys_keys[sessionId];
      throw new Error('Failed to persist local Baileys key');
    }
  });
}

export async function deleteBaileysKey(
  sessionId: string,
  keyId: string,
  expectedLifecycleEpoch?: number
): Promise<void> {
  return withSessionWriteLock(sessionId, async () => {
    if (sessionDeleting.has(sessionId) || isLifecycleStale(sessionId, expectedLifecycleEpoch)) {
      return;
    }
    if (pgPool) {
      try {
        await withRetry(
          () => pgPool!.query('DELETE FROM baileys_keys WHERE session_id = $1 AND key_id = $2', [sessionId, keyId]),
          'deleteBaileysKey'
        );
        return;
      } catch (err) {
        console.error(`[DB] deleteBaileysKey failed for ${sessionId}/${keyId}:`, err);
        throw err;
      }
    }

    const keys = localDb.baileys_keys[sessionId];
    if (keys && Object.prototype.hasOwnProperty.call(keys, keyId)) {
      const previous = keys[keyId];
      delete keys[keyId];
      if (!saveLocalDb()) {
        keys[keyId] = previous;
        throw new Error('Failed to persist local Baileys key deletion');
      }
    }
  });
}

export async function clearBaileysKeys(sessionId: string): Promise<void> {
  if (pgPool) {
    try {
      await withRetry(() => pgPool!.query('DELETE FROM baileys_keys WHERE session_id = $1', [sessionId]), 'clearBaileysKeys');
      return;
    } catch (err) {
      console.error('[DB] clearBaileysKeys failed:', err);
      throw err;
    }
  }

  const previous = localDb.baileys_keys[sessionId];
  delete localDb.baileys_keys[sessionId];
  if (!saveLocalDb()) {
    if (previous !== undefined) localDb.baileys_keys[sessionId] = previous;
    throw new Error('Failed to persist local Baileys key cleanup');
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
          `SELECT id, timestamp, level, message FROM (
             SELECT id, timestamp, level, message,
               ROW_NUMBER() OVER (
                 ORDER BY CASE WHEN level IN ('error', 'warn', 'success', 'sys', 'cmd') THEN 0 ELSE 1 END,
                   timestamp DESC, id DESC
               ) AS retention_rank
             FROM bot_logs WHERE session_id = $1 AND timestamp >= $2
           ) ranked
           WHERE retention_rank <= $3
           ORDER BY timestamp DESC, id DESC`,
          [sessionId, Date.now() - SESSION_LOG_RETENTION_MS, limitAmount]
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
      throw new DatabaseReadError('getLogs');
    }
  } else {
    assertLocalDbReadable('getLogs');
    const list = localDb.bot_logs[sessionId] || [];
    return retainOperationalLogs(list, limitAmount).reverse();
  }
}

export const SESSION_DISCONNECT_RETENTION_MS = 12 * 60 * 60 * 1000;
export const SESSION_LOG_RETENTION_MS = 12 * 60 * 60 * 1000;
export const MAX_SESSION_LOGS = 100;

export async function addLog(sessionId: string, entry: LogEntry, expectedLifecycleEpoch?: number): Promise<void> {
  if (entry.level === 'msg') return;
  return withSessionWriteLock(sessionId, async () => {
    if (sessionDeleting.has(sessionId) || isLifecycleStale(sessionId, expectedLifecycleEpoch)) return;
    const cutoff = Date.now() - SESSION_LOG_RETENTION_MS;
    if (pgPool) {
      await withRetry(async () => {
        await pgPool!.query('INSERT INTO bot_logs (id, session_id, level, message, timestamp) VALUES ($1, $2, $3, $4, $5)', [entry.id, sessionId, entry.level, entry.message, entry.timestamp]);
        await pgPool!.query(
          `DELETE FROM bot_logs
           WHERE session_id = $1 AND id NOT IN (
             SELECT id FROM bot_logs WHERE session_id = $1 AND timestamp >= $2
             ORDER BY CASE WHEN level IN ('error', 'warn', 'success', 'sys', 'cmd') THEN 0 ELSE 1 END,
               timestamp DESC, id DESC
             LIMIT $3
           )`,
          [sessionId, cutoff, MAX_SESSION_LOGS]
        );
      }, 'addLog', 3, () => !sessionDeleting.has(sessionId) && !isLifecycleStale(sessionId, expectedLifecycleEpoch));
      return;
    }
    const previous = localDb.bot_logs[sessionId] ? [...localDb.bot_logs[sessionId]] : undefined;
    localDb.bot_logs[sessionId] = retainOperationalLogs([...(localDb.bot_logs[sessionId] || []), entry], MAX_SESSION_LOGS, Date.now(), SESSION_LOG_RETENTION_MS);
    if (!saveLocalDb()) {
      if (previous) localDb.bot_logs[sessionId] = previous;
      else delete localDb.bot_logs[sessionId];
      throw new Error('Failed to persist local bot log');
    }
  });
}

export async function pruneSessionLogs(now = Date.now()): Promise<void> {
  const cutoff = now - SESSION_LOG_RETENTION_MS;
  if (pgPool) {
    await withRetry(() => pgPool!.query(
      `DELETE FROM bot_logs
       WHERE timestamp < $1 OR id IN (
         SELECT id FROM (
           SELECT id, ROW_NUMBER() OVER (
             PARTITION BY session_id
             ORDER BY CASE WHEN level IN ('error', 'warn', 'success', 'sys', 'cmd') THEN 0 ELSE 1 END,
               timestamp DESC, id DESC
           ) AS position
           FROM bot_logs WHERE timestamp >= $1
         ) ranked WHERE position > $2
       )`,
      [cutoff, MAX_SESSION_LOGS]
    ), 'pruneSessionLogs');
    return;
  }
  const previous = localDb.bot_logs;
  const next: Record<string, LogEntry[]> = {};
  for (const [id, entries] of Object.entries(previous)) {
    const kept = retainOperationalLogs(entries, MAX_SESSION_LOGS, now, SESSION_LOG_RETENTION_MS);
    if (kept.length) next[id] = kept;
  }
  localDb.bot_logs = next;
  if (!saveLocalDb()) {
    localDb.bot_logs = previous;
    throw new Error('Failed to persist session log retention cleanup');
  }
}
export async function clearLogs(sessionId: string): Promise<void> {
  if (pgPool) {
    await withRetry(
      () => pgPool!.query('DELETE FROM bot_logs WHERE session_id = $1', [sessionId]),
      'clearLogs'
    );
    return;
  }

  const previous = localDb.bot_logs[sessionId];
  if (!previous) return;
  delete localDb.bot_logs[sessionId];
  if (!saveLocalDb()) {
    localDb.bot_logs[sessionId] = previous;
    throw new Error('Failed to persist local bot log cleanup');
  }
}
