import {
  areJidsSameUser,
  isJidGroup,
  isLidUser,
  isPnUser,
  jidNormalizedUser
} from '@whiskeysockets/baileys';

export const CUSTOM_PAIRING_CODE = 'HAXTECHZ';

export type IdentityVerificationStatus =
  | 'verified'
  | 'unverified_lookup_unavailable'
  | 'unverified_lookup_error'
  | 'unverified_empty_result';

export interface ResolvedIdentity {
  /** Best WhatsApp JID to use in `mentions` / sending (preserves real LID if PN unavailable) */
  jid: string;
  /** Verified or normalized @s.whatsapp.net JID if known */
  pnJid: string | null;
  /** Verified @lid JID if known */
  lidJid: string | null;
  /** Plain phone number digits if PN is known */
  pn: string | null;
  /** Plain LID digits if LID is known */
  lid: string | null;
  /** True only when backed by WhatsApp metadata, onWhatsApp confirmation, or a verified PN<->LID mapping */
  verified: boolean;
  /** Detailed verification outcome distinguishing valid formatted phones from WhatsApp-verified identities */
  verificationStatus: IdentityVerificationStatus;
}

type IdentityKind = 'pn' | 'lid' | 'other';

interface ClassifiedIdentity {
  norm: string | null;
  kind: IdentityKind | null;
  digits: string;
}

/**
 * Classifies a raw identity string into an explicit domain (`pn`, `lid`, or `other`).
 * Bare phone numbers are ALWAYS classified as `pn`, never as a wildcard/unknown type.
 */
function classifyIdentity(raw?: string | null): ClassifiedIdentity | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes('@')) {
    const norm = normalizeJid(trimmed);
    if (!norm) return null;
    const digits = extractUserPart(norm);
    if (!digits) return null;
    if (isLidJid(norm)) return { norm, kind: 'lid', digits };
    if (isPnJid(norm)) return { norm, kind: 'pn', digits };
    return { norm, kind: 'other', digits };
  }

  // Bare phone numbers are strictly PN identities
  const normalizedPhone = normalizePhoneNumber(trimmed);
  if (normalizedPhone) {
    return {
      norm: `${normalizedPhone}@s.whatsapp.net`,
      kind: 'pn',
      digits: normalizedPhone
    };
  }

  // Formatted numeric-only strings that fall outside E.164 length checks remain strictly PN
  if (!/[a-zA-Z]/.test(trimmed)) {
    const onlyDigits = trimmed.replace(/[\s\-().+]/g, '');
    if (/^\d+$/.test(onlyDigits) && !/^0+$/.test(onlyDigits)) {
      return {
        norm: null,
        kind: 'pn',
        digits: onlyDigits
      };
    }
  }

  return null;
}

/**
 * Normalizes and validates an international phone number string (7-15 digits).
 * Returns digits-only string or null if invalid.
 */
export function normalizePhoneNumber(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (!cleaned) return null;

  // Reject clearly non-phone text containing letters
  if (/[a-zA-Z]/.test(cleaned)) return null;

  // Strip common visual phone formatting characters
  cleaned = cleaned.replace(/[\s\-().+]/g, '');

  // Normalize international 00 prefix (e.g. 0092... -> 92...)
  if (cleaned.startsWith('00')) {
    cleaned = cleaned.slice(2);
  }

  if (!/^\d{7,15}$/.test(cleaned)) return null;
  // Reject all-zero or leading-zero local numbers without country code
  if (/^0+$/.test(cleaned) || cleaned.startsWith('0')) return null;

  return cleaned;
}

/**
 * Safely normalizes any WhatsApp JID (stripping device suffix like `:12`).
 * Preserves server domain (`@s.whatsapp.net`, `@lid`, `@g.us`).
 */
export function normalizeJid(jid?: string | null): string | null {
  if (!jid || typeof jid !== 'string') return null;
  const trimmed = jid.trim();
  if (!trimmed || !trimmed.includes('@')) return null;
  try {
    return jidNormalizedUser(trimmed);
  } catch {
    const [userPart, serverPart] = trimmed.split('@');
    if (!userPart || !serverPart) return null;
    const baseUser = userPart.split(':')[0];
    if (!baseUser) return null;
    return `${baseUser}@${serverPart.toLowerCase()}`;
  }
}

export function extractUserPart(jid?: string | null): string {
  const norm = normalizeJid(jid);
  if (!norm) return '';
  return norm.split('@')[0] || '';
}

export function isLidJid(jid?: string | null): boolean {
  const norm = normalizeJid(jid);
  if (!norm) return false;
  return Boolean(isLidUser(norm)) || norm.endsWith('@lid');
}

export function isPnJid(jid?: string | null): boolean {
  const norm = normalizeJid(jid);
  if (!norm) return false;
  return Boolean(isPnUser(norm)) || norm.endsWith('@s.whatsapp.net');
}

export function pnToJid(phone: string): string | null {
  const clean = normalizePhoneNumber(phone);
  return clean ? `${clean}@s.whatsapp.net` : null;
}

/**
 * Extracts all `mentionedJid` entries from a Baileys message regardless of message wrapper type.
 */
export function extractMentionedJids(msg: any): string[] {
  const m = msg?.message;
  if (!m || typeof m !== 'object') return [];

  const candidates: Array<string[] | undefined> = [
    m.extendedTextMessage?.contextInfo?.mentionedJid,
    m.imageMessage?.contextInfo?.mentionedJid,
    m.videoMessage?.contextInfo?.mentionedJid,
    m.documentMessage?.contextInfo?.mentionedJid,
    m.audioMessage?.contextInfo?.mentionedJid,
    m.ephemeralMessage?.message?.extendedTextMessage?.contextInfo?.mentionedJid,
    m.viewOnceMessage?.message?.extendedTextMessage?.contextInfo?.mentionedJid,
    m.viewOnceMessageV2?.message?.extendedTextMessage?.contextInfo?.mentionedJid
  ];

  const out: string[] = [];
  for (const list of candidates) {
    if (Array.isArray(list)) {
      for (const item of list) {
        const norm = normalizeJid(item);
        if (norm && !out.includes(norm)) {
          out.push(norm);
        }
      }
    }
  }
  return out;
}

/**
 * Extracts quoted participant JID if message is a reply.
 */
export function extractQuotedParticipant(msg: any): string | null {
  const m = msg?.message;
  if (!m || typeof m !== 'object') return null;
  const participant =
    m.extendedTextMessage?.contextInfo?.participant ||
    m.imageMessage?.contextInfo?.participant ||
    m.videoMessage?.contextInfo?.participant ||
    m.documentMessage?.contextInfo?.participant ||
    m.ephemeralMessage?.message?.extendedTextMessage?.contextInfo?.participant;
  return normalizeJid(participant);
}

/**
 * Per-session isolated PN <-> LID mapping store.
 * Never shares state across sessions.
 * Uses Baileys `signalRepository.lidMapping` when available and caches verified mappings in memory.
 */
function throwIfLpcLookupAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const error = new Error('LPC identity lookup cancelled');
    error.name = 'AbortError';
    throw error;
  }
}

/**
 * Baileys lookup methods do not accept AbortSignal. Race their result against
 * cancellation so the LPC pipeline stops immediately and late results are ignored.
 */
function awaitLpcLookup<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  throwIfLpcLookupAborted(signal);

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener('abort', onAbort);
      const error = new Error('LPC identity lookup cancelled');
      error.name = 'AbortError';
      reject(error);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    operation.then(
      value => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          const error = new Error('LPC identity lookup cancelled');
          error.name = 'AbortError';
          reject(error);
        } else {
          resolve(value);
        }
      },
      error => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

export class SessionIdentityStore {
  private pnToLid = new Map<string, string>(); // normalized pn digits -> normalized lid jid
  private lidToPn = new Map<string, string>(); // normalized lid digits -> normalized pn jid
  private readonly maxEntries = 5000;

  private enforceCap(map: Map<string, string>) {
    if (map.size > this.maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey) map.delete(oldestKey);
    }
  }

  public clear(): void {
    this.pnToLid.clear();
    this.lidToPn.clear();
  }

  public recordPair(pnRaw?: string | null, lidRaw?: string | null, sock?: any): void {
    if (!pnRaw || !lidRaw) return;

    const pnNorm = normalizeJid(pnRaw.includes('@') ? pnRaw : `${pnRaw.replace(/\D/g, '')}@s.whatsapp.net`);
    const lidNorm = normalizeJid(lidRaw.includes('@') ? lidRaw : `${lidRaw.replace(/\D/g, '')}@lid`);

    if (!pnNorm || !lidNorm || !isPnJid(pnNorm) || !isLidJid(lidNorm)) return;

    const pnDigits = extractUserPart(pnNorm);
    const lidDigits = extractUserPart(lidNorm);
    if (!pnDigits || !lidDigits) return;

    const alreadySame = this.pnToLid.get(pnDigits) === lidNorm && this.lidToPn.get(lidDigits) === pnNorm;
    if (alreadySame) return;

    this.pnToLid.set(pnDigits, lidNorm);
    this.lidToPn.set(lidDigits, pnNorm);
    this.enforceCap(this.pnToLid);
    this.enforceCap(this.lidToPn);

    // Sync into Baileys internal LID mapping store when available
    const store = sock?.signalRepository?.lidMapping;
    if (store && typeof store.storeLIDPNMappings === 'function') {
      Promise.resolve(store.storeLIDPNMappings([{ pn: pnNorm, lid: lidNorm }])).catch(() => {});
    }
  }

  public recordFromMessageKey(key: any, sock?: any): void {
    if (!key || typeof key !== 'object') return;
    this.tryPairAlts(key.participant, key.participantAlt, sock);
    this.tryPairAlts(key.remoteJid, key.remoteJidAlt, sock);
  }

  public recordFromContacts(contacts: any[], sock?: any): void {
    if (!Array.isArray(contacts)) return;
    for (const c of contacts) {
      if (!c || typeof c !== 'object') continue;
      if (c.lid && c.phoneNumber) {
        this.recordPair(c.phoneNumber, c.lid, sock);
      } else if (c.id && c.lid) {
        if (isPnJid(c.id)) this.recordPair(c.id, c.lid, sock);
      } else if (c.id && c.phoneNumber) {
        if (isLidJid(c.id)) this.recordPair(c.phoneNumber, c.id, sock);
      }
    }
  }

  public recordFromGroupParticipants(participants: any[], sock?: any): void {
    if (!Array.isArray(participants)) return;
    for (const p of participants) {
      if (!p || typeof p !== 'object') continue;
      if (p.lid && p.phoneNumber) {
        this.recordPair(p.phoneNumber, p.lid, sock);
      } else if (p.id && p.lid && isPnJid(p.id)) {
        this.recordPair(p.id, p.lid, sock);
      } else if (p.id && p.phoneNumber && isLidJid(p.id)) {
        this.recordPair(p.phoneNumber, p.id, sock);
      }
    }
  }

  private tryPairAlts(primary?: string | null, alt?: string | null, sock?: any): void {
    if (!primary || !alt) return;
    if (isPnJid(primary) && isLidJid(alt)) {
      this.recordPair(primary, alt, sock);
    } else if (isLidJid(primary) && isPnJid(alt)) {
      this.recordPair(alt, primary, sock);
    }
  }

  public getCachedPnForLid(lidOrDigits: string): string | null {
    if (!lidOrDigits || typeof lidOrDigits !== 'string') return null;
    if (lidOrDigits.includes('@') && !isLidJid(lidOrDigits)) return null;
    const key = lidOrDigits.includes('@') ? extractUserPart(lidOrDigits) : lidOrDigits.replace(/\D/g, '');
    return key ? (this.lidToPn.get(key) || null) : null;
  }

  public getCachedLidForPn(pnOrDigits: string): string | null {
    if (!pnOrDigits || typeof pnOrDigits !== 'string') return null;
    if (pnOrDigits.includes('@') && !isPnJid(pnOrDigits)) return null;
    const key = pnOrDigits.includes('@') ? extractUserPart(pnOrDigits) : pnOrDigits.replace(/\D/g, '');
    return key ? (this.pnToLid.get(key) || null) : null;
  }

  /**
   * Returns true if `a` and `b` represent the same WhatsApp user:
   * - Exact normalized JID match (including stripping `:device` suffixes)
   * - Same-type PN-to-PN or LID-to-LID digit match (bare phone numbers are strictly PN)
   * - Explicitly recorded, verified PN <-> LID mapping
   * Never treats a bare phone number as equal to an LID merely because digits match.
   */
  public areSameIdentity(a?: string | null, b?: string | null): boolean {
    const clsA = classifyIdentity(a);
    const clsB = classifyIdentity(b);
    if (!clsA || !clsB || !clsA.kind || !clsB.kind) return false;

    // 1. Exact normalized JID match (handles device suffix stripping & bare PN vs PN JID)
    if (clsA.norm && clsB.norm && clsA.norm === clsB.norm) {
      return true;
    }

    // 2. Same-type comparison only
    if (clsA.kind === clsB.kind) {
      if (clsA.kind === 'other') {
        return false;
      }
      if (clsA.norm && clsB.norm) {
        try {
          if (areJidsSameUser(clsA.norm, clsB.norm)) return true;
        } catch {
          // Fall through to exact same-type digit check
        }
      }
      return clsA.digits === clsB.digits;
    }

    // 3. Cross-domain PN <-> LID matching requires an explicitly recorded verified mapping
    if (clsA.kind === 'other' || clsB.kind === 'other') {
      return false;
    }

    const pnDigits = clsA.kind === 'pn' ? clsA.digits : clsB.digits;
    const lidDigits = clsA.kind === 'lid' ? clsA.digits : clsB.digits;

    const mappedLid = this.pnToLid.get(pnDigits);
    if (mappedLid && extractUserPart(mappedLid) === lidDigits) {
      return true;
    }

    const mappedPn = this.lidToPn.get(lidDigits);
    if (mappedPn && extractUserPart(mappedPn) === pnDigits) {
      return true;
    }

    return false;
  }

  /**
   * Resolves a JID (PN or LID) using cache + Baileys LIDMappingStore + optional group metadata.
   * Never blindly fabricates a PN JID from an LID.
   */
  public async resolveJid(
    rawJid: string,
    sock?: any,
    groupJid?: string | null,
    signal?: AbortSignal
  ): Promise<ResolvedIdentity | null> {
    throwIfLpcLookupAborted(signal);
    const norm = normalizeJid(rawJid);
    if (!norm) return null;

    const lidStore = sock?.signalRepository?.lidMapping;

    if (isPnJid(norm)) {
      const pnDigits = extractUserPart(norm);
      let lidJid = this.pnToLid.get(pnDigits) || null;
      if (!lidJid && lidStore && typeof lidStore.getLIDForPN === 'function') {
        try {
          const found = await awaitLpcLookup(Promise.resolve(lidStore.getLIDForPN(norm, { useUSync: false })), signal);
          throwIfLpcLookupAborted(signal);
          if (found && isLidJid(found)) {
            lidJid = normalizeJid(found);
            if (lidJid) this.recordPair(norm, lidJid);
          }
        } catch (error) {
          throwIfLpcLookupAborted(signal);
          // Non-fatal
        }
      }
      return {
        jid: norm,
        pnJid: norm,
        lidJid,
        pn: pnDigits,
        lid: lidJid ? extractUserPart(lidJid) : null,
        verified: true,
        verificationStatus: 'verified'
      };
    }

    if (isLidJid(norm)) {
      const lidDigits = extractUserPart(norm);
      let pnJid = this.lidToPn.get(lidDigits) || null;

      if (!pnJid && lidStore && typeof lidStore.getPNForLID === 'function') {
        try {
          const found = await awaitLpcLookup(Promise.resolve(lidStore.getPNForLID(norm)), signal);
          throwIfLpcLookupAborted(signal);
          if (found && isPnJid(found)) {
            pnJid = normalizeJid(found);
            if (pnJid) this.recordPair(pnJid, norm);
          }
        } catch (error) {
          throwIfLpcLookupAborted(signal);
          // Non-fatal
        }
      }

      // If still unknown and in a group, inspect group metadata participants for PN <-> LID pair
      if (!pnJid && groupJid && isJidGroup(groupJid) && sock && typeof sock.groupMetadata === 'function') {
        try {
          const meta = await awaitLpcLookup(Promise.resolve(sock.groupMetadata(groupJid)), signal);
          throwIfLpcLookupAborted(signal);
          this.recordFromGroupParticipants(meta?.participants || [], sock);
          pnJid = this.lidToPn.get(lidDigits) || null;
        } catch (error) {
          throwIfLpcLookupAborted(signal);
          // Non-fatal
        }
      }

      return {
        // Keep the real LID JID as fallback if PN is unavailable; never fake @s.whatsapp.net from LID digits
        jid: pnJid || norm,
        pnJid,
        lidJid: norm,
        pn: pnJid ? extractUserPart(pnJid) : null,
        lid: lidDigits,
        verified: true,
        verificationStatus: 'verified'
      };
    }

    return null;
  }

  /**
   * Resolves a numeric phone number input to a WhatsApp identity via `sock.onWhatsApp`,
   * cache, and Baileys LID mapping store.
   * Explicitly distinguishes formatted-but-unverified numbers from WhatsApp-verified identities.
   * Returns `null` when the phone number format is invalid or WhatsApp explicitly returns `exists: false`.
   */
  public async resolvePhoneNumber(rawPhone: string, sock?: any, signal?: AbortSignal): Promise<ResolvedIdentity | null> {
    throwIfLpcLookupAborted(signal);
    const cleanPhone = normalizePhoneNumber(rawPhone);
    if (!cleanPhone) return null;

    const candidateJid = `${cleanPhone}@s.whatsapp.net`;
    let pnJid: string = candidateJid;
    let lidJid = this.pnToLid.get(cleanPhone) || null;
    let verified = false;
    let verificationStatus: IdentityVerificationStatus = 'unverified_lookup_unavailable';
    let liveLookupRan = false;

    if (sock && typeof sock.onWhatsApp === 'function') {
      liveLookupRan = true;
      try {
        const lookup = await awaitLpcLookup(Promise.resolve(sock.onWhatsApp(cleanPhone)), signal);
        throwIfLpcLookupAborted(signal);
        if (!Array.isArray(lookup) || lookup.length === 0) {
          verificationStatus = 'unverified_empty_result';
        } else {
          const match = lookup[0];
          if (match && match.exists === false) {
            return null;
          }
          if (match && (match.exists === true || (match.jid && isPnJid(match.jid)))) {
            if (match.jid && isPnJid(match.jid)) {
              pnJid = normalizeJid(match.jid) || candidateJid;
            }
            if (match.lid && isLidJid(match.lid)) {
              lidJid = normalizeJid(match.lid);
              if (lidJid && pnJid) {
                this.recordPair(pnJid, lidJid, sock);
              }
            }
            verified = true;
            verificationStatus = 'verified';
          } else {
            verificationStatus = 'unverified_empty_result';
          }
        }
      } catch (error) {
        throwIfLpcLookupAborted(signal);
        verificationStatus = 'unverified_lookup_error';
      }
    }

    const lidStore = sock?.signalRepository?.lidMapping;
    if (!lidJid && lidStore && typeof lidStore.getLIDForPN === 'function') {
      try {
        const found = await awaitLpcLookup(Promise.resolve(lidStore.getLIDForPN(pnJid, { useUSync: false })), signal);
        throwIfLpcLookupAborted(signal);
        if (found && isLidJid(found)) {
          lidJid = normalizeJid(found);
          if (lidJid) {
            this.recordPair(pnJid, lidJid);
          }
        }
      } catch (error) {
        throwIfLpcLookupAborted(signal);
        // Non-fatal
      }
    }

    // If live onWhatsApp did not run, a verified PN<->LID mapping confirms the identity.
    // If live onWhatsApp returned empty or threw, do NOT silently promote to verified.
    if (!liveLookupRan && lidJid) {
      verified = true;
      verificationStatus = 'verified';
    }

    return {
      jid: pnJid,
      pnJid,
      lidJid,
      pn: extractUserPart(pnJid),
      lid: lidJid ? extractUserPart(lidJid) : null,
      verified,
      verificationStatus
    };
  }
}

/**
 * Checks whether a list of owner strings matches the sender's identity (PN, LID, or verified mapping).
 */
export function isOwnerIdentity(
  owners: string[] | undefined,
  botPhone: string | undefined,
  botJid: string | null,
  botLid: string | null,
  senderJid: string,
  identityStore: SessionIdentityStore,
  staticOwnerLids?: Set<string>
): boolean {
  if (botJid && identityStore.areSameIdentity(senderJid, botJid)) return true;
  if (botLid && identityStore.areSameIdentity(senderJid, botLid)) return true;
  if (botPhone && identityStore.areSameIdentity(senderJid, botPhone)) return true;

  if (Array.isArray(owners)) {
    for (const owner of owners) {
      if (owner && identityStore.areSameIdentity(senderJid, owner)) {
        return true;
      }
    }
  }

  if (staticOwnerLids && staticOwnerLids.size > 0) {
    if (isLidJid(senderJid)) {
      const senderDigits = extractUserPart(senderJid);
      if (staticOwnerLids.has(senderDigits)) {
        return true;
      }
    } else if (isPnJid(senderJid)) {
      const mappedLid = identityStore.getCachedLidForPn(senderJid);
      if (mappedLid && staticOwnerLids.has(extractUserPart(mappedLid))) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Resolves LPC command targets strictly from real WhatsApp mention metadata
 * or validated numeric phone arguments (never fakes JIDs from visible `@name` text).
 */
export async function resolveLpcTargets(
  msg: any,
  rawArgs: string[],
  identityStore: SessionIdentityStore,
  sock?: any,
  groupJid?: string | null,
  signal?: AbortSignal
): Promise<{ targets: ResolvedIdentity[]; invalidTokens: string[]; unverifiedTargets: ResolvedIdentity[] }> {
  throwIfLpcLookupAborted(signal);
  const targets: ResolvedIdentity[] = [];
  const invalidTokens: string[] = [];
  const seenJids = new Set<string>();

  const pushUnique = (resolved: ResolvedIdentity) => {
    const dedupeKey = resolved.pnJid || resolved.lidJid || resolved.jid;
    if (seenJids.has(dedupeKey)) return;
    // Prevent duplicate entries when one target came in via LID and another via PN
    for (const existing of targets) {
      if (identityStore.areSameIdentity(existing.jid, resolved.jid)) {
        return;
      }
    }
    seenJids.add(dedupeKey);
    targets.push(resolved);
  };

  // 1. Real WhatsApp mention metadata (supports both @s.whatsapp.net and @lid)
  const mentioned = extractMentionedJids(msg);
  for (const jid of mentioned) {
    throwIfLpcLookupAborted(signal);
    const resolved = await identityStore.resolveJid(jid, sock, groupJid, signal);
    throwIfLpcLookupAborted(signal);
    if (resolved) {
      pushUnique(resolved);
    } else {
      invalidTokens.push(jid);
    }
  }

  // 2. Also resolve explicit numeric phone arguments (e.g. `lpc 923000000000`)
  const nonMentionArgs = rawArgs.filter(arg => !arg.startsWith('@'));
  // Combine tokens like `+92 300 0000000` only if there are no letters
  for (const token of nonMentionArgs) {
    throwIfLpcLookupAborted(signal);
    const cleanPhone = normalizePhoneNumber(token);
    if (cleanPhone) {
      const resolved = await identityStore.resolvePhoneNumber(cleanPhone, sock, signal);
      throwIfLpcLookupAborted(signal);
      if (resolved) {
        pushUnique(resolved);
      } else {
        invalidTokens.push(token);
      }
    } else if (mentioned.length === 0) {
      // If user supplied plain text without real mention metadata, flag as invalid instead of guessing
      invalidTokens.push(token);
    }
  }

  // If user typed `@something` with NO real mention metadata attached
  if (mentioned.length === 0) {
    for (const token of rawArgs) {
      throwIfLpcLookupAborted(signal);
      if (token.startsWith('@')) {
        const maybePhone = normalizePhoneNumber(token.slice(1));
        if (maybePhone) {
          // Only allow `@92300...` when the caller literally supplied a valid numeric phone number
          const resolved = await identityStore.resolvePhoneNumber(maybePhone, sock, signal);
          throwIfLpcLookupAborted(signal);
          if (resolved) {
            pushUnique(resolved);
          } else {
            invalidTokens.push(token);
          }
        } else {
          invalidTokens.push(token);
        }
      }
    }
  }

  const unverifiedTargets = targets.filter(t => !t.verified);
  return { targets, invalidTokens, unverifiedTargets };
}
