import crypto from 'crypto';
import type { IncomingMessage } from 'http';
import type { Request, Response, NextFunction } from 'express';
import {
  AuthSessionRecord,
  DatabaseReadError,
  createAuthSession,
  deleteAuthSession,
  getAuthSession,
  getSession as dbGetSession,
  getUser,
  getUserById,
  purgeExpiredAuthSessions,
  registerUser,
  setUserAdminAndPassword
} from './db.js';
import type { AuthUser, BotSession, TemplateFileName } from '../types.js';

export const SESSION_COOKIE_NAME = 'haxtanx_session';
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const CSRF_HEADER_NAME = 'x-csrf-token';

export const MIN_SESSION_SECRET_LENGTH = 32;

let ephemeralDevSecret: string | null = null;
let warnedWeakDevSecret = false;

export function resolveSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.SESSION_SECRET?.trim() || '';
  const isProd = env.NODE_ENV === 'production';

  if (configured.length >= MIN_SESSION_SECRET_LENGTH) {
    return configured;
  }

  if (isProd) {
    throw new Error(
      `SESSION_SECRET must be set to a stable secret of at least ${MIN_SESSION_SECRET_LENGTH} characters in production.`
    );
  }

  if (!warnedWeakDevSecret) {
    warnedWeakDevSecret = true;
    console.warn(
      `[AUTH] SESSION_SECRET is missing or shorter than ${MIN_SESSION_SECRET_LENGTH} characters. Using an ephemeral process-local secret for non-production; sessions will reset on restart.`
    );
  }

  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevSecret;
}

export function validateAuthConfig(env: NodeJS.ProcessEnv = process.env): void {
  resolveSessionSecret(env);
}

function getSessionSecret(): string {
  return resolveSessionSecret(process.env);
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authSession?: AuthSessionRecord;
}

// ============================================
// Password Hashing & Verification (scrypt)
// ============================================

function scryptAsync(password: string, salt: Buffer, keylen: number, options: crypto.ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export interface PasswordVerifyResult {
  valid: boolean;
  needsRehash: boolean;
  legacyUnmigratable?: boolean;
}

export async function verifyPassword(password: string, storedHash: string): Promise<PasswordVerifyResult> {
  if (!password || !storedHash || typeof storedHash !== 'string') {
    return { valid: false, needsRehash: false };
  }

  // Current format: scrypt$N$r$p$saltHex$hashHex
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 6) {
      return { valid: false, needsRehash: false };
    }
    const n = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const saltHex = parts[4];
    const expectedHex = parts[5];

    if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || n < 1024 || r < 1 || p < 1) {
      return { valid: false, needsRehash: false };
    }
    try {
      const salt = Buffer.from(saltHex, 'hex');
      const expected = Buffer.from(expectedHex, 'hex');
      if (salt.length === 0 || expected.length === 0) {
        return { valid: false, needsRehash: false };
      }
      const derived = await scryptAsync(password, salt, expected.length, { N: n, r, p });
      const valid = derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
      return { valid, needsRehash: false };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy format: 64-char hex unsalted SHA-256 (auto-upgraded to scrypt upon valid login)
  if (/^[a-f0-9]{64}$/i.test(storedHash)) {
    const candidateHex = crypto.createHash('sha256').update(password).digest('hex');
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    const expectedBuf = Buffer.from(storedHash.toLowerCase(), 'hex');
    const valid = candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf);
    return { valid, needsRehash: valid };
  }

  // Unrecognized/plaintext legacy record cannot be safely verified
  return { valid: false, needsRehash: false, legacyUnmigratable: true };
}

export function hashSessionToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawToken)
    .digest('hex');
}

function safeCompareStrings(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================
// Admin Bootstrapping (Env-Only, No Defaults)
// ============================================

export async function bootstrapAdminFromEnv(): Promise<void> {
  const adminUsername = process.env.ADMIN_USERNAME?.trim();
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminUsername || !adminPassword) {
    console.warn('[AUTH] ADMIN_USERNAME / ADMIN_PASSWORD not set. Admin account provisioning skipped.');
    return;
  }

  if (adminPassword.length < 8) {
    console.error('[AUTH] ADMIN_PASSWORD must be at least 8 characters. Admin provisioning skipped.');
    return;
  }

  try {
    const passwordHash = await hashPassword(adminPassword);
    const existing = await getUser(adminUsername);
    if (!existing) {
      const adminEmail = adminUsername.includes('@')
        ? adminUsername.toLowerCase()
        : `${adminUsername.toLowerCase()}@admin.local`;
      await registerUser(adminUsername, adminEmail, passwordHash, true);
      console.log(`[AUTH] Admin account '${adminUsername}' provisioned securely.`);
    } else {
      await setUserAdminAndPassword(existing.id, passwordHash, true);
      console.log(`[AUTH] Admin account '${adminUsername}' synchronized securely.`);
    }
  } catch (err) {
    console.error('[AUTH] Failed to bootstrap admin account:', err instanceof Error ? err.message : 'unknown error');
  }
}

// ============================================
// Session Token & Cookie Helpers
// ============================================

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    const rawVal = pair.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function isHttpsRequest(req: IncomingMessage | Request): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  if ((req as Request).secure) return true;
  if (process.env.NODE_ENV === 'production') return true;
  return false;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string, maxAgeMs = SESSION_TTL_MS): void {
  const maxAgeSec = Math.floor(maxAgeMs / 1000);
  const encoded = encodeURIComponent(rawToken);
  const secure = isHttpsRequest(req);

  const parts = [
    `${SESSION_COOKIE_NAME}=${encoded}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`
  ];

  if (secure) {
    // Support cross-site HTTPS preview iframes safely
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0'
  ];

  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  res.setHeader('Set-Cookie', parts.join('; '));
}

export async function createServerSession(userId: string): Promise<{ rawToken: string; record: AuthSessionRecord }> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const record: AuthSessionRecord = {
    token_hash: tokenHash,
    user_id: userId,
    csrf_token: csrfToken,
    expires_at: now + SESSION_TTL_MS,
    created_at: now
  };
  await createAuthSession(record);
  return { rawToken, record };
}

export async function resolveAuthFromRequest(
  req: IncomingMessage
): Promise<{ user: AuthUser; session: AuthSessionRecord } | null> {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken || rawToken.length < 20 || rawToken.length > 256) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const session = await getAuthSession(tokenHash);
  if (!session) return null;

  if (session.expires_at <= Date.now()) {
    await deleteAuthSession(tokenHash).catch(() => {});
    return null;
  }

  const dbUser = await getUserById(session.user_id);
  if (!dbUser) {
    await deleteAuthSession(tokenHash).catch(() => {});
    return null;
  }

  return {
    user: {
      id: dbUser.id,
      username: dbUser.username,
      email: dbUser.email,
      isAdmin: Boolean(dbUser.is_admin)
    },
    session
  };
}

export async function invalidateSessionToken(req: IncomingMessage): Promise<void> {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  await deleteAuthSession(tokenHash).catch(() => {});
}

// ============================================
// Origin Validation, CORS & CSRF Protection
// ============================================

function getRequestHost(req: IncomingMessage): string | null {
  const forwarded = req.headers['x-forwarded-host'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().toLowerCase();
  }
  const host = req.headers.host;
  return typeof host === 'string' && host.trim() ? host.trim().toLowerCase() : null;
}

export function isAllowedOrigin(req: IncomingMessage): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') {
    // Same-origin non-CORS requests or server-to-server HTTP requests omit Origin
    return true;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  const originHost = parsedOrigin.host.toLowerCase();
  const requestHost = getRequestHost(req);
  if (requestHost && originHost === requestHost) {
    return true;
  }

  const appUrlEnv = process.env.APP_URL?.trim();
  if (appUrlEnv) {
    try {
      const normalized = appUrlEnv.startsWith('http://') || appUrlEnv.startsWith('https://')
        ? appUrlEnv
        : `https://${appUrlEnv}`;
      const configured = new URL(normalized);
      if (originHost === configured.host.toLowerCase()) {
        return true;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  return false;
}

export function applyStrictCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.length > 0) {
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: 'Origin not allowed.' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  resolveAuthFromRequest(req)
    .then((resolved) => {
      if (!resolved) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      req.authUser = resolved.user;
      req.authSession = resolved.session;
      next();
    })
    .catch((err) => {
      if (err instanceof DatabaseReadError) {
        res.status(503).json({ error: 'Authentication service temporarily unavailable.' });
        return;
      }
      res.status(500).json({ error: 'Authentication service error.' });
    });
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser?.isAdmin) {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export function requireCsrf(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  if (!isAllowedOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }

  const providedToken = req.headers[CSRF_HEADER_NAME];
  const expectedToken = req.authSession?.csrf_token;

  if (
    typeof providedToken !== 'string' ||
    !expectedToken ||
    !safeCompareStrings(providedToken, expectedToken)
  ) {
    res.status(403).json({ error: 'Invalid or missing CSRF token.' });
    return;
  }

  next();
}

export async function verifySessionOwnership(
  user: AuthUser,
  sessionId: string
): Promise<{ ok: true; session: BotSession; status?: never; error?: never } | { ok: false; session?: never; status: number; error: string }> {
  let session: BotSession | null;
  try {
    session = await dbGetSession(sessionId);
  } catch (err) {
    if (err instanceof DatabaseReadError) {
      return { ok: false, status: 503, error: 'Database temporarily unavailable.' };
    }
    throw err;
  }
  if (!session) {
    return { ok: false, status: 404, error: 'Session not found.' };
  }
  if (session.ownerId !== user.id && !user.isAdmin) {
    return { ok: false, status: 403, error: 'Access denied for this session.' };
  }
  return { ok: true, session };
}

export async function verifyWebSocketUpgrade(
  req: IncomingMessage
): Promise<{ ok: true; user: AuthUser; status?: never; message?: never } | { ok: false; user?: never; status: number; message: string }> {
  if (!isAllowedOrigin(req)) {
    return { ok: false, status: 403, message: 'Forbidden origin' };
  }
  const resolved = await resolveAuthFromRequest(req);
  if (!resolved) {
    return { ok: false, status: 401, message: 'Unauthorized' };
  }
  return { ok: true, user: resolved.user };
}

// ============================================
// Rate Limiting (Bounded In-Memory Window)
// ============================================

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: { windowMs: number; max: number; keyFn?: (req: Request) => string }) {
  const buckets = new Map<string, RateLimitBucket>();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(options.windowMs, 60_000));
  timer.unref?.();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const extraKey = options.keyFn ? options.keyFn(req) : '';
    const key = extraKey ? `${ip}:${extraKey}` : ip;
    const now = Date.now();

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      if (buckets.size > 10_000) {
        // Evict oldest key if memory cap approached
        const firstKey = buckets.keys().next().value;
        if (firstKey) buckets.delete(firstKey);
      }
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    if (bucket.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }

    next();
  };
}

// ============================================
// Input Validation & Sanitization Helpers
// ============================================

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const USER_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export const MAX_TEMPLATE_CONTENT_LENGTH = 512 * 1024;

export const ALLOWED_TEMPLATE_FILES = new Set<TemplateFileName>([
  'hater.txt',
  'lpc.txt',
  'mon.txt',
  'ment.txt',
  'htr.txt'
]);

export function validateUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return USERNAME_RE.test(trimmed) ? trimmed : null;
}

export function validateEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized.length < 5 || normalized.length > 254) return null;
  return EMAIL_RE.test(normalized) ? normalized : null;
}

export function validatePassword(raw: unknown, isRegistration: boolean): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length > 128) return null;
  if (isRegistration && raw.length < 8) return null;
  if (!isRegistration && raw.length < 1) return null;
  return raw;
}

export function validateSessionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return SESSION_ID_RE.test(trimmed) ? trimmed : null;
}

export function validateUserId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return USER_ID_RE.test(trimmed) ? trimmed : null;
}

export function validateTemplateFileName(raw: unknown): TemplateFileName | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim() as TemplateFileName;
  return ALLOWED_TEMPLATE_FILES.has(trimmed) ? trimmed : null;
}

export function normalizeTemplateContent(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length > MAX_TEMPLATE_CONTENT_LENGTH || Buffer.byteLength(raw, 'utf8') > MAX_TEMPLATE_CONTENT_LENGTH) {
    return null;
  }
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function sanitizeTemplateFiles(raw: unknown): BotSession['templateFiles'] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const clean: Partial<Record<TemplateFileName, string>> = {};
  let hasEntry = false;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const validName = validateTemplateFileName(key);
    if (!validName) continue;
    const normalized = normalizeTemplateContent(value);
    if (normalized === null) continue;
    clean[validName] = normalized;
    hasEntry = true;
  }
  return hasEntry ? clean : undefined;
}

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every(item => typeof item === 'string');
}

export function sanitizeSessionUpdateFields(raw: unknown): Partial<BotSession> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const input = raw as Record<string, unknown>;
  const clean: Partial<BotSession> = {};

  if (typeof input.name === 'string') {
    const trimmed = input.name.trim();
    if (trimmed.length > 0 && trimmed.length <= 80) clean.name = trimmed;
  }
  if (input.botMode === 'all' || input.botMode === 'group' || input.botMode === 'dm') {
    clean.botMode = input.botMode;
  }
  if (typeof input.botEnabled === 'boolean') clean.botEnabled = input.botEnabled;
  if (typeof input.processFromMe === 'boolean') clean.processFromMe = input.processFromMe;
  if (typeof input.htrEnabled === 'boolean') clean.htrEnabled = input.htrEnabled;
  if (typeof input.prefix === 'string' && input.prefix.trim().length >= 1 && input.prefix.trim().length <= 2) {
    clean.prefix = input.prefix.trim();
  }
  if (typeof input.hname === 'string' && input.hname.length <= 120) clean.hname = input.hname;
  if (typeof input.hrtext === 'string' && input.hrtext.length <= 1000) clean.hrtext = input.hrtext;

  if (input.delays && typeof input.delays === 'object' && !Array.isArray(input.delays)) {
    const d = input.delays as Record<string, unknown>;
    const clamp = (v: unknown, min: number, max: number, fallback: number) => {
      const num = Number(v);
      if (!Number.isFinite(num)) return fallback;
      return Math.min(max, Math.max(min, Math.round(num)));
    };
    const nextDelays: Partial<BotSession['delays']> = {};
    if (d.ment !== undefined) nextDelays.ment = clamp(d.ment, 1, 300, 10);
    if (d.leak !== undefined) nextDelays.leak = clamp(d.leak, 1, 600, 30);
    if (d.hax !== undefined) nextDelays.hax = clamp(d.hax, 1, 300, 12);
    if (d.lpc !== undefined) nextDelays.lpc = clamp(d.lpc, 1, 300, 10);
    if (d.htr !== undefined) nextDelays.htr = clamp(d.htr, 1, 120, 2);
    if (d.temp !== undefined) nextDelays.temp = clamp(d.temp, 1, 300, 5);
    if (d.hx !== undefined) nextDelays.hx = clamp(d.hx, 10, 3600, 30);
    clean.delays = nextDelays as BotSession['delays'];
  }

  if (input.allowedGroups === null) {
    clean.allowedGroups = null;
  } else if (isStringArray(input.allowedGroups)) {
    clean.allowedGroups = input.allowedGroups.slice(0, 200).map(s => s.trim()).filter(Boolean);
  }
  if (isStringArray(input.responseTexts)) {
    clean.responseTexts = input.responseTexts.slice(0, 500).map(s => s.slice(0, 2000));
  }
  if (isStringArray(input.owners)) {
    clean.owners = input.owners.slice(0, 100).map(s => s.replace(/\D/g, '')).filter(Boolean);
  }
  if (isStringArray(input.monitors)) {
    clean.monitors = input.monitors.slice(0, 200).map(s => s.replace(/\D/g, '')).filter(Boolean);
  }
  if (isStringArray(input.blocked)) {
    clean.blocked = input.blocked.slice(0, 500).map(s => s.replace(/\D/g, '')).filter(Boolean);
  }
  if (isStringArray(input.muted)) {
    clean.muted = input.muted.slice(0, 200).map(s => s.replace(/\D/g, '')).filter(Boolean);
  }
  if (isStringArray(input.mentUsers)) {
    clean.mentUsers = input.mentUsers.slice(0, 200).map(s => s.replace(/\D/g, '')).filter(Boolean);
  }
  if (isStringArray(input.haterNames)) {
    clean.haterNames = input.haterNames.slice(0, 200).map(s => s.trim()).filter(Boolean);
  }
  if (isStringArray(input.htrTargets)) {
    clean.htrTargets = input.htrTargets.slice(0, 200).map(s => s.replace(/\D/g, '')).filter(Boolean);
  }
  if (isStringArray(input.tempTexts)) {
    clean.tempTexts = input.tempTexts.slice(0, 200).map(s => s.slice(0, 4000));
  }

  if (input.templateFiles !== undefined) {
    const cleanTemplates = sanitizeTemplateFiles(input.templateFiles);
    if (cleanTemplates) {
      clean.templateFiles = cleanTemplates;
    }
  }

  if (Array.isArray(input.leakImages)) {
    clean.leakImages = input.leakImages
      .filter((item): item is { id: number; url: string; text: string; added: number } => {
        if (!item || typeof item !== 'object') return false;
        const url = (item as any).url;
        const text = (item as any).text;
        if (typeof url !== 'string' || typeof text !== 'string') return false;
        try {
          const parsed = new URL(url.trim());
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      })
      .slice(0, 200)
      .map(item => ({
        id: Number.isFinite(Number(item.id)) ? Number(item.id) : Date.now(),
        url: item.url.trim(),
        text: item.text.slice(0, 2000),
        added: Number.isFinite(Number(item.added)) ? Number(item.added) : Date.now()
      }));
  }

  return clean;
}

// Schedule periodic cleanup of expired server sessions
const cleanupInterval = setInterval(() => {
  purgeExpiredAuthSessions().catch(() => {});
}, 15 * 60 * 1000);
cleanupInterval.unref?.();
