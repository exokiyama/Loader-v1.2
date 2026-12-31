import {isRemoveHatxtCommand} from './cases.js';
type Mutate=(fileName:'hater.txt'|'mon.txt',mutate:(lines:string[])=>string[])=>Promise<{ok:boolean;skipped?:boolean;stale?:boolean}>;
export interface RemoveHatxtCommandContext{content:string;mutateSessionTemplateLines:Mutate;reply:(text:string)=>Promise<void>;}
export async function handleRemoveHatxtCommand(c:RemoveHatxtCommandContext,command='rmhatxt'):Promise<boolean>{
if(!isRemoveHatxtCommand(command))return false;
if(!c.content){await c.reply('❌ Please specify exact text to remove from hater.txt.');return true;}
const saveRes=await c.mutateSessionTemplateLines('hater.txt',lines=>lines.filter(l=>l!==c.content));
if(!saveRes.ok||saveRes.skipped||saveRes.stale){await c.reply('⚠️ Failed to update hater.txt for this session. Please retry.');return true;}
await c.reply('✅ Target line removed from this session\'s hater.txt.');return true;
}
