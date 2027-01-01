import React, { useState, useEffect, useRef } from 'react';
import { LogEntry } from '../types';
import { retainOperationalLogs } from '../server/logRetention';
import { api } from '../lib/api';
import {
  AlertCircle,
  ChevronRight,
  FileText,
  Pause,
  Play,
  Search,
  Trash2
} from 'lucide-react';

interface LogTerminalProps {
  sessionId: string;
  isConnected: boolean;
}

export const LogTerminal: React.FC<LogTerminalProps> = ({ sessionId, isConnected }) => {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoadingLogs, setIsLoadingLogs] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [isLive, setIsLive] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const terminalEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef<boolean>(true);

  // Load initial snapshot logs
  useEffect(() => {
    if (!isExpanded) return;
    let active = true;
    setIsLoadingLogs(true);
    setLogs([]);
    const fetchLogs = async () => {
      try {
        const { data, error } = await api.sessions.logs(sessionId);
        if (!active) return;
        if (error) {
          setStreamError(error);
        } else {
          setLogs(retainOperationalLogs([...data].reverse().filter((entry) => entry.level !== 'msg'), 50));
          setStreamError(null);
        }
      } catch (err: any) {
        if (active) setStreamError(err?.message || 'Failed to load logs.');
      } finally {
        if (active) setIsLoadingLogs(false);
      }
    };

    fetchLogs();
    return () => {
      active = false;
    };
  }, [sessionId, isExpanded]);

  // Stream real-time logs over WebSocket with reconnect
  useEffect(() => {
    if (!isExpanded || !isLive) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    let closedByUnmount = false;
    let reconnectTimer: number | null = null;
    let ws: WebSocket | null = null;

    const connect = () => {
      if (closedByUnmount) return;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        setStreamError(null);
        ws?.send(JSON.stringify({ type: 'subscribe', sessionId }));
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed.type === 'log' && parsed.data) {
            const log = parsed.data as LogEntry;
            if (log.level !== 'msg') {
              setLogs((prev) => retainOperationalLogs([...prev, log], 50));
            }
          } else if (parsed.type === 'error' && parsed.error) {
            setStreamError(String(parsed.error));
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onclose = () => {
        if (!closedByUnmount) {
          reconnectTimer = window.setTimeout(connect, 4000);
        }
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [sessionId, isLive, isExpanded]);

  useEffect(() => {
    if (stickToBottomRef.current && terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
  };

  const getLevelColor = (level: LogEntry['level']) => {
    switch (level) {
      case 'info': return 'text-sky-300';
      case 'success': return 'text-emerald-300 font-medium';
      case 'warn': return 'text-amber-300';
      case 'error': return 'text-rose-400 font-semibold';
      case 'cmd': return 'text-fuchsia-300 font-medium';
      case 'msg': return 'text-violet-300';
      case 'sys': return 'text-zinc-400 italic';
      default: return 'text-zinc-300';
    }
  };

  const filteredLogs = logs.filter((log) => {
    const matchesSearch = log.message.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesLevel = selectedLevel === 'all' || log.level === selectedLevel;
    return matchesSearch && matchesLevel;
  });

  return (
    <div className={`flex flex-col overflow-hidden rounded-2xl border border-edge bg-charcoal shadow-xl ${isExpanded ? "h-[420px]" : "h-auto"}`}>
      {/* Terminal Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-edge bg-obsidian/90 px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-200 select-none">
          <span
            className={`h-2 w-2 rounded-full ${
              isConnected ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]' : 'bg-zinc-600'
            }`}
          />
          <button type="button" onClick={() => setIsExpanded(value => !value)} aria-expanded={isExpanded} className="cursor-pointer">Live Log Terminal <span className="ml-2 text-[10px] normal-case text-violet-300">{isExpanded ? 'Hide logs' : 'Show logs'}</span></button>
          <span className="font-mono text-[10px] font-medium text-zinc-500 tabular-nums">
            ({filteredLogs.length === logs.length ? logs.length : `${filteredLogs.length}/${logs.length}`})
          </span>
        </div>

        <div className={`flex flex-wrap items-center gap-2 ${isExpanded ? "" : "hidden"}`}>
          <select
            aria-label="Filter logs by level"
            value={selectedLevel}
            onChange={(e) => setSelectedLevel(e.target.value)}
            className="h-8 rounded-lg border border-edge bg-charcoal px-2.5 text-[11px] text-zinc-200 focus:border-violet-500"
          >
            <option value="all">All Levels</option>
            <option value="cmd">Commands</option>
            <option value="success">Success</option>
            <option value="warn">Warnings</option>
            <option value="error">Errors</option>
            <option value="sys">System</option>
          </select>

          <button
            type="button"
            onClick={() => setIsLive(!isLive)}
            aria-label={isLive ? 'Pause live log stream' : 'Resume live log stream'}
            title={isLive ? 'Pause live logs' : 'Resume live logs'}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              isLive
                ? 'border-violet-500/40 bg-violet-500/15 text-violet-200'
                : 'border-edge bg-charcoal text-zinc-500 hover:text-zinc-200'
            }`}
          >
            {isLive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              aria-label="Search console logs"
              placeholder="Filter logs..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-8 w-32 sm:w-36 rounded-lg border border-edge bg-charcoal pl-8 pr-2.5 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:border-violet-500 focus:w-44 transition-all"
            />
          </div>

          <button
            type="button"
            onClick={() => setLogs([])}
            aria-label="Clear displayed logs"
            title="Clear displayed logs"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-edge bg-charcoal text-zinc-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isExpanded && streamError && (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-[11px] text-rose-200"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400 mt-0.5" />
          <span className="break-words leading-relaxed">{streamError}</span>
        </div>
      )}

      {/* Logs Feed */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={`hx-scrollbar flex-1 overflow-y-auto bg-[#06050a] p-4 font-mono text-[11px] leading-relaxed space-y-1.5 ${isExpanded ? "" : "hidden"}`}
      >
        <div className="border-b border-edge pb-2 mb-2 text-[10px] text-zinc-500">
          Commands executed in WhatsApp (such as %menu, %help, %stats, %ping) stream here in real time.
        </div>

        {isLoadingLogs && (
          <div className="space-y-2 py-4" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center gap-2 animate-pulse">
                <div className="h-3 w-14 rounded bg-charcoal" />
                <div className="h-3 w-10 rounded bg-charcoal" />
                <div className="h-3 flex-1 rounded bg-charcoal/70" />
              </div>
            ))}
          </div>
        )}

        {!isLoadingLogs &&
          filteredLogs.slice(-50).map((log) => (
            <div
              key={log.id}
              className="group flex items-start gap-1.5 rounded-md px-1.5 py-0.5 transition-colors hover:bg-charcoal/80"
            >
              <span className="flex shrink-0 items-center pt-0.5 text-[10px] text-zinc-500 select-none tabular-nums">
                {new Date(log.timestamp).toLocaleTimeString([], { hour12: false })}
                <ChevronRight className="ml-0.5 h-2.5 w-2.5 opacity-0 group-hover:opacity-60 transition-opacity" />
              </span>

              <span
                className={`shrink-0 rounded border border-edge bg-charcoal px-1.5 py-0 text-[9px] font-semibold uppercase tracking-wider select-none ${getLevelColor(log.level)}`}
              >
                {log.level}
              </span>

              <span className={`break-words min-w-0 ${getLevelColor(log.level)}`}>
                {log.message}
              </span>
            </div>
          ))}

        {!isLoadingLogs && logs.length > 0 && filteredLogs.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center text-zinc-400">
            <Search className="mb-2 h-7 w-7 opacity-40" />
            <p className="text-xs">No log entries match your current filter.</p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedLevel('all');
              }}
              className="mt-3 rounded-lg border border-edge bg-charcoal px-3 py-1.5 font-sans text-[11px] font-semibold text-zinc-200 hover:border-violet-500/50 hover:text-white transition-colors cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        )}

        {!isLoadingLogs && logs.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-zinc-500 select-none">
            <FileText className="mb-2 h-8 w-8 opacity-40" />
            <p className="text-xs">No log entries yet. Waiting for bot activity...</p>
          </div>
        )}

        <div ref={terminalEndRef} />
      </div>
    </div>
  );
};
