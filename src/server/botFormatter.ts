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

const DIVIDER = '━━━━━━━━━━━━━━━━━━━━';

export function formatHeaderBox(title: string, subtitle?: string): string {
  const lines = [
    `╭━━〔 ${title} 〕━━╮`
  ];
  if (subtitle) {
    lines.push(`┃ ${subtitle}`);
  }
  lines.push('╰━━━━━━━━━━━━━━━━━━╯');
  return lines.join('\n');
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
    `✦ Status: *${statusLabel}*`,
    `✦ Latency: *${safeLatency} ms*`,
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
  const caption = `✦ ${BOT_BRAND_NAME} • COMMAND MENU\nSession: ${params.sessionName} • Prefix: ${p}`;
  const body = [
    formatHeaderBox('HAXTANX', 'LOADER V1.2 • COMMAND MENU'),
    '',
    `✦ Active prefix: \`${p}\` • Active loops: ${params.activeLoops}`,
    '',
    '▸ *CONTROL*',
    `  ◦ \`${p}help [topic]\` — Command guide`,
    `  ◦ \`${p}ping\` — Live status & latency`,
    `  ◦ \`${p}stats\` — Session metrics`,
    `  ◦ \`${p}banchk <number>\` — WhatsApp ban status check`,
    `  ◦ \`${p}pre <char>\` — Change prefix`,
    `  ◦ \`${p}online on|off\` — Always-online presence`,
    `  ◦ \`${p}read on|off\` — Read receipts permission`,
    `  ◦ \`${p}autoread on|off\` — Auto-mark incoming messages as read`,
    `  ◦ \`${p}stopall\` — Stop active loops`,
    '',
    '▸ *OWNERS & FILTERS*',
    `  ◦ \`${p}owners\``,
    `  ◦ \`${p}addowner\``,
    `  ◦ \`${p}removeowner\``,
    `  ◦ \`${p}blocked\` • \`${p}block\` • \`${p}unblock\``,
    `  ◦ \`${p}mute\` • \`${p}unmute\``,
    '',
    '▸ *AUTO REPLY & TARGETS*',
    `  ◦ \`${p}monitors\` • \`${p}addmonitor\` • \`${p}removemonitor\``,
    `  ◦ \`${p}addmtxt\` • \`${p}rmmtxt\``,
    `  ◦ \`${p}add htr\` • \`${p}rm htr\` • \`${p}haters\``,
    '',
    '▸ *GROUPS, MEDIA & TEMPLATES*',
    `  ◦ \`${p}leak [start|stop]\` — Image loop`,
    `  ◦ \`${p}ment [start|stop]\` — Mention loop`,
    `  ◦ \`${p}hx <text|stop>\` — Bounded custom message`,
    `  ◦ \`${p}temp [add|start|stop|clear]\` — Temp templates`,
    `  ◦ \`${p}lpc @user\` — Verified one-time mention`,
    `  ◦ \`${p}wipe\` — Clear this session's temp data`,
    '',
    DIVIDER,
    `Use \`${p}help\` for the full guide or \`${p}help <topic>\`.`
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

  const topics: Record<string, string[]> = {
    control: [
      '▸ *CONTROL & SETTINGS*',
      `  ◦ \`${p}help [topic]\` — Show command guide`,
      `  ◦ \`${p}menu\` — Compact command menu`,
      `  ◦ \`${p}ping\` — Check status & handler latency`,
      `  ◦ \`${p}stats\` — View live session statistics`,
      `  ◦ \`${p}pre <char>\` — Change command prefix (1–2 chars)`,
      `  ◦ \`${p}set del <type> <sec>\` — Delay [ment|hax|lpc|leak|htr|temp|hx] (2–3600s)`,
      `  ◦ \`${p}stopall\` — Stop every active loop in this session`,
      `  ◦ \`${p}online on|off\` — Always-online presence`,
      `  ◦ \`${p}read on|off\` — Read receipts permission`,
      `  ◦ \`${p}autoread on|off\` — Auto-mark incoming messages as read`,
      `  ◦ \`${p}addbot <phone>\` — Provision a new bot node`
    ],
    owners: [
      '▸ *OWNERSHIP & ACCESS*',
      `  ◦ \`${p}owners\` — List registered bot owners`,
      `  ◦ \`${p}addowner\` — Register mentioned/replied user or supplied number`,
      `  ◦ \`${p}removeowner\` — Remove owner by number`
    ],
    monitors: [
      '▸ *MONITORS & AUTO-REPLY*',
      `  ◦ \`${p}monitors\` — Show watched monitor numbers`,
      `  ◦ \`${p}addmonitor <phone>\` — Add a monitor target`,
      `  ◦ \`${p}removemonitor <phone>\` — Remove a monitor target`,
      `  ◦ \`${p}addmtxt <text>\` — Append line to this session's mon.txt`,
      `  ◦ \`${p}rmmtxt <text>\` — Remove exact line from mon.txt`
    ],
    filters: [
      '▸ *FILTERS & MUTES*',
      `  ◦ \`${p}blocked\` — List blocked phone numbers`,
      `  ◦ \`${p}block <phone>\` — Ignore triggers from a number`,
      `  ◦ \`${p}unblock <phone>\` — Remove block entry`,
      `  ◦ \`${p}mute\` — Reply-track mentioned/quoted user`,
      `  ◦ \`${p}unmute\` — Stop reply-tracking user`
    ],
    hx: [
      '▸ *HX CUSTOM MESSAGE*',
      `  ◦ \`${p}hx <text>\` — Send custom message (max 5 sends, configurable interval)`,
      `  ◦ \`${p}hx stop\` — Stop active HX loop`,
      `  ◦ \`${p}set del hx <seconds>\` — Configure HX interval (2–3600s)`
    ],
    htr: [
      '▸ *HTR & HATERS*',
      `  ◦ \`${p}add htr <phone|reply>\` — Auto-tag & reply target`,
      `  ◦ \`${p}rm htr <phone|reply>\` — Remove HTR target`,
      `  ◦ \`${p}add hname <name>\` — Set HTR title prefix`,
      `  ◦ \`${p}add hrtext <text>\` — Append line to this session's htr.txt`,
      `  ◦ \`${p}add hatxt <text>\` — Append line to this session's hater.txt`,
      `  ◦ \`${p}rm hatxt <text>\` — Remove exact line from hater.txt`,
      `  ◦ \`${p}addhater <name>\` / \`${p}rmhater <name>\` / \`${p}haters\``
    ],
    lpc: [
      '▸ *LPC (VERIFIED ONE-TIME MENTION)*',
      `  ◦ \`${p}lpc @user\` — Single rate-limited mention (max ${params.maxLpcTargets ?? 5} targets)`,
      `  ◦ \`${p}stoplpc\` / \`${p}stopall\` — Cancel pending LPC lookup`,
      `  ◦ \`${p}add lptxt <text>\` — Append line to this session's lpc.txt`,
      `  ◦ \`${p}rm lptxt <text>\` — Remove exact line from lpc.txt`
    ],
    banchk: [
      '▸ *WHATSAPP BAN CHECKER*',
      `  ◦ \`${p}banchk <number>\` — Check WhatsApp ban status`
    ],
    temp: [
      '▸ *TEMP TEMPLATES & WIPE*',
      `  ◦ \`${p}temp add <text>\` — Save template for this session`,
      `  ◦ \`${p}temp start\` — Start session temp loop`,
      `  ◦ \`${p}temp stop\` — Stop temp loop in this chat`,
      `  ◦ \`${p}temp clear\` — Clear session temp templates & stop loops`,
      `  ◦ \`${p}wipe\` — Atomic session-only temp wipe`
    ],
    groups: [
      '▸ *LEAK, MENT & GROUPS*',
      `  ◦ \`${p}leak [start|stop]\` — Image cascade loop`,
      `  ◦ \`${p}ment [start|stop]\` — Scheduled mention loop`,
      `  ◦ \`${p}join <group-link>\` — Join group via invite link`,
      `  ◦ \`${p}left\` — Leave the current group`,
      `  ◦ \`${p}nuke\` — Group admin lockdown & cleanup`
    ]
  };

  // Friendly aliases for topic lookup
  const aliasMap: Record<string, string> = {
    ping: 'control',
    stats: 'control',
    menu: 'control',
    pre: 'control',
    set: 'control',
    stopall: 'control',
    addbot: 'control',
    owner: 'owners',
    addowner: 'owners',
    removeowner: 'owners',
    monitor: 'monitors',
    addmonitor: 'monitors',
    addmtxt: 'monitors',
    mute: 'filters',
    unmute: 'filters',
    block: 'filters',
    blocked: 'filters',
    hater: 'htr',
    haters: 'htr',
    hax: 'htr',
    banchk: 'banchk',
    wipe: 'temp',
    leak: 'groups',
    ment: 'groups',
    join: 'groups',
    left: 'groups',
    leave: 'groups',
    nuke: 'groups'
  };

  const resolvedTopic = topics[topic] ? topic : aliasMap[topic];
  if (topic && resolvedTopic) {
    return {
      caption: `✦ ${BOT_BRAND_NAME} • HELP (${resolvedTopic.toUpperCase()})`,
      body: [
        formatHeaderBox(`HELP • ${resolvedTopic.toUpperCase()}`, `Prefix: ${p}`),
        '',
        ...topics[resolvedTopic],
        '',
        DIVIDER,
        `Use \`${p}help\` to view all categories.`
      ].join('\n')
    };
  }

  const allSections = [
    ...topics.control,
    '',
    ...topics.owners,
    '',
    ...topics.monitors,
    '',
    ...topics.filters,
    '',
    ...topics.banchk,
    '',
    ...topics.hx,
    '',
    ...topics.htr,
    '',
    ...topics.lpc,
    '',
    ...topics.temp,
    '',
    ...topics.groups
  ];

  const topicHint = topic
    ? `Unknown topic "${topic}". Showing full guide.\n\n`
    : '';

  return {
    caption: `✦ ${BOT_BRAND_NAME} • HELP GUIDE`,
    body: [
      formatHeaderBox('HAXTANX • HELP', `${BOT_BRAND_NAME} • Prefix: ${p}`),
      '',
      topicHint + allSections.join('\n'),
      '',
      DIVIDER,
      `Tip: Send \`${p}help <topic>\` (control, owners, monitors, filters, banchk, hx, htr, lpc, temp, groups).`
    ].join('\n')
  };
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
    `✦ Status: *${status}* • Mode: ${params.mode.toUpperCase()}`,
    `✦ Prefix: \`${params.prefix}\` • Uptime: *${uptime}*`,
    '',
    '▸ *TRAFFIC*',
    `  ◦ Messages received: *${params.msgs}*`,
    `  ◦ Replies dispatched: *${params.replies}*`,
    `  ◦ Commands processed: *${params.cmds}*`,
    '',
    '▸ *SESSION STATE*',
    `  ◦ Active loops: *${params.activeLoops}*`,
    `  ◦ Owners registered: *${params.ownersCount}*`,
    `  ◦ Cached replies: *${params.textsCount}*`,
    `  ◦ Haters listed: *${params.hatersCount}*`,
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
    ...(suggestion ? [`✦ Did you mean: \`${p}${suggestion}\`?`] : []),
    '',
    `Quick commands: \`${p}menu\` • \`${p}help\` • \`${p}stats\` • \`${p}ping\` • \`${p}stopall\``,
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
