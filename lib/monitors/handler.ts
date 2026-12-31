import { isMonitorsCommand } from './cases.js';
export async function handleMonitorsCommand(c:any):Promise<boolean>{await c.reply(`🎯 *MONITORS LIST*:\n\n`+(c.config.monitors?.map((o:string,i:number)=>`${i+1}. +${o}`).join('\n')||'None'));return true;}
