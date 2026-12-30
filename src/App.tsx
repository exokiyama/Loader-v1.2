import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './lib/api';
import { AuthUser, BotSession } from './types';
import { AuthPanel } from './components/AuthPanel';
import { ActiveSessionView } from './components/ActiveSessionView';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bot,
  ChevronRight,
  Command,
  LogOut,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  User as UserIcon,
  Wifi,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

type StatusFilter = 'All' | BotSession['status'];
const STATUS_FILTERS: StatusFilter[] = ['All', 'Connected', 'Connecting', 'Disconnected', 'Error'];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [sessions, setSessions] = useState<BotSession[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newBotName, setNewBotName] = useState('');
  const [newBotId, setNewBotId] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [tojiImgFailed, setTojiImgFailed] = useState(false);
  const [yujiImgFailed, setYujiImgFailed] = useState(false);

  const fetchSeqRef = useRef(0);

  // Restore and monitor authentication via verified server-side session
  useEffect(() => {
    const unsubscribe = api.auth.onAuthStateChange((nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        fetchSeqRef.current += 1;
        setSelectedSessionId(null);
        setSessions([]);
        setIsInitialLoading(true);
        setSyncError(null);
        setSearchQuery('');
        setStatusFilter('All');
      }
    });

    api.auth.checkSession().finally(() => {
      setAuthChecking(false);
    });

    return unsubscribe;
  }, []);

  const fetchSessions = async (showSpinner = false) => {
    const seq = ++fetchSeqRef.current;
    if (showSpinner) setIsSyncing(true);
    try {
      const { data, error } = await api.sessions.list();
      if (seq !== fetchSeqRef.current) return;
      if (error) {
        setSyncError(error);
      } else {
        setSessions(data);
        setSyncError(null);
      }
    } catch (err: any) {
      if (seq === fetchSeqRef.current) {
        setSyncError(err?.message || 'Failed to sync bot sessions.');
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsInitialLoading(false);
        if (showSpinner) setIsSyncing(false);
      }
    }
  };

  // Sync sessions from authenticated backend API with visibility-aware polling
  useEffect(() => {
    if (!user) return;
    fetchSessions(true);
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        fetchSessions(false);
      }
    }, 3000);
    const onVisibilityChange = () => {
      if (!document.hidden) {
        fetchSessions(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [user]);

  // Close Create modal with Escape key
  useEffect(() => {
    if (!showCreateModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !creating) {
        setShowCreateModal(false);
        setCreateError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateModal, creating]);

  const handleLogout = async () => {
    await api.auth.signOut();
  };

  const openCreateModal = () => {
    setCreateError(null);
    setShowCreateModal(true);
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreateError(null);

    const trimmedName = newBotName.trim();
    if (!trimmedName) {
      setCreateError('Bot profile name is required.');
      return;
    }
    if (trimmedName.length > 80) {
      setCreateError('Bot profile name must be 80 characters or fewer.');
      return;
    }

    const cleanedId = newBotId.replace(/[^a-zA-Z0-9_-]/g, '').trim();
    if (newBotId.trim() && cleanedId !== newBotId.trim()) {
      setCreateError('Custom ID can only contain letters, numbers, hyphens (-), and underscores (_).');
      return;
    }

    setCreating(true);
    try {
      const generatedId = cleanedId || `bot_${Math.random().toString(36).substring(2, 10)}`;

      const { data: created, error } = await api.sessions.create({
        id: generatedId,
        name: trimmedName,
        botMode: 'all',
        botEnabled: true,
        processFromMe: true,
        delays: { ment: 10, leak: 30 },
        allowedGroups: null,
        responseTexts: ['Hello! I am currently busy.'],
        prefix: '%',
        haterNames: [],
        owners: [],
        monitors: [],
        blocked: [],
        muted: [],
        mentUsers: [],
        leakImages: []
      });

      if (error || !created) {
        setCreateError(error || 'Failed to register configuration profile.');
        return;
      }

      setSessions((prev) => [...prev, created]);
      setNewBotName('');
      setNewBotId('');
      setCreateError(null);
      setShowCreateModal(false);
    } catch (err: any) {
      setCreateError(err?.message || 'Failed to register configuration profile.');
    } finally {
      setCreating(false);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      const matchesStatus = statusFilter === 'All' || s.status === statusFilter;
      if (!matchesStatus) return false;
      if (!normalizedQuery) return true;
      return (
        s.name.toLowerCase().includes(normalizedQuery) ||
        s.id.toLowerCase().includes(normalizedQuery) ||
        (s.phoneNumber ? s.phoneNumber.toLowerCase().includes(normalizedQuery) : false)
      );
    });
  }, [sessions, statusFilter, normalizedQuery]);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-obsidian flex flex-col justify-center items-center px-4 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-500/30 bg-violet-500/10 text-violet-300 shadow-lg shadow-violet-950/50 mb-4">
          <Bot className="w-7 h-7 animate-pulse" />
        </div>
        <p className="text-sm font-semibold text-white">Haxtanx-Loader V1.2</p>
        <p className="mt-1 text-xs font-mono text-zinc-500">Verifying session credentials...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthPanel onAuthSuccess={() => {}} />;
  }

  const selectedSession = sessions.find((s) => s.id === selectedSessionId);

  // Live aggregate metrics derived strictly from backend sessions
  const onlineCount = sessions.filter((s) => s.status === 'Connected').length;
  const totalMsgs = sessions.reduce((acc, s) => acc + (s.stats?.msgs || 0), 0);
  const totalCmds = sessions.reduce((acc, s) => acc + (s.stats?.cmds || 0), 0);
  const totalReplies = sessions.reduce((acc, s) => acc + (s.stats?.replies || 0), 0);
  const connectingCount = sessions.filter((s) => s.status === 'Connecting').length;
  const disconnectedCount = sessions.filter((s) => s.status === 'Disconnected').length;
  const errorCount = sessions.filter((s) => s.status === 'Error').length;

  const hasActiveFilter = statusFilter !== 'All' || normalizedQuery.length > 0;

  return (
    <div className="min-h-screen bg-obsidian text-[#ece9f6] font-sans relative overflow-x-hidden flex flex-col">
      {/* Ambient purple glow layers */}
      <div className="pointer-events-none fixed top-0 right-0 h-[520px] w-[520px] rounded-full bg-violet-700/12 blur-[140px]" />
      <div className="pointer-events-none fixed bottom-0 left-0 h-[480px] w-[480px] rounded-full bg-purple-900/15 blur-[130px]" />

      {/* Global Navigation */}
      <header className="sticky top-0 z-40 border-b border-edge bg-obsidian/92 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSelectedSessionId(null)}
              className="flex shrink-0 items-center gap-2.5 text-left cursor-pointer group rounded-xl"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/30 bg-violet-600/15 text-violet-300 transition-colors group-hover:border-violet-400/60 group-hover:bg-violet-600/25">
                <Bot className="h-4.5 w-4.5" />
              </div>
              <div className="leading-tight">
                <div className="flex items-center gap-2">
                  <span className="text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap">
                    Haxtanx-Loader
                  </span>
                  <span className="hidden sm:inline-block rounded-md border border-violet-400/30 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-200">
                    V1.2
                  </span>
                </div>
                <p className="hidden sm:block text-[10px] text-zinc-500">
                  WhatsApp Bot Orchestrator
                </p>
              </div>
            </button>

            {selectedSession && (
              <div className="hidden sm:flex min-w-0 items-center gap-2 text-xs text-zinc-400">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                <span className="truncate font-semibold text-zinc-200 max-w-[200px] lg:max-w-[300px]">
                  {selectedSession.name}
                </span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {!selectedSession && (
              <button
                type="button"
                onClick={openCreateModal}
                className="h-9 shrink-0 whitespace-nowrap rounded-xl bg-violet-600 hover:bg-violet-500 px-3 sm:px-4 text-xs font-semibold text-white shadow-lg shadow-violet-950/50 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Profile</span>
                <span className="sm:hidden">New</span>
              </button>
            )}

            <div className="hidden md:flex items-center gap-2.5 border-l border-edge pl-3">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-edge bg-charcoal text-violet-300">
                <UserIcon className="h-3.5 w-3.5" />
              </div>
              <div className="leading-none">
                <p className="text-[11px] font-semibold text-zinc-100">
                  {user.username || 'Account'}
                </p>
                <p className="mt-0.5 max-w-[160px] truncate text-[10px] text-zinc-500">
                  {user.email}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="h-9 shrink-0 whitespace-nowrap rounded-xl border border-edge bg-charcoal px-3 text-xs font-semibold text-zinc-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1">
        {selectedSession ? (
          <ActiveSessionView
            session={selectedSession}
            onBack={() => setSelectedSessionId(null)}
          />
        ) : (
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 space-y-8">
            {/* Sync Error Alert */}
            {syncError && (
              <div
                role="alert"
                className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                  <span className="break-words leading-relaxed">Session sync issue: {syncError}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fetchSessions(true)}
                    className="rounded-lg border border-rose-400/30 bg-obsidian/60 px-3 py-1.5 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/20 transition-colors cursor-pointer"
                  >
                    Retry Sync
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss sync error"
                    onClick={() => setSyncError(null)}
                    className="rounded-lg p-1.5 text-rose-300/80 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Primary Hero Section — Toji Fushiguro Artwork */}
            <section className="relative overflow-hidden rounded-3xl border border-violet-500/25 bg-[#0e0a18] shadow-2xl shadow-purple-950/35">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                {/* Left Copy */}
                <div className="relative z-10 lg:col-span-7 p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.26em] text-violet-300">
                    Haxtanx-Loader V1.2
                  </p>

                  <h1 className="mt-3 text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.08]">
                    WhatsApp Bot <br className="hidden sm:block" />
                    <span className="bg-gradient-to-r from-violet-300 via-purple-300 to-fuchsia-300 bg-clip-text text-transparent">
                      Command Console
                    </span>
                  </h1>

                  <p className="mt-4 max-w-xl text-sm leading-relaxed text-zinc-300">
                    Deploy, pair, monitor, and configure every WhatsApp session from one unified dark workspace with real-time logs and isolated per-session templates.
                  </p>

                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="h-11 rounded-xl bg-violet-600 hover:bg-violet-500 px-5 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-violet-900/50 transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" /> Register Bot Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => fetchSessions(true)}
                      disabled={isSyncing}
                      className="h-11 rounded-xl border border-edge-strong bg-charcoal/80 hover:bg-surface-elevated px-4 text-xs sm:text-sm font-semibold text-zinc-200 transition-colors flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className={`h-4 w-4 text-violet-300 ${isSyncing ? 'animate-spin' : ''}`} />
                      Refresh Profiles
                    </button>
                  </div>
                </div>

                {/* Right Artwork — Toji Fushiguro */}
                <div className="relative lg:col-span-5 min-h-[240px] sm:min-h-[300px] lg:min-h-[340px] overflow-hidden border-t lg:border-t-0 lg:border-l border-edge">
                  {!tojiImgFailed ? (
                    <img
                      src="/assets/branding/toji-hero.webp"
                      alt="Toji Fushiguro — Haxtanx-Loader V1.2 Hero"
                      referrerPolicy="no-referrer"
                      onError={() => setTojiImgFailed(true)}
                      className="absolute inset-0 h-full w-full object-cover object-top"
                      fetchPriority="high"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-violet-950 to-obsidian flex items-center justify-center">
                      <Bot className="h-16 w-16 text-violet-500/30" />
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0e0a18] via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#0e0a18]/80 lg:via-transparent lg:to-transparent" />
                </div>
              </div>
            </section>

            {/* Authenticated Dashboard Spotlight — Yuji Itadori Artwork + Live Totals */}
            <section className="overflow-hidden rounded-3xl border border-edge bg-charcoal shadow-xl">
              <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
                {/* Yuji Artwork Panel */}
                <div className="relative md:col-span-4 min-h-[190px] sm:min-h-[220px] overflow-hidden border-b md:border-b-0 md:border-r border-edge bg-[#0b0913]">
                  {!yujiImgFailed ? (
                    <img
                      src="/assets/branding/yuji-accent.webp"
                      alt="Yuji Itadori — Haxtanx-Loader V1.2 Spotlight"
                      referrerPolicy="no-referrer"
                      onError={() => setYujiImgFailed(true)}
                      className="absolute inset-0 h-full w-full object-cover object-center opacity-90"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-purple-950 to-obsidian flex items-center justify-center">
                      <Activity className="h-12 w-12 text-violet-400/30" />
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-charcoal via-charcoal/20 to-transparent md:bg-gradient-to-r md:from-transparent md:to-charcoal/65" />
                  <div className="relative z-10 flex h-full flex-col justify-end p-5">
                    <span className="text-[10px] font-mono uppercase tracking-[0.22em] text-violet-200">
                      Operational Overview
                    </span>
                    <p className="mt-1 text-base font-bold text-white drop-shadow">
                      Live Session Totals
                    </p>
                  </div>
                </div>

                {/* Live Aggregate Metrics — Single-elevation hairline strip */}
                <div className="md:col-span-8 flex flex-col justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5 pb-4 sm:px-7 sm:pt-6">
                    <div>
                      <h2 className="text-base sm:text-lg font-bold text-white">
                        Operational Snapshot
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Aggregated directly from your persisted bot profiles.
                      </p>
                    </div>
                    <span className="rounded-lg border border-edge-strong bg-obsidian px-2.5 py-1 font-mono text-[11px] text-violet-300 tabular-nums">
                      {onlineCount}/{sessions.length} Online
                    </span>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-edge divide-y lg:divide-y-0 lg:divide-x divide-edge bg-obsidian/40">
                    <div className="p-4 sm:p-5">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-[10px] font-semibold uppercase tracking-wider">Profiles</span>
                        <Bot className="h-4 w-4 text-violet-400" />
                      </div>
                      <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                        {isInitialLoading ? '—' : sessions.length}
                      </p>
                    </div>

                    <div className="border-l border-edge lg:border-l-0 p-4 sm:p-5">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-[10px] font-semibold uppercase tracking-wider">Online</span>
                        <Wifi className="h-4 w-4 text-emerald-400" />
                      </div>
                      <p className="mt-2 font-display text-2xl font-bold text-emerald-300 tabular-nums">
                        {isInitialLoading ? '—' : onlineCount}
                      </p>
                    </div>

                    <div className="p-4 sm:p-5">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-[10px] font-semibold uppercase tracking-wider">Messages</span>
                        <MessageSquare className="h-4 w-4 text-violet-300" />
                      </div>
                      <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                        {isInitialLoading ? '—' : totalMsgs}
                      </p>
                    </div>

                    <div className="border-l border-edge lg:border-l-0 p-4 sm:p-5">
                      <div className="flex items-center justify-between text-zinc-400">
                        <span className="text-[10px] font-semibold uppercase tracking-wider">Auto-Replies</span>
                        <Activity className="h-4 w-4 text-fuchsia-300" />
                      </div>
                      <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                        {isInitialLoading ? '—' : totalReplies}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Sessions Grid */}
            <section>
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-lg font-bold text-white">Bot Profiles</h2>
                  <p className="text-xs text-zinc-400">
                    Select any profile to manage pairing, live terminal logs, and automation settings.
                  </p>
                </div>
                <span className="w-fit rounded-lg border border-edge bg-charcoal px-2.5 py-1 font-mono text-[11px] text-zinc-300 tabular-nums">
                  {hasActiveFilter ? `${filteredSessions.length} of ${sessions.length}` : `${sessions.length} total`}
                </span>
              </div>

              {/* Client-side Search & Status Filter */}
              {!isInitialLoading && sessions.length > 0 && (
                <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="relative w-full lg:max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      aria-label="Search bot profiles"
                      placeholder="Search name, ID, or phone..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-9 w-full rounded-xl border border-edge bg-charcoal pl-9 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-white cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div
                    className="flex items-center gap-1 overflow-x-auto scrollbar-hide rounded-xl border border-edge bg-charcoal p-1"
                    role="group"
                    aria-label="Filter profiles by status"
                  >
                    {STATUS_FILTERS.map((status) => {
                      const active = statusFilter === status;
                      const count =
                        status === 'All'
                          ? sessions.length
                          : sessions.filter((s) => s.status === status).length;
                      return (
                        <button
                          key={status}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setStatusFilter(status)}
                          className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                            active
                              ? 'bg-violet-600 text-white'
                              : 'text-zinc-400 hover:bg-surface-elevated hover:text-zinc-200'
                          }`}
                        >
                          <span>{status === 'Disconnected' ? 'Offline' : status}</span>
                          <span className={`font-mono text-[10px] tabular-nums ${active ? 'text-violet-100' : 'text-zinc-500'}`}>
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {isInitialLoading &&
                  [0, 1, 2].map((skeletonIdx) => (
                    <div
                      key={skeletonIdx}
                      aria-hidden="true"
                      className="rounded-2xl border border-edge bg-charcoal p-5 animate-pulse"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-xl bg-surface-elevated" />
                          <div className="space-y-2">
                            <div className="h-3.5 w-28 rounded bg-surface-elevated" />
                            <div className="h-2.5 w-20 rounded bg-obsidian" />
                          </div>
                        </div>
                        <div className="h-6 w-16 rounded-lg bg-obsidian" />
                      </div>
                      <div className="mt-5 h-14 rounded-xl bg-obsidian" />
                      <div className="mt-4 h-10 rounded-xl bg-surface-elevated" />
                    </div>
                  ))}

                {!isInitialLoading &&
                  filteredSessions.map((sess) => {
                    const isOnline = sess.status === 'Connected';
                    const isPending = sess.status === 'Connecting';
                    const isError = sess.status === 'Error';

                    return (
                      <motion.article
                        layout
                        key={sess.id}
                        className="group flex flex-col justify-between rounded-2xl border border-edge bg-charcoal p-5 transition-colors hover:border-violet-500/50 hover:bg-surface"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                                  isOnline
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                    : isPending
                                    ? 'border-violet-500/35 bg-violet-500/15 text-violet-300'
                                    : isError
                                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                    : 'border-edge bg-obsidian text-zinc-400 group-hover:border-violet-500/40 group-hover:text-violet-300'
                                }`}
                              >
                                <Bot className="h-5 w-5" />
                              </div>
                              <div className="min-w-0">
                                <h3 className="truncate text-sm font-bold text-white group-hover:text-violet-200 transition-colors">
                                  {sess.name}
                                </h3>
                                <p className="truncate font-mono text-[10px] text-zinc-500">
                                  {sess.id}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                                isOnline
                                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                  : isPending
                                  ? 'border-violet-500/35 bg-violet-500/15 text-violet-200'
                                  : isError
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                  : 'border-edge bg-obsidian text-zinc-400'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isOnline
                                    ? 'bg-emerald-400'
                                    : isPending
                                    ? 'bg-violet-400 animate-pulse'
                                    : isError
                                    ? 'bg-rose-400'
                                    : 'bg-zinc-600'
                                }`}
                              />
                              {sess.status === 'Disconnected' ? 'Offline' : sess.status}
                            </span>
                          </div>

                          {/* Linked phone / paused state hints (only from real backend fields) */}
                          {(sess.phoneNumber || !sess.botEnabled || (isError && sess.errorReason)) && (
                            <div className="mt-3 space-y-1.5 text-[11px]">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-400">
                                {sess.phoneNumber && (
                                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                    <Phone className="h-3 w-3 text-violet-400" />+{sess.phoneNumber}
                                  </span>
                                )}
                                {!sess.botEnabled && (
                                  <span className="font-semibold text-amber-300">Engine paused</span>
                                )}
                              </div>
                              {isError && sess.errorReason && (
                                <p className="line-clamp-2 text-rose-300/90 leading-snug">
                                  {sess.errorReason}
                                </p>
                              )}
                            </div>
                          )}

                          <div className="mt-4 grid grid-cols-3 border-t border-b border-edge py-3 divide-x divide-edge">
                            <div className="text-center pr-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Seen
                              </p>
                              <p className="mt-0.5 font-mono text-xs font-bold text-zinc-100 tabular-nums">
                                {sess.stats?.msgs || 0}
                              </p>
                            </div>
                            <div className="text-center px-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Replied
                              </p>
                              <p className="mt-0.5 font-mono text-xs font-bold text-zinc-100 tabular-nums">
                                {sess.stats?.replies || 0}
                              </p>
                            </div>
                            <div className="text-center pl-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Mode
                              </p>
                              <p className="mt-0.5 font-mono text-xs font-bold uppercase text-violet-300">
                                {sess.botMode}
                              </p>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSelectedSessionId(sess.id)}
                          className="mt-4 h-10 w-full rounded-xl border border-edge-strong bg-obsidian hover:border-violet-500 hover:bg-violet-600 text-xs font-semibold text-zinc-200 hover:text-white transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          Open Workspace <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </motion.article>
                    );
                  })}

                {!isInitialLoading && sessions.length > 0 && filteredSessions.length === 0 && (
                  <div className="col-span-full flex flex-col items-center justify-center rounded-3xl border border-dashed border-edge-strong bg-charcoal/60 px-6 py-14 text-center">
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-edge-strong bg-obsidian text-zinc-400">
                      <Search className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-bold text-white">No Matching Profiles</h3>
                    <p className="mt-1 max-w-sm text-xs text-zinc-400">
                      No bot profiles matched your current search or status filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('All');
                      }}
                      className="mt-4 h-9 rounded-xl border border-edge-strong bg-obsidian hover:border-violet-500/50 px-4 text-xs font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer"
                    >
                      Clear Filters
                    </button>
                  </div>
                )}

                {!isInitialLoading && sessions.length === 0 && (
                  <div className="col-span-full flex flex-col items-center justify-center rounded-3xl border border-dashed border-edge-strong bg-charcoal/60 px-6 py-16 text-center">
                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
                      <Bot className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-white">No Bot Profiles Yet</h3>
                    <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-zinc-400">
                      Create your first Haxtanx-Loader V1.2 bot profile to pair a WhatsApp account and start managing automation.
                    </p>
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="mt-5 h-10 rounded-xl bg-violet-600 hover:bg-violet-500 px-5 text-xs font-semibold text-white shadow-lg shadow-violet-950/50 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" /> Register First Profile
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Create Profile Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-profile-title"
            onClick={() => {
              if (!creating) {
                setShowCreateModal(false);
                setCreateError(null);
              }
            }}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 8 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 8 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-edge-strong bg-surface p-6 shadow-2xl shadow-purple-950/50"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 id="create-profile-title" className="text-lg font-bold text-white">
                    Register Bot Profile
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                    Provide a display name and optional custom identifier for your new WhatsApp session.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close modal"
                  disabled={creating}
                  onClick={() => {
                    setShowCreateModal(false);
                    setCreateError(null);
                  }}
                  className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-surface-elevated hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {createError && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                  <span>{createError}</span>
                </div>
              )}

              <form onSubmit={handleCreateSession} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="new-bot-name"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Bot Profile Name
                  </label>
                  <input
                    id="new-bot-name"
                    type="text"
                    required
                    maxLength={80}
                    placeholder="e.g. Primary Node"
                    value={newBotName}
                    onChange={(e) => setNewBotName(e.target.value)}
                    disabled={creating}
                    className="h-11 w-full rounded-xl border border-edge bg-obsidian px-3.5 text-xs text-white placeholder:text-zinc-600 focus:border-violet-500 disabled:opacity-50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-bot-id"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Custom Profile ID <span className="font-normal normal-case text-zinc-500">(optional)</span>
                  </label>
                  <input
                    id="new-bot-id"
                    type="text"
                    maxLength={64}
                    placeholder="Leave blank to auto-generate"
                    value={newBotId}
                    onChange={(e) => setNewBotId(e.target.value)}
                    disabled={creating}
                    className="h-11 w-full rounded-xl border border-edge bg-obsidian px-3.5 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-violet-500 disabled:opacity-50"
                  />
                </div>

                <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 border-t border-edge pt-4">
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => {
                      setShowCreateModal(false);
                      setCreateError(null);
                    }}
                    className="h-10 rounded-xl border border-edge bg-charcoal px-4 text-xs font-semibold text-zinc-300 transition-colors hover:bg-surface-elevated hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="h-10 rounded-xl bg-violet-600 hover:bg-violet-500 px-5 text-xs font-bold text-white shadow-lg shadow-violet-950/50 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {creating ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    ) : (
                      'Initialize Profile'
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Footer */}
      <footer className="mt-12 border-t border-edge bg-charcoal/50 py-6 text-center">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-2 px-4 sm:px-6 text-xs text-zinc-500">
          <div className="flex items-center gap-2 text-zinc-400">
            <ShieldCheck className="h-4 w-4 text-violet-400" />
            <span>Haxtanx-Loader V1.2</span>
          </div>
          <p className="font-mono text-[11px] text-zinc-500">
            Multi-session WhatsApp bot management workspace
          </p>
        </div>
      </footer>
    </div>
  );
}
