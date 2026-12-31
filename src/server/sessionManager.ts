import pkgBaileys, {
  DisconnectReason,
  Browsers,
  DEFAULT_CONNECTION_CONFIG,
  fetchLatestBaileysVersion,
  delay,
  isJidGroup,
  jidNormalizedUser,
  getContentType,
  makeCacheableSignalKeyStore,
  AuthenticationCreds,
  BufferJSON,
  proto,
  initAuthCreds
} from '@whiskeysockets/baileys';

// Robust dual ESM/CommonJS module interop resolution
const makeWASocket = typeof (pkgBaileys as any).default === 'function'
  ? (pkgBaileys as any).default
  : (typeof pkgBaileys === 'function' ? pkgBaileys : (pkgBaileys as any).makeWASocket || pkgBaileys);
import pino from 'pino';
import {
  getSession,
  saveSession,
  updateSessionFields,
  wipeSessionTempData as dbWipeSessionTempData,
  appendSessionTempText,
  updateSessionTemplateLines,
  getBaileysCreds,
  saveBaileysCreds,
  getBaileysKey,
  saveBaileysKey,
  deleteBaileysKey,
  clearBaileysKeys,
  addLog as dbAddLog,
  getLogs as dbGetLogs,
  getAllActiveSessions,
  getSessionLifecycleEpoch,
  isSessionDeleting
} from './db.js';
import {
  CUSTOM_PAIRING_CODE,
  SessionIdentityStore,
  extractUserPart,
  extractMentionedJids,
  extractQuotedParticipant,
  isOwnerIdentity,
  normalizeJid,
  normalizePhoneNumber,
  resolveLpcTargets
} from './identity.js';
import {
  BRANDING_ARTWORK_PATHS,
  formatHelpMessage,
  formatMenuMessage,
  formatNodePairingCard,
  formatPingCard,
  formatStatsMessage,
  formatUnknownCommandMessage
} from './botFormatter.js';
import { checkBanStatus, formatBanCheckReport, normalizeBanCheckNumber } from './banChecker.js';
import { handlePingCommand } from '../../lib/ping/index.js';
import { handleStatsCommand } from '../../lib/stats/index.js';

// Local DB wrapper matching existing session/log helper signatures
const db = {};
const doc = (dbRef: any, col: string, ...idParts: string[]) => {
  return { col, id: idParts.join('_') };
};
const collection = (dbRef: any, ...paths: string[]) => {
  return { col: paths.join('_') };
};

const getDoc = async (docRef: any) => {
  if (docRef.col === 'sessions') {
    const session = await getSession(docRef.id);
    return {
      exists: () => !!session,
      data: () => session
    };
  }
  return { exists: () => false, data: () => null };
};

const updateDoc = async (
  docRef: any,
  fields: any,
  expectedLifecycleEpoch?: number,
  extraShouldCommit?: () => boolean
) => {
  if (docRef.col === 'sessions') {
    if (SessionManager.isDeleting(docRef.id) || isSessionDeleting(docRef.id)) {
      return;
    }
    const resolvedFields: any = {};
    for (const key in fields) {
      if (key.includes('.')) {
        const parts = key.split('.');
        const parentKey = parts[0];
        const childKey = parts[1];
        const currentSession = await getSession(docRef.id);
        const currentParentObj = currentSession ? (currentSession as any)[parentKey] || {} : {};
        resolvedFields[parentKey] = {
          ...currentParentObj,
          [childKey]: fields[key]
        };
      } else {
        resolvedFields[key] = fields[key];
      }
    }
    const res = await updateSessionFields(docRef.id, resolvedFields, {
      expectedLifecycleEpoch,
      shouldCommit: () =>
        !SessionManager.isDeleting(docRef.id)
        && !isSessionDeleting(docRef.id)
        && (!extraShouldCommit || extraShouldCommit())
    });
    if (res.ok) {
      SessionManager.invalidateSessionCache(docRef.id);
    }
    return res;
  }
  return undefined;
};

const addDoc = async (colRef: any, data: any, expectedLifecycleEpoch?: number) => {
  const parts = colRef.col.split('_');
  if (parts[0] === 'sessions' && parts[2] === 'logs') {
    const sessionId = parts[1];
    await dbAddLog(sessionId, data, expectedLifecycleEpoch);
  }
};
import { BotSession, LogEntry, LeakImage, TemplateFileName } from '../types.js';
import fs from 'fs';
import path from 'path';

// Core Directory and Data file Initializers
const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const HATER_FILE_PATH = path.join(DATA_DIR, 'hater.txt');
const LPC_FILE_PATH = path.join(DATA_DIR, 'lpc.txt');
const MON_FILE_PATH = path.join(DATA_DIR, 'mon.txt');
const MENT_FILE_PATH = path.join(DATA_DIR, 'ment.txt');
const HTR_FILE_PATH = path.join(DATA_DIR, 'htr.txt');

function ensureDataFiles() {
  if (!fs.existsSync(HATER_FILE_PATH)) {
    fs.writeFileSync(HATER_FILE_PATH, [
      "Status check from Haxtanx-Loader V1.2.",
      "Reminder: stay active and check updates.",
      "Broadcast template line ready.",
      "Default safe message template active.",
      "Customize these lines per session from the dashboard."
    ].join('\n') + '\n', 'utf-8');
  }
  if (!fs.existsSync(LPC_FILE_PATH)) {
    fs.writeFileSync(LPC_FILE_PATH, [
      "Hey, quick check-in!",
      "Hope your day is going well.",
      "Just sending a quick ping from Haxtanx-Loader.",
      "Let me know when you're free.",
      "Checking in — all systems online!"
    ].join('\n') + '\n', 'utf-8');
  }
  if (!fs.existsSync(MON_FILE_PATH)) {
    fs.writeFileSync(MON_FILE_PATH, [
      "Thanks for your message — I'll check in shortly.",
      "Got your update, appreciate the heads-up!",
      "Message received via Haxtanx-Loader monitor."
    ].join('\n') + '\n', 'utf-8');
  }
  if (!fs.existsSync(MENT_FILE_PATH)) {
    fs.writeFileSync(MENT_FILE_PATH, [
      "Quick mention from Haxtanx-Loader!",
      "Please check the latest update when you can.",
      "Heads up — new activity in this chat."
    ].join('\n') + '\n', 'utf-8');
  }
  if (!fs.existsSync(HTR_FILE_PATH)) {
    fs.writeFileSync(HTR_FILE_PATH, [
      "Message received and noted.",
      "Auto-reply active for this session.",
      "Thanks for reaching out — response logged.",
      "Haxtanx-Loader safe responder template active."
    ].join('\n') + '\n', 'utf-8');
  }
}
ensureDataFiles();

export const TEMPLATE_FILE_NAMES: readonly TemplateFileName[] = [
  'hater.txt',
  'lpc.txt',
  'mon.txt',
  'ment.txt',
  'htr.txt'
];

const DEFAULT_TEMPLATE_PATHS: Record<TemplateFileName, string> = {
  'hater.txt': HATER_FILE_PATH,
  'lpc.txt': LPC_FILE_PATH,
  'mon.txt': MON_FILE_PATH,
  'ment.txt': MENT_FILE_PATH,
  'htr.txt': HTR_FILE_PATH
};

// Helper to pick randomly from a text file cleanly
function readLinesFromFile(filePath: string): string[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    return fs.readFileSync(filePath, 'utf-8')
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0);
  } catch (err) {
    console.error(`Failed to read file ${filePath}:`, err);
    return [];
  }
}

export function readDefaultTemplateContent(fileName: TemplateFileName): string {
  const filePath = DEFAULT_TEMPLATE_PATHS[fileName];
  try {
    if (!filePath || !fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf-8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  } catch (err) {
    console.error(`Failed to read default template ${fileName}:`, err);
    return '';
  }
}

export function readDefaultTemplateLines(fileName: TemplateFileName): string[] {
  const filePath = DEFAULT_TEMPLATE_PATHS[fileName];
  return filePath ? readLinesFromFile(filePath) : [];
}

/**
 * Reads template lines for a specific session.
 * If the session defines an explicit override (even an empty string), that override
 * is honored without falling back to the global default file.
 */
export function readSessionTemplateLines(
  config: BotSession | null | undefined,
  fileName: TemplateFileName
): string[] {
  const overrides = config?.templateFiles;
  if (
    overrides
    && typeof overrides === 'object'
    && Object.prototype.hasOwnProperty.call(overrides, fileName)
    && typeof overrides[fileName] === 'string'
  ) {
    return String(overrides[fileName])
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0);
  }
  return readDefaultTemplateLines(fileName);
}

/**
 * Resolves the effective content for all allowed template files of a session
 * along with per-file customization flags.
 */
export function resolveSessionTemplates(
  config: BotSession | null | undefined
): {
  templates: Record<TemplateFileName, string>;
  customized: Record<TemplateFileName, boolean>;
} {
  const overrides = config?.templateFiles && typeof config.templateFiles === 'object'
    ? config.templateFiles
    : {};
  const templates = {} as Record<TemplateFileName, string>;
  const customized = {} as Record<TemplateFileName, boolean>;
  for (const fileName of TEMPLATE_FILE_NAMES) {
    const isCustom = Object.prototype.hasOwnProperty.call(overrides, fileName)
      && typeof overrides[fileName] === 'string';
    customized[fileName] = isCustom;
    templates[fileName] = isCustom
      ? String(overrides[fileName]).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      : readDefaultTemplateContent(fileName);
  }
  return { templates, customized };
}

// Generate stylized random watermarks
const WATERMARKS = [
  "> 𝙃𝘼𝙓𝙏𝘼𝙉𝙓 𝙇𝙊𝘼𝘿𝙀𝙍 V1.2 ⚡",
  "> 𝙋𝙊𝙒𝙀𝙍𝙀𝘿 𝘽𝙔 𝙃𝘼𝙓𝙏𝘼𝙉𝙓-𝙇𝙊𝘼𝘿𝙀𝙍 👑",
  "> 𝙃𝘼𝙓𝙏𝘼𝙉𝙓 • 𝙎𝘼𝙁𝙀 𝙏𝙀𝙈𝙋𝙇𝘼𝙏𝙀 ✧",
  "> 𝙃𝘼𝙓𝙏𝘼𝙉𝙓 𝙇𝙊𝘼𝘿𝙀𝙍 V1.2 𝘽𝙔 𝘿𝘼𝘿𝘿𝙔 𝙃𝘼𝙈𝙕𝘼 ⋆༺𓆩☠︎︎𓆪༻⋆",
  "> 𝙋𝙊𝙒𝙀𝙍𝙀𝘿 𝘽𝙔 𝙏𝙃𝙐𝙉𝘿𝙀𝙍 ⚡"
];
function getRandomWatermark(): string {
  return WATERMARKS[Math.floor(Math.random() * WATERMARKS.length)];
}

// Console Colors
const C = {
  reset: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m', white: '\x1b[37m', bold: '\x1b[1m'
};

const mainOwnerLids = new Set([
  "95757034106967",
  "255972165587106",
  "35296074793098",
  "73092391006395",
  "271098906181802",
  "129966347935879",
  "86909300805641",
  "197955697033262",
  "199557753389081"
]);

// Bounded safety limits for one-time user-initiated LPC mentions
const MAX_LPC_TARGETS_PER_CALL = 5;
const LPC_COOLDOWN_MS = 30_000;
const LPC_WINDOW_MS = 10 * 60 * 1000;
const LPC_MAX_PER_WINDOW = 10;

// Helper to consistently apply Phase 3 defaults without overriding explicit user values
export function applySessionDefaults(session: BotSession): BotSession {
  return {
    ...session,
    processFromMe: typeof session.processFromMe === 'boolean' ? session.processFromMe : true,
    alwaysOnline: typeof session.alwaysOnline === 'boolean' ? session.alwaysOnline : false,
    readReceipts: typeof session.readReceipts === 'boolean' ? session.readReceipts : true,
    autoRead: typeof session.autoRead === 'boolean' ? session.autoRead : false,
    owners: Array.isArray(session.owners) ? session.owners : [],
    monitors: Array.isArray(session.monitors) ? session.monitors : [],
    blocked: Array.isArray(session.blocked) ? session.blocked : [],
    muted: Array.isArray(session.muted) ? session.muted : [],
    mentUsers: Array.isArray(session.mentUsers) ? session.mentUsers : [],
    leakImages: Array.isArray(session.leakImages) ? session.leakImages : [],
    responseTexts: Array.isArray(session.responseTexts) ? session.responseTexts : [],
    tempTexts: Array.isArray(session.tempTexts) ? session.tempTexts : [],
    stats: session.stats || { msgs: 0, replies: 0, cmds: 0, start: Date.now() },
    delays: session.delays || { ment: 10, leak: 30 }
  };
}

// Cached WA Web version lookup (6h TTL) with bundled Baileys fallback
let cachedWaVersion: { version: [number, number, number]; fetchedAt: number } | null = null;
const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

async function getBaileysVersionCached(): Promise<[number, number, number]> {
  const now = Date.now();
  if (cachedWaVersion && now - cachedWaVersion.fetchedAt < WA_VERSION_CACHE_TTL_MS) {
    return cachedWaVersion.version;
  }
  try {
    const res = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('version fetch timeout')), 6000))
    ]);
    if (Array.isArray(res?.version) && res.version.length === 3) {
      cachedWaVersion = { version: res.version as [number, number, number], fetchedAt: now };
      return cachedWaVersion.version;
    }
  } catch {
    // Fall back to cached or bundled Baileys default version
  }
  if (cachedWaVersion) return cachedWaVersion.version;
  return (DEFAULT_CONNECTION_CONFIG?.version as [number, number, number]) || [2, 3000, 1060042243];
}

// BufferJSON revival without extra stringify roundtrip when input is already a serialized string
function reviveAuthObject(raw: any): any {
  if (raw === null || raw === undefined) return raw;
  const serialized = typeof raw === 'string' ? raw : JSON.stringify(raw);
  return JSON.parse(serialized, BufferJSON.reviver);
}

function serializeAuthObject(obj: any): any {
  return JSON.parse(JSON.stringify(obj, BufferJSON.replacer));
}

// Custom Database-backed Auth State
async function useDatabaseAuthState(sessionId: string, lifecycleEpoch: number) {
  let creds: AuthenticationCreds;
  const rawData = await getBaileysCreds(sessionId);
  if (rawData) {
    creds = reviveAuthObject(rawData);
  } else {
    creds = initAuthCreds();
    await saveBaileysCreds(sessionId, serializeAuthObject(creds), lifecycleEpoch);
  }

  const keys = {
    get: async (type: string, ids: string[]) => {
      const data: { [key: string]: any } = {};
      await Promise.all(
        ids.map(async (id) => {
          const keyId = `${type}_${id}`;
          const valRaw = await getBaileysKey(sessionId, keyId);
          if (valRaw !== null && valRaw !== undefined) {
            let val = reviveAuthObject(valRaw);
            if (type === 'app-state-sync-key' && val) {
              val = proto.Message.AppStateSyncKeyData.fromObject(val);
            }
            data[id] = val;
          }
        })
      );
      return data;
    },
    set: async (data: any) => {
      // Sequential writes stop on the first persistence error so callers can detect incomplete auth state.
      for (const type in data) {
        for (const id in data[type]) {
          const value = data[type][id];
          const keyId = `${type}_${id}`;
          if (value === null) {
            await deleteBaileysKey(sessionId, keyId, lifecycleEpoch);
          } else {
            await saveBaileysKey(sessionId, keyId, serializeAuthObject(value), lifecycleEpoch);
          }
        }
      }
    }
  };

  let credsSaveQueue: Promise<void> = Promise.resolve();
  const saveCreds = () => {
    const snapshot = serializeAuthObject(creds);
    const write = credsSaveQueue.then(() => saveBaileysCreds(sessionId, snapshot, lifecycleEpoch));
    credsSaveQueue = write.catch(() => {});
    return write;
  };

  return {
    state: {
      creds,
      keys: makeCacheableSignalKeyStore(keys, pino({ level: 'silent' }))
    },
    saveCreds
  };
}

export class WhatsAppBotInstance {
  public sessionId: string;
  public sock: any = null;
  public qrCode: string | null = null;
  public pairingCode: string | null = null;
  public isConnected = false;
  public isConnecting = false;
  public lastStatus: BotSession['status'] = 'Disconnected';
  public lastError: string | undefined = undefined;
  public readonly identityStore = new SessionIdentityStore();

  private reconnectTimer: NodeJS.Timeout | null = null;
  private connectGeneration = 0;
  private readonly lifecycleEpoch: number;
  private pendingPairPhone: string | null = null;
  private pairingRequestedForPhone: string | null = null;
  private pairingInFlight: { generation: number; socket: any; phone: string; promise: Promise<string | null> } | null = null;
  private isLoggedOut = false;

  // In-memory session config cache + epoch tracking + batched stats flush
  private cachedConfig: BotSession | null = null;
  private configCachedAt = 0;
  private configEpoch = 0;
  private readonly configCacheTtlMs = 15_000;
  private statsDirty = false;
  private statsFlushTimer: NodeJS.Timeout | null = null;

  // Message deduplication, self-echo prevention & connecting->connected transition queue
  private processedMsgIds = new Map<string, number>();
  private sentMsgIds = new Set<string>();
  private pendingMessages: any[] = [];
  private readonly maxPendingMessages = 100;
  private readonly maxDedupEntries = 500;
  private readonly dedupTtlMs = 5 * 60 * 1000;

  // Exponential backoff and recovery state
  private reconnectAttempts = 0;
  private haxChatJid: string | null = null;

  // Local active loop state timers (per-chat Maps prevent overwritten/leaked intervals)
  private leakIntervals = new Map<string, NodeJS.Timeout>();
  private mentIntervals = new Map<string, NodeJS.Timeout>();
  private leakChats = new Set<string>();
  private mentChats = new Set<string>();
  private leakLoopGeneration = 0;
  private mentLoopGeneration = 0;

  // Custom Hater spamming loop state
  private isHaxRunning = false;
  private haxTimer: NodeJS.Timeout | null = null;

  // Bounded one-time LPC mention state & rate limits (no repeating/flooding timers)
  private lpcLastSentByChat = new Map<string, number>();
  private lpcCallTimestamps: number[] = [];
  private lpcAbortController: AbortController | null = null;
  private lpcActiveChatJid: string | null = null;
  private lpcFooterCounts = new Map<string, number>();
  private haxFooterCounts = new Map<string, number>();
  private tempFooterCounts = new Map<string, number>();
  // HX custom-message loop: bounded to five sends; delay is configurable per session.
  private hxTimer: NodeJS.Timeout | null = null;
  private hxActive = false;
  private hxChatJid: string | null = null;
  private hxGeneration = 0;
  private hxCooldownUntil = new Map<string, number>();

  // Temp Spammer active state timers mapped by Chat Jid
  private tempIntervals = new Map<string, NodeJS.Timeout>();
  private tempLoopGeneration = 0;

  // Alternate the local Zoro/Yuji artwork used by command responses.
  private lastCommandImageIndex = -1;

  // Event Callbacks (primary WS callbacks + optional one-shot pairing listener for addbot)
  private onQRCallback: ((qr: string) => void) | null = null;
  private onPairingCallback: ((code: string) => void) | null = null;
  private oncePairingCallback: ((code: string) => void) | null = null;
  private onStatusCallback: ((status: BotSession['status'], err?: string) => void) | null = null;
  private onLogCallback: ((log: LogEntry) => void) | null = null;

  // Track attached socket listeners for exact single attachment and clean teardown
  private attachedListeners: Array<{ event: string; handler: (...args: any[]) => void }> = [];

  constructor(sessionId: string) {
    this.sessionId = sessionId;
    this.lifecycleEpoch = getSessionLifecycleEpoch(sessionId);
  }

  public invalidateConfigCache(): void {
    this.configEpoch++;
    this.cachedConfig = null;
    this.configCachedAt = 0;
  }

  public async getSessionConfig(forceRefresh = false): Promise<BotSession | null> {
    const now = Date.now();
    if (!forceRefresh && this.cachedConfig && now - this.configCachedAt < this.configCacheTtlMs) {
      return this.cachedConfig;
    }
    const readEpoch = this.configEpoch;
    const raw = await getSession(this.sessionId);
    if (!raw) {
      if (this.configEpoch === readEpoch) {
        this.cachedConfig = null;
        this.configCachedAt = 0;
      }
      return null;
    }
    const normalized = applySessionDefaults(raw);
    if (this.configEpoch === readEpoch) {
      this.cachedConfig = normalized;
      this.configCachedAt = Date.now();
    }
    return normalized;
  }

  private isLifecycleBlocked(): boolean {
    return SessionManager.isDeleting(this.sessionId) || isSessionDeleting(this.sessionId);
  }

  private canCommitForGeneration(targetGeneration: number): boolean {
    return targetGeneration === this.connectGeneration && !this.isLifecycleBlocked();
  }

  private async updateConfigFields(
    fields: Partial<BotSession>,
    expectedGeneration?: number
  ): Promise<BotSession | null> {
    const targetGeneration = expectedGeneration ?? this.connectGeneration;
    const shouldCommit = () => this.canCommitForGeneration(targetGeneration);

    if (!shouldCommit()) {
      return null;
    }

    const startEpoch = this.configEpoch;
    const cacheWarm = this.cachedConfig && Date.now() - this.configCachedAt < this.configCacheTtlMs;
    const rawCurrent = cacheWarm ? this.cachedConfig : await getSession(this.sessionId);
    const current = rawCurrent ? applySessionDefaults(rawCurrent) : null;
    if (!current || !shouldCommit()) {
      return null;
    }

    const merged: BotSession = applySessionDefaults({
      ...current,
      ...fields,
      stats: fields.stats ? { ...current.stats, ...fields.stats } : current.stats,
      delays: fields.delays ? { ...current.delays, ...fields.delays } : current.delays
    });

    const saveResult = await saveSession(merged, {
      shouldCommit,
      expectedLifecycleEpoch: this.lifecycleEpoch
    });
    if (!saveResult.ok || saveResult.skipped || saveResult.stale) {
      if (!saveResult.skipped && !saveResult.stale) {
        console.warn(`[Session ${this.sessionId}] Failed to persist config update (${saveResult.reason || 'unknown'}). Cache left unchanged.`);
      }
      return null;
    }

    if (shouldCommit() && this.configEpoch === startEpoch) {
      this.cachedConfig = merged;
      this.configCachedAt = Date.now();
      this.configEpoch++;
    }
    return merged;
  }

  private markStatsDirty(): void {
    this.statsDirty = true;
    if (this.statsFlushTimer) return;
    this.statsFlushTimer = setTimeout(() => {
      this.statsFlushTimer = null;
      this.flushStats().catch(() => {});
    }, 5000);
    this.statsFlushTimer.unref?.();
  }

  private async flushStats(): Promise<void> {
    if (!this.statsDirty || !this.cachedConfig) return;
    const targetGeneration = this.connectGeneration;
    const shouldCommit = () => this.canCommitForGeneration(targetGeneration);
    if (!shouldCommit()) return;
    const statsSnapshot = { ...this.cachedConfig.stats };
    this.statsDirty = false;
    const res = await updateSessionFields(
      this.sessionId,
      { stats: statsSnapshot },
      {
        shouldCommit,
        expectedLifecycleEpoch: this.lifecycleEpoch
      }
    ).catch(() => ({ ok: false, skipped: false, stale: false, committed: false, reason: 'db_error' as const }));
    if (!res.ok && !res.skipped && !res.stale && shouldCommit()) {
      this.statsDirty = true;
    }
  }

  private recordSentMessageId(sent: any): void {
    const id = sent?.key?.id;
    if (typeof id === 'string' && id) {
      this.sentMsgIds.add(id);
      if (this.sentMsgIds.size > this.maxDedupEntries) {
        const first = this.sentMsgIds.values().next().value;
        if (first) this.sentMsgIds.delete(first);
      }
    }
  }

  private isDuplicateMessage(msgId?: string | null): boolean {
    if (!msgId) return false;
    const now = Date.now();
    const prev = this.processedMsgIds.get(msgId);
    if (prev && now - prev < this.dedupTtlMs) {
      return true;
    }
    this.processedMsgIds.set(msgId, now);
    if (this.processedMsgIds.size > this.maxDedupEntries) {
      for (const [k, ts] of this.processedMsgIds) {
        if (now - ts >= this.dedupTtlMs || this.processedMsgIds.size > this.maxDedupEntries) {
          this.processedMsgIds.delete(k);
        }
        if (this.processedMsgIds.size <= this.maxDedupEntries) break;
      }
    }
    return false;
  }

  private attachSocketListener(sock: any, event: string, handler: (...args: any[]) => void): void {
    sock.ev.on(event, handler);
    this.attachedListeners.push({ event, handler });
  }

  private detachSocketListeners(): void {
    if (this.sock?.ev) {
      for (const { event, handler } of this.attachedListeners) {
        try {
          if (typeof this.sock.ev.off === 'function') {
            this.sock.ev.off(event, handler);
          } else {
            this.sock.ev.removeAllListeners(event);
          }
        } catch {
          // Ignore teardown listener errors
        }
      }
    }
    this.attachedListeners = [];
  }

  private async sendSafe(chatJid: string, content: any, options?: any): Promise<any> {
    if (!this.sock) return null;
    const sent = await this.sock.sendMessage(chatJid, content, options);
    this.recordSentMessageId(sent);
    return sent;
  }

  private formatPairingError(err: any): string {
    const statusCode = err?.output?.statusCode || err?.data;
    const msg = String(err?.message || 'Unknown pairing error');
    if (statusCode === 429 || /rate[- ]?overlimit|too many/i.test(msg)) {
      return 'WhatsApp rate-limited pairing requests. Please wait a few minutes and try again.';
    }
    if (/bad[- ]?request|invalid/i.test(msg)) {
      return 'WhatsApp rejected the pairing request. Verify the phone number includes the country code.';
    }
    if (/connection closed|not open|disconnected/i.test(msg)) {
      return 'Connection closed before pairing code could be issued. Please retry.';
    }
    return `Pairing activation failed: ${msg}`;
  }

  private emitStatus(status: BotSession['status'], err?: string): void {
    this.lastStatus = status;
    this.lastError = err;
    if (this.onStatusCallback) {
      this.onStatusCallback(status, err);
    }
  }

  private emitPairingCode(code: string): void {
    if (this.onPairingCallback) {
      this.onPairingCallback(code);
    }
    if (this.oncePairingCallback) {
      const cb = this.oncePairingCallback;
      this.oncePairingCallback = null;
      try {
        cb(code);
      } catch {
        // Isolate one-shot pairing listener errors
      }
    }
  }

  private async requestCustomPairingCode(phone: string, generation: number): Promise<string | null> {
    const requestSocket = this.sock;
    if (generation !== this.connectGeneration || !requestSocket) return null;

    const cleanPhone = normalizePhoneNumber(phone);
    if (!cleanPhone) {
      await this.addLog('error', 'Invalid phone number provided for pairing. Use 7-15 digits with country code.');
      if (generation === this.connectGeneration && this.sock === requestSocket) {
        this.emitStatus('Error', 'Invalid phone number for pairing.');
      }
      return null;
    }

    if (this.pairingRequestedForPhone === cleanPhone && this.pairingCode) {
      return this.pairingCode;
    }

    const inFlight = this.pairingInFlight;
    if (
      inFlight &&
      inFlight.generation === generation &&
      inFlight.socket === requestSocket &&
      inFlight.phone === cleanPhone
    ) {
      return inFlight.promise;
    }

    this.pairingRequestedForPhone = cleanPhone;
    const requestEntry = {
      generation,
      socket: requestSocket,
      phone: cleanPhone,
      promise: Promise.resolve(null) as Promise<string | null>
    };

    requestEntry.promise = (async (): Promise<string | null> => {
      const isCurrentRequest = () =>
        generation === this.connectGeneration && this.sock === requestSocket;

      try {
        await this.addLog('sys', `Requesting custom pairing code (${CUSTOM_PAIRING_CODE}) for +${cleanPhone}...`);
        // Logging is asynchronous: the connection may have been replaced while it was pending.
        if (!isCurrentRequest()) return null;

        const code = await requestSocket.requestPairingCode(cleanPhone, CUSTOM_PAIRING_CODE);
        if (!isCurrentRequest()) return null;

        this.pairingCode = code || CUSTOM_PAIRING_CODE;
        this.emitPairingCode(this.pairingCode);
        await this.addLog('success', `Pairing code ready: ${this.pairingCode}. Enter it in WhatsApp > Linked Devices (waiting for phone confirmation).`);
        return isCurrentRequest() ? this.pairingCode : null;
      } catch (err: any) {
        if (isCurrentRequest()) {
          if (this.pairingRequestedForPhone === cleanPhone) {
            this.pairingRequestedForPhone = null;
          }
          const friendly = this.formatPairingError(err);
          await this.addLog('error', friendly);
          if (isCurrentRequest()) this.emitStatus('Error', friendly);
        }
        return null;
      } finally {
        // An older generation must never clear a newer generation's request slot.
        if (this.pairingInFlight === requestEntry) {
          this.pairingInFlight = null;
        }
      }
    })();

    this.pairingInFlight = requestEntry;
    return requestEntry.promise;
  }

  private async registerConnectedOwner(
    botJid: string | null,
    botLid: string | null,
    expectedGeneration?: number
  ): Promise<string> {
    const targetGeneration = expectedGeneration ?? this.connectGeneration;
    const shouldCommit = () => this.canCommitForGeneration(targetGeneration);
    const botNum = botJid ? extractUserPart(botJid) : '';
    if (botJid && botLid) {
      this.identityStore.recordPair(botJid, botLid, this.sock);
    }

    const current = await this.getSessionConfig(true);
    if (!shouldCommit()) return botNum;

    if (current) {
      const nextOwners = Array.isArray(current.owners) ? [...current.owners] : [];
      if (botNum) {
        const alreadyListed = nextOwners.some(o => this.identityStore.areSameIdentity(o, botNum));
        if (!alreadyListed) {
          nextOwners.push(botNum);
        }
      }
      await this.updateConfigFields({
        status: 'Connected',
        phoneNumber: botNum || current.phoneNumber,
        owners: nextOwners,
        errorReason: undefined,
        stats: { ...current.stats, start: Date.now() }
      }, targetGeneration);
    } else {
      await updateSessionFields(this.sessionId, {
        status: 'Connected',
        phoneNumber: botNum,
        errorReason: undefined
      }, { shouldCommit, expectedLifecycleEpoch: this.lifecycleEpoch }).catch(() => {});
    }

    return botNum;
  }

  private async flushPendingMessages(generation: number): Promise<void> {
    if (this.pendingMessages.length === 0) return;
    const queued = this.pendingMessages.splice(0, this.pendingMessages.length);
    await this.addLog('info', `Processing ${queued.length} queued message(s) received during connection handshake...`);
    for (const msg of queued) {
      if (generation !== this.connectGeneration || !this.isConnected) {
        break;
      }
      try {
        await this.processMessage(msg);
      } catch (err: any) {
        await this.addLog('error', `Queued message processing error: ${err?.message || 'unknown'}`);
      }
    }
  }

  public registerCallbacks(options: {
    onQR?: (qr: string) => void;
    onPairing?: (code: string) => void;
    onStatus?: (status: BotSession['status'], err?: string) => void;
    onLog?: (log: LogEntry) => void;
  }) {
    if (options.onQR) this.onQRCallback = options.onQR;
    if (options.onPairing) this.onPairingCallback = options.onPairing;
    if (options.onStatus) this.onStatusCallback = options.onStatus;
    if (options.onLog) this.onLogCallback = options.onLog;
  }

  public oncePairing(callback: (code: string) => void): void {
    this.oncePairingCallback = callback;
  }

  private async addLog(level: LogEntry['level'], message: string) {
    const log: LogEntry = {
      id: Math.random().toString(36).substring(7),
      timestamp: Date.now(),
      level,
      message
    };
    
    // Fire callback
    if (this.onLogCallback) {
      this.onLogCallback(log);
    }

    // Save to database rolling list
    try {
      const logsColRef = collection(db, 'sessions', this.sessionId, 'logs');
      await addDoc(logsColRef, log, this.lifecycleEpoch);
    } catch (err) {
      console.error(`Failed to write operational log to database:`, err);
    }
  }

  public async connect(phoneNumberToPair?: string) {
    if (SessionManager.isDeleting(this.sessionId) || isSessionDeleting(this.sessionId)) {
      return;
    }
    if (this.isConnected) {
      await this.addLog('info', 'Already connected to WhatsApp. Redundant start skipped.');
      return;
    }
    if (this.isConnecting) {
      await this.addLog('info', 'Connection handshake already in progress. Redundant start skipped.');
      return;
    }

    // Clear stale pairing/QR artifacts from any prior attempt
    this.qrCode = null;
    this.pairingCode = null;
    this.pairingRequestedForPhone = null;
    this.pairingInFlight = null;

    // Validate phone number upfront when pairing is requested
    if (phoneNumberToPair !== undefined && phoneNumberToPair !== null && String(phoneNumberToPair).trim() !== '') {
      const normalizedPhone = normalizePhoneNumber(String(phoneNumberToPair));
      if (!normalizedPhone) {
        const msg = 'Invalid phone number format. Provide 7-15 digits with country code (no letters).';
        await this.addLog('error', msg);
        this.emitStatus('Error', msg);
        await this.updateConfigFields({ status: 'Error', errorReason: msg }).catch(() => {});
        return;
      }
      this.pendingPairPhone = normalizedPhone;
    } else if (phoneNumberToPair === undefined) {
      this.pendingPairPhone = null;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.isLoggedOut = false;
    this.isConnecting = true;
    const generation = ++this.connectGeneration;

    // Cleanly detach listeners and terminate any previous socket before opening a new one
    if (this.sock) {
      try {
        this.detachSocketListeners();
        this.sock.end(undefined);
      } catch (err) {
        console.warn('[Session] Cleanup existing socket warn:', err);
      }
      this.sock = null;
    }

    try {
      // Ensure session configuration (including processFromMe default) is loaded before connecting
      const sessionConfig = await this.getSessionConfig(true);
      await this.addLog('sys', 'Initializing database credentials framework...');
      const { state, saveCreds } = await useDatabaseAuthState(this.sessionId, this.lifecycleEpoch);
      const version = await getBaileysVersionCached();

      if (generation !== this.connectGeneration) {
        return;
      }
      if (this.isLifecycleBlocked()) {
        this.isConnecting = false;
        return;
      }

      const sock = makeWASocket({
        version,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        auth: state,
        browser: Browsers.macOS('Safari'),
        markOnlineOnConnect: Boolean(sessionConfig?.alwaysOnline),
        syncFullHistory: false,
        emitOwnEvents: false,
        defaultQueryTimeoutMs: 20000,
        maxMsgRetryCount: 3,
        connectTimeoutMs: 30000,
        keepAliveIntervalMs: 30000,
        getMessage: async () => undefined
      });
      this.sock = sock;

      this.attachSocketListener(sock, 'creds.update', () => {
        if (generation !== this.connectGeneration) return;
        void saveCreds().catch(err => {
          console.error(`[Session ${this.sessionId}] WhatsApp credentials could not be persisted:`, err);
          void this.addLog('error', 'WhatsApp authentication credentials could not be saved. Check database availability before reconnecting.')
            .catch(logErr => console.error('[AuthState] Failed to record credential persistence error:', logErr));
        });
      });

      this.attachSocketListener(sock, 'lid-mapping.update', (mapping: any) => {
        if (generation !== this.connectGeneration) return;
        if (mapping?.pn && mapping?.lid) {
          this.identityStore.recordPair(mapping.pn, mapping.lid, sock);
        }
      });

      this.attachSocketListener(sock, 'contacts.upsert', (contacts: any[]) => {
        if (generation !== this.connectGeneration) return;
        this.identityStore.recordFromContacts(contacts, sock);
      });

      this.attachSocketListener(sock, 'contacts.update', (contacts: any[]) => {
        if (generation !== this.connectGeneration) return;
        this.identityStore.recordFromContacts(contacts, sock);
      });

      // Stop only this group's tasks if WhatsApp removes the bot account.
      this.attachSocketListener(sock, 'group-participants.update', async (update: any) => {
        if (generation !== this.connectGeneration || update?.action !== 'remove') return;
        const botJids = [normalizeJid(sock.user?.id), normalizeJid(sock.user?.lid)].filter(Boolean);
        const removedJids = Array.isArray(update?.participants)
          ? update.participants.map((jid: unknown) => typeof jid === 'string' ? normalizeJid(jid) : null).filter((jid: string | null): jid is string => Boolean(jid))
          : [];
        if (typeof update?.id === 'string' && isJidGroup(update.id) && removedJids.some(jid => botJids.includes(jid))) {
          await this.stopChatLoops(update.id);
        }
      });

      this.attachSocketListener(sock, 'connection.update', async (update: any) => {
        if (generation !== this.connectGeneration) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.qrCode = qr;
          if (this.onQRCallback) this.onQRCallback(qr);
          await this.addLog('info', 'New WhatsApp Web QR credential code generated.');

          if (this.pendingPairPhone && !state.creds.registered) {
            await this.requestCustomPairingCode(this.pendingPairPhone, generation);
          }
        }

        if (connection === 'open') {
          if (generation !== this.connectGeneration || this.isLifecycleBlocked()) return;
          this.qrCode = null;
          this.pairingCode = null;
          this.pendingPairPhone = null;
          this.pairingRequestedForPhone = null;
          this.pairingInFlight = null;
          this.isConnected = true;
          this.isConnecting = false;
          this.reconnectAttempts = 0;
          if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
          }

          const botJid = normalizeJid(sock.user?.id);
          const botLid = normalizeJid(sock.user?.lid);
          const botNum = await this.registerConnectedOwner(botJid, botLid, generation);
          if (generation !== this.connectGeneration || this.isLifecycleBlocked()) return;

          this.emitStatus('Connected');
          await this.addLog('success', `Connection established! Linked account: +${botNum || 'unknown'} (auto-registered as owner).`);

          const connectedConfig = await this.getSessionConfig(true);
          if (connectedConfig?.alwaysOnline) {
            await sock.sendPresenceUpdate('available').catch((err: any) => {
              this.addLog('warn', `Always-online presence restore failed: ${err?.message || 'WhatsApp rejected presence update'}`).catch(() => {});
            });
          }

          // Process any messages buffered during the connecting->connected transition
          this.flushPendingMessages(generation).catch((err) => {
            console.error(`[Session ${this.sessionId}] flushPendingMessages error:`, err?.message || err);
          });

          // Restore active background loops (LPC loops are permanently disabled)
          this.recoverActiveLoops().catch((err) => {
            console.error(`[StateRecovery] recoverActiveLoops failed:`, err);
          });
        }

        if (connection === 'connecting') {
          if (generation !== this.connectGeneration || this.isLifecycleBlocked()) return;
          this.isConnecting = true;
          this.emitStatus('Connecting');
          await this.updateConfigFields({ status: 'Connecting' }, generation).catch(() => {});
          if (generation !== this.connectGeneration || this.isLifecycleBlocked()) return;
          await this.addLog('info', 'Client handshaking with WhatsApp servers...');
        }

        if (connection === 'close') {
          if (generation !== this.connectGeneration) return;
          this.isConnected = false;
          this.isConnecting = false;
          this.pendingMessages = [];
          this.pairingInFlight = null;
          this.cancelActiveLpc();
          if (!this.isLifecycleBlocked()) {
            await this.flushStats().catch(() => {});
          }

          if (generation !== this.connectGeneration) return;

          // Always detach listeners from the closed socket before waiting for backoff/reconnect
          if (this.sock === sock) {
            this.detachSocketListeners();
            this.sock = null;
          }

          if (this.isLifecycleBlocked()) return;

          const statusCode = lastDisconnect?.error?.output?.statusCode;
          let reason = `Disconnection (Code: ${statusCode ?? 'unknown'})`;

          if (statusCode === DisconnectReason.loggedOut) {
            reason = 'Logged out from WhatsApp device.';
            this.isLoggedOut = true;
            this.pendingPairPhone = null;
            this.pairingRequestedForPhone = null;
            this.reconnectAttempts = 0;
            this.identityStore.clear();
            this.emitStatus('Disconnected', reason);
            const disconnectedAt = Date.now();
            await this.updateConfigFields({ status: 'Disconnected', errorReason: reason, disconnectedAt, cleanupAfter: disconnectedAt + 12 * 60 * 60 * 1000 }, generation).catch(() => {});
            await this.addLog('error', 'Session logged out from device. Auto-reconnect halted.');
            if (generation !== this.connectGeneration || this.isLifecycleBlocked()) return;
            this.shutdown(false);
            return;
          }

          if (statusCode === DisconnectReason.restartRequired || statusCode === 515) {
            const delayMs = Math.min(Math.pow(2, this.reconnectAttempts) * 3000 + Math.floor(Math.random() * 1500), 120000);
            this.reconnectAttempts++;
            this.emitStatus('Connecting');
            await this.updateConfigFields({ status: 'Connecting', errorReason: undefined }, generation).catch(() => {});
            await this.addLog('info', `WhatsApp requested restart (Code 515). Reconnecting in ${Math.round(delayMs / 1000)}s...`);
            this.scheduleReconnect(delayMs, generation);
            return;
          }

          if (statusCode === DisconnectReason.connectionReplaced || statusCode === 440) {
            reason = 'Connection replaced by another active session or deployment.';
            this.emitStatus('Disconnected', reason);
            await this.updateConfigFields({ status: 'Disconnected', errorReason: reason }, generation).catch(() => {});
            const delayMs = Math.min(Math.pow(2, this.reconnectAttempts) * 30000 + Math.floor(Math.random() * 5000), 180000);
            this.reconnectAttempts++;
            await this.addLog('warn', `Session replaced (Code 440). Reconnecting in ${Math.round(delayMs / 1000)}s...`);
            this.scheduleReconnect(delayMs, generation);
            return;
          }

          if (statusCode === DisconnectReason.forbidden || statusCode === 403 || statusCode === DisconnectReason.multideviceMismatch || statusCode === 411) {
            reason = statusCode === 403
              ? 'WhatsApp denied access (Code 403). Re-link this device from the dashboard.'
              : 'Multi-device session mismatch (Code 411). Re-link this device from the dashboard.';
            this.isLoggedOut = true;
            this.pendingPairPhone = null;
            this.pairingRequestedForPhone = null;
            this.reconnectAttempts = 0;
            this.emitStatus('Error', reason);
            await this.updateConfigFields({ status: 'Error', errorReason: reason }, generation).catch(() => {});
            await this.addLog('error', `${reason} Auto-reconnect halted.`);
            if (generation !== this.connectGeneration || this.isLifecycleBlocked()) return;
            this.shutdown(false);
            return;
          }

          if (statusCode === DisconnectReason.badSession || statusCode === 500) {
            reason = 'Corrupted or rejected session state (Code 500).';
            this.emitStatus('Error', reason);
            await this.updateConfigFields({ status: 'Error', errorReason: reason }, generation).catch(() => {});
            const delayMs = Math.min(Math.pow(2, this.reconnectAttempts) * 15000 + Math.floor(Math.random() * 5000), 300000);
            this.reconnectAttempts++;
            await this.addLog('warn', `${reason} Retrying in ${Math.round(delayMs / 1000)}s...`);
            this.scheduleReconnect(delayMs, generation);
            return;
          }

          this.emitStatus('Disconnected', reason);
          await this.updateConfigFields({ status: 'Disconnected', errorReason: reason }, generation).catch(() => {});

          const delayMs = Math.min(Math.pow(2, this.reconnectAttempts) * 5000 + Math.floor(Math.random() * 2000), 180000);
          this.reconnectAttempts++;
          await this.addLog('warn', `Session disconnected: ${reason}. Reconnecting in ${Math.round(delayMs / 1000)}s...`);
          this.scheduleReconnect(delayMs, generation);
        }
      });

      this.attachSocketListener(sock, 'messages.upsert', async ({ messages, type }: any) => {
        if (generation !== this.connectGeneration) return;
        if (type !== 'notify' || !Array.isArray(messages)) return;

        for (const msg of messages) {
          try {
            if (!msg || !msg.message) continue;
            const msgId = msg.key?.id;
            // Skip self-echoes immediately before buffering or processing
            if (msgId && this.sentMsgIds.has(msgId)) continue;

            // Record PN<->LID mappings passively whenever present
            this.identityStore.recordFromMessageKey(msg.key, sock);

            // Buffer messages arriving during brief connecting->connected transition
            if (!this.isConnected && this.isConnecting) {
              if (this.pendingMessages.length < this.maxPendingMessages) {
                this.pendingMessages.push(msg);
              }
              continue;
            }

            await this.processMessage(msg);
          } catch (err: any) {
            console.error(`[Session ${this.sessionId}] Message handler error:`, err?.message || err);
            await this.addLog('error', `Message processing error: ${err?.message || 'unknown'}`);
          }
        }
      });
    } catch (err: any) {
      if (generation !== this.connectGeneration) return;
      this.isConnected = false;
      this.isConnecting = false;
      this.pairingInFlight = null;
      if (this.isLifecycleBlocked()) return;
      const msg = err?.message || 'Connection failed';
      await this.addLog('error', `Connection workflow crash: ${msg}`);
      if (generation !== this.connectGeneration || this.isLifecycleBlocked()) return;
      this.emitStatus('Error', msg);
      await this.updateConfigFields({ status: 'Error', errorReason: msg }, generation).catch(() => {});
    }
  }

  private scheduleReconnect(delayMs: number, expectedGeneration?: number): void {
    const isStaleGeneration = () =>
      expectedGeneration !== undefined && expectedGeneration !== this.connectGeneration;
    if (this.isLoggedOut || isStaleGeneration() || this.isLifecycleBlocked()) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (
        !this.isLoggedOut &&
        !this.isConnected &&
        !this.isConnecting &&
        !isStaleGeneration() &&
        !this.isLifecycleBlocked()
      ) {
        this.connect().catch((err) => {
          console.error(`[Session ${this.sessionId}] Scheduled reconnect failed:`, err?.message || err);
        });
      }
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private async processMessage(msg: any) {
    if (!msg || !msg.message) return;

    const msgId = msg.key?.id;
    // Prevent echo loops when processFromMe is enabled by ignoring messages sent by this bot
    if (msgId && this.sentMsgIds.has(msgId)) return;
    // Prevent duplicate processing across reconnects
    if (this.isDuplicateMessage(msgId)) return;

    // Load active settings from in-memory cache (avoids 3 DB reads per message)
    const config = await this.getSessionConfig();
    if (!config || !config.botEnabled) return;

    const processFromMe = typeof config.processFromMe === 'boolean' ? config.processFromMe : true;
    if (msg.key?.fromMe && !processFromMe) return;

    // Mark incoming messages as read only when the owner enabled auto-read.
    if (!msg.key?.fromMe && config.autoRead && msg.key?.id && this.sock) {
      await this.sock.readMessages([msg.key]).catch(() => {});
    }

    // Increment message counter in memory and flush periodically
    config.stats = {
      ...config.stats,
      msgs: (config.stats?.msgs || 0) + 1
    };
    this.markStatsDirty();

    const from = normalizeJid(msg.key?.remoteJid) || msg.key?.remoteJid;
    const isGroup = isJidGroup(from);
    const botJid = normalizeJid(this.sock?.user?.id);
    const botLid = normalizeJid(this.sock?.user?.lid);

    // Resolve actual sender JID (preserves real LID when WhatsApp sends LID participant)
    const rawSender = msg.key?.fromMe
      ? (botJid || msg.key?.participant || from)
      : (msg.key?.participant || from);
    const senderNorm = normalizeJid(rawSender) || rawSender;
    const resolvedSender = await this.identityStore.resolveJid(senderNorm, this.sock, isGroup ? from : null);
    const effectiveSenderJid = resolvedSender?.jid || senderNorm;
    const senderPhone = resolvedSender?.pn || extractUserPart(effectiveSenderJid);

    const text = this.extractText(msg).trim();
    const senderName = msg.pushName || (msg.key?.fromMe ? 'Self' : 'Unknown');

    if (text) {
      const channel = isGroup ? 'Group' : 'DM';
      await this.addLog('msg', `[Incoming] ${channel} message from +${senderPhone} (${senderName}): "${text.slice(0, 50)}${text.length > 50 ? '...' : ''}"`);
    }

    // Standard filter locks
    if (config.botMode === 'group' && !isGroup) return;
    if (config.botMode === 'dm' && isGroup) return;

    // Allowed groups filter
    if (isGroup && config.allowedGroups && config.allowedGroups.length > 0) {
      if (!config.allowedGroups.includes(from)) return;
    }

    // Muted trigger check (matches PN or verified LID identity)
    if (config.muted && config.muted.some(m => this.identityStore.areSameIdentity(m, effectiveSenderJid))) {
      await this.handleMutedReplier(from, msg, effectiveSenderJid, senderPhone, config);
      return;
    }

    // Check command triggers
    const activePrefix = config.prefix || '%';
    let matchedPrefix = '';
    let isCommand = false;

    if (text.startsWith(activePrefix)) {
      matchedPrefix = activePrefix;
      isCommand = true;
    } else if (text.startsWith('.')) {
      matchedPrefix = '.';
      isCommand = true;
    } else if (text.startsWith('!')) {
      matchedPrefix = '!';
      isCommand = true;
    } else if (
      text.toLowerCase() === 'hax start' ||
      text.toLowerCase() === 'stop hax' ||
      text.toLowerCase() === 'stop lpc' ||
      text.toLowerCase() === 'stopall'
    ) {
      matchedPrefix = '';
      isCommand = true;
    } else if (text.toLowerCase().startsWith('hax ')) {
      matchedPrefix = '';
      isCommand = true;
    }

    if (isCommand) {
      const authorized = Boolean(msg.key?.fromMe && processFromMe) || isOwnerIdentity(
        config.owners,
        config.phoneNumber,
        botJid,
        botLid,
        effectiveSenderJid,
        this.identityStore,
        mainOwnerLids
      );

      if (!authorized) {
        await this.addLog('warn', `Unauthorized user +${senderPhone} attempted execution: "${text}"`);
        return;
      }

      await this.handleCommand(text, matchedPrefix, from, msg, senderPhone, isGroup, effectiveSenderJid, config);
      return;
    }

    // Blocked check
    if (config.blocked && config.blocked.includes(senderPhone)) {
      return;
    }

    // HTR (Hater Target Responder) check
    if (config.htrTargets && config.htrTargets.includes(senderPhone)) {
      const isSticker = getContentType(msg.message) === 'stickerMessage' || !!msg.message?.stickerMessage;
      let replyText = '';

      if (isSticker) {
        const responses = ["Sticker received!", "Got your sticker.", "Nice sticker — message noted."];
        replyText = responses[Math.floor(Math.random() * responses.length)];
      } else if (text === '..') {
        const responses = ["Ping noted.", "Message received.", "Checking in — still active."];
        replyText = responses[Math.floor(Math.random() * responses.length)];
      } else if (text && /^\d+$/.test(text.replace(/[\s-().]/g, ''))) {
        const responses = ["Numeric message received.", "Got that number — noted.", "Logged your message."];
        replyText = responses[Math.floor(Math.random() * responses.length)];
      } else {
        const wordCount = text.split(/\s+/).filter(w => w.length > 0).length;
        if (wordCount >= 2) {
          const htrLines = readSessionTemplateLines(config, 'htr.txt');
          const rawText = htrLines.length > 0
            ? htrLines[Math.floor(Math.random() * htrLines.length)]
            : 'Message received and noted.';

          const emojis = ['✦', '⚡', '👋', '✅', '💬', '📌'];
          const randomEmoji = emojis[Math.floor(Math.random() * emojis.length)];
          const hname = config.hname || '';
          const namePart = hname ? hname + ' ' : '';
          replyText = `${namePart}${rawText} ${randomEmoji}`;
        }
      }

      if (replyText) {
        try {
          const delaysSec = [1, 2, 3];
          const chosenDelay = config.delays?.htr || delaysSec[Math.floor(Math.random() * delaysSec.length)];
          
          await this.sock.sendPresenceUpdate('composing', from).catch(() => {});
          await delay(chosenDelay * 1000);
          
          await this.sendSafe(from, { 
            text: replyText,
            mentions: [senderNorm]
          }, { quoted: msg });

          const sessionRef = doc(db, 'sessions', this.sessionId);
          await updateDoc(sessionRef, { 'stats.replies': config.stats.replies + 1 }).catch(() => {});
          await this.addLog('success', `[HTR] Replied to target user +${senderPhone} (delay ${chosenDelay}s): "${replyText}"`);
        } catch (err: any) {
          await this.addLog('error', `HTR reply failed: ${err.message}`);
        } finally {
          await this.sock.sendPresenceUpdate('paused', from).catch(() => {});
        }
        return;
      }
    }

    // Self-monitor check
    if (config.monitors && config.monitors.includes(senderPhone)) {
      if (text && !/[a-zA-Z]/.test(text)) return;
      if (!text) return;
      await this.sendAutoReplyText(from, msg, senderPhone, config);
    }
  }

  private async handleMutedReplier(jid: string, quoted: any, senderJid: string, phone: string, config: BotSession) {
    try {
      await delay(1000);
      const reply = this.getRandomText(config);
      await this.sendSafe(jid, {
        text: reply,
        mentions: [senderJid]
      }, { quoted });

      // Save stats
      const sessionRef = doc(db, 'sessions', this.sessionId);
      await updateDoc(sessionRef, { 'stats.replies': config.stats.replies + 1 }).catch(() => {});
      await this.addLog('success', `Mute auto-reply sent to +${phone}: "${reply.slice(0, 30)}..."`);
    } catch (err: any) {
      await this.addLog('error', `Mute reply failed: ${err.message}`);
    }
  }

  private async sendAutoReplyText(jid: string, quoted: any, phone: string, config: BotSession) {
    try {
      await this.sock.sendPresenceUpdate('composing', jid);
      await delay(3000);
      const reply = this.getRandomText(config);
      await this.sendSafe(jid, { text: reply }, { quoted });

      // Save stats
      const sessionRef = doc(db, 'sessions', this.sessionId);
      await updateDoc(sessionRef, { 'stats.replies': config.stats.replies + 1 }).catch(() => {});
      await this.addLog('success', `Auto-replied to tracked monitor user +${phone}: "${reply.slice(0, 30)}..."`);
    } catch (err: any) {
      await this.addLog('error', `Auto reply failed to deliver: ${err.message}`);
    } finally {
      await this.sock.sendPresenceUpdate('paused', jid).catch(() => {});
    }
  }

  private extractText(msg: any): string {
    const type = getContentType(msg.message);
    switch (type) {
      case 'conversation': return msg.message.conversation || '';
      case 'extendedTextMessage': return msg.message.extendedTextMessage?.text || '';
      case 'imageMessage': return msg.message.imageMessage?.caption || '';
      case 'videoMessage': return msg.message.videoMessage?.caption || '';
      case 'documentMessage': return msg.message.documentMessage?.caption || '';
      default: return '';
    }
  }

  private getRandomText(config: BotSession): string {
    const texts = config.responseTexts || [];
    if (texts.length === 0) return 'TERI MAA K SATH BUSY HAI YE BAAP';
    return texts[Math.floor(Math.random() * texts.length)];
  }


  private cancelActiveLpc(chatJid?: string): boolean {
    if (this.lpcAbortController && (!chatJid || this.lpcActiveChatJid === chatJid)) {
      this.lpcAbortController.abort();
      this.lpcAbortController = null;
      this.lpcActiveChatJid = null;
      return true;
    }
    return false;
  }

  private async stopChatLoops(chatJid: string): Promise<void> {
    const leakTimer = this.leakIntervals.get(chatJid);
    if (leakTimer) clearInterval(leakTimer);
    this.leakIntervals.delete(chatJid);
    this.leakChats.delete(chatJid);
    const mentTimer = this.mentIntervals.get(chatJid);
    if (mentTimer) clearInterval(mentTimer);
    this.mentIntervals.delete(chatJid);
    this.mentChats.delete(chatJid);
    const tempTimer = this.tempIntervals.get(chatJid);
    if (tempTimer) clearInterval(tempTimer);
    this.tempIntervals.delete(chatJid);
    this.stopHxLoop(chatJid);
    this.hxCooldownUntil.delete(chatJid);
    this.lpcLastSentByChat.delete(chatJid);
    this.cancelActiveLpc(chatJid);
    if (this.haxChatJid === chatJid) {
      this.isHaxRunning = false;
      this.haxChatJid = null;
      if (this.haxTimer) clearTimeout(this.haxTimer);
      this.haxTimer = null;
    }
    await this.persistActiveLoopsState();
    await this.addLog('info', `[Loops] Stopped chat-scoped tasks after bot removal from ${chatJid}.`);
  }

  /**
   * Atomically checks and reserves LPC capacity before any asynchronous lookup.
   * Reservations are intentionally consumed even if a lookup is cancelled or fails:
   * refunding them could let concurrent retries bypass the flood limits.
   */
  private reserveLpcRateLimit(chatJid: string): { allowed: true } | { allowed: false; retryAfterSec: number; reason: string } {
    const now = Date.now();
    const lastChatSent = this.lpcLastSentByChat.get(chatJid);
    if (lastChatSent !== undefined && now - lastChatSent < LPC_COOLDOWN_MS) {
      const retryAfterSec = Math.ceil((LPC_COOLDOWN_MS - (now - lastChatSent)) / 1000);
      return {
        allowed: false,
        retryAfterSec,
        reason: `Per-chat LPC cooldown active. Please wait ${retryAfterSec}s before mentioning again.`
      };
    }

    this.lpcCallTimestamps = this.lpcCallTimestamps.filter(ts => now - ts < LPC_WINDOW_MS);
    if (this.lpcCallTimestamps.length >= LPC_MAX_PER_WINDOW) {
      const oldest = this.lpcCallTimestamps[0];
      const retryAfterSec = Math.ceil((LPC_WINDOW_MS - (now - oldest)) / 1000);
      return {
        allowed: false,
        retryAfterSec,
        reason: `Session LPC rate limit reached (${LPC_MAX_PER_WINDOW} mentions per 10 minutes). Try again in ${retryAfterSec}s.`
      };
    }

    // No await occurs between admission and reservation, so concurrent calls observe it.
    this.lpcLastSentByChat.set(chatJid, now);
    this.lpcCallTimestamps.push(now);
    return { allowed: true };
  }

  /**
   * Safe, bounded, one-time user-initiated mention ping.
   * Never loops on a timer, enforces strict rate limits, caps targets per call,
   * and refuses to mention unverified identities.
   */
  public async sendLpcMentionOnce(
    chatJid: string,
    msg: any,
    rawTargetArgs: string[],
    isGroup: boolean
  ): Promise<{
    sent: boolean;
    mentionedJids: string[];
    skippedInvalid: string[];
    skippedUnverified: string[];
    truncatedCount: number;
    error?: string;
    cancelled?: boolean;
  }> {
    const socket = this.sock;
    const generation = this.connectGeneration;
    if (!socket || !this.isConnected) {
      return {
        sent: false,
        mentionedJids: [],
        skippedInvalid: [],
        skippedUnverified: [],
        truncatedCount: 0,
        error: 'Session is not connected.'
      };
    }

    const rate = this.reserveLpcRateLimit(chatJid);
    if (rate.allowed === false) {
      return {
        sent: false,
        mentionedJids: [],
        skippedInvalid: [],
        skippedUnverified: [],
        truncatedCount: 0,
        error: rate.reason
      };
    }

    // Cancel any previous in-flight LPC lookup for this session
    this.cancelActiveLpc();
    const controller = new AbortController();
    this.lpcAbortController = controller;
    this.lpcActiveChatJid = chatJid;

    try {
      const { targets, invalidTokens, unverifiedTargets } = await resolveLpcTargets(
        msg,
        rawTargetArgs,
        this.identityStore,
        socket,
        isGroup ? chatJid : null,
        controller.signal
      );

      if (controller.signal.aborted || this.connectGeneration !== generation || this.sock !== socket || !this.isConnected) {
        return { sent: false, mentionedJids: [], skippedInvalid: invalidTokens, skippedUnverified: [], truncatedCount: 0, cancelled: true };
      }

      // Strictly refuse to target unverified identities
      const verifiedTargets = targets.filter(t => t.verified);
      const skippedUnverified = unverifiedTargets.map(t => `+${t.pn || extractUserPart(t.jid)}`);

      if (verifiedTargets.length === 0) {
        return {
          sent: false,
          mentionedJids: [],
          skippedInvalid: invalidTokens,
          skippedUnverified,
          truncatedCount: 0,
          error: 'No WhatsApp-verified targets found. Unverified numbers cannot be mentioned.'
        };
      }

      const cappedTargets = verifiedTargets.slice(0, MAX_LPC_TARGETS_PER_CALL);
      const truncatedCount = Math.max(0, verifiedTargets.length - cappedTargets.length);
      const mentionJids = cappedTargets.map(t => t.jid);
      const mentionsStr = mentionJids.map(j => `@${extractUserPart(j)}`).join(' ');
      const sessionConfig = await this.getSessionConfig();
      const lpcTexts = readSessionTemplateLines(sessionConfig, 'lpc.txt');
      
      if (controller.signal.aborted || this.connectGeneration !== generation || this.sock !== socket || !this.isConnected) {
        return { sent: false, mentionedJids: [], skippedInvalid: invalidTokens, skippedUnverified, truncatedCount, cancelled: true };
      }

      // Format: @mentions, safe LPC template line, watermark, then live per-chat count.
      const footerCount = (this.lpcFooterCounts.get(chatJid) || 0) + 1;
      const sent = await socket.sendMessage(chatJid, {
        text: `${mentionsStr}\n${selectedText}\n\n${getRandomWatermark()}\n乂 ❥ ${footerCount} 父 ✧`,
        mentions: mentionJids
      });
      this.lpcFooterCounts.set(chatJid, footerCount);
      this.recordSentMessageId(sent);

      const current = await this.getSessionConfig();
      if (current) {
        current.stats = { ...current.stats, replies: (current.stats?.replies || 0) + 1 };
        this.markStatsDirty();
      }
      await this.addLog('success', `[LPC] Sent one-time mention to ${mentionJids.length} verified target(s).`);

      return {
        sent: true,
        mentionedJids: mentionJids,
        skippedInvalid: invalidTokens,
        skippedUnverified,
        truncatedCount
      };
    } catch (err: any) {
      if (controller.signal.aborted) {
        return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, cancelled: true };
      }
      const errMsg = err?.message || 'Unknown LPC error';
      await this.addLog('error', `[LPC] One-time mention failed: ${errMsg}`);
      return { sent: false, mentionedJids: [], skippedInvalid: [], skippedUnverified: [], truncatedCount: 0, error: errMsg };
    } finally {
      if (this.lpcAbortController === controller) {
        this.lpcAbortController = null;
        this.lpcActiveChatJid = null;
      }
    }
  }

  
private async runHaxSpam(chatJid: string, config: BotSession) {
  if (!this.isHaxRunning || !this.isConnected) {
    return;
  }

  try {
    const haters = config.haterNames || [];
    if (haters.length === 0) {
      await this.addLog('warn', 'Hax Haters: No Hater name was added daddy hax');
      await this.sock.sendMessage(chatJid, {
        text: '⚠️ [HAXTANX v1.2] Please father at least add one hater first using %addhater <name>'
      });
      this.isHaxRunning = false;
      return;
    }

    const activeHater = haters[
      Math.floor(Math.random() * haters.length)
    ];

    const spamLines = readSessionTemplateLines(config, 'hater.txt');
    if (spamLines.length === 0) {
      await this.addLog('warn', 'Hax Haters: hater.txt is empty.');
      this.isHaxRunning = false;
      return;
    }

    const rawText = spamLines[
      Math.floor(Math.random() * spamLines.length)
    ];

    const watermark = getRandomWatermark();
const footerCount = (this.haxFooterCounts.get(chatJid) || 0) + 1;

const textToSend = `${activeHater} ${rawText}\n\n${watermark}\n乂 ❥ ${footerCount} 父 ✧`;

    await this.sock.sendMessage(chatJid, { text: textToSend });

this.haxFooterCounts.set(chatJid, footerCount);

await this.addLog('success', `Hax Haters gonna be fuxked now ${activeHater}`);
    const sessionRef = doc(db, 'sessions', this.sessionId);
    await updateDoc(sessionRef, {
      'stats.replies': config.stats.replies + 1
    }).catch(() => {});

  } catch (err: any) {
    await this.addLog('error', `Hax loop error: ${err.message}`);
  }

  const defaultDelays = [5000,9000, 12000, 15000];
  const delayMs = config.delays?.hax
    ? (config.delays.hax * 1000)
    : defaultDelays[
        Math.floor(Math.random() * defaultDelays.length)
      ];

  this.haxTimer = setTimeout(async () => {
    const sessionRef = doc(db, 'sessions', this.sessionId);
    const snap = await getDoc(sessionRef);

    if (snap.exists() && this.isHaxRunning) {
      this.runHaxSpam(chatJid, snap.data() as BotSession);
    }
  }, delayMs);
}
  private stopHxLoop(chatJid?: string): boolean {
    if (chatJid) {
      if (!this.hxActive || this.hxChatJid !== chatJid) return false;
    } else if (!this.hxActive && this.hxTimer === null) {
      return false;
    }
    const wasActive = this.hxActive;
    const prevChatJid = this.hxChatJid;
    this.hxActive = false;
    if (prevChatJid) this.hxCooldownUntil.set(prevChatJid, Date.now() + 60_000);
    this.hxChatJid = null;
    this.hxGeneration++;
    const hadTimer = this.hxTimer !== null;
    if (this.hxTimer) {
      clearTimeout(this.hxTimer);
      this.hxTimer = null;
    }
    return wasActive || hadTimer;
  }

  private async handleCommand(
    text: string,
    prefix: string,
    chatJid: string,
    msg: any,
    senderPhone: string,
    isGroup: boolean,
    senderJid: string,
    config: BotSession
  ) {
    const cmdStartMs = Date.now();
    const getActiveLoopCount = () =>
      (this.isHaxRunning ? 1 : 0)
      + (this.hxActive ? 1 : 0)
      + (this.lpcAbortController ? 1 : 0)
      + this.leakChats.size
      + this.mentChats.size
      + this.tempIntervals.size;

    const sessionRef = doc(db, 'sessions', this.sessionId);
    await updateDoc(sessionRef, { 'stats.cmds': config.stats.cmds + 1 }).catch(() => {});
    await this.addLog('cmd', `Owner +${senderPhone} executing: "${text}"`);

    const args = text.slice(prefix.length).trim().split(/\s+/);
    const cmd = args[0]?.toLowerCase();
    // Preserve the original message for HX payloads; command detection trims separately.
    const rawCommandText = this.extractText(msg);

    const reply = async (txt: string, mentions?: string[]) => {
      await this.sendSafe(chatJid, {
        text: txt,
        mentions: mentions && mentions.length > 0 ? mentions : undefined
      }, { quoted: msg }).catch(() => {});
    };

    const replyWithBrandingImage = async (caption: string, bodyText?: string) => {
      const nextIndex = (this.lastCommandImageIndex + 1) % BRANDING_ARTWORK_PATHS.length;
      this.lastCommandImageIndex = nextIndex;
      const candidatePath = BRANDING_ARTWORK_PATHS[nextIndex] || BRANDING_ARTWORK_PATHS[0];
      const imagePath = path.resolve(process.cwd(), candidatePath);

      try {
        if (!fs.existsSync(imagePath)) throw new Error('Command artwork is unavailable');
        const imageBuffer = fs.readFileSync(imagePath);
        if (!imageBuffer || imageBuffer.length === 0) throw new Error('Command artwork is empty');
        const combinedCaption = [caption, bodyText].filter(Boolean).join('\n\n');
        await this.sendSafe(chatJid, {
          image: imageBuffer,
          caption: combinedCaption.slice(0, 1024)
        }, { quoted: msg });
      } catch {
        await reply([caption, bodyText].filter(Boolean).join('\n\n'));
      }
    };

    switch (cmd) {
      case 'wipe': {
        // Wipe only this session's temporary templates and active temp loops.
        // In-memory timers are only stopped after persistence commits successfully.
        const wipeResult = await this.executeSafeTempWipe();
        if (!wipeResult.ok) {
          await reply('⚠️ Saved temporary data could not be cleared. Existing temp loops were left running; please retry %wipe.');
          break;
        }

        await reply('✅ Session temporary data wiped. Active temp loops stopped. Credentials, logs, stats, and other sessions were left untouched.');
        break;
      }

      case 'ping': {
        const latencyMs = Date.now() - cmdStartMs;
        await handlePingCommand({
          isConnected: this.isConnected,
          sessionName: config.name,
          sessionId: this.sessionId,
          latencyMs,
          activeLoops: getActiveLoopCount(),
          mode: config.botMode || 'all',
          prefix: config.prefix || '%',
          replyWithBrandingImage
        });
        break;
      }

      case 'addbot': {
        const botJid = normalizeJid(this.sock?.user?.id);
        const botLid = normalizeJid(this.sock?.user?.lid);
        const isMain = isOwnerIdentity(
          config.owners,
          config.phoneNumber,
          botJid,
          botLid,
          senderJid,
          this.identityStore,
          mainOwnerLids
        );
        if (!isMain) {
          return reply('❌ Unauthorized: Only a registered session owner can provision new WhatsApp bot nodes.');
        }

        const rawPhone = args[1]?.trim();
        const phone = rawPhone?.replace(/\D/g, '');
        if (!phone || phone.length < 10 || phone.length > 15) {
          return reply(`❌ Usage: ${prefix}addbot 92XXXXXXXXXX (Include country code, no + or spaces)`);
        }

        const activeSessions = SessionManager.getActiveSessionIds();
        const nextIndex = activeSessions.length + 1;
        const newId = `Bot_${nextIndex}_${Math.random().toString(36).substring(2, 6)}`;

        await reply(`⏳ [ Initializing ${newId.replace('_', ' ')}... ]`);

        const newSessionPayload: BotSession = {
          id: newId,
          ownerId: config.ownerId || 'admin_root',
          name: `WhatsApp Node ${nextIndex}`,
          phoneNumber: phone,
          status: 'Connecting',
          botEnabled: true,
          botMode: 'all',
          processFromMe: true,
          delays: {
            ment: 10,
            leak: 30,
            hax: 12,
            lpc: 10,
            htr: 2,
            temp: 5
          },
          stats: {
            msgs: 0,
            replies: 0,
            cmds: 0,
            start: Date.now()
          },
          allowedGroups: [],
          responseTexts: [
            "Hello! I'm currently busy — I'll reply soon.",
            "Message received via Haxtanx-Loader V1.2."
          ],
          owners: config.owners || [senderPhone],
          monitors: [],
          blocked: [],
          muted: [],
          mentUsers: [],
          leakImages: [],
          prefix: '%',
          haterNames: [],
          hname: 'Eren',
          hrtext: 'yooo bro',
          htrEnabled: false,
          htrTargets: [],
          tempTexts: [],
          createdAt: Date.now()
        };

        await saveSession(newSessionPayload);

        // Spawn instance and request custom pairing code ONCE without overwriting WS callbacks
        const newSession = SessionManager.getOrCreateInstance(newId);
        newSession.oncePairing(async (pairingCode) => {
          await reply(formatNodePairingCard(newId, phone, pairingCode));
        });
        newSession.connect(phone).catch(async (e: any) => {
          await reply(`❌ Failure generating pairing: ${e.message}. Launch bot via panel.`);
        });
        break;
      }

      case 'help': {
        const activePrefix = config.prefix || '%';
        const topic = args[1]?.trim();
        const { caption, body } = formatHelpMessage({
          prefix: activePrefix,
          topic,
          maxLpcTargets: MAX_LPC_TARGETS_PER_CALL
        });
        await replyWithBrandingImage(caption, body);
        break;
      }

      case 'menu': {
        const activePrefix = config.prefix || '%';
        const { caption, body } = formatMenuMessage({
          prefix: activePrefix,
          sessionName: config.name,
          activeLoops: getActiveLoopCount()
        });
        await replyWithBrandingImage(caption, body);
        break;
      }

      case 'pre': {
        const newPrefix = args[1]?.trim();
        if (!newPrefix || newPrefix.length > 2) {
          return reply('❌ Please specify a valid short prefix character (1-2 chars).');
        }
        await updateDoc(sessionRef, { prefix: newPrefix });
        await reply(`✅ *Success:* The trigger prefix has been dynamically shifted to '${newPrefix}'`);
        break;
      }

      case 'join': {
        const link = args[1]?.trim();
        if (!link) return reply('❌ Please specify a valid WhatsApp group invite link.');
        const match = link.match(/(?:chat\.whatsapp\.com\/)(?:invite\/)?([a-zA-Z0-9]{20,24})/i);
        const inviteCode = match ? match[1] : link;
        try {
          await this.sock.groupAcceptInvite(inviteCode);
          await reply('✅ Successfully joined group!');
        } catch (e: any) {
          await reply(`❌ Failed to join group: ${e.message}`);
        }
        break;
      }

      case 'left':
      case 'leave': {
        if (!isGroup) return reply('❌ This command can only be run in WhatsApp group chats.');
        await reply('🚪 Leaving group per owner override...');
        try {
          await this.sock.groupLeave(chatJid);
        } catch (e: any) {
          await this.addLog('error', `Left group failed: ${e.message}`);
        }
        break;
      }

      case 'addhatxt':
      case 'addtext': {
        const content = args.slice(1).join(' ').trim();
        if (!content) return reply('❌ Please specify text content to append.');
        const resolved = content.replace(/\\n/g, '\n');
        const additions = resolved.split('\n').map(l => l.trim()).filter(Boolean);
        if (additions.length === 0) return reply('❌ Please specify non-empty text content to append.');
        const saveRes = await this.mutateSessionTemplateLines('hater.txt', lines => [...lines, ...additions]);
        if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
          await reply('⚠️ Failed to save hater.txt for this session. Please retry.');
          break;
        }
        await reply('✅ Text successfully appended to this session\'s hater.txt!');
        break;
      }

      case 'rmhatxt':
      case 'rmtext': {
        const content = args.slice(1).join(' ').trim();
        if (!content) return reply('❌ Please specify exact text to remove from hater.txt.');
        const saveRes = await this.mutateSessionTemplateLines('hater.txt', lines => lines.filter(l => l !== content));
        if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
          await reply('⚠️ Failed to update hater.txt for this session. Please retry.');
          break;
        }
        await reply('✅ Target line removed from this session\'s hater.txt.');
        break;
      }

      case 'addmtxt': {
        const content = args.slice(1).join(' ').trim();
        if (!content) return reply('❌ Specify mon.txt append text.');
        const resolved = content.replace(/\\n/g, '\n');
        const additions = resolved.split('\n').map(l => l.trim()).filter(Boolean);
        if (additions.length === 0) return reply('❌ Specify non-empty mon.txt append text.');
        const saveRes = await this.mutateSessionTemplateLines('mon.txt', lines => [...lines, ...additions]);
        if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
          await reply('⚠️ Failed to save mon.txt for this session. Please retry.');
          break;
        }
        await reply('✅ Text successfully appended to this session\'s mon.txt for auto-monitoring replies.');
        break;
      }

      case 'rmmtxt': {
        const content = args.slice(1).join(' ').trim();
        if (!content) return reply('❌ Specify EXACT text to remove from mon.txt.');
        const saveRes = await this.mutateSessionTemplateLines('mon.txt', lines => lines.filter(l => l !== content));
        if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
          await reply('⚠️ Failed to update mon.txt for this session. Please retry.');
          break;
        }
        await reply('✅ Removed line from this session\'s mon.txt.');
        break;
      }

      case 'addhater': {
        const name = args.slice(1).join(' ').trim();
        if (!name) return reply('❌ Specify hater nickname or tag.');
        const updated = Array.from(new Set([...(config.haterNames || []), name]));
        await updateDoc(sessionRef, { haterNames: updated });
        await reply(`✅ Added *${name}* to our targets.`);
        break;
      }

      case 'rmhater': {
        const name = args.slice(1).join(' ').trim();
        if (!name) return reply('❌ Specify hater name.');
        const updated = (config.haterNames || []).filter(h => h !== name);
        await updateDoc(sessionRef, { haterNames: updated });
        await reply(`✅ Removed *${name}* from blockers target.`);
        break;
      }

      case 'haters': {
        const activePrefix = config.prefix || '%';
        await reply(`👿 *REGISTERED TARGETED HATERS LIST*:\n\n` + (config.haterNames?.map((h, i) => `${i + 1}. *${h}*`).join('\n') || `No haters defined yet. Use ${activePrefix}addhater <name> to add!`));
        break;
      }

      case 'hx': {
        const action = args[1]?.toLowerCase();
        if (action === 'stop') {
          const stopped = this.stopHxLoop(chatJid);
          await reply(stopped ? '✅ HX loop stopped.' : 'ℹ️ No active HX loop in this chat.');
          break;
        }
        // Remove only the command token and exactly one separator character.
        const alignedCommandText = rawCommandText.trimStart();
        let payload = alignedCommandText.slice(prefix.length + 2);
        if (/^[ \t\r\n]/.test(payload)) payload = payload.slice(1);
        if (payload.trim().length === 0) {
          await reply(`❌ Usage: ${prefix}hx <custom text>\nStop with: ${prefix}hx stop\nMaximum 5 sends; interval: ${prefix}set del hx <seconds>.`);
          break;
        }
        if (!this.isConnected || !this.sock) {
          await reply('❌ HX requires an active WhatsApp connection.');
          break;
        }
        if (this.hxActive) {
          await reply(`⚠️ An HX loop is already active. Use ${prefix}hx stop first.`);
          break;
        }
        const cooldownUntil = this.hxCooldownUntil.get(chatJid) || 0;
        if (Date.now() < cooldownUntil) {
          const waitSeconds = Math.ceil((cooldownUntil - Date.now()) / 1000);
          await reply(`⏳ HX cooldown active. Try again in ${waitSeconds}s.`);
          break;
        }
        const contextInfo = msg?.message?.extendedTextMessage?.contextInfo
          || msg?.message?.imageMessage?.contextInfo
          || msg?.message?.videoMessage?.contextInfo
          || msg?.message?.documentMessage?.contextInfo;
        const sourceMentions: string[] = Array.isArray(contextInfo?.mentionedJid)
          ? contextInfo.mentionedJid.map((jid: unknown) => typeof jid === 'string' ? normalizeJid(jid) : null).filter((jid: string | null): jid is string => Boolean(jid))
          : [];
        const mentionTokens = Array.from(payload.matchAll(/@(\d{5,16})/g)).map(match => match[1]);
        const mentions = sourceMentions.filter(jid => {
          const digits = extractUserPart(jid).replace(/\D/g, '');
          return mentionTokens.some(token => digits === token || digits.endsWith(token) || token.endsWith(digits));
        });
        if (mentionTokens.length > 0 && mentions.length === 0) {
          await reply('❌ Could not verify the @mention(s). Select users with WhatsApp mention autocomplete and retry.');
          break;
        }
        this.hxActive = true;
        this.hxChatJid = chatJid;
        const runId = ++this.hxGeneration;
        let sentCount = 0;
        const maxSends = 5;
        const delaySec = Math.min(3600, Math.max(2, Number(config.delays?.hx) || 30));
        const isCurrentHxRun = () =>
          this.hxActive
          && this.hxGeneration === runId
          && this.hxChatJid === chatJid
          && this.isConnected
          && !this.isLifecycleBlocked();

        const sendNext = async (): Promise<void> => {
          if (!isCurrentHxRun()) {
            if (this.hxGeneration === runId) {
              this.stopHxLoop();
            }
            return;
          }
          try {
            sentCount++;
            await this.sendSafe(chatJid, { text: `${payload}\n\n_乂 ❥ ${sentCount} 父 ✧_`, mentions: mentions.length ? mentions : undefined }, { quoted: msg });
            if (!isCurrentHxRun()) {
              return;
            }
            await this.addLog('success', `[HX] Custom message sent (${sentCount}/${maxSends}).`);
          } catch (err: any) {
            if (this.hxGeneration !== runId) {
              return;
            }
            await this.addLog('error', `[HX] Send failed: ${err?.message || 'unknown error'}`);
            if (this.hxGeneration === runId) {
              this.stopHxLoop();
            }
            return;
          }
          if (!isCurrentHxRun()) {
            return;
          }
          if (sentCount >= maxSends) {
            this.stopHxLoop();
            return;
          }
          this.hxTimer = setTimeout(() => {
            this.hxTimer = null;
            void sendNext();
          }, delaySec * 1000);
          this.hxTimer.unref?.();
        };
        await reply(`🚀 HX started: maximum 5 sends, ${delaySec}s interval. Use ${prefix}hx stop to stop early.`);
        await sendNext();
        break;
      }

      case 'hax': {
  const action = args[1]?.toLowerCase();

  if (action === 'start') {
    if (this.isHaxRunning) {
      return reply('⚠️ [Hax Alert] Spammer loop already booted and running!');
    }

    this.isHaxRunning = true;
    this.haxChatJid = chatJid;

    await this.persistActiveLoopsState();

    this.runHaxSpam(chatJid, config);

    await reply(
      ' *HAX ATTACK BOOTED* - Running hater spam sequences targeting haters list (9s/12s/15s delay).'
    );

  } else if (action === 'stop') {
    this.isHaxRunning = false;
    this.haxChatJid = null;

    if (this.haxTimer) {
      clearTimeout(this.haxTimer);
      this.haxTimer = null;
    }

    await this.persistActiveLoopsState();
    await reply('✅ Hax haters work has been terminated.');

  } else {
    await reply(
      ` *Haxtanx Guide*:\nUsage: \`hax start\` or \`hax stop\`\nManage targets with %addhater <name> and %haters commands.`
    );
  }

  break;
}
      case 'stop': {
        const target = args[1]?.toLowerCase();
        if (target === 'hax') {
          this.isHaxRunning = false;
          this.haxChatJid = null;
          if (this.haxTimer) {
            clearTimeout(this.haxTimer);
            this.haxTimer = null;
          }
          await this.persistActiveLoopsState();
          await reply('✅ Hax spam loop has been terminated.');
        } else if (target === 'lpc' || target === 'all') {
          const cancelled = this.cancelActiveLpc();
          await this.persistActiveLoopsState();
          await reply(cancelled ? '✅ Pending LPC mention cancelled.' : 'ℹ️ No repeating LPC loop is active (LPC is one-time only).');
        } else {
          this.isHaxRunning = false;
          this.haxChatJid = null;
          this.cancelActiveLpc();
          if (this.haxTimer) { clearTimeout(this.haxTimer); this.haxTimer = null; }
          await this.persistActiveLoopsState();
          await reply('🛡️ All active background operations successfully stopped.');
        }
        break;
      }

      case 'stopall': {
        const stopped = this.stopAllLoops();
        const persisted = await this.persistActiveLoopsState();
        const summaryParts: string[] = [];
        if (stopped.hax) summaryParts.push('Hax');
        if (stopped.lpc) summaryParts.push('LPC');
        if (stopped.hx) summaryParts.push('HX');
        if (stopped.leak > 0) summaryParts.push(`Leak (${stopped.leak})`);
        if (stopped.ment > 0) summaryParts.push(`Ment (${stopped.ment})`);
        if (stopped.temp > 0) summaryParts.push(`Temp (${stopped.temp})`);

        if (summaryParts.length === 0) {
          await reply(
            persisted
              ? 'ℹ️ No active loops were running in this session.'
              : 'ℹ️ No active loops were running in this session, but saved loop state could not be updated.'
          );
          break;
        }

        const baseMessage = `🛡️ Stopped active loops for this session: ${summaryParts.join(', ')}.`;
        await reply(
          persisted
            ? baseMessage
            : `${baseMessage}\n⚠️ Saved loop state could not be persisted; please retry ${prefix}stopall.`
        );
        break;
      }

      case 'stoplpc': {
        const cancelled = this.cancelActiveLpc();
        await this.persistActiveLoopsState();
        await reply(cancelled ? '✅ Pending LPC mention cancelled.' : 'ℹ️ No repeating LPC loop is active (LPC is one-time only).');
        break;
      }

      case 'lpc': {
        const action = args[1]?.toLowerCase();
        if (action === 'stop') {
          const cancelled = this.cancelActiveLpc();
          await this.persistActiveLoopsState();
          await reply(cancelled ? '✅ Pending LPC mention cancelled.' : 'ℹ️ No repeating LPC loop is active (LPC is one-time only).');
          break;
        }

        const rawTargetArgs = args.slice(1);
        if (rawTargetArgs.length === 0 && !msg?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length) {
          return reply('❌ Mention one or more WhatsApp users to send the configured LPC text.');
        }

        const result = await this.sendLpcMentionOnce(chatJid, msg, rawTargetArgs, isGroup);
        if (result.cancelled) {
          return reply('✅ LPC mention request cancelled.');
        }
        if (!result.sent) {
          const notes: string[] = [];
          if (result.skippedInvalid.length > 0) {
            notes.push(`Invalid/unregistered: ${result.skippedInvalid.join(', ')}`);
          }
          if (result.skippedUnverified.length > 0) {
            notes.push(`Unverified (blocked): ${result.skippedUnverified.join(', ')}`);
          }
          const detail = notes.length > 0 ? `\n${notes.join('\n')}` : '';
          return reply(`❌ ${result.error || 'LPC mention was not sent.'}${detail}`);
        }

        const notes: string[] = [];
        if (result.skippedInvalid.length > 0) {
          notes.push(`⚠️ Skipped invalid/unregistered target(s): ${result.skippedInvalid.join(', ')}`);
        }
        if (result.skippedUnverified.length > 0) {
          notes.push(`⚠️ Skipped unverified target(s): ${result.skippedUnverified.join(', ')}`);
        }
        if (result.truncatedCount > 0) {
          notes.push(`⚠️ Capped at ${MAX_LPC_TARGETS_PER_CALL} targets (${result.truncatedCount} omitted).`);
        }
        if (notes.length > 0) {
          await reply(notes.join('\n'));
        }
        break;
      }

      case 'online': {
        const value = args[1]?.toLowerCase();
        if (!['on', 'off'].includes(value || '')) return reply(`❌ Usage: ${prefix}online on|off`);
        const enabled = value === 'on';
        const saved = await updateDoc(sessionRef, { alwaysOnline: enabled });
        if (saved?.ok === false) return reply('❌ Could not save the online setting. Please try again.');
        if (this.sock && this.isConnected) {
          try {
            await this.sock.sendPresenceUpdate(enabled ? 'available' : 'unavailable');
          } catch (error: any) {
            await reply(`⚠️ Setting saved, but WhatsApp presence update failed: ${error?.message || 'connection error'}`);
            break;
          }
        }
        await reply(enabled ? '🟢 Always-online presence enabled.' : '⚫ Always-online presence disabled.');
        break;
      }

      case 'read':
      case 'autoread': {
        const value = args[1]?.toLowerCase();
        if (!['on', 'off'].includes(value || '')) return reply(`❌ Usage: ${prefix}${cmd} on|off`);
        const enabled = value === 'on';
        const saved = await updateDoc(sessionRef, { autoRead: enabled });
        if (saved?.ok === false) return reply('❌ Could not save the auto-read setting. Please try again.');
        await reply(enabled ? '✅ Incoming messages will be marked as read automatically.' : '✅ Automatic message reading disabled.');
        break;
      }

      case 'owners':
        await reply(`👑 *OWNERS LIST*:\n\n` + (config.owners?.map((o, i) => `${i + 1}. +${o}`).join('\n') || 'None'));
        break;

      case 'addowner': {
        const mentioned = extractMentionedJids(msg);
        const quoted = extractQuotedParticipant(msg);
        const rawTarget = mentioned[0] || quoted;
        let phone = normalizePhoneNumber(args[1] || '');
        if (!phone && rawTarget) {
          const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, isGroup ? chatJid : null);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone) return reply(`❌ Mention a WhatsApp user, reply to their message, or provide an international number.`);
        const currentOwners = Array.isArray(config.owners) ? config.owners : [];
        const already = currentOwners.some(o => this.identityStore.areSameIdentity(o, phone!));
        const updated = already ? currentOwners : [...currentOwners, phone];
        await updateDoc(sessionRef, { owners: updated });
        await reply(already ? `ℹ️ +${phone} is already registered as an owner.` : `✅ Added +${phone} to the bot owner registry.`);
        break;
      }

      case 'removeowner': {
        const phone = normalizePhoneNumber(args[1] || '');
        if (!phone) return reply('❌ Please specify a valid phone number.');
        const updated = (config.owners || []).filter(o => !this.identityStore.areSameIdentity(o, phone));
        await updateDoc(sessionRef, { owners: updated });
        await reply(`✅ Removed +${phone} from owner list.`);
        break;
      }

      case 'monitors':
        await reply(`🎯 *MONITORS LIST*:\n\n` + (config.monitors?.map((o, i) => `${i + 1}. +${o}`).join('\n') || 'None'));
        break;

      case 'addmonitor': {
        const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
        let phone = normalizePhoneNumber(args[1] || '');
        if (!phone && rawTarget) {
          const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, isGroup ? chatJid : null);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone && args[1]) {
          const resolved = await this.identityStore.resolvePhoneNumber(args[1], this.sock);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone) return reply('❌ Mention, reply to a user, or provide a valid WhatsApp number.');
        const updated = Array.from(new Set([...(config.monitors || []), phone]));
        await updateDoc(sessionRef, { monitors: updated });
        await reply(`✅ Now monitoring +${phone}.`);
        break;
      }

      case 'removemonitor': {
        const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
        let phone = normalizePhoneNumber(args[1] || '');
        if (!phone && rawTarget) {
          const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, isGroup ? chatJid : null);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone && args[1]) {
          const resolved = await this.identityStore.resolvePhoneNumber(args[1], this.sock);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone) return reply('❌ Mention, reply to a user, or provide a valid WhatsApp number.');
        const updated = (config.monitors || []).filter(o => !this.identityStore.areSameIdentity(o, phone!));
        await updateDoc(sessionRef, { monitors: updated });
        await reply(`✅ Stopped monitoring +${phone}.`);
        break;
      }

      case 'mute': {
        if (!isGroup) return reply('❌ This command must be executed within WhatsApp groups.');
        const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
        if (!rawTarget) return reply('⚠️ Mention or reply to a user to mute/track.');
        const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, chatJid);
        const targetJid = resolved?.jid || normalizeJid(rawTarget);
        const phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        if (!targetJid || !phone) return reply('⚠️ Could not resolve this LID to a verified WhatsApp number.');
        const updated = Array.from(new Set([...(config.muted || []), phone]));
        await updateDoc(sessionRef, { muted: updated });
        await reply(`✅ Muted @${phone}`, [targetJid]);
        break;
      }

      case 'unmute': {
        if (!isGroup) return reply('❌ This command must be executed within groups.');
        const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
        if (!rawTarget) return reply('⚠️ Mention or reply to a user.');
        const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, chatJid);
        const targetJid = resolved?.jid || normalizeJid(rawTarget);
        const phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        if (!targetJid || !phone) return reply('⚠️ Could not resolve this LID to a verified WhatsApp number.');
        const updated = (config.muted || []).filter(p => !this.identityStore.areSameIdentity(p, phone));
        await updateDoc(sessionRef, { muted: updated });
        await reply(`✅ Unmuted @${phone}`, [targetJid]);
        break;
      }

      case 'blocked':
        await reply(`🚫 *BLOCKED LIST*:\n\n` + (config.blocked?.map((o, i) => `${i + 1}. +${o}`).join('\n') || 'None'));
        break;

      case 'block': {
        const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
        let phone = normalizePhoneNumber(args[1] || '');
        if (!phone && rawTarget) {
          const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, isGroup ? chatJid : null);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone && args[1]) {
          const resolved = await this.identityStore.resolvePhoneNumber(args[1], this.sock);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone) return reply('❌ Mention, reply to a user, or provide a valid WhatsApp number.');
        const updated = Array.from(new Set([...(config.blocked || []), phone]));
        await updateDoc(sessionRef, { blocked: updated });
        await reply(`✅ Blocked +${phone} from triggering replies.`);
        break;
      }

      case 'unblock': {
        const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
        let phone = normalizePhoneNumber(args[1] || '');
        if (!phone && rawTarget) {
          const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, isGroup ? chatJid : null);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone && args[1]) {
          const resolved = await this.identityStore.resolvePhoneNumber(args[1], this.sock);
          phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
        }
        if (!phone) return reply('❌ Mention, reply to a user, or provide a valid WhatsApp number.');
        const updated = (config.blocked || []).filter(o => !this.identityStore.areSameIdentity(o, phone!));
        await updateDoc(sessionRef, { blocked: updated });
        await reply(`✅ Unblocked +${phone}.`);
        break;
      }

      case 'banchk': {
        const rawNumber = args.slice(1).join('').trim();
        const number = normalizeBanCheckNumber(rawNumber);
        if (!number) {
          await reply('乂 𝑯𝑨𝑿𝑻𝑨𝑵𝑿 𝑩𝑨𝑵 𝑪𝑯𝑬𝑪𝑲𝑬𝑹\nUsage: %banchk <number>\nExample: %banchk 923001234567');
          break;
        }
        const apiKey = process.env.ULTRON_API_KEY?.trim();
        if (!apiKey) {
          await reply('⚠️ Ban checker is not configured. Set ULTRON_API_KEY on the server.');
          break;
        }
        let report: string;
        try {
          const result = await checkBanStatus(number, apiKey);
          report = formatBanCheckReport(result);
        } catch (error) {
          const safeMessage = error instanceof Error && /timed out|HTTP \d{3}|invalid|contradictory|not configured/i.test(error.message)
            ? error.message
            : 'The Ban Checker API is temporarily unavailable';
          await reply(`⚠️ Ban check failed: ${safeMessage}. Please try again later.`);
          break;
        }

        // Keep the verified API result available even if optional artwork is missing.
        const imagePath = path.resolve(process.cwd(), 'public/assets/branding/anos-ban-checker.png');
        try {
          const imageBuffer = fs.readFileSync(imagePath);
          if (!imageBuffer.length) throw new Error('Empty Ban Checker artwork');
          await this.sendSafe(chatJid, { image: imageBuffer, caption: report.slice(0, 1024) }, { quoted: msg });
        } catch {
          await reply(report);
        }
        break;
      }

      case 'stats': {
        await handleStatsCommand({
          sessionName: config.name,
          sessionId: this.sessionId,
          prefix: config.prefix || '%',
          mode: config.botMode || 'all',
          isConnected: this.isConnected,
          startMs: config.stats.start,
          msgs: config.stats.msgs,
          replies: config.stats.replies,
          cmds: config.stats.cmds,
          ownersCount: config.owners?.length || 0,
          textsCount: config.responseTexts?.length || 0,
          hatersCount: config.haterNames?.length || 0,
          activeLoops: getActiveLoopCount(),
          replyWithBrandingImage
        });
        break;
      }

      case 'nuke': {
        if (!isGroup) return reply('❌ Command restricted to active WhatsApp Groups.');
        try {
          const meta = await this.sock.groupMetadata(chatJid);
          const botJid = jidNormalizedUser(this.sock.user.id);
          const me = meta.participants.find((p: any) => jidNormalizedUser(p.id) === botJid);
          
          if (!me || !me.admin) return reply('❌ Nuke cancelled: Bot requires active group administrative privileges.');
          const isSuperAdmin = me.admin === 'superadmin';

          await reply('☣️ *NUKE LOADED* - Phase 1: Lockdown & Reclamation initiated.');

          // Revamp group specs
          await this.sock.groupUpdateSubject(chatJid, '☣️ DOMAIN SHATTERED ☣️').catch(() => {});
          await this.sock.groupUpdateDescription(chatJid, 'Reclaimed by HAXTANX-LOADER V1.2 admin.').catch(() => {});
          await this.sock.groupSettingUpdate(chatJid, 'locked').catch(() => {});
          await this.sock.groupSettingUpdate(chatJid, 'announcement').catch(() => {});
          await this.sock.groupRevokeInvite(chatJid).catch(() => {});

          await reply('☣️ Lockdown completed. Phase 2: Removing permissions.');

          // Demote any other administrators
          const otherAdmins = meta.participants.filter((p: any) => {
            const pj = jidNormalizedUser(p.id);
            const pp = pj.split('@')[0];
            const isProt = config.owners?.includes(pp) || pj === botJid;
            return p.admin && !isProt;
          });

          for (const item of otherAdmins) {
            await this.sock.groupParticipantsUpdate(chatJid, [item.id], 'demote').catch(() => {});
            await delay(1200);
          }

          await reply('☣️ Permissions purged. Phase 3: Purging non-protected group targets...');

          // Evict all non-protected members
          const targets = meta.participants.filter((p: any) => {
            const pj = jidNormalizedUser(p.id);
            const pp = pj.split('@')[0];
            const isProt = config.owners?.includes(pp) || pj === botJid;
            return !isProt && (!p.admin || isSuperAdmin);
          });

          for (const target of targets) {
            await this.sock.groupParticipantsUpdate(chatJid, [target.id], 'remove').catch(() => {});
            await delay(1500);
          }

          await reply('☢️ *NUKE COMMAND CYCLE COMPLETE* - Group has been completely secure and wiped.');
        } catch (e: any) {
          await reply(`❌ Nuke sequence failed: ${e.message}`);
        }
        break;
      }

      case 'leak': {
        const sub = args[1]?.toLowerCase();
        if (sub === 'start') {
          if (this.leakChats.has(chatJid)) {
            return reply('⚠️ Leak cascade already running in this chat.');
          }
          if (this.isLifecycleBlocked() || !this.isConnected) {
            return reply('⚠️ Session is not active right now. Please retry once connected.');
          }
          const startConnGen = this.connectGeneration;
          const startLeakGen = this.leakLoopGeneration;
          this.leakChats.add(chatJid);
          await this.persistActiveLoopsState();
          if (
            !this.isConnected
            || this.isLifecycleBlocked()
            || this.connectGeneration !== startConnGen
            || this.leakLoopGeneration !== startLeakGen
            || !this.leakChats.has(chatJid)
          ) {
            break;
          }

          const delaySec = config.delays?.leak || 30;
          this.startLeakLoop(chatJid, delaySec);
          await reply(`✅ *LEAKED IMAGES STARTED* - Dispatching images every ${delaySec}s.`);
        } else if (sub === 'stop') {
          this.leakChats.delete(chatJid);
          const activeTimer = this.leakIntervals.get(chatJid);
          if (activeTimer) {
            clearInterval(activeTimer);
            this.leakIntervals.delete(chatJid);
          }
          await this.persistActiveLoopsState();
          await reply('✅ Leak cascade terminated in this chat.');
        } else {
          await reply(`🖼️ *Leak Command Guide*:\nUsage: ${prefix}leak [start|stop]\nEdit leak targets and list on the Dashboard!`);
        }
        break;
      }

      case 'ment': {
        const sub = args[1]?.toLowerCase();
        if (sub === 'start') {
          if (this.mentChats.has(chatJid)) {
            return reply('⚠️ Mention pings already looping in this chat.');
          }
          if (!config.mentUsers || config.mentUsers.length === 0) {
            return reply('❌ Target reference mentions list is empty. Set it via the Web GUI first.');
          }
          if (this.isLifecycleBlocked() || !this.isConnected) {
            return reply('⚠️ Session is not active right now. Please retry once connected.');
          }
          const startConnGen = this.connectGeneration;
          const startMentGen = this.mentLoopGeneration;
          this.mentChats.add(chatJid);
          await this.persistActiveLoopsState();
          if (
            !this.isConnected
            || this.isLifecycleBlocked()
            || this.connectGeneration !== startConnGen
            || this.mentLoopGeneration !== startMentGen
            || !this.mentChats.has(chatJid)
          ) {
            break;
          }

          const delaySec = config.delays?.ment || 10;
          this.startMentLoop(chatJid, delaySec, config);
          await reply(`✅ *MENT LOOP SECURED* - Triggering target mention every ${delaySec}s.`);
        } else if (sub === 'stop') {
          this.mentChats.delete(chatJid);
          const activeTimer = this.mentIntervals.get(chatJid);
          if (activeTimer) {
            clearInterval(activeTimer);
            this.mentIntervals.delete(chatJid);
          }
          await this.persistActiveLoopsState();
          await reply('✅ Ment ping loop halted.');
        } else {
          await reply(`🎯 *Ment Command Guide*:\nUsage: ${prefix}ment [start|stop]\nConfigure target list directly in your Cloud UI!`);
        }
        break;
      }

      case 'set': {
        const sub = args[1]?.toLowerCase();
        if (sub === 'del') {
          const type = args[2]?.toLowerCase();
          const secsStr = args[3];
          const secs = parseInt(secsStr, 10);
          
          const allowedTypes = ['ment', 'hax', 'lpc', 'leak', 'htr', 'temp', 'hx'];
          if (!type || !allowedTypes.includes(type) || !Number.isInteger(secs) || secs < 2 || secs > 3600) {
            return reply(`❌ Usage: ${prefix}set del [ment|hax|lpc|leak|htr|temp|hx] [2-3600 seconds]\nExample: ${prefix}set del hx 30`);
          }
          
          const updatedDelays = {
            ...(config.delays || {}),
            [type]: secs
          };
          await updateDoc(sessionRef, { delays: updatedDelays });
          await reply(`✅ Delay for *${type}* is now set to *${secs}s*!`);
        } else {
          await reply(`❌ Unknown set sub-command. Usage: ${prefix}set del [type] [seconds]`);
        }
        break;
      }

      case 'add': {
        const sub = args[1]?.toLowerCase();
        const content = args.slice(2).join(' ').trim();
        
        if (sub === 'lptxt') {
          if (!content) return reply(`❌ Usage: ${prefix}add lptxt [text]`);
          const resolved = content.replace(/\\n/g, '\n');
          const additions = resolved.split('\n').map(l => l.trim()).filter(Boolean);
          if (additions.length === 0) return reply(`❌ Usage: ${prefix}add lptxt [text]`);
          const saveRes = await this.mutateSessionTemplateLines('lpc.txt', lines => [...lines, ...additions]);
          if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
            await reply('⚠️ Failed to save lpc.txt for this session. Please retry.');
            break;
          }
          await reply('✅ Text successfully appended to this session\'s lpc.txt!');
        } else if (sub === 'hatxt') {
          if (!content) return reply(`❌ Usage: ${prefix}add hatxt [text]`);
          const resolved = content.replace(/\\n/g, '\n');
          const additions = resolved.split('\n').map(l => l.trim()).filter(Boolean);
          if (additions.length === 0) return reply(`❌ Usage: ${prefix}add hatxt [text]`);
          const saveRes = await this.mutateSessionTemplateLines('hater.txt', lines => [...lines, ...additions]);
          if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
            await reply('⚠️ Failed to save hater.txt for this session. Please retry.');
            break;
          }
          await reply('✅ Text successfully appended to this session\'s hater.txt!');
        } else if (sub === 'htr') {
          const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
          let phone = normalizePhoneNumber(content);
          if (!phone && rawTarget) {
            const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, isGroup ? chatJid : null);
            phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
          }
          if (!phone && content) {
            const resolved = await this.identityStore.resolvePhoneNumber(content, this.sock);
            phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
          }
          if (!phone) return reply(`❌ Specify a WhatsApp number, @mention, or reply to the target message to add as HTR target.`);
          const updated = Array.from(new Set([...(config.htrTargets || []), phone]));
          await updateDoc(sessionRef, { htrTargets: updated });
          await reply(`✅ Added +${phone} to the HTR (Hater Target Responder) list.`);
        } else if (sub === 'hname') {
          if (!content) return reply(`❌ Usage: ${prefix}add hname [name]`);
          await updateDoc(sessionRef, { hname: content });
          await reply(`✅ HTR Hname set to *${content}*.`);
        } else if (sub === 'hrtext') {
          if (!content) return reply(`❌ Usage: ${prefix}add hrtext [text]`);
          const additions = content.replace(/\\n/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
          const saveRes = await this.mutateSessionTemplateLines(
            'htr.txt',
            lines => [...lines, ...additions],
            { hrtext: content }
          );
          if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
            await reply('⚠️ Failed to save HTR response text for this session. Please retry.');
            break;
          }
          await reply('✅ HTR response text set and synced to this session\'s htr.txt.');
        } else {
          await reply(`❌ Unknown add command. Options: lptxt, hatxt, htr, hname, hrtext`);
        }
        break;
      }
      
      case 'rm': {
        const sub = args[1]?.toLowerCase();
        const content = args.slice(2).join(' ').trim();
        
        if (sub === 'lptxt') {
          if (!content) return reply(`❌ Specify EXACT text line to remove from lpc.txt.`);
          const saveRes = await this.mutateSessionTemplateLines('lpc.txt', lines => lines.filter(l => l !== content));
          if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
            await reply('⚠️ Failed to update lpc.txt for this session. Please retry.');
            break;
          }
          await reply('✅ Cleaned line from this session\'s lpc.txt!');
        } else if (sub === 'hatxt') {
          if (!content) return reply(`❌ Specify EXACT text line to remove from hater.txt.`);
          const saveRes = await this.mutateSessionTemplateLines('hater.txt', lines => lines.filter(l => l !== content));
          if (!saveRes.ok || saveRes.skipped || saveRes.stale) {
            await reply('⚠️ Failed to update hater.txt for this session. Please retry.');
            break;
          }
          await reply('✅ Cleaned line from this session\'s hater.txt!');
        } else if (sub === 'htr') {
          const rawTarget = extractMentionedJids(msg)[0] || extractQuotedParticipant(msg);
          let phone = normalizePhoneNumber(content);
          if (!phone && rawTarget) {
            const resolved = await this.identityStore.resolveJid(rawTarget, this.sock, isGroup ? chatJid : null);
            phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
          }
          if (!phone && content) {
            const resolved = await this.identityStore.resolvePhoneNumber(content, this.sock);
            phone = resolved?.pn || (resolved?.pnJid ? extractUserPart(resolved.pnJid) : null);
          }
          if (!phone) return reply(`❌ Specify a WhatsApp number, @mention, or reply to the target message to remove from HTR list.`);
          const updated = (config.htrTargets || []).filter(h => !this.identityStore.areSameIdentity(h, phone));
          await updateDoc(sessionRef, { htrTargets: updated });
          await reply(`✅ Removed +${phone} from HTR targets.`);
        } else if (sub === 'temp') {
          const wipeResult = await this.executeSafeTempWipe();
          if (!wipeResult.ok) {
            await reply('⚠️ This session\'s templates could not be cleared. Existing temp loops were left running; please retry.');
            break;
          }
          await reply('✅ This session\'s templates cleared and its temp loops stopped.');
        } else {
          await reply(`❌ Unknown remove command. Options: lptxt, hatxt, htr, temp`);
        }
        break;
      }

      case 'temp': {
        const action = args[1]?.toLowerCase();
        const rawAfterPrefix = rawCommandText.trimStart().slice(prefix.length);
        const afterTempAdd = rawAfterPrefix.slice(4).trimStart().slice(3);
        const rawTempPayload = [' ', '\t', '\r', '\n'].includes(afterTempAdd[0]) ? afterTempAdd.slice(1) : afterTempAdd;
        const quotedMessage = msg?.message?.extendedTextMessage?.contextInfo?.quotedMessage
          || msg?.message?.imageMessage?.contextInfo?.quotedMessage
          || msg?.message?.videoMessage?.contextInfo?.quotedMessage;
        const quotedText = quotedMessage?.conversation
          || quotedMessage?.extendedTextMessage?.text
          || quotedMessage?.imageMessage?.caption
          || quotedMessage?.videoMessage?.caption
          || '';
        const content = action === 'add'
          ? (rawTempPayload.length > 0 ? rawTempPayload : quotedText)
          : args.slice(2).join(' ').trim();
        
        if (action === 'add') {
          if (!content) return reply(`❌ Send text after ${prefix}temp add or reply to a text message.`);
          const expectedConnGen = this.connectGeneration;
          const { result, total } = await appendSessionTempText(this.sessionId, content, {
            expectedLifecycleEpoch: this.lifecycleEpoch,
            shouldCommit: () => this.canCommitForGeneration(expectedConnGen)
          });
          if (!result.ok || result.skipped || result.stale) {
            await reply('⚠️ Could not save this session template. Please retry.');
            break;
          }
          this.invalidateConfigCache();
          await reply(`✅ Added template to this session. Total templates: ${total}`);
        } else if (action === 'start') {
          const templates = config.tempTexts || [];
          if (templates.length === 0) {
            return reply(`❌ Temporary templates list is empty! Please add a template using \`${prefix}temp add <text>\`.`);
          }
          if (this.tempIntervals.has(chatJid)) {
            return reply('⚠️ Temporary Spammer is already active in this chat.');
          }
          if (this.isLifecycleBlocked() || !this.isConnected) {
            return reply('⚠️ Session is not active right now. Please retry once connected.');
          }

          const delaySec = config.delays?.temp || 5;
          this.startTempLoop(chatJid, delaySec);
          await this.persistActiveLoopsState();
          await reply(`✅ *TEMP SPAM INITIALIZED* - Blasting templates list on every ${delaySec}s in this chat.`);
        } else if (action === 'stop') {
          const interval = this.tempIntervals.get(chatJid);
          if (interval) {
            clearInterval(interval);
            this.tempIntervals.delete(chatJid);
            await this.persistActiveLoopsState();
            await reply('✅ Stopped temp spammer loop in this chat.');
          } else {
            await reply('❌ Temporary Spammer is not active in this chat.');
          }
        } else if (action === 'rm' || action === 'clear') {
          // Clearing this session's templates only stops its temp loops after persistence commits.
          const wipeResult = await this.executeSafeTempWipe();
          if (!wipeResult.ok) {
            await reply('⚠️ This session\'s templates could not be cleared. Existing temp loops were left running; please retry.');
            break;
          }
          await reply('✅ This session\'s templates cleared and its temp loops stopped.');
        } else {
          await reply(`🎯 *Temp Spammer Guide*:\nUsage: ${prefix}temp [add|start|stop|clear]\nExample: ${prefix}temp add Eren is back!`);
        }
        break;
      }

      default: {
        const activePrefix = config.prefix || '%';
        await replyWithBrandingImage(
          formatUnknownCommandMessage(text, cmd || '', activePrefix)
        );
        break;
      }
    }
  }

  private isTempTickActive(
    chatJid: string,
    interval: NodeJS.Timeout,
    expectedConnGen: number,
    expectedTempGen: number
  ): boolean {
    return (
      this.isConnected
      && !this.isLifecycleBlocked()
      && this.connectGeneration === expectedConnGen
      && this.tempLoopGeneration === expectedTempGen
      && this.tempIntervals.get(chatJid) === interval
    );
  }

  private startTempLoop(chatJid: string, delaySec: number): NodeJS.Timeout {
    const existing = this.tempIntervals.get(chatJid);
    if (existing) {
      clearInterval(existing);
      this.tempIntervals.delete(chatJid);
    }

    const expectedConnGen = this.connectGeneration;
    const expectedTempGen = this.tempLoopGeneration;
    const interval = setInterval(async () => {
      if (!this.isTempTickActive(chatJid, interval, expectedConnGen, expectedTempGen)) {
        clearInterval(interval);
        if (this.tempIntervals.get(chatJid) === interval) {
          this.tempIntervals.delete(chatJid);
        }
        return;
      }
      try {
        const latestConfig = await this.getSessionConfig();
        if (!this.isTempTickActive(chatJid, interval, expectedConnGen, expectedTempGen)) {
          clearInterval(interval);
          if (this.tempIntervals.get(chatJid) === interval) {
            this.tempIntervals.delete(chatJid);
          }
          return;
        }
        const activeTemplates = latestConfig?.tempTexts || [];
        if (activeTemplates.length === 0) return;
        const pickText = activeTemplates[Math.floor(Math.random() * activeTemplates.length)];
        const footerCount = (this.tempFooterCounts.get(chatJid) || 0) + 1;
        const textToSend = `${pickText}\n\n${getRandomWatermark()}\n乂 ❥ ${footerCount} 父 ✧`;
        if (!this.isTempTickActive(chatJid, interval, expectedConnGen, expectedTempGen)) {
          return;
        }
        const sent = await this.sendSafe(chatJid, { text: textToSend });
        if (sent) {
          this.tempFooterCounts.set(chatJid, footerCount);
        }
      } catch (err: any) {
        if (this.isTempTickActive(chatJid, interval, expectedConnGen, expectedTempGen)) {
          await this.addLog('error', `Temp Spammer error: ${err.message}`);
        }
      }
    }, Math.max(1, delaySec) * 1000);

    interval.unref?.();
    this.tempIntervals.set(chatJid, interval);
    return interval;
  }

  private async executeSafeTempWipe() {
    const expectedConnGen = this.connectGeneration;
    const expectedEpoch = this.lifecycleEpoch;
    return SessionManager.wipeSessionTempData(this.sessionId, () =>
      dbWipeSessionTempData(this.sessionId, {
        expectedLifecycleEpoch: expectedEpoch,
        shouldCommit: () =>
          this.connectGeneration === expectedConnGen
          && !isSessionDeleting(this.sessionId)
      })
    );
  }

  private async mutateSessionTemplateLines(
    fileName: TemplateFileName,
    mutator: (lines: string[]) => string[],
    extraFields?: Partial<BotSession>
  ) {
    const expectedConnGen = this.connectGeneration;
    const { result } = await updateSessionTemplateLines(
      this.sessionId,
      fileName,
      mutator,
      () => readDefaultTemplateLines(fileName),
      {
        expectedLifecycleEpoch: this.lifecycleEpoch,
        extraFields,
        shouldCommit: () => this.canCommitForGeneration(expectedConnGen)
      }
    );
    if (result.ok && !result.skipped && !result.stale) {
      this.invalidateConfigCache();
    }
    return result;
  }

  private isLeakTickActive(
    chatJid: string,
    interval: NodeJS.Timeout,
    expectedConnGen: number,
    expectedLeakGen: number
  ): boolean {
    return (
      this.isConnected
      && !this.isLifecycleBlocked()
      && this.connectGeneration === expectedConnGen
      && this.leakLoopGeneration === expectedLeakGen
      && this.leakChats.has(chatJid)
      && this.leakIntervals.get(chatJid) === interval
    );
  }

  private startLeakLoop(chatJid: string, delaySec: number): NodeJS.Timeout {
    const existing = this.leakIntervals.get(chatJid);
    if (existing) {
      clearInterval(existing);
      this.leakIntervals.delete(chatJid);
    }

    const expectedConnGen = this.connectGeneration;
    const expectedLeakGen = this.leakLoopGeneration;
    const timer = setInterval(async () => {
      if (!this.isLeakTickActive(chatJid, timer, expectedConnGen, expectedLeakGen)) {
        clearInterval(timer);
        if (this.leakIntervals.get(chatJid) === timer) {
          this.leakIntervals.delete(chatJid);
        }
        return;
      }
      try {
        const latest = await this.getSessionConfig();
        if (!this.isLeakTickActive(chatJid, timer, expectedConnGen, expectedLeakGen)) {
          clearInterval(timer);
          if (this.leakIntervals.get(chatJid) === timer) {
            this.leakIntervals.delete(chatJid);
          }
          return;
        }
        const imgs = latest?.leakImages || [];
        if (imgs.length === 0) return;
        const pick = imgs[Math.floor(Math.random() * imgs.length)];
        if (!this.isLeakTickActive(chatJid, timer, expectedConnGen, expectedLeakGen)) {
          return;
        }
        await this.sendSafe(chatJid, {
          image: { url: pick.url },
          caption: `${pick.text}\n\n${getRandomWatermark()}`
        });
      } catch (e: any) {
        if (this.isLeakTickActive(chatJid, timer, expectedConnGen, expectedLeakGen)) {
          await this.addLog('error', `Leak loop failed: ${e.message}`);
        }
      }
    }, Math.max(1, delaySec) * 1000);

    timer.unref?.();
    this.leakIntervals.set(chatJid, timer);
    return timer;
  }

  private isMentTickActive(
    chatJid: string,
    interval: NodeJS.Timeout,
    expectedConnGen: number,
    expectedMentGen: number
  ): boolean {
    return (
      this.isConnected
      && !this.isLifecycleBlocked()
      && this.connectGeneration === expectedConnGen
      && this.mentLoopGeneration === expectedMentGen
      && this.mentChats.has(chatJid)
      && this.mentIntervals.get(chatJid) === interval
    );
  }

  private startMentLoop(chatJid: string, delaySec: number, fallbackConfig: BotSession): NodeJS.Timeout {
    const existing = this.mentIntervals.get(chatJid);
    if (existing) {
      clearInterval(existing);
      this.mentIntervals.delete(chatJid);
    }

    const expectedConnGen = this.connectGeneration;
    const expectedMentGen = this.mentLoopGeneration;
    const timer = setInterval(async () => {
      if (!this.isMentTickActive(chatJid, timer, expectedConnGen, expectedMentGen)) {
        clearInterval(timer);
        if (this.mentIntervals.get(chatJid) === timer) {
          this.mentIntervals.delete(chatJid);
        }
        return;
      }
      try {
        const latest = await this.getSessionConfig();
        if (!this.isMentTickActive(chatJid, timer, expectedConnGen, expectedMentGen)) {
          clearInterval(timer);
          if (this.mentIntervals.get(chatJid) === timer) {
            this.mentIntervals.delete(chatJid);
          }
          return;
        }
        const users = latest?.mentUsers || [];
        if (users.length === 0) return;
        const pickUser = users[Math.floor(Math.random() * users.length)];
        const targetJid = pickUser.includes('@') ? pickUser : `${pickUser}@s.whatsapp.net`;

        const mentLines = readSessionTemplateLines(latest || fallbackConfig, 'ment.txt');
        const randomText = mentLines.length > 0
          ? mentLines[Math.floor(Math.random() * mentLines.length)]
          : this.getRandomText(latest || fallbackConfig);

        if (!this.isMentTickActive(chatJid, timer, expectedConnGen, expectedMentGen)) {
          return;
        }
        await this.sendSafe(chatJid, {
          text: `${randomText}\n\n${getRandomWatermark()}`,
          mentions: [targetJid]
        });
      } catch (e: any) {
        if (this.isMentTickActive(chatJid, timer, expectedConnGen, expectedMentGen)) {
          await this.addLog('error', `Ment loop failed: ${e.message}`);
        }
      }
    }, Math.max(1, delaySec) * 1000);

    timer.unref?.();
    this.mentIntervals.set(chatJid, timer);
    return timer;
  }

  public stopLeakLoops(): number {
    this.leakLoopGeneration++;
    const count = new Set([
      ...this.leakIntervals.keys(),
      ...this.leakChats.values()
    ]).size;
    for (const timer of this.leakIntervals.values()) {
      clearInterval(timer);
    }
    this.leakIntervals.clear();
    this.leakChats.clear();
    return count;
  }

  public stopMentLoops(): number {
    this.mentLoopGeneration++;
    const count = new Set([
      ...this.mentIntervals.keys(),
      ...this.mentChats.values()
    ]).size;
    for (const timer of this.mentIntervals.values()) {
      clearInterval(timer);
    }
    this.mentIntervals.clear();
    this.mentChats.clear();
    return count;
  }

  public stopTempLoops(): number {
    this.tempLoopGeneration++;
    const count = this.tempIntervals.size;
    for (const interval of this.tempIntervals.values()) {
      clearInterval(interval);
    }
    this.tempIntervals.clear();
    return count;
  }

  /**
   * Stops every supported active background loop belonging solely to this session.
   * Safe to invoke repeatedly or when no loops are running.
   */
  public stopAllLoops(): {
    hax: boolean;
    lpc: boolean;
    hx: boolean;
    leak: number;
    ment: number;
    temp: number;
    total: number;
  } {
    const hax = this.isHaxRunning || this.haxChatJid !== null || this.haxTimer !== null;
    this.isHaxRunning = false;
    this.haxChatJid = null;
    if (this.haxTimer) {
      clearTimeout(this.haxTimer);
      this.haxTimer = null;
    }

    const lpc = this.cancelActiveLpc();
    const hx = this.stopHxLoop();
    const leak = this.stopLeakLoops();
    const ment = this.stopMentLoops();
    const temp = this.stopTempLoops();
    const total = (hax ? 1 : 0) + (lpc ? 1 : 0) + (hx ? 1 : 0) + leak + ment + temp;

    return { hax, lpc, hx, leak, ment, temp, total };
  }

  public shutdown(emitDisconnectedStatus = true, skipPersistence = false) {
    this.connectGeneration++;
    this.isConnected = false;
    this.isConnecting = false;
    this.qrCode = null;
    this.pairingCode = null;
    this.pendingPairPhone = null;
    this.pairingRequestedForPhone = null;
    this.pairingInFlight = null;
    this.oncePairingCallback = null;
    this.pendingMessages = [];

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.statsFlushTimer) {
      clearTimeout(this.statsFlushTimer);
      this.statsFlushTimer = null;
    }
    if (skipPersistence) {
      this.statsDirty = false;
    } else {
      this.flushStats().catch(() => {});
    }

    this.stopAllLoops();

    if (this.sock) {
      try {
        this.detachSocketListeners();
        this.sock.end(undefined);
      } catch {}
      this.sock = null;
    }

    if (emitDisconnectedStatus) {
      this.emitStatus('Disconnected');
    } else {
      this.lastStatus = 'Disconnected';
    }
    if (!skipPersistence) {
      this.addLog('sys', 'Bot session terminated.');
    }
  }

  private async persistActiveLoopsState(): Promise<boolean> {
    if (this.isLifecycleBlocked()) return false;
    const targetGeneration = this.connectGeneration;
    try {
      const activeLoops = {
        haxChats: this.isHaxRunning && this.haxChatJid ? [this.haxChatJid] : [],
        lpcChats: [],
        leakChats: Array.from(this.leakChats),
        mentChats: Array.from(this.mentChats),
        tempChats: Array.from(this.tempIntervals.keys()).map(chatJid => ({
          chatJid,
          texts: []
        }))
      };
      const sessionRef = doc(db, 'sessions', this.sessionId);
      const res = await updateDoc(
        sessionRef,
        { activeLoops },
        this.lifecycleEpoch,
        () => this.canCommitForGeneration(targetGeneration)
      );
      return Boolean(res?.ok && !res.skipped && !res.stale);
    } catch (err: any) {
      console.error(`[StateRecovery] Failed to save active loops state: ${err.message}`);
      return false;
    }
  }

  private async recoverActiveLoops() {
    const recoveryConnGen = this.connectGeneration;
    const recoveryLeakGen = this.leakLoopGeneration;
    const recoveryMentGen = this.mentLoopGeneration;
    const recoveryTempGen = this.tempLoopGeneration;
    if (this.isLifecycleBlocked() || !this.isConnected) return;
    try {
      const sessionRef = doc(db, 'sessions', this.sessionId);
      const snap = await getDoc(sessionRef);
      if (!snap.exists()) return;
      if (this.isLifecycleBlocked() || !this.isConnected || this.connectGeneration !== recoveryConnGen) return;
      const config = snap.data() as BotSession;
      if (config.status === 'Disconnected') return;
      const state = (config as any).activeLoops;
      if (!state) return;

      await this.addLog('info', 'Recovering active background loops from status database...');
      if (this.isLifecycleBlocked() || !this.isConnected || this.connectGeneration !== recoveryConnGen) return;

      // 1. Hax spam is disabled. Clear legacy persisted state without resuming it.
      if (Array.isArray(state.haxChats) && state.haxChats.length > 0) {
        this.isHaxRunning = false;
        this.haxChatJid = null;
        if (this.haxTimer) {
          clearTimeout(this.haxTimer);
          this.haxTimer = null;
        }
        await this.addLog('warn', 'Skipping legacy Hax recovery: the Hax spam loop is disabled.');
        await this.persistActiveLoopsState();
      }

      // 2. Repeating LPC loops are permanently disabled (clear any legacy persisted entry)
      if (Array.isArray(state.lpcChats) && state.lpcChats.length > 0) {
        await this.addLog('warn', 'Skipping legacy LPC loop recovery: automatic repeating LPC tagging is disabled.');
        await this.persistActiveLoopsState();
      }

      // 3. Recover Leak loop
      if (Array.isArray(state.leakChats) && state.leakChats.length > 0) {
        for (const rawChatJid of state.leakChats) {
          if (
            this.isLifecycleBlocked()
            || !this.isConnected
            || this.connectGeneration !== recoveryConnGen
            || this.leakLoopGeneration !== recoveryLeakGen
          ) {
            break;
          }
          const chatJid = typeof rawChatJid === 'string' ? rawChatJid.trim() : '';
          if (!chatJid) continue;
          if (!this.leakChats.has(chatJid)) {
            await this.addLog('info', `Resuming Leak cascade loop in chat ${chatJid}...`);
            if (
              this.isLifecycleBlocked()
              || !this.isConnected
              || this.connectGeneration !== recoveryConnGen
              || this.leakLoopGeneration !== recoveryLeakGen
            ) {
              break;
            }
            this.leakChats.add(chatJid);
            this.startLeakLoop(chatJid, config.delays?.leak || 30);
          }
        }
      }

      // 4. Recover Ment loop
      if (Array.isArray(state.mentChats) && state.mentChats.length > 0) {
        for (const rawChatJid of state.mentChats) {
          if (
            this.isLifecycleBlocked()
            || !this.isConnected
            || this.connectGeneration !== recoveryConnGen
            || this.mentLoopGeneration !== recoveryMentGen
          ) {
            break;
          }
          const chatJid = typeof rawChatJid === 'string' ? rawChatJid.trim() : '';
          if (!chatJid) continue;
          if (!this.mentChats.has(chatJid)) {
            await this.addLog('info', `Resuming Ment ping loop in chat ${chatJid}...`);
            if (
              this.isLifecycleBlocked()
              || !this.isConnected
              || this.connectGeneration !== recoveryConnGen
              || this.mentLoopGeneration !== recoveryMentGen
            ) {
              break;
            }
            this.mentChats.add(chatJid);
            this.startMentLoop(chatJid, config.delays?.ment || 10, config);
          }
        }
      }

      // 5. Recover Temp Spammer loop (normalize legacy string entries & re-check lifecycle state)
      if (Array.isArray(state.tempChats) && state.tempChats.length > 0) {
        for (const tmco of state.tempChats) {
          if (
            this.isLifecycleBlocked()
            || !this.isConnected
            || this.connectGeneration !== recoveryConnGen
            || this.tempLoopGeneration !== recoveryTempGen
          ) {
            break;
          }
          const rawJid = typeof tmco === 'string'
            ? tmco
            : (tmco && typeof tmco === 'object' ? tmco.chatJid : '');
          const chatJid = typeof rawJid === 'string' ? rawJid.trim() : '';
          if (!chatJid) continue;
          if (!this.tempIntervals.has(chatJid)) {
            await this.addLog('info', `Resuming Temp Spammer loop in chat ${chatJid}...`);
            if (
              this.isLifecycleBlocked()
              || !this.isConnected
              || this.connectGeneration !== recoveryConnGen
              || this.tempLoopGeneration !== recoveryTempGen
            ) {
              break;
            }
            const delaySec = config.delays?.temp || 5;
            this.startTempLoop(chatJid, delaySec);
          }
        }
      }

    } catch (err: any) {
      console.error(`[StateRecovery] Loop recovery error: ${err.message}`);
      await this.addLog('error', `Active loop recovery crashed: ${err.message}`);
    }
  }
}

// Master Session Manager Map
class WhatsAppSessionManager {
  private activeInstances = new Map<string, WhatsAppBotInstance>();
  private deletingSessions = new Set<string>();
  private globalBinder: ((sessionId: string, inst: WhatsAppBotInstance) => void) | null = null;

  constructor() {
    // Background Supervisor Loop: safely checks every 120 seconds with per-session isolation
    const supervisorTimer = setInterval(async () => {
      try {
        const active = await getAllActiveSessions();
        for (const data of active) {
          if (this.isDeleting(data.id) || isSessionDeleting(data.id)) {
            continue;
          }
          try {
            const inst = this.getOrCreateInstance(data.id);
            if (!inst.isConnected && !inst.isConnecting && data.status !== 'Disconnected') {
              console.log(`[Supervisor] Bot node ${data.id} (+${data.phoneNumber || 'unlinked'}) is offline but marked ${data.status}. Spawning auto-reconnect...`);
              inst.connect().catch((err) => {
                console.error(`[Supervisor] Auto-reconnect failed for ${data.id}:`, err?.message || err);
              });
            }
          } catch (sessionErr: any) {
            console.error(`[Supervisor] Session ${data.id} check error (isolated):`, sessionErr?.message || sessionErr);
          }
        }
      } catch (err: any) {
        console.error('[Supervisor] Keep-alive daemon error:', err?.message || err);
      }
    }, 120000);
    supervisorTimer.unref?.();
  }

  public markDeleting(sessionId: string): void {
    this.deletingSessions.add(sessionId);
  }

  public unmarkDeleting(sessionId: string): void {
    this.deletingSessions.delete(sessionId);
  }

  public isDeleting(sessionId: string): boolean {
    return this.deletingSessions.has(sessionId);
  }

  public registerGlobalBinder(binder: (sessionId: string, inst: WhatsAppBotInstance) => void) {
    this.globalBinder = binder;
  }

  public getOrCreateInstance(sessionId: string): WhatsAppBotInstance {
    let inst = this.activeInstances.get(sessionId);
    if (!inst) {
      inst = new WhatsAppBotInstance(sessionId);
      this.activeInstances.set(sessionId, inst);
      if (this.globalBinder) {
        try {
          this.globalBinder(sessionId, inst);
        } catch (err) {
          console.error(`[SessionManager] Fail to bind events for ${sessionId} during creation:`, err);
        }
      }
    }
    return inst;
  }

  public getInstance(sessionId: string): WhatsAppBotInstance | undefined {
    return this.activeInstances.get(sessionId);
  }

  public invalidateSessionCache(sessionId: string): void {
    const inst = this.activeInstances.get(sessionId);
    if (inst) {
      inst.invalidateConfigCache();
    }
  }

  public removeInstance(sessionId: string, skipPersistence = false): boolean {
    const inst = this.activeInstances.get(sessionId);
    if (!inst) {
      return false;
    }
    this.activeInstances.delete(sessionId);
    inst.shutdown(true, skipPersistence);
    return true;
  }

  /**
   * Stops a running session using the existing lifecycle marker:
   * blocks concurrent starts/reconnects/config writes while persisting
   * the stopped state, removes the runtime once after commit, leaves the
   * runtime intact if persistence fails, and always clears the marker.
   */
  public async stopSession(
    sessionId: string,
    persistDisconnected: () => Promise<{
      ok: boolean;
      skipped?: boolean;
      stale?: boolean;
      reason?: string;
    }>
  ): Promise<
    | { ok: true; stoppedRuntime: boolean }
    | { ok: false; conflict: true; result?: never }
    | {
        ok: false;
        conflict: false;
        result: { ok: boolean; skipped?: boolean; stale?: boolean; reason?: string };
      }
  > {
    if (this.isDeleting(sessionId)) {
      return { ok: false, conflict: true };
    }

    this.markDeleting(sessionId);
    try {
      const result = await persistDisconnected();
      if (!result.ok || result.skipped || result.stale) {
        return { ok: false, conflict: false, result };
      }

      const stoppedRuntime = this.removeInstance(sessionId, true);
      return { ok: true, stoppedRuntime };
    } finally {
      this.unmarkDeleting(sessionId);
    }
  }

  /**
   * Safely wipes a session's temporary templates and loops using the lifecycle
   * marker so concurrent starts/reconnects/config writes cannot race with wipe.
   * In-memory temp loops are only stopped after persistence commits cleanly.
   */
  public async wipeSessionTempData(
    sessionId: string,
    persistWipe: () => Promise<{
      ok: boolean;
      skipped?: boolean;
      stale?: boolean;
      reason?: string;
    }>
  ): Promise<
    | { ok: true }
    | { ok: false; conflict: true; result?: never }
    | {
        ok: false;
        conflict: false;
        result: { ok: boolean; skipped?: boolean; stale?: boolean; reason?: string };
      }
  > {
    if (this.isDeleting(sessionId)) {
      return { ok: false, conflict: true };
    }

    this.markDeleting(sessionId);
    try {
      const result = await persistWipe();
      if (!result.ok || result.skipped || result.stale) {
        return { ok: false, conflict: false, result };
      }

      const inst = this.activeInstances.get(sessionId);
      if (inst) {
        inst.stopTempLoops();
        inst.invalidateConfigCache();
      }
      return { ok: true };
    } finally {
      this.unmarkDeleting(sessionId);
    }
  }

  public getActiveSessionIds(): string[] {
    return Array.from(this.activeInstances.keys());
  }

  public shutdownAll() {
    for (const [, inst] of this.activeInstances) {
      try {
        inst.shutdown();
      } catch {
        // Isolate teardown errors
      }
    }
    this.activeInstances.clear();
  }
}

export const SessionManager = new WhatsAppSessionManager();
