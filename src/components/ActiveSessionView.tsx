import React, { useState, useEffect } from 'react';
import { BotSession } from '../types';
import { BotConfigPanel } from './BotConfigPanel';
import { LogTerminal } from './LogTerminal';
import { BotStatsWidget } from './BotStatsWidget';
import { TemplateFilesManager } from './TemplateFilesManager';
import { ConfirmDialog } from './ConfirmDialog';
import { api } from '../lib/api';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Play,
  RefreshCcw,
  RefreshCw,
  Smartphone,
  Square,
  Trash2,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import QRCode from 'qrcode';

interface ActiveSessionViewProps {
  session: BotSession;
  onBack: () => void;
}

export const ActiveSessionView: React.FC<ActiveSessionViewProps> = ({ session, onBack }) => {
  const [sessionStatus, setSessionStatus] = useState<BotSession['status']>(session.status);
  const [liveError, setLiveError] = useState<string | undefined>(session.errorReason);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [wsQr, setWsQr] = useState<string | null>(null);
  const [qrBlobUrl, setQrBlobUrl] = useState<string | null>(null);
  const [wsPairing, setWsPairing] = useState<string | null>(null);
  const [pairPhone, setPairPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoroImgFailed, setZoroImgFailed] = useState(false);

  const [confirmAction, setConfirmAction] = useState<'wipe' | 'delete' | null>(null);

  // Reset transient pairing/action state when switching sessions
  useEffect(() => {
    setSessionStatus(session.status);
    setLiveError(session.errorReason);
    setWsQr(null);
    setWsPairing(null);
    setActionFeedback(null);
    setPairPhone('');
    setCopied(false);
    setConfirmAction(null);
  }, [session.id]);

  // Keep status and error synced with backend polling updates
  useEffect(() => {
    setSessionStatus(session.status);
    setLiveError(session.errorReason);
  }, [session.status, session.errorReason]);

  // Hook WebSockets to stream QR, pairing, and status updates in real time
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    let closedByUnmount = false;
    let reconnectTimer: number | null = null;
    let ws: WebSocket | null = null;

    const connect = () => {
      if (closedByUnmount) return;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'subscribe', sessionId: session.id }));
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed.type === 'status') {
            if (parsed.data) {
              setSessionStatus(parsed.data);
              if (parsed.data === 'Connected' || parsed.data === 'Disconnected' || parsed.data === 'Error') {
                setWsQr(null);
                setWsPairing(null);
              }
              if (parsed.data === 'Connected' || parsed.data === 'Connecting') {
                setLiveError(undefined);
              }
            }
            if (typeof parsed.error === 'string' && parsed.error) {
              setLiveError(parsed.error);
            }
            if (parsed.qr) setWsQr(parsed.qr);
            if (parsed.pairing) setWsPairing(parsed.pairing);
          } else if (parsed.type === 'qr') {
            setWsQr(parsed.data);
          } else if (parsed.type === 'pairing') {
            setWsPairing(parsed.data);
          } else if (parsed.type === 'error' && parsed.error) {
            setLiveError(String(parsed.error));
          }
        } catch {
          // Ignore malformed WS frames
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
  }, [session.id]);

  // Generate crisp QR data URL
  useEffect(() => {
    if (!wsQr) {
      setQrBlobUrl(null);
      return;
    }
    QRCode.toDataURL(wsQr, { margin: 2, scale: 6 })
      .then((url) => setQrBlobUrl(url))
      .catch((err) => console.error('QR creation failed:', err));
  }, [wsQr]);

  const handleStartBot = async (usePhone: boolean) => {
    setLoading(true);
    setActionFeedback(null);
    setWsQr(null);
    setWsPairing(null);
    try {
      const phoneArg = usePhone ? pairPhone.replace(/\D+/g, '').trim() : undefined;
      if (usePhone && (!phoneArg || phoneArg.length < 8)) {
        setActionFeedback({
          type: 'error',
          message: 'Enter a valid phone number including country code (digits only, e.g. 923001234567).'
        });
        return;
      }
      const { error } = await api.sessions.start(session.id, phoneArg);
      if (error) {
        setActionFeedback({ type: 'error', message: error });
        return;
      }
      setActionFeedback({
        type: 'success',
        message: phoneArg ? 'Pairing code handshake requested.' : 'QR session boot requested.'
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err?.message || 'Failed to start session.' });
    } finally {
      setLoading(false);
    }
  };

  const handleStopBot = async () => {
    setLoading(true);
    setActionFeedback(null);
    try {
      const { error } = await api.sessions.stop(session.id);
      if (error) {
        setActionFeedback({ type: 'error', message: error });
        return;
      }
      setSessionStatus('Disconnected');
      setWsQr(null);
      setWsPairing(null);
      setActionFeedback({ type: 'success', message: 'Session disconnected cleanly.' });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err?.message || 'Failed to stop session.' });
    } finally {
      setLoading(false);
    }
  };

  const executeWipeTempData = async () => {
    setLoading(true);
    setActionFeedback(null);
    try {
      const { error } = await api.sessions.wipe(session.id);
      if (error) {
        setActionFeedback({ type: 'error', message: error });
        return;
      }
      setActionFeedback({
        type: 'success',
        message: 'Temporary templates and temp loops cleared. Credentials, logs, and stats were preserved.'
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err?.message || 'Failed to clear temporary data.' });
    } finally {
      setLoading(false);
      setConfirmAction(null);
    }
  };

  const executeDeleteSession = async () => {
    setLoading(true);
    setActionFeedback(null);
    try {
      await api.sessions.stop(session.id).catch(() => {});
      const { error } = await api.sessions.remove(session.id);
      if (error) {
        setActionFeedback({ type: 'error', message: error });
        return;
      }
      setConfirmAction(null);
      onBack();
    } catch (err: any) {
      setActionFeedback({ type: 'error', message: err?.message || 'Failed to delete session.' });
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPairingCode = async () => {
    if (!wsPairing) return;
    try {
      await navigator.clipboard.writeText(wsPairing);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setActionFeedback({ type: 'error', message: 'Clipboard copy unavailable. Select and copy the code manually.' });
    }
  };

  const getStatusBadge = () => {
    switch (sessionStatus) {
      case 'Connected':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300">
            <Wifi className="h-3.5 w-3.5" /> Connected
          </span>
        );
      case 'Connecting':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/35 bg-violet-500/15 px-2.5 py-1.5 text-xs font-semibold text-violet-200 animate-pulse">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Connecting
          </span>
        );
      case 'Error':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300">
            <AlertCircle className="h-3.5 w-3.5" /> Error
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-edge bg-obsidian px-2.5 py-1.5 text-xs font-semibold text-zinc-400">
            <WifiOff className="h-3.5 w-3.5" /> Offline
          </span>
        );
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 space-y-6">
      {/* Workspace Header Banner featuring Zoro artwork — ALWAYS visible on desktop, tablet, and mobile */}
      <section className="relative overflow-hidden rounded-3xl border border-violet-500/25 bg-[#0f0c19] shadow-2xl shadow-purple-950/30">
        <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
          {/* Zoro Visual Artwork (always rendered across all viewports) */}
          <div className="relative md:col-span-4 min-h-[160px] sm:min-h-[180px] overflow-hidden border-b md:border-b-0 md:border-r border-edge bg-[#08090c]">
            {!zoroImgFailed ? (
              <img
                src="/assets/branding/zoro-accent.webp"
                alt="Roronoa Zoro — Haxtanx-Loader V1.2 Session Workspace"
                referrerPolicy="no-referrer"
                onError={() => setZoroImgFailed(true)}
                className="absolute inset-0 h-full w-full object-cover object-top"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-emerald-950/60 via-violet-950/50 to-obsidian flex items-center justify-center">
                <Bot className="h-12 w-12 text-violet-400/40" />
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0f0c19] via-[#0f0c19]/20 to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#0f0c19]/80" />
            <div className="relative z-10 flex h-full flex-col justify-end p-4 sm:p-5">
              <span className="text-[10px] font-mono uppercase tracking-[0.22em] text-violet-200">
                Active Workspace
              </span>
              <p className="mt-0.5 text-xs font-semibold text-zinc-200">
                Haxtanx-Loader V1.2
              </p>
            </div>
          </div>

          {/* Session Metadata & Action Controls */}
          <div className="md:col-span-8 p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={onBack}
                  className="mb-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-edge bg-obsidian px-3 text-xs font-semibold text-zinc-300 transition-colors hover:border-violet-500/50 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to Profiles
                </button>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="truncate text-xl sm:text-2xl font-bold text-white">
                    {session.name}
                  </h2>
                  {getStatusBadge()}
                </div>
                <p className="mt-1.5 text-xs text-zinc-400">
                  Profile ID:{' '}
                  <code className="rounded-md border border-edge bg-obsidian px-1.5 py-0.5 font-mono text-[11px] text-violet-300">
                    {session.id}
                  </code>
                  {session.phoneNumber && (
                    <span className="ml-2 font-mono text-[11px] text-zinc-300 tabular-nums">
                      +{session.phoneNumber}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 border-t border-edge pt-4">
              {sessionStatus === 'Disconnected' || sessionStatus === 'Error' ? (
                <button
                  type="button"
                  onClick={() => handleStartBot(false)}
                  disabled={loading}
                  className="h-10 rounded-xl bg-violet-600 hover:bg-violet-500 px-4 text-xs font-bold text-white shadow-lg shadow-violet-950/50 transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" /> Start Session
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopBot}
                  disabled={loading}
                  className="h-10 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 text-xs font-bold text-white shadow-lg shadow-rose-950/40 transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" /> Disconnect
                </button>
              )}

              <button
                type="button"
                onClick={() => setConfirmAction('wipe')}
                disabled={loading}
                title="Clear temporary templates and temporary loops only"
                className="h-10 rounded-xl border border-edge-strong bg-charcoal hover:bg-surface-elevated px-4 text-xs font-semibold text-zinc-200 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCcw className="h-3.5 w-3.5 text-violet-300" /> Clear Temp Data
              </button>

              <button
                type="button"
                onClick={() => setConfirmAction('delete')}
                disabled={loading}
                className="h-10 rounded-xl border border-edge bg-obsidian hover:border-rose-500/40 hover:bg-rose-500/10 px-4 text-xs font-semibold text-zinc-400 hover:text-rose-300 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Profile
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Inline Action Feedback Banner */}
      {actionFeedback && (
        <div
          role={actionFeedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
            actionFeedback.type === 'error'
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {actionFeedback.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
            )}
            <span>{actionFeedback.message}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setActionFeedback(null)}
            className="text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Engine Status Error */}
      {liveError && (sessionStatus === 'Error' || sessionStatus === 'Disconnected') && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
          <div>
            <span className="font-semibold text-white">Engine Status: </span>
            {liveError}
          </div>
        </div>
      )}

      {/* Pairing Panel (Offline / Connecting) */}
      {(sessionStatus === 'Connecting' || sessionStatus === 'Disconnected') && (
        <section className="rounded-3xl border border-edge bg-charcoal p-5 sm:p-8 shadow-xl relative overflow-hidden">
          <div className="pointer-events-none absolute -top-20 -right-20 h-60 w-60 rounded-full bg-violet-600/10 blur-3xl" />

          <div className="relative z-10 text-center max-w-2xl mx-auto mb-6">
            <h3 className="text-lg font-bold text-white">Link WhatsApp Device</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Choose QR code scanning or enter your phone number to generate an 8-character pairing code.
            </p>
          </div>

          {sessionStatus === 'Connecting' && !wsQr && !wsPairing ? (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <span className="h-9 w-9 rounded-full border-2 border-violet-500/30 border-t-violet-400 animate-spin mb-4" />
              <p className="font-mono text-xs font-semibold text-violet-300 tracking-wide">
                Establishing WhatsApp handshake...
              </p>
              <p className="mt-1.5 max-w-xs text-[11px] text-zinc-500">
                Initializing secure session keys. This usually takes 5–10 seconds.
              </p>
            </div>
          ) : sessionStatus === 'Disconnected' && !wsQr && !wsPairing ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Option A: QR Code */}
              <div className="rounded-2xl border border-edge bg-obsidian p-6 flex flex-col justify-between">
                <div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-violet-300">
                    <Smartphone className="h-3.5 w-3.5" /> Option A • QR Code
                  </span>
                  <h4 className="mt-2 text-sm font-bold text-white">Scan with Linked Devices</h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Boot this session and scan the live QR code directly from WhatsApp on your phone.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleStartBot(false)}
                  disabled={loading}
                  className="mt-6 h-10 w-full rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {loading ? (
                    <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" /> Start &amp; Get QR Code
                    </>
                  )}
                </button>
              </div>

              {/* Option B: Pairing Code */}
              <div className="rounded-2xl border border-edge bg-obsidian p-6 flex flex-col justify-between">
                <div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-fuchsia-300">
                    <KeyRound className="h-3.5 w-3.5" /> Option B • Pairing Code
                  </span>
                  <h4 className="mt-2 text-sm font-bold text-white">Pair with Phone Number</h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Generate an 8-character pairing code without scanning a screen QR.
                  </p>
                </div>

                <div className="mt-4">
                  <label
                    htmlFor="pair-phone-input"
                    className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Phone Number (with country code)
                  </label>
                  <input
                    id="pair-phone-input"
                    type="text"
                    inputMode="tel"
                    placeholder="e.g. 923001234567"
                    value={pairPhone}
                    onChange={(e) => setPairPhone(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !loading && pairPhone.trim()) {
                        e.preventDefault();
                        handleStartBot(true);
                      }
                    }}
                    className="h-10 w-full rounded-xl border border-edge bg-charcoal px-3.5 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-violet-500 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => handleStartBot(true)}
                    disabled={loading || !pairPhone.trim()}
                    className="mt-3 h-10 w-full rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 text-xs font-bold text-white transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {loading ? (
                      <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    ) : (
                      <>
                        <KeyRound className="h-3.5 w-3.5" /> Generate Pairing Code
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Live QR Card */}
              <div className="rounded-2xl border border-edge bg-obsidian p-6 flex flex-col items-center justify-between text-center">
                <span className="mb-4 inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-violet-300">
                  <Smartphone className="h-3.5 w-3.5" /> Scan QR Code
                </span>

                {qrBlobUrl ? (
                  <div className="flex flex-col items-center">
                    <div className="rounded-2xl border border-violet-500/30 bg-white p-3 shadow-lg">
                      <img src={qrBlobUrl} alt="WhatsApp QR Code" className="h-44 w-44 rounded-lg select-none" />
                    </div>
                    <p className="mt-3 text-[11px] text-zinc-400">
                      WhatsApp &rsaquo; Linked Devices &rsaquo; Link a Device
                    </p>
                  </div>
                ) : (
                  <div className="py-12 font-mono text-xs text-zinc-500">
                    Waiting for QR code...
                  </div>
                )}
              </div>

              {/* Live Pairing Code Card */}
              <div className="rounded-2xl border border-edge bg-obsidian p-6 flex flex-col items-center justify-between text-center">
                <span className="mb-4 inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-fuchsia-300">
                  <KeyRound className="h-3.5 w-3.5" /> Pairing Code
                </span>

                {wsPairing ? (
                  <div className="flex flex-col items-center w-full py-2">
                    <div className="inline-flex items-center gap-3 rounded-2xl border border-fuchsia-500/35 bg-fuchsia-500/10 px-6 py-4 font-mono text-xl font-bold tracking-widest text-fuchsia-200 select-all">
                      {wsPairing}
                      <button
                        type="button"
                        aria-label="Copy pairing code"
                        onClick={handleCopyPairingCode}
                        className="rounded-lg p-1.5 text-fuchsia-300 hover:bg-surface-elevated hover:text-white transition-colors cursor-pointer"
                      >
                        {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="mt-3 max-w-xs text-[11px] text-zinc-400">
                      Enter this code in WhatsApp &rsaquo; Linked Devices &rsaquo; Link with phone number.
                    </p>
                  </div>
                ) : (
                  <div className="w-full max-w-xs">
                    <p className="mb-3 text-xs text-zinc-400">
                      Request a pairing code using your phone number with country code.
                    </p>
                    <input
                      type="text"
                      inputMode="tel"
                      aria-label="Phone number for pairing code"
                      placeholder="e.g. 923001234567"
                      value={pairPhone}
                      onChange={(e) => setPairPhone(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !loading && pairPhone.trim()) {
                          e.preventDefault();
                          handleStartBot(true);
                        }
                      }}
                      className="mb-2.5 h-10 w-full rounded-xl border border-edge bg-charcoal px-3 text-center font-mono text-xs text-white placeholder:text-zinc-600 focus:border-violet-500 tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => handleStartBot(true)}
                      disabled={loading || !pairPhone.trim()}
                      className="h-10 w-full rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 text-xs font-bold text-white transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {loading ? (
                        <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                      ) : (
                        'Request Pairing Code'
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Session KPI Stats */}
      <BotStatsWidget session={session} />

      {/* Live Terminal + Configuration */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-zinc-400">
            Terminal Stream
          </h3>
          <LogTerminal sessionId={session.id} isConnected={sessionStatus === 'Connected'} />
        </div>

        <div className="xl:col-span-7">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-zinc-400">
            Bot Configuration
          </h3>
          <div className="rounded-2xl border border-edge bg-charcoal p-5 sm:p-6 shadow-xl">
            <h4 className="text-sm font-bold text-white">Engine Parameters</h4>
            <p className="mt-0.5 text-xs text-zinc-400 mb-5">
              Update bot delays, modes, responses, and access lists. Saved changes sync to your active session.
            </p>
            <BotConfigPanel session={session} />
          </div>
        </div>
      </div>

      {/* Template Files Manager */}
      <TemplateFilesManager sessionId={session.id} />

      {/* Accessible Confirmation Dialogs (replaces window.confirm) */}
      <ConfirmDialog
        open={confirmAction === 'wipe'}
        title="Clear Temporary Data?"
        description="This clears this session's temporary templates and active temp loops only. WhatsApp credentials, logs, stats, and other settings will be preserved."
        confirmLabel="Clear Temp Data"
        loading={loading}
        onConfirm={executeWipeTempData}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        open={confirmAction === 'delete'}
        title="Delete Bot Profile?"
        description={`Permanently delete "${session.name}" (${session.id})? Active connections for this profile will be disconnected.`}
        confirmLabel="Delete Profile"
        destructive
        loading={loading}
        onConfirm={executeDeleteSession}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
