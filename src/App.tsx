import React, { useEffect, useState } from 'react';
import { api } from './lib/api';
import { AuthUser, BotSession } from './types';
import { AuthPanel } from './components/AuthPanel';
import { ActiveSessionView } from './components/ActiveSessionView';
import { Bot, LogOut, Plus, ArrowRight, User as UserIcon, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [sessions, setSessions] = useState<BotSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newBotName, setNewBotName] = useState('');
  const [newBotId, setNewBotId] = useState('');
  const [creating, setCreating] = useState(false);

  // Restore and monitor authentication via verified server-side session
  useEffect(() => {
    const unsubscribe = api.auth.onAuthStateChange((nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setSelectedSessionId(null);
        setSessions([]);
      }
    });

    api.auth.checkSession().finally(() => {
      setAuthChecking(false);
    });

    return unsubscribe;
  }, []);

  // Sync sessions from authenticated backend API
  useEffect(() => {
    if (!user) return;

    const fetchSessions = async () => {
      try {
        const { data, error } = await api.sessions.list();
        if (!error) {
          setSessions(data);
        }
      } catch (err) {
        console.error('Failed to sync sessions from database:', err);
      }
    };

    fetchSessions();
    const interval = setInterval(fetchSessions, 3000);

    return () => clearInterval(interval);
  }, [user]);

  const handleLogout = async () => {
    await api.auth.signOut();
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!newBotName.trim()) {
      alert('Bot Name is required!');
      return;
    }

    setCreating(true);
    try {
      const generatedId = newBotId.replace(/[^a-zA-Z0-9_\-]/g, '').trim() || 'bot_' + Math.random().toString(36).substring(2, 10);

      const { data: created, error } = await api.sessions.create({
        id: generatedId,
        name: newBotName.trim(),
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
        throw new Error(error || 'Failed to register configuration profile.');
      }

      setSessions(prev => [...prev, created]);
      setNewBotName('');
      setNewBotId('');
      setShowCreateModal(false);
    } catch (err: any) {
      console.error(err);
      alert('Failed to register configuration profile: ' + err.message);
    } finally {
      setCreating(false);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex flex-col justify-center items-center select-none font-mono">
        <Bot className="w-10 h-10 text-[#25D366] animate-pulse mb-3" />
        <p className="text-xs text-slate-500 tracking-wider">Acquiring sandbox claims credentials...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthPanel onAuthSuccess={() => {}} />;
  }

  const selectedSession = sessions.find(s => s.id === selectedSessionId);

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#E5E5E5] font-sans relative overflow-x-hidden selection:bg-zinc-800">
      
      {/* Decorative gradients */}
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#25D366]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-[#25D366]/5 rounded-full blur-3xl pointer-events-none" />

      {/* Primary Global Navigation */}
      <nav className="bg-[#0D0D0D] border-b border-[#262626] sticky top-0 z-40 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 min-h-16 py-3 flex flex-wrap items-center justify-between gap-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#25D366]/10 border border-[#25D366]/25 rounded-lg flex items-center justify-center text-[#25D366]">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <span className="text-sm font-bold text-white tracking-tight h-full">HAXTANX</span>
              <span className="text-[9px] uppercase font-bold text-violet-300 bg-violet-500/10 px-1.5 py-0.5 rounded ml-2 border border-violet-400/25 font-mono">LOADER V1.2</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4">
            <div className="hidden sm:flex items-center gap-2 bg-[#0A0A0A] pl-3 pr-4 py-1.5 rounded-lg border border-[#262626]">
              <UserIcon className="w-3.5 h-3.5 text-slate-400" />
              <div>
                <p className="text-[10px] font-bold text-slate-305 leading-none">
                  {user.username || 'Sandbox Admin'}
                </p>
                <p className="text-[9px] text-slate-500 mt-0.5 max-w-[140px] truncate leading-none">
                  {user.email || 'developer_mode'}
                </p>
              </div>
            </div>

            <button
              onClick={handleLogout}
              className="h-8 pr-3 pl-2 hover:bg-[#262626] rounded-lg text-slate-400 hover:text-red-400 flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-all"
            >
              <LogOut className="w-3.5 h-3.5" /> Logout
            </button>
          </div>
        </div>
      </nav>

      {/* Main Container routes */}
      {selectedSession ? (
        <ActiveSessionView
          session={selectedSession}
          onBack={() => setSelectedSessionId(null)}
        />
      ) : (
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-6 sm:py-10">
          
          {/* Welcome Billboard banner */}
          <section className="mb-8 sm:mb-10 min-h-[250px] sm:min-h-[270px] bg-[#111014] border border-violet-400/20 rounded-2xl relative overflow-hidden shadow-2xl">
            <img
              src="/assets/branding/toji-hero.webp"
              alt="Toji Fushiguro — Haxtanx Loader V1.2"
              className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
              fetchPriority="high"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#09080d] via-[#09080d]/90 to-[#09080d]/15" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#09080d]/80 via-transparent to-transparent" />
            <div className="relative z-10 w-full max-w-2xl p-6 sm:p-10 flex flex-col items-start justify-center min-h-[250px] sm:min-h-[270px]">
              <span className="text-[10px] uppercase tracking-[0.28em] font-bold text-violet-300 mb-3">Connection engine • V1.2</span>
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white mb-3">
                HAXTANX <span className="text-violet-300">LOADER</span>
              </h1>
              <p className="text-xs sm:text-sm text-zinc-300 max-w-lg leading-relaxed mb-6 font-sans">
                Manage your WhatsApp sessions, pairing, automation and bot configuration from one workspace.
              </p>
              <button
              onClick={() => setShowCreateModal(true)}
              className="h-10 px-5 bg-[#25D366] hover:bg-opacity-95 text-black rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <Plus className="w-4 h-4 text-black stroke-[3px]" /> Register Bot Profile
            </button>
            </div>
          </section>

          {/* Sessions grid listing */}
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-550 mb-4 select-none font-mono">
            Active Bot Profiles ({sessions.length})
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {sessions.map((sess) => {
              const isOnline = sess.status === 'Connected';
              const isPending = sess.status === 'Connecting';

              return (
                <motion.div
                  layout
                  key={sess.id}
                  className="bg-[#141414] border border-[#262626] hover:border-gray-500 transition-all p-4 sm:p-5 rounded-xl flex flex-col justify-between min-h-48 h-auto group shadow-xl"
                >
                  <div>
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-[#0A0A0A] border border-[#262626] flex items-center justify-center text-slate-400 group-hover:text-[#25D366] transition-colors">
                          <Bot className="w-4 h-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-white group-hover:text-[#25D366] transition-colors">
                            {sess.name}
                          </h3>
                          <p className="text-[10px] text-zinc-500 font-mono">ID: {sess.id}</p>
                        </div>
                      </div>

                      <span className={`inline-flex items-center gap-1 py-0.5 px-2 rounded-full text-[10px] font-semibold ${
                        isOnline ? 'bg-[#25D366]/10 text-[#25D366] border border-[#25D366]/20' :
                        isPending ? 'bg-blue-550/10 text-blue-400 border border-blue-550/25 animate-pulse' :
                        'bg-[#0A0A0A] text-zinc-500 border border-[#262626]'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-[#25D366]' : isPending ? 'bg-blue-400' : 'bg-slate-600'}`} />
                        {sess.status}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2 bg-[#0A0A0A]/40 p-2.5 rounded-lg border border-[#262626]">
                      <div className="text-center font-mono">
                        <p className="text-[9px] uppercase font-bold text-zinc-600">Seen</p>
                        <p className="text-xs font-bold text-slate-300 mt-0.5">{sess.stats?.msgs || 0}</p>
                      </div>
                      <div className="text-center border-x border-[#262626] font-mono">
                        <p className="text-[9px] uppercase font-bold text-zinc-600">Replied</p>
                        <p className="text-xs font-bold text-slate-300 mt-0.5">{sess.stats?.replies || 0}</p>
                      </div>
                      <div className="text-center font-mono">
                        <p className="text-[9px] uppercase font-bold text-zinc-600">Mode</p>
                        <p className="text-xs font-bold text-slate-300 mt-0.5 uppercase">{sess.botMode}</p>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => setSelectedSessionId(sess.id)}
                    className="w-full mt-4 h-9 bg-[#0A0A0A] hover:bg-[#25D366] hover:text-black border border-[#262626] hover:border-[#25D366] text-xs font-semibold text-slate-300 rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer"
                  >
                    Open Session Workspace <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              );
            })}

            {sessions.length === 0 && (
              <div className="col-span-full border-2 border-dashed border-[#262626] py-16 text-center rounded-xl flex flex-col items-center justify-center">
                <Bot className="w-12 h-12 text-[#262626] animate-pulse mb-3" />
                <h3 className="text-sm font-bold text-white mb-1">No Bot Configurations Found</h3>
                <p className="text-xs text-gray-500 max-w-sm mb-4 leading-normal font-sans">
                  Create your first Haxtanx WhatsApp bot configuration profile.
                </p>
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="py-2 px-4 bg-[#141414] border border-[#262626] hover:border-gray-500 text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Profile Configuration
                </button>
              </div>
            )}
          </div>

        </div>
      )}

      {/* Create Profile Modal dialog */}
      <AnimatePresence>
        {showCreateModal && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex justify-center items-center p-3 sm:p-4 z-50 select-none overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#141414] border border-[#262626] rounded-xl p-5 sm:p-6 shadow-2xl max-w-md w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto"
            >
              <h3 className="text-md font-bold text-white mb-2 flex items-center gap-1.5">
                🤖 Register Bot Profile
              </h3>
              <p className="text-xs text-gray-500 mb-5 leading-relaxed font-sans">
                Enter any Name for bot profile an optional specific ID target inside.
              </p>

              <form onSubmit={handleCreateSession} className="space-y-4">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-gray-400 tracking-wider mb-1.5 font-mono">
                    Bot Short Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. hamza papa , Haxxxx"
                    value={newBotName}
                    onChange={(e) => setNewBotName(e.target.value)}
                    className="w-full text-xs bg-[#0A0A0A] border border-[#262626] rounded-lg py-2.5 px-3 text-slate-200 outline-none focus:border-gray-500"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-gray-400 tracking-wider mb-1.5 font-mono">
                    Profile custom ID (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="blank for random system generation ID"
                    value={newBotId}
                    onChange={(e) => setNewBotId(e.target.value)}
                    className="w-full text-xs bg-[#0A0A0A] border border-[#262626] rounded-lg py-2.5 px-3 text-slate-200 outline-none focus:border-gray-500"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-4 border-t border-[#262626] mt-6 font-sans">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="h-9 px-4 bg-[#0A0A0A] border border-[#262626] hover:bg-[#262626] hover:text-white transition-all text-slate-400 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="h-9 px-5 bg-[#25D366] hover:bg-opacity-95 text-black rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {creating ? (
                      <span className="w-4 h-4 border-2 border-black/25 border-t-black rounded-full animate-spin" />
                    ) : (
                      'Initialize Configuration'
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Persistent global footer */}
      <footer className="py-6 mt-16 bg-[#0A0A0A] border-t border-[#262626] text-center text-xs text-gray-500 font-mono">
        <div className="flex justify-center items-center gap-1.5 mb-1 text-slate-400 select-none">
          <ShieldCheck className="w-3.5 h-3.5 text-[#25D366]" /> A lightweight Server Loader bot for whatsapp 
        </div>
        Powered by Daddy Hamza⚡
      </footer>

    </div>
  );
}
