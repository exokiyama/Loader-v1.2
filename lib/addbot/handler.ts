import { isAddBotCommand } from './cases.js';
export async function handleAddBotCommand(c: any): Promise<boolean> {
  if (!isAddBotCommand(c.cmd)) return false;
  const botJid = c.normalizeJid(c.sock?.user?.id);
  const botLid = c.normalizeJid(c.sock?.user?.lid);
  const isMain = c.isOwnerIdentity(c.config.owners, c.config.phoneNumber, botJid, botLid, c.senderJid, c.identityStore, c.mainOwnerLids);
  if (!isMain) { await c.reply('❌ Unauthorized: Only a registered session owner can provision new WhatsApp bot nodes.'); return true; }
  const rawPhone = c.args[1]?.trim();
  const phone = rawPhone?.replace(/\\D/g, '');
  if (!phone || phone.length < 10 || phone.length > 15) {
    await c.reply(`❌ Usage: ${c.prefix}addbot 92XXXXXXXXXX (Include country code, no + or spaces)`);
    return true;
  }
  const activeSessions = c.getActiveSessionIds();
  const nextIndex = activeSessions.length + 1;
  const newId = `Bot_${nextIndex}_${Math.random().toString(36).substring(2, 6)}`;
  await c.reply(`⏳ [ Initializing ${newId.replace('_', ' ')}... ]`);
  const newSessionPayload = {
    id: newId, ownerId: c.config.ownerId || 'admin_root', name: `WhatsApp Node ${nextIndex}`,
    phoneNumber: phone, status: 'Connecting', botEnabled: true, botMode: 'all', processFromMe: true,
    delays: { ment: 10, leak: 30, hax: 12, lpc: 10, htr: 2, temp: 5 },
    stats: { msgs: 0, replies: 0, cmds: 0, start: Date.now() },
    allowedGroups: [], responseTexts: ["Hello! I'm currently busy — I'll reply soon.", "Message received via Haxtanx-Loader V1.2."],
    owners: c.config.owners || [c.senderPhone], monitors: [], blocked: [], muted: [], mentUsers: [], leakImages: [],
    prefix: '%', haterNames: [], hname: 'Eren', hrtext: 'yooo bro', htrEnabled: false, htrTargets: [], tempTexts: [], createdAt: Date.now()
  };
  await c.saveSession(newSessionPayload);
  const newSession = c.getOrCreateInstance(newId);
  newSession.oncePairing(async (pairingCode: string) => { await c.reply(c.formatNodePairingCard(newId, phone, pairingCode)); });
  newSession.connect(phone).catch(async (e: any) => { await c.reply(`❌ Failure generating pairing: ${e.message}. Launch bot via panel.`); });
  return true;
}
