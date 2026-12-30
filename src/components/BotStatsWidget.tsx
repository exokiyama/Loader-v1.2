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
    <section
      aria-label="Session Statistics"
      className="grid grid-cols-2 lg:grid-cols-4 overflow-hidden rounded-2xl border border-edge bg-charcoal divide-y lg:divide-y-0 lg:divide-x divide-edge"
    >
      {cards.map((card, idx) => {
        const Icon = card.icon;
        const mobileColBorder = idx % 2 === 1 ? 'border-l border-edge lg:border-l-0' : '';
        return (
          <div
            key={card.label}
            className={`p-4 sm:p-5 flex items-center gap-3.5 transition-colors hover:bg-surface/70 ${mobileColBorder}`}
          >
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${card.iconClass}`}>
              <Icon className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                {card.label}
              </p>
              <p className="mt-0.5 font-display text-xl sm:text-2xl font-bold text-white tabular-nums">
                {card.value}
              </p>
            </div>
          </div>
        );
      })}
    </section>
  );
};

