export const MONITORS_COMMANDS = ["monitors"] as const;
export function isMonitorsCommand(command:string):boolean{return (MONITORS_COMMANDS as readonly string[]).includes(command);}
