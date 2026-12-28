import {
  areJidsSameUser,
  isJidGroup,
  isLidUser,
  isPnUser,
  jidNormalizedUser
} from '@whiskeysockets/baileys';

export const CUSTOM_PAIRING_CODE = 'HAXTECHZ';

export interface ResolvedIdentity {
  /** Best WhatsApp JID to use in `mentions` / sending (preserves real LID if PN unavailable) */
  jid: string;
  /** Verified @s.whatsapp.net JID if known */
  pnJid: string | null;
  /** Verified @lid JID if known */
  lidJid: string | null;
  /** Plain phone number digits if PN is known */
  pn: string | null;
  /** Plain LID digits if LID is known */
  lid: string | null;
  /** True when backed by a verified JID/PN/LID mapping rather than unverified raw digits */
  verified: boolean;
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
    const key = lidOrDigits.includes('@') ? extractUserPart(lidOrDigits) : lidOrDigits.replace(/\D/g, '');
    return this.lidToPn.get(key) || null;
  }

  public getCachedLidForPn(pnOrDigits: string): string | null {
    const key = pnOrDigits.includes('@') ? extractUserPart(pnOrDigits) : pnOrDigits.replace(/\D/g, '');
    return this.pnToLid.get(key) || null;
  }

  /**
   * Returns true if `a` and `b` represent the same WhatsApp user (exact normalized JID,
   * matching digits of same type, or verified PN <-> LID mapping).
   */
  public areSameIdentity(a?: string | null, b?: string | null): boolean {
    if (!a || !b) return false;
    const rawA = a.trim();
    const rawB = b.trim();
    if (!rawA || !rawB) return false;

    const normA = rawA.includes('@') ? normalizeJid(rawA) : null;
    const normB = rawB.includes('@') ? normalizeJid(rawB) : null;

    if (normA && normB) {
      if (normA === normB) return true;
      try {
        if (areJidsSameUser(normA, normB)) return true;
      } catch {
        // Continue to mapping check
      }
    }

    const digitsA = normA ? extractUserPart(normA) : rawA.replace(/\D/g, '');
    const digitsB = normB ? extractUserPart(normB) : rawB.replace(/\D/g, '');
    if (!digitsA || !digitsB) return false;

    // If both are bare digits or same domain, direct digit match
    const typeA = normA ? (isLidJid(normA) ? 'lid' : 'pn') : 'unknown';
    const typeB = normB ? (isLidJid(normB) ? 'lid' : 'pn') : 'unknown';
    if ((typeA === typeB || typeA === 'unknown' || typeB === 'unknown') && digitsA === digitsB) {
      return true;
    }

    // Cross-domain verified mapping lookup
    const mappedLidForA = this.pnToLid.get(digitsA);
    if (mappedLidForA && extractUserPart(mappedLidForA) === digitsB) return true;

    const mappedPnForA = this.lidToPn.get(digitsA);
    if (mappedPnForA && extractUserPart(mappedPnForA) === digitsB) return true;

    const mappedLidForB = this.pnToLid.get(digitsB);
    if (mappedLidForB && extractUserPart(mappedLidForB) === digitsA) return true;

    const mappedPnForB = this.lidToPn.get(digitsB);
    if (mappedPnForB && extractUserPart(mappedPnForB) === digitsA) return true;

    return false;
  }

  /**
   * Resolves a JID (PN or LID) using cache + Baileys LIDMappingStore + optional group metadata.
   * Never blindly fabricates a PN JID from an LID.
   */
  public async resolveJid(
    rawJid: string,
    sock?: any,
    groupJid?: string | null
  ): Promise<ResolvedIdentity | null> {
    const norm = normalizeJid(rawJid);
    if (!norm) return null;

    const lidStore = sock?.signalRepository?.lidMapping;

    if (isPnJid(norm)) {
      const pnDigits = extractUserPart(norm);
      let lidJid = this.pnToLid.get(pnDigits) || null;
      if (!lidJid && lidStore && typeof lidStore.getLIDForPN === 'function') {
        try {
          const found = await lidStore.getLIDForPN(norm, { useUSync: false });
          if (found && isLidJid(found)) {
            lidJid = normalizeJid(found);
            if (lidJid) this.recordPair(norm, lidJid);
          }
        } catch {
          // Non-fatal
        }
      }
      return {
        jid: norm,
        pnJid: norm,
        lidJid,
        pn: pnDigits,
        lid: lidJid ? extractUserPart(lidJid) : null,
        verified: true
      };
    }

    if (isLidJid(norm)) {
      const lidDigits = extractUserPart(norm);
      let pnJid = this.lidToPn.get(lidDigits) || null;

      if (!pnJid && lidStore && typeof lidStore.getPNForLID === 'function') {
        try {
          const found = await lidStore.getPNForLID(norm);
          if (found && isPnJid(found)) {
            pnJid = normalizeJid(found);
            if (pnJid) this.recordPair(pnJid, norm);
          }
        } catch {
          // Non-fatal
        }
      }

      // If still unknown and in a group, inspect group metadata participants for PN <-> LID pair
      if (!pnJid && groupJid && isJidGroup(groupJid) && sock && typeof sock.groupMetadata === 'function') {
        try {
          const meta = await sock.groupMetadata(groupJid);
          this.recordFromGroupParticipants(meta?.participants || [], sock);
          pnJid = this.lidToPn.get(lidDigits) || null;
        } catch {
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
        verified: true
      };
    }

    return null;
  }

  /**
   * Resolves a numeric phone number input to a verified WhatsApp identity via cache,
   * Baileys LID mapping store, and optional `sock.onWhatsApp`.
   */
  public async resolvePhoneNumber(rawPhone: string, sock?: any): Promise<ResolvedIdentity | null> {
    const cleanPhone = normalizePhoneNumber(rawPhone);
    if (!cleanPhone) return null;

    const candidateJid = `${cleanPhone}@s.whatsapp.net`;
    let pnJid: string | null = candidateJid;
    let lidJid = this.pnToLid.get(cleanPhone) || null;
    let verified = Boolean(lidJid);

    if (sock && typeof sock.onWhatsApp === 'function') {
      try {
        const lookup = await sock.onWhatsApp(cleanPhone);
        const match = Array.isArray(lookup) ? lookup[0] : null;
        if (match && match.exists === false) {
          return null;
        }
        if (match?.jid && isPnJid(match.jid)) {
          pnJid = normalizeJid(match.jid) || candidateJid;
          verified = true;
        }
        if (match?.lid && isLidJid(match.lid)) {
          lidJid = normalizeJid(match.lid);
          if (lidJid && pnJid) {
            this.recordPair(pnJid, lidJid, sock);
          }
          verified = true;
        }
      } catch {
        // If transient network lookup fails, keep normalized PN JID only if formatted validly
      }
    }

    const lidStore = sock?.signalRepository?.lidMapping;
    if (!lidJid && pnJid && lidStore && typeof lidStore.getLIDForPN === 'function') {
      try {
        const found = await lidStore.getLIDForPN(pnJid, { useUSync: false });
        if (found && isLidJid(found)) {
          lidJid = normalizeJid(found);
          if (lidJid) {
            this.recordPair(pnJid, lidJid);
            verified = true;
          }
        }
      } catch {
        // Non-fatal
      }
    }

    const finalPn = pnJid || candidateJid;
    return {
      jid: finalPn,
      pnJid: finalPn,
      lidJid,
      pn: extractUserPart(finalPn),
      lid: lidJid ? extractUserPart(lidJid) : null,
      verified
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
    const senderDigits = extractUserPart(senderJid);
    if (isLidJid(senderJid) && staticOwnerLids.has(senderDigits)) {
      return true;
    }
    const mappedLid = identityStore.getCachedLidForPn(senderJid);
    if (mappedLid && staticOwnerLids.has(extractUserPart(mappedLid))) {
      return true;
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
  groupJid?: string | null
): Promise<{ targets: ResolvedIdentity[]; invalidTokens: string[] }> {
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
    const resolved = await identityStore.resolveJid(jid, sock, groupJid);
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
    const cleanPhone = normalizePhoneNumber(token);
    if (cleanPhone) {
      const resolved = await identityStore.resolvePhoneNumber(cleanPhone, sock);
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
      if (token.startsWith('@')) {
        const maybePhone = normalizePhoneNumber(token.slice(1));
        if (maybePhone) {
          // Only allow `@92300...` when the caller literally supplied a valid numeric phone number
          const resolved = await identityStore.resolvePhoneNumber(maybePhone, sock);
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

  return { targets, invalidTokens };
}
