import { isNukeCommand } from './cases.js';

type NukeMode = 'demote' | 'kick-all' | 'kick-admins';

function getMode(args: string[]): NukeMode | null {
  const sub = args.slice(1).map((part: string) => part.toLowerCase());
  if (sub.length === 0) return 'demote';
  if (sub.length === 1 && sub[0] === 'kick') return 'kick-all';
  if (sub.length === 2 && sub[0] === 'nikl' && sub[1] === 'admin') return 'kick-admins';
  return null;
}

function participantPhone(jid: string, normalize: (value: string) => string): string {
  return normalize(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
}

function isConfiguredOwner(jid: string, owners: unknown, normalize: (value: string) => string): boolean {
  const phone = participantPhone(jid, normalize);
  if (!Array.isArray(owners)) return false;
  return owners.some((owner) => {
    const value = String(owner ?? '').trim();
    if (!value) return false;
    const ownerPhone = value.includes('@')
      ? participantPhone(value, normalize)
      : value.replace(/\D/g, '');
    return ownerPhone.length > 0 && ownerPhone === phone;
  });
}

function shortNumber(jid: string, normalize: (value: string) => string): string {
  return `+${participantPhone(jid, normalize) || 'unknown'}`;
}

export async function handleNukeCommand(c: any): Promise<boolean> {
  if (!isNukeCommand(c.cmd)) return false;

  const mode = getMode(c.args || []);
  if (!mode) {
    await c.reply(
      '☣️ *NUKE COMMANDS*\n' +
      '╭─ %nuke — Admins demote\n' +
      '├─ %nuke kick — Kick all members\n' +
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
    const creatorJid = meta.owner ? normalize(meta.owner) : '';
    const bot = meta.participants.find((p: any) => normalize(p.id) === botJid);

    if (!bot?.admin) {
      await c.reply('❌ *NUKE ABORTED* — Bot ko group admin banana zaroori hai.');
      return true;
    }

    const protectedJids = new Set<string>([botJid]);
    for (const participant of meta.participants) {
      const jid = normalize(participant.id);
      if ((creatorJid && jid === creatorJid) || participant.admin === 'superadmin') {
        protectedJids.add(jid);
        continue;
      }

      const resolved = await c.identityStore.resolveJid(jid, c.sock, c.chatJid).catch(() => null);
      const resolvedPhone = resolved?.pn
        || (resolved?.pnJid ? c.extractUserPart(resolved.pnJid) : '');
      if (
        isConfiguredOwner(jid, ownerIds, normalize)
        || (resolvedPhone && ownerIds.some((owner: any) => String(owner).replace(/\\D/g, '') === String(resolvedPhone).replace(/\\D/g, '')))
      ) {
        protectedJids.add(jid);
      }
    }

    const modeLabel = mode === 'demote'
      ? 'ADMIN DEMOTION'
      : mode === 'kick-all'
        ? 'MEMBER CLEAR'
        : 'ADMIN REMOVAL';

    const targets = meta.participants.filter((participant: any) => {
      if (protectedJids.has(normalize(participant.id))) return false;
      if (mode === 'demote' || mode === 'kick-admins') return Boolean(participant.admin);
      return true;
    });

    for (const participant of targets) {
      const number = shortNumber(participant.id, normalize);
      try {
        await c.sock.groupParticipantsUpdate(
          c.chatJid,
          [participant.id],
          mode === 'demote' ? 'demote' : 'remove'
        );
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
      `♛ Protected: ${ownerIds.length} configured owner(s) + creator + bot`
    ];
    if (succeeded.length) {
      reportLines.push(mode === 'demote' ? '\n*Demoted admins:*' : '\n*Removed members:*');
      reportLines.push(...succeeded.map((number) => `• ${number}`));
    }
    if (failed.length) {
      reportLines.push('\n*Failed actions:*');
      reportLines.push(...failed.map((entry) => `• ${entry}`));
    }
    if (!targets.length) reportLines.push('No eligible members found.');

    const caption = [
      '☣️ *ＮＵＫＥ  ＲＥＰＯＲＴ*',
      '╭━━━━━━━━━━━━━━',
      ...reportLines,
      '╰━━━━━━━━━━━━━━',
      '乂 HAXTANX-LOADER V1.2'
    ].join('\n');

    const artwork = [
      'public/assets/branding/zoro-accent.webp',
      'public/assets/branding/yuji-accent.webp',
      'public/assets/branding/toji-hero.webp'
    ];
    const imagePath = c.path.resolve(
      c.process.cwd(),
      artwork[Math.floor(Math.random() * artwork.length)]
    );
    try {
      const image = c.fs.readFileSync(imagePath);
      await c.sendSafe(c.chatJid, { image, caption: caption.slice(0, 1024) }, { quoted: c.msg });
    } catch {
      await c.reply(caption);
    }
  } catch (error: any) {
    const message = String(error?.message || 'Unknown error').slice(0, 180);
    await c.reply(`❌ *NUKE FAILED*\n${message}`);
  }

  return true;
}
