import { LogEntry } from '../types.js';

export const OPERATIONAL_LOG_RETENTION_MS = 12 * 60 * 60 * 1000;
const CRITICAL_LEVELS = new Set<LogEntry['level']>(['error', 'warn', 'success', 'sys', 'cmd']);

/**
 * Retains the newest operational events while reserving space for critical
 * connection, command, warning, and error records. Output is chronological.
 */
export function retainOperationalLogs(
  entries: LogEntry[],
  limit = 100,
  now = Date.now(),
  retentionMs = OPERATIONAL_LOG_RETENTION_MS
): LogEntry[] {
  if (!Number.isFinite(limit) || limit <= 0) return [];
  const cutoff = now - retentionMs;
  const eligible = entries
    .filter(entry => Number.isFinite(entry.timestamp) && entry.timestamp >= cutoff)
    .sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id));
  if (eligible.length <= limit) return eligible.reverse();

  const critical = eligible.filter(entry => CRITICAL_LEVELS.has(entry.level));
  const routine = eligible.filter(entry => !CRITICAL_LEVELS.has(entry.level));
  const retained = critical.slice(0, limit);
  if (retained.length < limit) retained.push(...routine.slice(0, limit - retained.length));
  return retained.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
}
