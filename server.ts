import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import fs from 'fs';

import {
  initDb,
  checkDatabaseReadiness,
  createSessionClean,
  DatabaseReadError,
  getSessions as dbGetSessions,
  getAllSessions as dbGetAllSessions,
  getAllActiveSessions,
  getSession as dbGetSession,
  updateSessionFields as dbUpdateSessionFields,
  wipeSessionTempData as dbWipeSessionTempData,
  setSessionTemplateFile,
  deleteSessionTemplateFile,
  deleteSession as dbDeleteSession,
  getLogs as dbGetLogs,
  pruneSessionLogs,
  getUser,
  registerUser,
  updateUserPasswordHash
} from './src/server/db.js';

import {
  AuthenticatedRequest,
  ALLOWED_TEMPLATE_FILES,
  applyStrictCors,
  bootstrapAdminFromEnv,
  clearSessionCookie,
  createRateLimiter,
  createServerSession,
  hashPassword,
  invalidateSessionToken,
  isAllowedOrigin,
  normalizeTemplateContent,
  requireAdmin,
  requireAuth,
  requireCsrf,
  sanitizeSessionUpdateFields,
  setSessionCookie,
  validateAuthConfig,
  validateEmail,
  validatePassword,
  validateSessionId,
  validateTemplateFileName,
  validateUserId,
  validateUsername,
  verifyPassword,
  verifySessionOwnership,
  verifyWebSocketUpgrade
} from './src/server/auth.js';

import {
  SessionManager,
  WhatsAppBotInstance,
  applySessionDefaults,
  readDefaultTemplateContent,
  resolveSessionTemplates
} from './src/server/sessionManager.js';
import { normalizePhoneNumber } from './src/server/identity.js';
import type { AuthUser, BotSession } from './src/types.js';

// Support both ESM (tsx development) and bundled CJS (node production) environments
let _filename = '';
let _dirname = '';

try {
  _filename = __filename;
  _dirname = __dirname;
} catch {
  try {
    _filename = fileURLToPath(import.meta.url);
    _dirname = path.dirname(_filename);
  } catch {
    _filename = path.join(process.cwd(), 'server.ts');
    _dirname = process.cwd();
  }
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(applyStrictCors);

// Baseline security headers (avoid X-Frame-Options so iframe preview works cleanly)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (
    req.path.startsWith('/api/auth')
    || req.path.startsWith('/api/sessions')
    || req.path.startsWith('/api/supabase')
  ) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

const PORT = 3000;
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

// WebSocket subscriptions registry: sessionId -> Set of WebSockets
const wssClients = new Map<string, Set<WebSocket>>();
const wsAuthUsers = new WeakMap<WebSocket, AuthUser>();

function removeSocketFromSession(ws: WebSocket, sessionId: string | null) {
  if (!sessionId) return;
  const clients = wssClients.get(sessionId);
  if (clients) {
    clients.delete(ws);
    if (clients.size === 0) {
      wssClients.delete(sessionId);
    }
  }
}

// Helper to broadcast messages to all connected authenticated WebSockets subscribed to a given sessionId
function broadcastToSession(sessionId: string, payload: any) {
  const clients = wssClients.get(sessionId);
  if (clients && clients.size > 0) {
    const rawMessage = JSON.stringify(payload);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(rawMessage);
      }
    }
  }
}

// Hook WebSocket event receivers to stream updates
function bindBotEvents(sessionId: string, inst: WhatsAppBotInstance) {
  inst.registerCallbacks({
    onQR: (qr) => {
      broadcastToSession(sessionId, { type: 'qr', data: qr });
    },
    onPairing: (code) => {
      broadcastToSession(sessionId, { type: 'pairing', data: code });
    },
    onStatus: (status, err) => {
      broadcastToSession(sessionId, { type: 'status', data: status, error: err });
    },
    onLog: (log) => {
      broadcastToSession(sessionId, { type: 'log', data: log });
    }
  });
}

// Auto-activate any connected/active bots upon server startup. A transient
// database outage must not permanently skip restoration for this process.
let autoStartRetryTimer: NodeJS.Timeout | null = null;
let autoStartRetryAttempt = 0;

function scheduleAutoStartRetry() {
  if (autoStartRetryTimer) return;
  const delayMs = Math.min(30_000, 2_000 * (2 ** Math.min(autoStartRetryAttempt, 4)));
  autoStartRetryAttempt += 1;
  console.warn(`[SYS] Scheduling active-session restore retry in ${delayMs}ms.`);
  autoStartRetryTimer = setTimeout(() => {
    autoStartRetryTimer = null;
    void autoStartActiveSessions();
  }, delayMs);
  autoStartRetryTimer.unref?.();
}

async function autoStartActiveSessions() {
  console.log('[SYS] scanning for active bots to reconnect...');
  try {
    const active = await getAllActiveSessions();
    autoStartRetryAttempt = 0;
    console.log(`[SYS] Found ${active.length} active bot configurations to restore connection.`);
    for (const data of active) {
      if (SessionManager.isDeleting(data.id)) {
        continue;
      }
      console.log(`[SYS] Reconnecting active session ID: ${data.id}`);
      const inst = SessionManager.getOrCreateInstance(data.id);
      bindBotEvents(data.id, inst);
      inst.connect().catch(e => {
        console.error(`[SYS] Failed to reconnect ${data.id}:`, e);
      });
    }
  } catch (err) {
    console.error('[SYS] Failed to scan database active sessions:', err);
    scheduleAutoStartRetry();
  }
}

// Rate limiters for auth endpoints
const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyFn: (req) => {
    const identifier = typeof req.body?.emailOrUsername === 'string'
      ? req.body.emailOrUsername.trim().toLowerCase().slice(0, 64)
      : '';
    return `login:${identifier}`;
  }
});

const registerRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyFn: () => 'register'
});

// =======================================================
// Public Health Check
// =======================================================
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

app.get('/api/ready', async (_req, res) => {
  const status = await checkDatabaseReadiness();
  if (status.ready) {
    res.status(200).json({
      status: 'ready',
      storage: status.backend,
      fallbackActive: status.fallbackActive
    });
    return;
  }
  res.status(503).json({
    status: 'not_ready',
    storage: status.backend,
    reason: status.error || 'Database storage is unavailable.'
  });
});

// =======================================================
// Authentication Endpoints (Secure Server-Side Sessions)
// =======================================================
async function handleRegister(req: Request, res: Response) {
  if (!isAllowedOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }

  const username = validateUsername(req.body?.username);
  const email = validateEmail(req.body?.email);
  const password = validatePassword(req.body?.password, true);

  if (!username) {
    res.status(400).json({ error: 'Username must be 3-32 characters (letters, numbers, ., _, -).' });
    return;
  }
  if (!email) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  if (!password) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }

  try {
    const passwordHash = await hashPassword(password);
    const newUser = await registerUser(username, email, passwordHash, false);
    const { rawToken, record } = await createServerSession(newUser.id);
    setSessionCookie(req, res, rawToken);
    res.status(201).json({
      success: true,
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        isAdmin: newUser.isAdmin
      },
      csrfToken: record.csrf_token
    });
  } catch (err: any) {
    const message = err?.message === 'Username or Email already registered'
      ? 'Username or Email already registered.'
      : 'Registration failed.';
    res.status(err?.message === 'Username or Email already registered' ? 409 : 400).json({ error: message });
  }
}

async function handleLogin(req: Request, res: Response) {
  if (!isAllowedOrigin(req)) {
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }

  const emailOrUsername = typeof req.body?.emailOrUsername === 'string'
    ? req.body.emailOrUsername.trim()
    : '';
  const password = validatePassword(req.body?.password, false);

  if (!emailOrUsername || emailOrUsername.length > 254 || !password) {
    res.status(400).json({ error: 'Email/Username and password are required.' });
    return;
  }

  try {
    const fetchedUser = await getUser(emailOrUsername);
    if (!fetchedUser) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const result = await verifyPassword(password, fetchedUser.password_hash);
    if (result.legacyUnmigratable) {
      res.status(401).json({
        error: 'This account requires a password reset before signing in.'
      });
      return;
    }
    if (!result.valid) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    // Transparently upgrade legacy SHA-256 password hashes to salted scrypt
    if (result.needsRehash) {
      const upgradedHash = await hashPassword(password);
      await updateUserPasswordHash(fetchedUser.id, upgradedHash);
    }

    const { rawToken, record } = await createServerSession(fetchedUser.id);
    setSessionCookie(req, res, rawToken);
    res.json({
      success: true,
      user: {
        id: fetchedUser.id,
        username: fetchedUser.username,
        email: fetchedUser.email,
        isAdmin: Boolean(fetchedUser.is_admin)
      },
      csrfToken: record.csrf_token
    });
  } catch (err) {
    console.error('[AUTH] Login error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({ error: err instanceof DatabaseReadError ? 'Authentication service temporarily unavailable.' : 'Authentication service error.' });
  }
}

app.post('/api/auth/register', registerRateLimiter, handleRegister);
app.post('/api/auth/login', loginRateLimiter, handleLogin);
app.post('/api/supabase/auth/register', registerRateLimiter, handleRegister);
app.post('/api/supabase/auth/login', loginRateLimiter, handleLogin);

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    success: true,
    user: req.authUser,
    csrfToken: req.authSession!.csrf_token
  });
});

app.post('/api/auth/logout', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  await invalidateSessionToken(req);
  clearSessionCookie(req, res);
  res.json({ success: true });
});

// =======================================================
// Protected WhatsApp Session Control APIs
// =======================================================
app.post('/api/sessions/start', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.body?.sessionId);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid or missing sessionId parameter.' });
    return;
  }

  const rawPhone = req.body?.phoneNumberToPair;
  let phoneNumberToPair: string | undefined;
  if (rawPhone !== undefined && rawPhone !== null && rawPhone !== '') {
    if (typeof rawPhone !== 'string') {
      res.status(400).json({ error: 'Invalid phoneNumberToPair format.' });
      return;
    }
    const normalized = normalizePhoneNumber(rawPhone);
    if (!normalized) {
      res.status(400).json({ error: 'Phone number must contain 7-15 valid digits with country code.' });
      return;
    }
    phoneNumberToPair = normalized;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    if (SessionManager.isDeleting(sessionId)) {
      res.status(409).json({ error: 'This session is currently being deleted. Please retry shortly.' });
      return;
    }

    const clearExpiry = await dbUpdateSessionFields(sessionId, { disconnectedAt: undefined, cleanupAfter: undefined, status: 'Connecting' });
    if (!clearExpiry.ok) {
      res.status(503).json({ error: 'Could not safely resume this session. Please retry.' });
      return;
    }

    console.log(`[REST] Booting session: ${sessionId}`);
    const inst = SessionManager.getOrCreateInstance(sessionId);
    bindBotEvents(sessionId, inst);
    inst.connect(phoneNumberToPair).catch(() => {});

    res.json({ success: true, message: 'Bot session boot requested successfully.' });
  } catch (err) {
    console.error('[REST] Session start error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError ? 'Database temporarily unavailable.' : 'Failed to start bot session.'
    });
  }
});

app.post('/api/sessions/stop', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.body?.sessionId);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid or missing sessionId parameter.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const stopResult = await SessionManager.stopSession(
      sessionId,
      () => {
        const disconnectedAt = Date.now();
        return dbUpdateSessionFields(sessionId, { status: 'Disconnected', disconnectedAt, cleanupAfter: disconnectedAt + 12 * 60 * 60 * 1000 });
      }
    );
    if (stopResult.ok === false) {
      if ('conflict' in stopResult && stopResult.conflict) {
        res.status(409).json({ error: 'This session is already undergoing a lifecycle operation. Please retry shortly.' });
        return;
      }
      const reason = 'result' in stopResult ? stopResult.result?.reason : undefined;
      const status = reason === 'not_found' ? 404 : reason === 'deleting' ? 409 : 503;
      res.status(status).json({
        error: 'Failed to persist the stopped session state. The running session was left untouched.',
        reason: reason || 'persistence_failed'
      });
      return;
    }

    console.log(`[REST] Shutting down session: ${sessionId}`);
    res.json({ success: true, message: 'Bot session terminated.' });
  } catch (err) {
    console.error('[REST] Session stop error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError
        ? 'Database temporarily unavailable; the running session was left untouched.'
        : 'Failed to stop bot session.'
    });
  }
});

// Safe temporary-data wipe: never touches WhatsApp credentials, logs, stats, or profile data.
app.post('/api/sessions/wipe', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.body?.sessionId);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid or missing sessionId parameter.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const wipeResult = await SessionManager.wipeSessionTempData(sessionId, () =>
      dbWipeSessionTempData(sessionId)
    );

    if (wipeResult.ok === false) {
      if ('conflict' in wipeResult && wipeResult.conflict) {
        res.status(409).json({
          error: 'This session is currently being stopped, wiped, or deleted.',
          reason: 'deleting'
        });
        return;
      }
      const updateResult = 'result' in wipeResult ? wipeResult.result : undefined;
      console.error('[REST] Safe session wipe persistence failed:', updateResult?.reason || 'unknown');
      const status = updateResult?.reason === 'not_found' ? 404 : updateResult?.reason === 'deleting' ? 409 : 503;
      res.status(status).json({
        error: updateResult?.reason === 'deleting'
          ? 'This session is currently being deleted.'
          : 'Failed to clear temporary session data.',
        reason: updateResult?.reason || 'persistence_failed'
      });
      return;
    }

    res.json({
      success: true,
      message: 'Temporary templates and loops cleared. Credentials, logs, stats, and other session data were preserved.'
    });
  } catch (err) {
    console.error('[REST] Session wipe error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError
        ? 'Database temporarily unavailable; temporary session data was left untouched.'
        : 'Failed to clear temporary session data.'
    });
  }
});

// =======================================================
// Protected Bot Session CRUD APIs
// =======================================================
app.get('/api/supabase/sessions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.authUser!;
    if (user.isAdmin) {
      const requestedOwner = req.query.ownerId;
      if (requestedOwner === undefined) {
        const sessions = (await dbGetAllSessions()).map(applySessionDefaults);
        res.json({ success: true, sessions });
        return;
      }
      const validOwnerId = validateUserId(requestedOwner);
      if (!validOwnerId) {
        res.status(400).json({ error: 'Invalid ownerId parameter.' });
        return;
      }
      const sessions = (await dbGetSessions(validOwnerId)).map(applySessionDefaults);
      res.json({ success: true, sessions });
      return;
    }

    // Regular users are always strictly scoped to their verified session user ID
    const sessions = (await dbGetSessions(user.id)).map(applySessionDefaults);
    res.json({ success: true, sessions });
  } catch (err) {
    console.error('[REST] Get sessions error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({ error: err instanceof DatabaseReadError ? 'Database temporarily unavailable.' : 'Failed to retrieve sessions.' });
  }
});

app.post('/api/supabase/sessions/create', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const rawSession = req.body?.session;
  if (!rawSession || typeof rawSession !== 'object' || Array.isArray(rawSession)) {
    res.status(400).json({ error: 'Invalid session profile configuration payload.' });
    return;
  }

  const sessionId = validateSessionId(rawSession.id);
  if (!sessionId) {
    res.status(400).json({ error: 'Session ID must be 1-64 characters (letters, numbers, _, -).' });
    return;
  }

  const name = typeof rawSession.name === 'string' ? rawSession.name.trim() : '';
  if (!name || name.length > 80) {
    res.status(400).json({ error: 'Bot name must be 1-80 characters.' });
    return;
  }

  try {
    const existing = await dbGetSession(sessionId);
    if (existing) {
      res.status(409).json({ error: 'A bot profile with this ID already exists.' });
      return;
    }

    const sanitized = sanitizeSessionUpdateFields(rawSession) || {};
    const safeSession: BotSession = {
      id: sessionId,
      ownerId: req.authUser!.id, // Always derived from verified server session
      name,
      status: 'Disconnected',
      botMode: sanitized.botMode || 'all',
      botEnabled: sanitized.botEnabled ?? true,
      processFromMe: sanitized.processFromMe ?? true,
      delays: sanitized.delays || { ment: 10, leak: 30 },
      stats: { msgs: 0, replies: 0, cmds: 0, start: Date.now() },
      allowedGroups: sanitized.allowedGroups ?? null,
      responseTexts: sanitized.responseTexts || ['Hello! Message received — I will reply shortly.'],
      prefix: sanitized.prefix || '%',
      haterNames: sanitized.haterNames || [],
      owners: sanitized.owners || [],
      monitors: sanitized.monitors || [],
      blocked: sanitized.blocked || [],
      muted: sanitized.muted || [],
      mentUsers: sanitized.mentUsers || [],
      leakImages: sanitized.leakImages || [],
      createdAt: Date.now()
    };

    const saveResult = await createSessionClean(safeSession);
    if (!saveResult.ok || saveResult.skipped || saveResult.stale) {
      if (saveResult.reason === 'superseded_by_newer_version') {
        res.status(409).json({ error: 'A bot profile with this ID already exists.' });
        return;
      }
      if (saveResult.reason === 'deleting') {
        res.status(409).json({ error: 'This session ID is currently being deleted. Please retry shortly.' });
        return;
      }
      console.error('[REST] Create session persistence failed:', saveResult.reason || 'unknown');
      res.status(saveResult.reason === 'not_found' ? 404 : 503).json({
        error: 'Failed to persist session profile.',
        reason: saveResult.reason || 'persistence_failed'
      });
      return;
    }
    res.status(201).json({ success: true, session: safeSession });
  } catch (err) {
    console.error('[REST] Create session error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError ? 'Database temporarily unavailable.' : 'Failed to create session profile.'
    });
  }
});

app.post('/api/supabase/sessions/update', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.body?.sessionId);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid or missing sessionId parameter.' });
    return;
  }

  const sanitizedFields = sanitizeSessionUpdateFields(req.body?.fields);
  if (!sanitizedFields || Object.keys(sanitizedFields).length === 0) {
    res.status(400).json({ error: 'No valid update fields provided.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    if (sanitizedFields.delays) {
      sanitizedFields.delays = {
        ...(access.session.delays || { ment: 10, leak: 30 }),
        ...sanitizedFields.delays
      };
    }

    if (sanitizedFields.templateFiles) {
      sanitizedFields.templateFiles = {
        ...(access.session.templateFiles || {}),
        ...sanitizedFields.templateFiles
      };
    }

    const updateResult = await dbUpdateSessionFields(sessionId, sanitizedFields);
    if (!updateResult.ok || updateResult.skipped || updateResult.stale) {
      console.error('[REST] Update session persistence failed:', updateResult.reason || 'unknown');
      const status = updateResult.reason === 'not_found' ? 404 : updateResult.reason === 'deleting' ? 409 : 503;
      res.status(status).json({
        error: updateResult.reason === 'deleting'
          ? 'This session is currently being deleted.'
          : 'Failed to persist session update.',
        reason: updateResult.reason || 'persistence_failed'
      });
      return;
    }
    SessionManager.invalidateSessionCache(sessionId);
    res.json({ success: true });
  } catch (err) {
    console.error('[REST] Update session error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError ? 'Database temporarily unavailable.' : 'Failed to update session.'
    });
  }
});

app.post('/api/supabase/sessions/delete', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.body?.sessionId);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid or missing sessionId parameter.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    // Block new session work while the database performs its atomic deletion.
    // Keep the current runtime intact until persistence succeeds so a failed delete
    // can return 503 without silently disconnecting a still-persisted session.
    SessionManager.markDeleting(sessionId);
    try {
      const deleted = await dbDeleteSession(sessionId);
      if (!deleted) {
        console.error('[REST] Delete session persistence failed for:', sessionId);
        res.status(503).json({ error: 'Failed to persist session deletion.' });
        return;
      }

      // The DB lifecycle epoch has advanced; stale runtime writes are rejected.
      // Only now is it safe to tear down and remove the in-memory instance.
      SessionManager.removeInstance(sessionId, true);

      const clients = wssClients.get(sessionId);
      if (clients) {
        for (const ws of clients) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'error', status: 404, error: 'Session was deleted.' }));
            ws.close(1000, 'Session deleted');
          }
        }
        wssClients.delete(sessionId);
      }

      res.json({ success: true });
    } finally {
      SessionManager.unmarkDeleting(sessionId);
    }
  } catch (err) {
    console.error('[REST] Delete session error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError ? 'Database temporarily unavailable.' : 'Failed to delete session.'
    });
  }
});

app.get('/api/supabase/sessions/:id/logs', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.params.id);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const logs = await dbGetLogs(sessionId, 50);
    res.json({ success: true, logs });
  } catch (err) {
    console.error('[REST] Get logs error:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({ error: err instanceof DatabaseReadError ? 'Database temporarily unavailable.' : 'Failed to load logs.' });
  }
});

// =======================================================
// Protected Per-Session & Global Templates Management APIs (.txt)
// =======================================================
const TEMPLATES_BASE_DIR = path.resolve(process.cwd(), 'data');

function resolveTemplatePath(fileName: string): string | null {
  const validated = validateTemplateFileName(fileName);
  if (!validated) return null;
  const resolved = path.resolve(TEMPLATES_BASE_DIR, validated);
  if (!resolved.startsWith(TEMPLATES_BASE_DIR + path.sep)) return null;
  return resolved;
}

app.get('/api/sessions/:id/templates', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.params.id);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid sessionId parameter.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const { templates, customized } = resolveSessionTemplates(access.session);
    res.json({ success: true, sessionId, templates, customized });
  } catch (err) {
    console.error('[SessionTemplates] Read failed:', err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError
        ? 'Database temporarily unavailable.'
        : 'Failed to read session templates.'
    });
  }
});

app.post('/api/sessions/:id/templates/upload', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.params.id);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid sessionId parameter.' });
    return;
  }

  const fileName = validateTemplateFileName(req.body?.fileName);
  const rawContent = req.body?.content;
  if (!fileName || typeof rawContent !== 'string') {
    res.status(400).json({ error: 'Valid fileName and string content are required.' });
    return;
  }

  const normalizedContent = normalizeTemplateContent(rawContent);
  if (normalizedContent === null) {
    res.status(400).json({ error: 'Template content exceeds 512KB limit.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const saveResult = await setSessionTemplateFile(sessionId, fileName, normalizedContent);
    if (!saveResult.ok || saveResult.skipped || saveResult.stale) {
      const status = saveResult.reason === 'not_found' ? 404 : saveResult.reason === 'deleting' ? 409 : 503;
      res.status(status).json({
        error: saveResult.reason === 'deleting'
          ? 'This session is currently being deleted.'
          : 'Failed to save session template file.',
        reason: saveResult.reason || 'persistence_failed'
      });
      return;
    }

    SessionManager.invalidateSessionCache(sessionId);
    res.json({
      success: true,
      sessionId,
      fileName,
      content: normalizedContent,
      customized: true,
      message: `${fileName} saved for this session.`
    });
  } catch (err) {
    console.error(`[SessionTemplates] Write failed for ${sessionId}/${fileName}:`, err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError
        ? 'Database temporarily unavailable.'
        : 'Failed to save session template file.'
    });
  }
});

app.post('/api/sessions/:id/templates/delete', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res: Response) => {
  const sessionId = validateSessionId(req.params.id);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid sessionId parameter.' });
    return;
  }

  const fileName = validateTemplateFileName(req.body?.fileName);
  if (!fileName) {
    res.status(400).json({ error: 'Valid fileName is required.' });
    return;
  }

  try {
    const access = await verifySessionOwnership(req.authUser!, sessionId);
    if (!access.ok) {
      res.status(access.status).json({ error: access.error });
      return;
    }

    const deleteResult = await deleteSessionTemplateFile(sessionId, fileName);
    if (!deleteResult.ok || deleteResult.skipped || deleteResult.stale) {
      const status = deleteResult.reason === 'not_found' ? 404 : deleteResult.reason === 'deleting' ? 409 : 503;
      res.status(status).json({
        error: deleteResult.reason === 'deleting'
          ? 'This session is currently being deleted.'
          : 'Failed to reset session template file.',
        reason: deleteResult.reason || 'persistence_failed'
      });
      return;
    }

    SessionManager.invalidateSessionCache(sessionId);
    res.json({
      success: true,
      sessionId,
      fileName,
      content: readDefaultTemplateContent(fileName),
      customized: false,
      restoredDefault: true,
      message: `${fileName} reset to default.`
    });
  } catch (err) {
    console.error(`[SessionTemplates] Delete failed for ${sessionId}/${fileName}:`, err instanceof Error ? err.message : 'unknown');
    res.status(err instanceof DatabaseReadError ? 503 : 500).json({
      error: err instanceof DatabaseReadError
        ? 'Database temporarily unavailable.'
        : 'Failed to reset session template file.'
    });
  }
});

app.get('/api/templates', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  try {
    const response: Record<string, string> = {};
    for (const fileName of ALLOWED_TEMPLATE_FILES) {
      const filePath = resolveTemplatePath(fileName);
      if (filePath && fs.existsSync(filePath)) {
        response[fileName] = fs.readFileSync(filePath, 'utf-8');
      } else {
        response[fileName] = '';
      }
    }
    res.json({ success: true, templates: response });
  } catch (err) {
    console.error('[Templates] Read failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Failed to read templates.' });
  }
});

// Writing shared global template files requires admin role to prevent cross-tenant tampering
app.post('/api/templates/upload', requireAuth, requireCsrf, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const fileName = validateTemplateFileName(req.body?.fileName);
  const content = req.body?.content;

  if (!fileName || typeof content !== 'string') {
    res.status(400).json({ error: 'Valid fileName and string content are required.' });
    return;
  }
  const normalizedContent = normalizeTemplateContent(content);
  if (normalizedContent === null) {
    res.status(400).json({ error: 'Template content exceeds 512KB limit.' });
    return;
  }

  const targetPath = resolveTemplatePath(fileName);
  if (!targetPath) {
    res.status(400).json({ error: 'Invalid template file name.' });
    return;
  }

  try {
    if (!fs.existsSync(TEMPLATES_BASE_DIR)) {
      fs.mkdirSync(TEMPLATES_BASE_DIR, { recursive: true });
    }
    fs.writeFileSync(targetPath, normalizedContent, 'utf-8');
    res.json({ success: true, message: `${fileName} uploaded successfully.` });
  } catch (err) {
    console.error(`[Templates] Write failed for ${fileName}:`, err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Failed to save template file.' });
  }
});

// Unknown API route handler (avoid serving index.html for missing API endpoints)
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// =======================================================
// Authenticated WebSocket Upgrade & Subscriptions
// =======================================================
server.on('upgrade', async (req, socket, head) => {
  try {
    const authResult = await verifyWebSocketUpgrade(req);
    if (!authResult.ok) {
      socket.write(`HTTP/1.1 ${authResult.status} ${authResult.message}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wsAuthUsers.set(ws, authResult.user);
      wss.emit('connection', ws, req);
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
  const wsUser = wsAuthUsers.get(ws);
  if (!wsUser) {
    ws.close(1008, 'Unauthorized');
    return;
  }

  let currSessionId: string | null = null;

  ws.on('message', async (message) => {
    try {
      const raw = message.toString();
      if (raw.length > 4096) {
        ws.close(1009, 'Message too large');
        return;
      }

      const parsed = JSON.parse(raw);
      if (parsed.type === 'subscribe') {
        const sessionId = validateSessionId(parsed.sessionId);
        if (!sessionId) {
          ws.send(JSON.stringify({ type: 'error', error: 'Invalid sessionId.' }));
          ws.close(1008, 'Invalid sessionId');
          return;
        }

        const access = await verifySessionOwnership(wsUser, sessionId);
        if (!access.ok) {
          ws.send(JSON.stringify({ type: 'error', status: access.status, error: access.error }));
          if (access.status === 503) {
            ws.close(1013, 'Service temporarily unavailable');
          } else {
            ws.close(1008, 'Unauthorized subscription');
          }
          return;
        }

        if (currSessionId && currSessionId !== sessionId) {
          removeSocketFromSession(ws, currSessionId);
        }

        currSessionId = sessionId;
        let clients = wssClients.get(currSessionId);
        if (!clients) {
          clients = new Set();
          wssClients.set(currSessionId, clients);
        }
        clients.add(ws);

        // Send immediate live state if instance is running
        const inst = SessionManager.getInstance(currSessionId);
        if (inst) {
          ws.send(JSON.stringify({
            type: 'status',
            data: inst.isConnected ? 'Connected' : (inst.isConnecting ? 'Connecting' : inst.lastStatus),
            error: inst.lastError,
            qr: inst.qrCode,
            pairing: inst.pairingCode
          }));
        }
      }
    } catch {
      ws.send(JSON.stringify({ type: 'error', error: 'Malformed WebSocket message.' }));
    }
  });

  ws.on('close', () => {
    removeSocketFromSession(ws, currSessionId);
    currSessionId = null;
  });

  ws.on('error', () => {
    removeSocketFromSession(ws, currSessionId);
    currSessionId = null;
  });
});

// Self Keep-Alive / Auto Ping loop (Every 5 minutes to maintain WebSockets and avoid cold starts)
function startAutoPingDaemon() {
  let hostUrl = (process.env.APP_URL || 'http://localhost:3000/api/health').trim();
  if (hostUrl && !hostUrl.includes('://')) {
    hostUrl = 'https://' + hostUrl;
  }
  try {
    const parsed = new URL(hostUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      console.warn('[SYS] Skipping auto-ping loop: APP_URL must use http or https.');
      return;
    }
    if (parsed.pathname === '/') {
      hostUrl = new URL('/api/health', parsed).toString();
    } else {
      hostUrl = parsed.toString();
    }
  } catch {
    console.warn('[SYS] Skipping auto-ping loop: invalid APP_URL.');
    return;
  }
  console.log(`[SYS] Initializing auto-ping warm loop targeting: ${hostUrl}`);

  const pingInterval = setInterval(async () => {
    try {
      const response = await fetch(hostUrl);
      if (!response.ok) {
        console.warn(`[SYS] Self-ping returned status: ${response.status}`);
      }
    } catch (err: any) {
      console.warn(`[SYS] Warm loop ping returned error: ${err.message}`);
    }
  }, 5 * 60 * 1000);
  pingInterval.unref?.();
}

// Global error handler — never leak stack traces or internal errors to clients
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  console.error('[SYS] Unhandled Express error:', err instanceof Error ? err.message : 'unknown');
  if (!res.headersSent) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

// Integrate Vite's developer mode SPA proxying or Production builds
async function startServer() {
  validateAuthConfig();
  await initDb();
  await bootstrapAdminFromEnv();

  const runRetentionSweep = async () => {
    const now = Date.now();
    try {
      const sessions = await dbGetAllSessions();
      for (const session of sessions) {
        if (session.status !== 'Disconnected' || typeof session.cleanupAfter !== 'number' || session.cleanupAfter > now) continue;
        SessionManager.markDeleting(session.id);
        try {
          const deleted = await dbDeleteSession(session.id, session.cleanupAfter);
          if (deleted) {
            SessionManager.removeInstance(session.id, true);
            console.log(`[RETENTION] Permanently removed expired disconnected session: ${session.id}`);
          }
        } finally {
          SessionManager.unmarkDeleting(session.id);
        }
      }
      await pruneSessionLogs(now);
    } catch (err) {
      console.error('[RETENTION] Cleanup sweep failed; eligible records will be retried:', err instanceof Error ? err.message : 'unknown');
    }
  };
  await runRetentionSweep();
  const retentionTimer = setInterval(() => { void runRetentionSweep(); }, 5 * 60 * 1000);
  retentionTimer.unref?.();

  SessionManager.registerGlobalBinder((sessionId, inst) => {
    bindBotEvents(sessionId, inst);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    let distPath = path.join(process.cwd(), 'dist');
    if (fs.existsSync(path.join(_dirname, 'index.html'))) {
      distPath = _dirname;
    } else if (fs.existsSync(path.join(_dirname, 'dist', 'index.html'))) {
      distPath = path.join(_dirname, 'dist');
    }
    console.log(`[SYS] Serving production static files from: ${distPath}`);
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`=========================================`);
    console.log(`  Fullstack WhatsApp Dashboard Active!`);
    console.log(`  Url: http://localhost:${PORT}`);
    console.log(`  Targeting PORT 3000 ingress channel.`);
    console.log(`  Current Process PID: ${process.pid}`);
    console.log(`=========================================`);

    startAutoPingDaemon();
    autoStartActiveSessions();
  });
}

const cleanShutdown = () => {
  if (autoStartRetryTimer) {
    clearTimeout(autoStartRetryTimer);
    autoStartRetryTimer = null;
  }
  console.log('[SYS] Shutting down Express server. Purging bot resources...');
  SessionManager.shutdownAll();
  process.exit(0);
};
process.on('SIGINT', cleanShutdown);
process.on('SIGTERM', cleanShutdown);

startServer().catch(err => {
  console.error('[SYS] Fatal server bootstrap crash:', err instanceof Error ? err.message : 'unknown');
  process.exit(1);
});
