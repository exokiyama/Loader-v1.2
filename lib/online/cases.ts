export const ONLINE_COMMANDS = ["online"] as const;
export function isOnlineCommand(command:string):boolean{return (ONLINE_COMMANDS as readonly string[]).includes(command);}
