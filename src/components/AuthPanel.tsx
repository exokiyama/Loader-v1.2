import React, { useState } from 'react';
import { api } from '../lib/api';
import { Bot, LogIn, ShieldAlert, AlertCircle, UserPlus, KeyRound, Mail, User } from 'lucide-react';

interface AuthPanelProps {
  onAuthSuccess: () => void;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({ onAuthSuccess }) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isRegister) {
      if (!username.trim() || !email.trim() || !password) {
        setErrorMsg('Please fill in username, email, and password.');
        return;
      }
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters long.');
        return;
      }
    } else {
      if (!usernameOrEmail.trim() || !password) {
        setErrorMsg('Please populate all inputs.');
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
    <div className="min-h-screen bg-[#0A0A0A] flex flex-col justify-center items-center p-4 sm:p-6 select-none relative overflow-hidden">
      {/* Decorative gradient accents */}
      <div className="absolute top-0 left-0 w-96 h-96 bg-[#25D366]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 right-0 w-96 h-96 bg-[#25D366]/5 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto bg-[#141414] border border-[#262626] rounded-xl p-5 sm:p-8 shadow-2xl relative z-10">
        {/* App Branding */}
        <div className="flex flex-col items-center text-center">
          <div className="w-full h-36 sm:h-40 rounded-xl overflow-hidden relative border border-red-400/20 mb-5">
            <img src="/assets/branding/yuji-accent.webp" alt="Yuji Itadori — Haxtanx Loader V1.2" className="absolute inset-0 w-full h-full object-cover object-center opacity-70" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#09080d]/95 via-[#09080d]/70 to-[#09080d]/10" />
            <div className="relative z-10 h-full flex flex-col justify-center items-start px-5 text-left">
              <span className="text-[9px] uppercase tracking-[0.25em] font-bold text-red-300">Connection Engine</span>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white mt-1">HAXTANX LOADER</h1>
              <span className="text-[10px] text-zinc-300 font-mono mt-1">VERSION 1.2</span>
            </div>
          </div>
          <p className="text-xs text-slate-400 max-w-sm mb-6 leading-relaxed">
            Sign in with your account credentials.
          </p>
        </div>

        {/* Tab switchers */}
        <div className="grid grid-cols-2 bg-[#0A0A0A] border border-[#262626] p-1 rounded-lg mb-6 font-sans">
          <button
            type="button"
            onClick={() => { setIsRegister(false); setErrorMsg(null); }}
            className={`py-2 text-xs font-bold rounded-md transition-all cursor-pointer ${
              !isRegister ? 'bg-[#25D366] text-black shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setIsRegister(true); setErrorMsg(null); }}
            className={`py-2 text-xs font-bold rounded-md transition-all cursor-pointer ${
              isRegister ? 'bg-[#25D366] text-black shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-xs text-red-400 mb-5 flex gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-white">Authentication Notice</p>
              <p className="mt-1 leading-relaxed text-[11px]">{errorMsg}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegister ? (
            <>
              <div>
                <label className="block text-[10px] text-gray-400 uppercase tracking-wider font-semibold mb-1.5 font-sans">
                  Username
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    autoComplete="username"
                    placeholder="Choose a username (3-32 chars)"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={loading}
                    className="w-full h-10 pl-10 pr-3 bg-[#0A0A0A] border border-[#262626] rounded-lg text-xs text-white focus:border-[#25D366] focus:outline-none transition-all placeholder:text-gray-600 disabled:opacity-50"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-gray-400 uppercase tracking-wider font-semibold mb-1.5 font-sans">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    className="w-full h-10 pl-10 pr-3 bg-[#0A0A0A] border border-[#262626] rounded-lg text-xs text-white focus:border-[#25D366] focus:outline-none transition-all placeholder:text-gray-600 disabled:opacity-50"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="block text-[10px] text-gray-400 uppercase tracking-wider font-semibold mb-1.5 font-sans">
                Username or Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="username or your email"
                  value={usernameOrEmail}
                  onChange={(e) => setUsernameOrEmail(e.target.value)}
                  disabled={loading}
                  className="w-full h-10 pl-10 pr-3 bg-[#0A0A0A] border border-[#262626] rounded-lg text-xs text-white focus:border-[#25D366] focus:outline-none transition-all placeholder:text-gray-600 disabled:opacity-50"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[10px] text-gray-400 uppercase tracking-wider font-semibold mb-1.5 font-sans">
              Password
            </label>
            <div className="relative">
              <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="password"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                placeholder={isRegister ? 'Minimum 8 characters' : 'Enter Your Password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                className="w-full h-10 pl-10 pr-3 bg-[#0A0A0A] border border-[#262626] rounded-lg text-xs text-white focus:border-[#25D366] focus:outline-none transition-all placeholder:text-gray-600 disabled:opacity-50"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-[#25D366] hover:bg-opacity-90 text-black font-bold text-xs rounded-lg transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer mt-2"
          >
            {loading ? (
              <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
            ) : isRegister ? (
              <>
                <UserPlus className="w-4 h-4 text-black" /> Create Account
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4 text-black" /> Secure Sign-In
              </>
            )}
          </button>
        </form>

        {/* Security footer notice */}
        <div className="mt-8 pt-5 border-t border-[#262626] flex items-start gap-2.5 text-[10px] text-gray-500 leading-relaxed font-sans">
          <ShieldAlert className="w-4 h-4 shrink-0 text-gray-600 mt-0.5" />
          <p>
            Authorized access only. Sessions are protected with HTTP-only cookies and CSRF verification.
          </p>
        </div>
      </div>
    </div>
  );
};
