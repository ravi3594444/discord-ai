'use client';

import React from 'react';
import { motion } from 'motion/react';
import { Hash, MessageCircle, Users, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';

export type MobileTabId = 'rooms' | 'chat' | 'agents' | 'settings';

interface MobileBottomBarProps {
  activeTab: MobileTabId;
  activeTasksCount: number;
  onSelectTab: (tab: MobileTabId) => void;
}

const TABS: Array<{
  id: MobileTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'rooms', label: 'Menu', icon: Hash },
  { id: 'chat', label: 'Chat', icon: MessageCircle },
  { id: 'agents', label: 'Agents', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function MobileBottomBar({
  activeTab,
  activeTasksCount,
  onSelectTab,
}: MobileBottomBarProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden shrink-0 border-t border-[var(--ax-hairline)] bg-[var(--ax-canvas)] px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-4 gap-1">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <motion.button
              key={tab.id}
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => onSelectTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                active
                  ? 'text-[var(--ax-text-primary)] bg-black/[0.06] dark:bg-white/[0.08]'
                  : 'text-[var(--ax-text-muted)] hover:text-[var(--ax-text-primary)]'
              )}
            >
              <div className="relative">
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                {tab.id === 'rooms' && activeTasksCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-amber-400"
                  />
                )}
              </div>
              <span>{tab.label}</span>
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
