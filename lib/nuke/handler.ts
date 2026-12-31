import sharp from 'sharp';
import { isNukeCommand } from './cases.js';

type NukeMode = 'demote' | 'kick-all' | 'kick-admins';

function getMode(args: string[]): NukeMode | null {
  const sub = args.slice(1).map((part: string) => part.toLowerCase());
  if (sub.length === 0) return 'demote';
  if (sub.length === 1 && sub[0] === 'kick') return 'kick-all';
  if (sub.length === 2 && sub[0] === 'nikl' && sub[1] === 'admin') return 'kick-admins';
  return null;
}

function ownerIdentity(owner: unknown, normalize: (value: string) => string): string {
  const value = String(owner ?? '').trim();
  if (!value) return '';
  if (value.includes('@')) return normalize(value);
  const digits = value.replace(/\D/g, '');
  return digits ? normalize(`${digits}@s.whatsapp.net`) : '';
}

function shortNumber(
  jid: string,
  resolvedPhone: string | null | undefined,
  normalize: (value: string) => string,
  extractUserPart: (value: string) => string
): string {
  const phone = resolvedPhone || extractUserPart(normalize(jid));
  return `+${phone || 'unknown'}`;
}

const GROUP_SUBJECT = 'Daddy Hamza is here';
const GROUP_DESCRIPTION = 'Daddy Hamza domain';
const BRAND_ASSETS = [
  'public/assets/branding/zoro-accent.webp',
  'public/assets/branding/yuji-accent.webp',
  'public/assets/branding/toji-hero.webp',
  'public/assets/branding/anos-ban-checker.png'
] as const;

function randomAsset(c: any): string {
  return c.path.resolve(
    c.process.cwd(),
    BRAND_ASSETS[Math.floor(Math.random() * BRAND_ASSETS.length)]
  );
}

async function applyGroupSettings(c: any): Promise<string[]> {
  const outcomes: string[] = [];
  const run = async (label: string, action: () => Promise<unknown>) => {
    try {
      await action();
      outcomes.push(`✓ ${label}`);
    } catch (error: any) {
      outcomes.push(`✗ ${label}: ${String(error?.message || 'failed').slice(0, 90)}`);
    }
  };

  await run('Group name', () => c.sock.groupUpdateSubject(c.chatJid, GROUP_SUBJECT));
  await run('Group description', () => c.sock.groupUpdateDescription(c.chatJid, GROUP_DESCRIPTION));
  await run('Invite link reset', () => c.sock.groupRevokeInvite(c.chatJid));
  await run('Messages: admins only', () => c.sock.groupSettingUpdate(c.chatJid, 'announcement'));
  await run('Group info: admins only', () => c.sock.groupSettingUpdate(c.chatJid, 'locked'));
  await run('History sharing: admins only', () => c.sock.groupMemberShareHistoryMode(c.chatJid, 'admin_share'));

  const profilePath = randomAsset(c);
  await run('Group PFP (random asset)', async () => {
    const image = await sharp(profilePath).rotate().resize(640, 640, {
      fit: 'cover',
      position: 'attention'
    }).jpeg({ quality: 88 }).toBuffer();
    await c.sock.updateProfilePicture(c.chatJid, { buffer: image }, { width: 640, height: 640 });
  });

  const themePath = randomAsset(c);
  await run('Group chat theme (random asset)', async () => {
    const image = await sharp(themePath).rotate().resize(1600, 900, {
      fit: 'cover',
      position: 'attention'
    }).jpeg({ quality: 86 }).toBuffer();
    await c.sock.sendMessage(c.chatJid, {
      chatTheme: {
        colorScheme: 'Royal-Blue',
        wallpaper: {
          type: 'custom',
          image: { buffer: image },
          dim: 0.18
        }
      }
    });
  });

  return outcomes;
}

export async function handleNukeCommand(c: any): Promise<boolean> {
  if (!isNukeCommand(c.cmd)) return false;

  const mode = getMode(c.args || []);
  if (!mode) {
    await c.reply(
      '☣️ *NUKE COMMANDS*\\n' +
      '╭─ %nuke — Admins demote\\n' +
      '├─ %nuke kick — Kick all members\\n' +
      '╰─ %nuke nikl admin — Kick admins only'
    );
    return true;
  }

  if (!c.isGroup) {
    await c.reply('❌ *NUKE ABORTED* — Ye command sirf groups mein use ho sakti hai.');
    return true;
  }

  const succeeded: string[] = [];
  const failed: string[] = [];
  const botJid = c.jidNormalizedUser(c.sock.user.id);
  const normalize = (jid: string) => c.jidNormalizedUser(jid);
  const ownerIds = Array.isArray(c.config.owners) ? c.config.owners : [];

  try {
    const meta = await c.sock.groupMetadata(c.chatJid);
    const participants = Array.isArray(meta.participants) ? meta.participants : [];

    c.identityStore.recordFromGroupParticipants(participants, c.sock);

    const botIdentity = await c.identityStore.resolveJid(botJid, c.sock, c.chatJid).catch(() => null);
    const creatorJid = meta.owner ? normalize(meta.owner) : '';
    const creatorIdentity = creatorJid
      ? await c.identityStore.resolveJid(creatorJid, c.sock, c.chatJid).catch(() => null)
      : null;

    const resolvedParticipants = new Map<string, any>();
    for (const participant of participants) {
      const jid = normalize(participant.id);
      const resolved = await c.identityStore.resolveJid(jid, c.sock, c.chatJid).catch(() => null);
      resolvedParticipants.set(jid, resolved);
    }

    const sameIdentity = (first?: string | null, second?: string | null): boolean => {
      if (!first || !second) return false;
      return c.identityStore.areSameIdentity(first, second);
    };

    const bot = participants.find((participant: any) => {
      const jid = normalize(participant.id);
      const resolved = resolvedParticipants.get(jid);
      return sameIdentity(jid, botJid)
        || sameIdentity(resolved?.pnJid, botIdentity?.pnJid)
        || sameIdentity(resolved?.lidJid, botIdentity?.lidJid);
    });

    if (!bot?.admin) {
      await c.reply('❌ *NUKE ABORTED* — Bot ko group admin banana zaroori hai.');
      return true;
    }

    const configuredOwners = ownerIds
      .map((owner: unknown) => ownerIdentity(owner, normalize))
      .filter(Boolean);

    const protectedJids = new Set<string>();
    for (const participant of participants) {
      const jid = normalize(participant.id);
      const resolved = resolvedParticipants.get(jid);
      const isCreator = participant.admin === 'superadmin'
        || sameIdentity(jid, creatorJid)
        || sameIdentity(resolved?.pnJid, creatorIdentity?.pnJid)
        || sameIdentity(resolved?.lidJid, creatorIdentity?.lidJid);
      const isBot = sameIdentity(jid, botJid)
        || sameIdentity(resolved?.pnJid, botIdentity?.pnJid)
        || sameIdentity(resolved?.lidJid, botIdentity?.lidJid);
      const isOwner = configuredOwners.some((ownerJid: string) =>
        sameIdentity(jid, ownerJid)
        || sameIdentity(resolved?.pnJid, ownerJid)
        || sameIdentity(resolved?.lidJid, ownerJid)
      );

      if (isCreator || isBot || isOwner) protectedJids.add(jid);
    }

    const settingsResults = await applyGroupSettings(c);
    const modeLabel = mode === 'demote'
      ? 'ADMIN DEMOTION'
      : mode === 'kick-all'
        ? 'MEMBER CLEAR'
        : 'ADMIN REMOVAL';

    const targets = participants.filter((participant: any) => {
      if (protectedJids.has(normalize(participant.id))) return false;
      if (mode === 'demote' || mode === 'kick-admins') return Boolean(participant.admin);
      return true;
    });

    for (const participant of targets) {
      const jid = normalize(participant.id);
      const resolved = resolvedParticipants.get(jid);
      const number = shortNumber(participant.id, resolved?.pn, normalize, c.extractUserPart);
      try {
        const result = await c.sock.groupParticipantsUpdate(
          c.chatJid,
          [participant.id],
          mode === 'demote' ? 'demote' : 'remove'
        );
        const item = Array.isArray(result) ? result[0] : null;
        if (item?.status && String(item.status) !== '200') {
          throw new Error(`WhatsApp status ${item.status}`);
        }
        succeeded.push(number);
      } catch (error: any) {
        failed.push(`${number} (${String(error?.message || 'failed').slice(0, 70)})`);
      }
      if (targets.length > 1) await c.delay(mode === 'demote' ? 1200 : 1500);
    }

    const reportLines = [
      `✦ Mode: ${modeLabel}`,
      `✓ Successful: ${succeeded.length}`,
      `✗ Failed: ${failed.length}`,
      `♛ Protected: ${configuredOwners.length} configured owner(s) + creator + bot`,
      '',
      '*Group settings:*',
      ...settingsResults
    ];
    if (succeeded.length) {
      reportLines.push(mode === 'demote' ? '\\n*Demoted admins:*' : '\\n*Removed members:*');
      reportLines.push(...succeeded.map((number) => `• ${number}`));
    }
    if (failed.length) {
      reportLines.push('\\n*Failed member actions:*');
      reportLines.push(...failed.map((entry) => `• ${entry}`));
    }
    if (!targets.length) reportLines.push('No eligible members found.');

    const caption = [
      '☣️ *ＮＵＫＥ  ＲＥＰＯＲＴ*',
      '╭━━━━━━━━━━━━━━',
      ...reportLines,
      '╰━━━━━━━━━━━━━━',
      '乂 HAXTANX-LOADER V1.2'
    ].join('\\n');

    const imagePath = randomAsset(c);
    try {
      const image = c.fs.readFileSync(imagePath);
      await c.sendSafe(c.chatJid, { image, caption: caption.slice(0, 1024) }, { quoted: c.msg });
    } catch {
      await c.reply(caption);
    }
  } catch (error: any) {
    const message = String(error?.message || 'Unknown error').slice(0, 180);
    await c.reply(`❌ *NUKE FAILED*\\n${message}`);
  }

  return true;
}
