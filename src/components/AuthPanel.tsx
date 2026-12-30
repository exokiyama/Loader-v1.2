import React, { useState } from 'react';
import { api } from '../lib/api';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
  Bot
} from 'lucide-react';

interface AuthPanelProps {
  onAuthSuccess: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({ onAuthSuccess }) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isRegister) {
      if (!username.trim() || !email.trim() || !password) {
        setErrorMsg('Please fill in username, email, and password.');
        return;
      }
      if (username.trim().length < 3 || username.trim().length > 32) {
        setErrorMsg('Username must be between 3 and 32 characters.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setErrorMsg('Please enter a valid email address.');
        return;
      }
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters long.');
        return;
      }
    } else {
      if (!usernameOrEmail.trim() || !password) {
        setErrorMsg('Please enter your username/email and password.');
        return;
      }
    }

    setLoading(true);
    try {
      if (isRegister) {
        const { error } = await api.auth.signUp(username.trim(), email.trim(), password);
        if (error) {
          setErrorMsg(error);
          return;
        }
      } else {
        const { error } = await api.auth.signIn(usernameOrEmail.trim(), password);
        if (error) {
          setErrorMsg(error);
          return;
        }
      }
      onAuthSuccess();
    } catch (err: any) {
      console.error('Authentication failed:', err);
      setErrorMsg(err?.message || 'Authentication error occurred.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-obsidian text-[#ece9f6] flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      {/* Ambient purple glow */}
      <div className="pointer-events-none fixed -top-40 -left-40 h-[520px] w-[520px] rounded-full bg-violet-700/15 blur-[120px]" />
      <div className="pointer-events-none fixed -bottom-40 -right-40 h-[520px] w-[520px] rounded-full bg-purple-900/20 blur-[120px]" />

      <div className="relative z-10 w-full max-w-4xl overflow-hidden rounded-3xl border border-edge bg-charcoal shadow-2xl shadow-purple-950/30 grid grid-cols-1 md:grid-cols-12">
        {/* Visual Artwork Column — Yuji Itadori */}
        <div className="relative md:col-span-6 min-h-[220px] sm:min-h-[260px] md:min-h-[540px] bg-[#0b0913] overflow-hidden border-b md:border-b-0 md:border-r border-edge flex flex-col justify-between p-6 sm:p-8">
          {!heroImgFailed ? (
            <img
              src="/assets/branding/yuji-accent.webp"
              alt="Yuji Itadori — Haxtanx-Loader V1.2"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-80 transition-transform duration-700"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-violet-950 via-[#0d0a18] to-black flex items-center justify-center">
              <Bot className="h-20 w-20 text-violet-500/30" />
            </div>
          )}

          {/* Balanced readability scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#07060b] via-[#07060b]/45 to-[#07060b]/55" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#07060b]/70 via-transparent to-violet-950/30" />

          <div className="relative z-10 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/15 text-violet-200 backdrop-blur-md">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-white">Haxtanx-Loader</p>
              <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-violet-300">Version 1.2</p>
            </div>
          </div>

          <div className="relative z-10 mt-10">
            <p className="text-[10px] font-mono uppercase tracking-[0.26em] text-violet-300/90">
              Multi-Session Workspace
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
              Control every WhatsApp node from one console.
            </h1>
            <p className="mt-2.5 max-w-sm text-xs sm:text-sm leading-relaxed text-zinc-300/90">
              Pair devices via QR or code, stream live logs, tune automation parameters, and manage templates securely.
            </p>
          </div>
        </div>

        {/* Form Column */}
        <div className="md:col-span-6 p-6 sm:p-8 lg:p-10 flex flex-col justify-center bg-charcoal">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-white tracking-tight">
              {isRegister ? 'Create your account' : 'Welcome back'}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              {isRegister
                ? 'Register credentials to provision your Haxtanx-Loader V1.2 workspace.'
                : 'Sign in with your account credentials to continue.'}
            </p>
          </div>

          {/* Auth mode switcher */}
          <div
            className="grid grid-cols-2 rounded-xl border border-edge bg-obsidian p-1 mb-6"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              onClick={() => {
                setIsRegister(false);
                setErrorMsg(null);
              }}
              className={`rounded-lg py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                !isRegister
                  ? 'bg-violet-600 text-white shadow-md shadow-violet-950/60'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              onClick={() => {
                setIsRegister(true);
                setErrorMsg(null);
              }}
              className={`rounded-lg py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                isRegister
                  ? 'bg-violet-600 text-white shadow-md shadow-violet-950/60'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Authentication Error</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-rose-200/90">{errorMsg}</p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {isRegister ? (
              <>
                <div>
                  <label
                    htmlFor="auth-username"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      id="auth-username"
                      type="text"
                      autoComplete="username"
                      placeholder="3–32 characters"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      disabled={loading}
                      className="h-11 w-full rounded-xl border border-edge bg-obsidian pl-10 pr-3.5 text-xs text-white placeholder:text-zinc-600 transition-colors focus:border-violet-500 disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-email"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={loading}
                      className="h-11 w-full rounded-xl border border-edge bg-obsidian pl-10 pr-3.5 text-xs text-white placeholder:text-zinc-600 transition-colors focus:border-violet-500 disabled:opacity-50"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label
                  htmlFor="auth-identifier"
                  className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                >
                  Username or Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    id="auth-identifier"
                    type="text"
                    autoComplete="username"
                    placeholder="username or email address"
                    value={usernameOrEmail}
                    onChange={(e) => setUsernameOrEmail(e.target.value)}
                    disabled={loading}
                    className="h-11 w-full rounded-xl border border-edge bg-obsidian pl-10 pr-3.5 text-xs text-white placeholder:text-zinc-600 transition-colors focus:border-violet-500 disabled:opacity-50"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
              >
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  placeholder={isRegister ? 'Minimum 8 characters' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  className="h-11 w-full rounded-xl border border-edge bg-obsidian pl-10 pr-11 text-xs text-white placeholder:text-zinc-600 transition-colors focus:border-violet-500 disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  disabled={loading}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-500 hover:text-zinc-200 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 h-11 w-full rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold shadow-lg shadow-violet-950/60 transition-all active:scale-[0.99] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              ) : isRegister ? (
                <>
                  <UserPlus className="h-4 w-4" /> Create Account
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" /> Sign In to Workspace
                </>
              )}
            </button>
          </form>

          <div className="mt-7 flex items-start gap-2.5 border-t border-edge pt-4 text-[11px] leading-relaxed text-zinc-500">
            <ShieldCheck className="h-4 w-4 shrink-0 text-violet-400 mt-0.5" />
            <p>
              Protected by HTTP-only session cookies, CSRF token verification, and rate-limited authentication.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
