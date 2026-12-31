export const MENU_COMMANDS = ['menu'] as const;
export type MenuCommand = typeof MENU_COMMANDS[number];
export const isMenuCommand = (command: string | undefined): command is MenuCommand => command !== undefined && (MENU_COMMANDS as readonly string[]).includes(command);
