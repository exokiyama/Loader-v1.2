import { isJoinCommand } from './cases.js';
export interface JoinCommandContext { link?: string; sock:any; reply:(text:string)=>Promise<void>; }
export async function handleJoinCommand(context:JoinCommandContext,command='join'):Promise<boolean>{
 if(!isJoinCommand(command))return false;
 if(!context.link){await context.reply('❌ Please specify a valid WhatsApp group invite link.');return true;}
 const match=context.link.match(/(?:chat\\.whatsapp\\.com\\/)(?:invite\\/)?([a-zA-Z0-9]{20,24})/i);
 const inviteCode=match?match[1]:context.link;
 try{await context.sock.groupAcceptInvite(inviteCode);await context.reply('✅ Successfully joined group!');}
 catch(e:any){await context.reply(`❌ Failed to join group: ${e.message}`);}return true;
}
