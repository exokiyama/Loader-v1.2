import React, { useState, useEffect } from 'react';
import { BotSession } from '../types';
import { MessageSquare, RefreshCw, Command, Clock } from 'lucide-react';

interface BotStatsWidgetProps {
  session: BotSession;
}

export const BotStatsWidget: React.FC<BotStatsWidgetProps> = ({ session }) => {
  const [sessionUptime, setSessionUptime] = useState<string>('0m');

  useEffect(() => {
    const start = session.stats?.start;
    if (!start || session.status !== 'Connected') {
      setSessionUptime('0m');
      return;
    }

    const calcUptime = () => {
      const diffMs = Math.max(0, Date.now() - start);
      const diffSeconds = Math.floor(diffMs / 1000);
      const hours = Math.floor(diffSeconds / 3600);
      const mins = Math.floor((diffSeconds % 3600) / 60);
      setSessionUptime(hours > 0 ? `${hours}h ${mins}m` : `${mins}m`);
    };

    calcUptime();
    const interval = window.setInterval(calcUptime, 30000);
    return () => window.clearInterval(interval);
  }, [session.stats?.start, session.status]);

  const cards = [
    {
      label: 'Messages Processed',
      value: session.stats?.msgs || 0,
      icon: MessageSquare,
      iconClass: 'border-violet-500/30 bg-violet-500/10 text-violet-300'
    },
    {
      label: 'Auto-Replies',
      value: session.stats?.replies || 0,
      icon: RefreshCw,
      iconClass: 'border-purple-500/30 bg-purple-500/10 text-purple-300'
    },
    {
      label: 'Commands Executed',
      value: session.stats?.cmds || 0,
      icon: Command,
      iconClass: 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300'
    },
    {
      label: 'Session Uptime',
      value: sessionUptime,
      icon: Clock,
      iconClass: 'border-edge-strong bg-obsidian text-zinc-300'
    }
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="rounded-2xl border border-edge bg-charcoal p-4 sm:p-5 flex items-center gap-3.5 shadow-lg transition-colors hover:border-edge-strong"
          >
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${card.iconClass}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {card.label}
              </p>
              <p className="mt-0.5 font-display text-xl sm:text-2xl font-bold text-white">
                {card.value}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
};
