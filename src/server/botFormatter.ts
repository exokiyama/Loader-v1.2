export const BOT_BRAND_NAME = 'HAXTANX-LOADER V1.2';

export const BRANDING_ARTWORK_PATHS = [
  'public/assets/branding/zoro-accent.webp',
  'public/assets/branding/yuji-accent.webp',
  'public/assets/branding/toji-hero.webp'
] as const;

export const KNOWN_COMMANDS = [
  'add',
  'addbot',
  'addhatxt',
  'addtext',
  'banchk',
  'addhater',
  'addmtxt',
  'addmonitor',
  'addowner',
  'block',
  'blocked',
  'hax',
  'haters',
  'help',
  'hx',
  'join',
  'leak',
  'leave',
  'left',
  'lpc',
  'ment',
  'menu',
  'monitors',
  'mute',
  'nuke',
  'online',
  'autoread',
  'read',
  'owners',
  'ping',
  'pre',
  'removeowner',
  'removemonitor',
  'rm',
  'rmhatxt',
  'rmtext',
  'rmhater',
  'rmmtxt',
  'rmtext',
  'set',
  'stats',
  'stop',
  'stopall',
  'stoplpc',
  'temp',
  'unblock',
  'unmute',
  'wipe'
] as const;

const DIVIDER = '✧･ﾟ: *✧･ﾟ:*';

export function formatHeaderBox(title: string, subtitle?: string): string {
  return [
    `✦ 𝑯𝑨𝑿𝑻𝑨𝑵𝑿 ･ﾟ✧ ${title}`,
    ...(subtitle ? [`❖ ${subtitle}`] : [])
  ].join('\n');
}

function stylizeCommand(value: string): string {
  return Array.from(value).map(char => {
    const code = char.charCodeAt(0);
    if (code >= 65 && code <= 90) return String.fromCodePoint(0x1D400 + code - 65);
    if (code >= 97 && code <= 122) return String.fromCodePoint(0x1D41A + code - 97);
    if (code >= 48 && code <= 57) return String.fromCodePoint(0x1D7CE + code - 48);
    return char;
  }).join('');
}

export function formatUptime(startMs: number, nowMs = Date.now()): string {
  const safeStart = Number.isFinite(startMs) && startMs > 0 ? startMs : nowMs;
  const totalSeconds = Math.max(0, Math.floor((nowMs - safeStart) / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function levenshteinDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const saved = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      previous = saved;
    }
  }
  return row[b.length];
}

export function suggestClosestCommand(input: string, maxDistance = 2): string | null {
  const normalized = (input || '').trim().toLowerCase();
  if (!normalized) return null;

  const match = KNOWN_COMMANDS
    .map(candidate => ({ candidate, score: levenshteinDistance(normalized, candidate) }))
    .filter(item => item.score <= maxDistance)
    .sort((a, b) => a.score - b.score || a.candidate.localeCompare(b.candidate))[0];

  return match ? match.candidate : null;
}

export interface PingCardParams {
  isConnected: boolean;
  sessionName: string;
  sessionId: string;
  latencyMs: number;
  activeLoops: number;
  mode: string;
  prefix: string;
}

export function formatPingCard(params: PingCardParams): string {
  const statusLabel = params.isConnected ? 'ONLINE' : 'OFFLINE';
  const safeLatency = Math.max(0, Math.round(params.latencyMs));
  return [
    formatHeaderBox('HAXTANX • PING', `${BOT_BRAND_NAME}`),
    '',
    `✦ Status: 𝐒𝐓𝐀𝐓𝐔𝐒 • ${statusLabel}`,
    `✦ Latency: ${safeLatency} ms`,
    `✦ Session: ${params.sessionName} (${params.sessionId})`,
    `✦ Mode: ${params.mode.toUpperCase()} • Prefix: \`${params.prefix}\``,
    `✦ Active loops: ${params.activeLoops}`,
    DIVIDER
  ].join('\n');
}

export interface MenuMessageParams {
  prefix: string;
  sessionName: string;
  activeLoops: number;
}

export function formatMenuMessage(params: MenuMessageParams): { caption: string; body: string } {
  const p = params.prefix || '%';
  const caption = `✦ ${BOT_BRAND_NAME} • COMMAND MENU`;
  const sections: Array<[string, string[]]> = [
    ['CONTROL', ['help', 'menu', 'ping', 'stats', 'banchk', 'pre', 'online on', 'online off', 'read on', 'read off', 'autoread on', 'autoread off', 'stopall']],
    ['OWNERS', ['owners', 'addowner', 'removeowner']],
    ['FILTERS', ['blocked', 'block', 'unblock', 'mute', 'unmute']],
    ['MONITORS', ['monitors', 'addmonitor', 'removemonitor']],
    ['TEXT & HTR', ['addmtxt', 'rmmtxt', 'add htr', 'rm htr', 'haters', 'addhater', 'rmhater', 'addhatxt', 'rmhatxt']],
    ['LOOPS & TEMPLATES', ['leak start', 'leak stop', 'ment start', 'ment stop', 'hx', 'hx stop', 'lpc', 'temp add', 'temp start', 'temp stop', 'temp clear', 'wipe', 'set del']],
    ['GROUPS', ['join', 'left', 'leave', 'nuke']],
    ['BOT', ['addbot']]
  ];
  const body = [
    formatHeaderBox('HAXTANX', 'LOADER V1.2 • COMMAND MENU'),
    `Prefix: ${p} • Session: ${params.sessionName} • Active loops: ${params.activeLoops}`,
    '',
    ...sections.flatMap(([heading, commands]) => [
      `▸ *${heading}*`,
      ...commands.map(command => `  ✧ ${p}${stylizeCommand(command)}`)
    ]),
    '',
    DIVIDER
  ].join('\n');
  return { caption, body };
}

export interface HelpMessageParams {
  prefix: string;
  topic?: string;
  maxLpcTargets?: number;
}

export function formatHelpMessage(params: HelpMessageParams): { caption: string; body: string } {
  const p = params.prefix || '%';
  const topic = (params.topic || '').trim().toLowerCase();
  const sections: Array<[string, string[]]> = [
    ['CONTROL', ['help', 'menu', 'ping', 'stats', 'banchk', 'pre', 'set del', 'online on', 'online off', 'read on', 'read off', 'autoread on', 'autoread off', 'stopall', 'addbot']],
    ['OWNERS', ['owners', 'addowner', 'removeowner']],
    ['MONITORS', ['monitors', 'addmonitor', 'removemonitor', 'addmtxt', 'rmmtxt']],
    ['FILTERS', ['blocked', 'block', 'unblock', 'mute', 'unmute']],
    ['HX', ['hx', 'hx stop']],
    ['HTR', ['add htr', 'rm htr', 'add hname', 'add hrtext', 'add hatxt', 'rm hatxt', 'addhater', 'rmhater', 'haters']],
    ['LPC', ['lpc', 'stoplpc', 'add lptxt', 'rm lptxt']],
    ['TEMP', ['temp add', 'temp start', 'temp stop', 'temp clear', 'wipe']],
    ['GROUPS', ['leak start', 'leak stop', 'ment start', 'ment stop', 'join', 'left', 'leave', 'nuke']]
  ];
  const aliases: Record<string, string> = {
    ping: 'CONTROL', stats: 'CONTROL', menu: 'CONTROL', pre: 'CONTROL', set: 'CONTROL',
    online: 'CONTROL', read: 'CONTROL', autoread: 'CONTROL', banchk: 'CONTROL', addbot: 'CONTROL',
    owners: 'OWNERS', addowner: 'OWNERS', removeowner: 'OWNERS',
    monitors: 'MONITORS', addmonitor: 'MONITORS', removemonitor: 'MONITORS',
    addmtxt: 'MONITORS', rmmtxt: 'MONITORS',
    blocked: 'FILTERS', block: 'FILTERS', unblock: 'FILTERS', mute: 'FILTERS', unmute: 'FILTERS',
    hx: 'HX', hax: 'HTR', htr: 'HTR', haters: 'HTR',
    lpc: 'LPC', stoplpc: 'LPC', temp: 'TEMP', wipe: 'TEMP',
    leak: 'GROUPS', ment: 'GROUPS', join: 'GROUPS', left: 'GROUPS', leave: 'GROUPS', nuke: 'GROUPS'
  };
  const selected = sections.find(([name]) => name.toLowerCase() === topic)?.[0] || aliases[topic];
  const visible = topic && selected ? sections.filter(([name]) => name === selected) : sections;
  const topicNotice = topic && !selected ? `Unknown topic "${topic}". Showing full command list.\n\n` : '';
  const body = [
    formatHeaderBox(`HAXTANX • HELP${topic && selected ? ` (${selected})` : ''}`, `${BOT_BRAND_NAME} • Prefix: ${p}`),
    '',
    topicNotice,
    ...visible.flatMap(([heading, commands]) => [
      `▸ *${heading}*`,
      ...commands.map(command => `  ✧ ${p}${stylizeCommand(command)}`)
    ]),
    '',
    DIVIDER
  ].join('\n');
  const caption = `✦ ${BOT_BRAND_NAME} • HELP${topic && selected ? ` (${selected})` : ''}`;
  return { caption, body };
}

export interface StatsMessageParams {
  sessionName: string;
  sessionId: string;
  prefix: string;
  mode: string;
  isConnected: boolean;
  startMs: number;
  msgs: number;
  replies: number;
  cmds: number;
  ownersCount: number;
  textsCount: number;
  hatersCount: number;
  activeLoops: number;
  nowMs?: number;
}

export function formatStatsMessage(params: StatsMessageParams): { caption: string; body: string } {
  const uptime = formatUptime(params.startMs, params.nowMs);
  const status = params.isConnected ? 'ONLINE' : 'OFFLINE';

  const caption = [
    `✦ ${BOT_BRAND_NAME} • STATS`,
    `Session: ${params.sessionName} • ${status}`,
    `Uptime: ${uptime} • Active loops: ${params.activeLoops}`,
    `Msgs: ${params.msgs} • Replies: ${params.replies} • Cmds: ${params.cmds}`
  ].join('\n');

  const body = [
    formatHeaderBox('HAXTANX • STATS', `${params.sessionName} (${params.sessionId})`),
    '',
    `✦ Status: ${status} • Mode: ${params.mode.toUpperCase()}`,
    `✦ Prefix: ${params.prefix} • Uptime: ${uptime}`,
    '',
    '▸ *TRAFFIC*',
    `  ✧ Messages received: ${params.msgs}`,
    `  ✧ Replies dispatched: ${params.replies}`,
    `  ✧ Commands processed: ${params.cmds}`,
    '',
    '▸ *SESSION STATE*',
    `  ✧ Active loops: ${params.activeLoops}`,
    `  ✧ Owners registered: ${params.ownersCount}`,
    `  ✧ Cached replies: ${params.textsCount}`,
    `  ✧ Haters listed: ${params.hatersCount}`,
    DIVIDER
  ].join('\n');

  return { caption, body };
}

export function formatUnknownCommandMessage(
  entered: string,
  commandToken: string,
  prefix: string
): string {
  const p = prefix || '%';
  const suggestion = suggestClosestCommand(commandToken);
  const lines = [
    formatHeaderBox('UNKNOWN COMMAND', BOT_BRAND_NAME),
    '',
    `✗ Unrecognized: \`${entered.trim().slice(0, 64)}\``,
    ...(suggestion ? [`✦ Did you mean: ${p}${stylizeCommand(suggestion)}?`] : []),
    '',
    `Quick commands: ${p}${stylizeCommand('menu')} ･ ${p}${stylizeCommand('help')} ･ ${p}${stylizeCommand('stats')} ･ ${p}${stylizeCommand('ping')} ･ ${p}${stylizeCommand('stopall')}`,
    DIVIDER
  ];
  return lines.join('\n');
}

export function formatNodePairingCard(nodeId: string, phone: string, pairingCode: string): string {
  return [
    formatHeaderBox('NODE ACTIVATED', BOT_BRAND_NAME),
    '',
    `✦ Name: *${nodeId.replace('_', ' ')}*`,
    `✦ Number: +${phone}`,
    `✦ Pairing Code: *${pairingCode}*`,
    '✦ Waiting for WhatsApp device link...',
    DIVIDER
  ].join('\n');
}
