import {isAddHaterCommand} from './cases.js';
export interface AddHaterCommandContext{name:string;haterNames:string[];sessionRef:any;updateDoc:(ref:any,fields:any)=>Promise<any>;reply:(text:string)=>Promise<void>;}
export async function handleAddHaterCommand(c:AddHaterCommandContext,command='addhater'):Promise<boolean>{
if(!isAddHaterCommand(command))return false;
if(!c.name){await c.reply('❌ Specify hater nickname or tag.');return true;}
const updated=Array.from(new Set([...c.haterNames,c.name]));
await c.updateDoc(c.sessionRef,{haterNames:updated});
await c.reply(`✅ Added *${c.name}* to our targets.`);return true;
}
