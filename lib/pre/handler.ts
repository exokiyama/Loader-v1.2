import { isPrefixCommand } from './cases.js';
export interface PrefixCommandContext { newPrefix?: string; sessionRef: any; updateDoc: (ref:any, fields:any) => Promise<any>; reply:(text:string)=>Promise<void>; }
export async function handlePrefixCommand(context:PrefixCommandContext,command='pre'):Promise<boolean>{
 if(!isPrefixCommand(command))return false;
 if(!context.newPrefix||context.newPrefix.length>2){await context.reply('❌ Please specify a valid short prefix character (1-2 chars).');return true;}
 await context.updateDoc(context.sessionRef,{prefix:context.newPrefix});
 await context.reply(`✅ *Success:* The trigger prefix has been dynamically shifted to '${context.newPrefix}'`);return true;
}
