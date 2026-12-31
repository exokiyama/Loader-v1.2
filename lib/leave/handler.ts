import {isLeaveCommand} from './cases.js';
export interface LeaveCommandContext{isGroup:boolean;chatJid:string;sock:any;reply:(text:string)=>Promise<void>;addLog:(level:string,message:string)=>Promise<void>;}
export async function handleLeaveCommand(c:LeaveCommandContext,command='leave'):Promise<boolean>{
if(!isLeaveCommand(command))return false;
if(!c.isGroup){await c.reply('❌ This command can only be run in WhatsApp group chats.');return true;}
await c.reply('🚪 Leaving group per owner override...');
try{await c.sock.groupLeave(c.chatJid);}catch(e:any){await c.addLog('error',`Left group failed: ${e.message}`);}return true;
}
