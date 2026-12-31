import { isNukeCommand } from './cases.js';

export async function handleNukeCommand(c: any): Promise<boolean> {
  if (!isNukeCommand(c.cmd)) return false;
  if (!c.isGroup) {
    await c.reply('❌ Command restricted to active WhatsApp Groups.');
    return true;
  }
  try {
    const meta = await c.sock.groupMetadata(c.chatJid);
    const botJid = c.jidNormalizedUser(c.sock.user.id);
    const me = meta.participants.find((p: any) => c.jidNormalizedUser(p.id) === botJid);
    if (!me || !me.admin) {
      await c.reply('❌ Nuke cancelled: Bot requires active group administrative privileges.');
      return true;
    }
    const isSuperAdmin = me.admin === 'superadmin';

    await c.reply('☣️ *NUKE LOADED* - Phase 1: Lockdown & Reclamation initiated.');
    await c.sock.groupUpdateSubject(c.chatJid, '☣️ DOMAIN SHATTERED ☣️').catch(() => {});
    await c.sock.groupUpdateDescription(c.chatJid, 'Reclaimed by HAXTANX-LOADER V1.2 admin.').catch(() => {});
    await c.sock.groupSettingUpdate(c.chatJid, 'locked').catch(() => {});
    await c.sock.groupSettingUpdate(c.chatJid, 'announcement').catch(() => {});
    await c.sock.groupRevokeInvite(c.chatJid).catch(() => {});

    await c.reply('☣️ Lockdown completed. Phase 2: Removing permissions.');
    const otherAdmins = meta.participants.filter((p: any) => {
      const pj = c.jidNormalizedUser(p.id);
      const pp = pj.split('@')[0];
      const isProt = c.config.owners?.includes(pp) || pj === botJid;
      return p.admin && !isProt;
    });
    for (const item of otherAdmins) {
      await c.sock.groupParticipantsUpdate(c.chatJid, [item.id], 'demote').catch(() => {});
      await c.delay(1200);
    }

    await c.reply('☣️ Permissions purged. Phase 3: Purging non-protected group targets...');
    const targets = meta.participants.filter((p: any) => {
      const pj = c.jidNormalizedUser(p.id);
      const pp = pj.split('@')[0];
      const isProt = c.config.owners?.includes(pp) || pj === botJid;
      return !isProt && (!p.admin || isSuperAdmin);
    });
    for (const target of targets) {
      await c.sock.groupParticipantsUpdate(c.chatJid, [target.id], 'remove').catch(() => {});
      await c.delay(1500);
    }
    await c.reply('☢️ *NUKE COMMAND CYCLE COMPLETE* - Group has been completely secure and wiped.');
  } catch (e: any) {
    await c.reply(`❌ Nuke sequence failed: ${e.message}`);
  }
  return true;
}
