import {isAddMtxtCommand} from './cases.js';
type Mutate=(fileName:'hater.txt'|'mon.txt',mutate:(lines:string[])=>string[])=>Promise<{ok:boolean;skipped?:boolean;stale?:boolean}>;
export interface AddMtxtCommandContext{content:string;mutateSessionTemplateLines:Mutate;reply:(text:string)=>Promise<void>;}
export async function handleAddMtxtCommand(c:AddMtxtCommandContext,command='addmtxt'):Promise<boolean>{
if(!isAddMtxtCommand(command))return false;
if(!c.content){await c.reply('❌ Specify mon.txt append text.');return true;}
const resolved=c.content.replace(/\\n/g,'\n');const additions=resolved.split('\n').map(l=>l.trim()).filter(Boolean);
if(additions.length===0){await c.reply('❌ Specify non-empty mon.txt append text.');return true;}
const saveRes=await c.mutateSessionTemplateLines('mon.txt',lines=>[...lines,...additions]);
if(!saveRes.ok||saveRes.skipped||saveRes.stale){await c.reply('⚠️ Failed to save mon.txt for this session. Please retry.');return true;}
await c.reply('✅ Text successfully appended to this session\'s mon.txt for auto-monitoring replies.');return true;
}
