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
  return normalize(jid).split('@')[0].split(':')[0].replace(/\\D/g, '');
}

function isConfiguredOwner(jid: string, owners: unknown, normalize: (value: string) => string): boolean {
  const phone = participantPhone(jid, normalize);
  if (!Array.isArray(owners)) return false;
  return owners.some((owner) => {
    const value = String(owner ?? '').trim();
    if (!value) return false;
    const ownerPhone = value.includes('@')
      ? participantPhone(value, normalize)
      : value.replace(/\\D/g, '');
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

  const results: string[] = [];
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

    const isProtected = (participant: any) => {
      const jid = normalize(participant.id);
      return jid === botJid
        || (creatorJid && jid === creatorJid)
        || participant.admin === 'superadmin'
        || isConfiguredOwner(jid, ownerIds, normalize);
    };

    const modeLabel = mode === 'demote'
      ? 'ADMIN DEMOTION'
      : mode === 'kick-all'
        ? 'MEMBER CLEAR'
        : 'ADMIN REMOVAL';

    const targets = meta.participants.filter((participant: any) => {
      if (isProtected(participant)) return false;
      if (mode === 'demote') return Boolean(participant.admin);
      if (mode === 'kick-admins') return Boolean(participant.admin);
      return true;
    });

    for (const participant of targets) {
      const number = shortNumber(participant.id, normalize);
      try {
        const action = mode === 'demote' ? 'demote' : 'remove';
        await c.sock.groupParticipantsUpdate(c.chatJid, [participant.id], action);
        succeeded.push(number);
      } catch (error: any) {
        failed.push(`${number} (${String(error?.message || 'failed').slice(0, 70)})`);
      }
      if (targets.length > 1) await c.delay(mode === 'demote' ? 1200 : 1500);
    }

    results.push(`✦ Mode: ${modeLabel}`);
    results.push(`✓ Successful: ${succeeded.length}`);
    results.push(`✗ Failed: ${failed.length}`);
    results.push(`♛ Protected: ${ownerIds.length} configured owner(s) + creator + bot`);
    if (succeeded.length) {
      results.push(mode === 'demote' ? '\\n*Demoted admins:*' : '\\n*Removed members:*');
      results.push(...succeeded.map((number) => `• ${number}`));
    }
    if (failed.length) {
      results.push('\\n*Failed actions:*');
      results.push(...failed.map((entry) => `• ${entry}`));
    }
    if (!targets.length) results.push('No eligible members found.');

    const caption = [
      '☣️ *ＮＵＫＥ  ＲＥＰＯＲＴ*',
      '╭━━━━━━━━━━━━━━',
      ...results,
      '╰━━━━━━━━━━━━━━',
      '乂 HAXTANX-LOADER V1.2'
    ].join('\\n');

    const artwork = [
      'public/assets/branding/zoro-accent.webp',
      'public/assets/branding/yuji-accent.webp',
      'public/assets/branding/toji-hero.webp'
    ];
    const imagePath = c.path.resolve(c.process.cwd(), artwork[Math.floor(Math.random() * artwork.length)]);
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
