import { isOwnersCommand } from './cases.js';
export async function handleOwnersCommand(c:any):Promise<boolean>{await c.reply(`👑 *OWNERS LIST*:\n\n`+(c.config.owners?.map((o:string,i:number)=>`${i+1}. +${o}`).join('\n')||'None'));return true;}
