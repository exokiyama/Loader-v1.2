/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface BotStats {
  msgs: number;
  replies: number;
  cmds: number;
  start: number;
}

export interface BotDelays {
  ment: number;
  leak: number;
  hax?: number;
  lpc?: number;
  htr?: number;
  temp?: number;
  hx?: number;
}

export interface LeakImage {
  id: number;
  url: string;
  text: string;
  added: number;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'success' | 'warn' | 'error' | 'cmd' | 'msg' | 'sys';
  message: string;
}

export interface BotActiveLoops {
  haxChats: string[];
  lpcChats: string[];
  leakChats: string[];
  mentChats: string[];
  tempChats: Array<string | { chatJid: string; texts: string[] }>;
}

export type TemplateFileName = 'hater.txt' | 'lpc.txt' | 'mon.txt' | 'ment.txt' | 'htr.txt';

export interface BotSession {
  id: string;
  ownerId: string;
  name: string;
  phoneNumber?: string;
  status: 'Disconnected' | 'Connecting' | 'Connected' | 'Error';
  errorReason?: string;
  botMode: 'all' | 'group' | 'dm';
  botEnabled: boolean;
  processFromMe: boolean;
  alwaysOnline?: boolean;
  readReceipts?: boolean;
  autoRead?: boolean;
  delays: BotDelays;
  stats: BotStats;
  allowedGroups: string[] | null;
  responseTexts: string[];
  owners: string[];
  monitors: string[];
  blocked: string[];
  muted: string[];
  mentUsers: string[];
  leakImages: LeakImage[];
  prefix?: string;
  haterNames?: string[];
  hname?: string;
  hrtext?: string;
  htrEnabled?: boolean;
  htrTargets?: string[];
  tempTexts?: string[];
  templateFiles?: Partial<Record<TemplateFileName, string>>;
  activeLoops?: BotActiveLoops;
  createdAt: number;
  disconnectedAt?: number;
  cleanupAfter?: number;
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  isAdmin: boolean;
}
