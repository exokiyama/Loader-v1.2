import {isRemoveMtxtCommand} from './cases.js';
type Mutate=(fileName:'hater.txt'|'mon.txt',mutate:(lines:string[])=>string[])=>Promise<{ok:boolean;skipped?:boolean;stale?:boolean}>;
export interface RemoveMtxtCommandContext{content:string;mutateSessionTemplateLines:Mutate;reply:(text:string)=>Promise<void>;}
export async function handleRemoveMtxtCommand(c:RemoveMtxtCommandContext,command='rmmtxt'):Promise<boolean>{
if(!isRemoveMtxtCommand(command))return false;
if(!c.content){await c.reply('❌ Specify EXACT text to remove from mon.txt.');return true;}
const saveRes=await c.mutateSessionTemplateLines('mon.txt',lines=>lines.filter(l=>l!==c.content));
if(!saveRes.ok||saveRes.skipped||saveRes.stale){await c.reply('⚠️ Failed to update mon.txt for this session. Please retry.');return true;}
await c.reply('✅ Removed line from this session\'s mon.txt.');return true;
}
