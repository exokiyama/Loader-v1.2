import {isAddHatxtCommand} from './cases.js';
type Mutate=(fileName:'hater.txt'|'mon.txt',mutate:(lines:string[])=>string[])=>Promise<{ok:boolean;skipped?:boolean;stale?:boolean}>;
export interface AddHatxtCommandContext{content:string;mutateSessionTemplateLines:Mutate;reply:(text:string)=>Promise<void>;}
export async function handleAddHatxtCommand(c:AddHatxtCommandContext,command='addhatxt'):Promise<boolean>{
if(!isAddHatxtCommand(command))return false;
if(!c.content){await c.reply('❌ Please specify text content to append.');return true;}
const resolved=c.content.replace(/\\n/g,'\n');
const additions=resolved.split('\n').map(l=>l.trim()).filter(Boolean);
if(additions.length===0){await c.reply('❌ Please specify non-empty text content to append.');return true;}
const saveRes=await c.mutateSessionTemplateLines('hater.txt',lines=>[...lines,...additions]);
if(!saveRes.ok||saveRes.skipped||saveRes.stale){await c.reply('⚠️ Failed to save hater.txt for this session. Please retry.');return true;}
await c.reply('✅ Text successfully appended to this session\'s hater.txt!');return true;
}
