import React from 'react';
import { Dumbbell, List, TrendingUp } from 'lucide-react';

interface BottomNavProps {
  activeTab: 'workout' | 'library' | 'history' | 'settings';
  setActiveTab: (tab: 'workout' | 'library' | 'history' | 'settings') => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  setActiveTab,
}) => {
  const items: Array<{
    id: 'workout' | 'library' | 'history';
    label: string;
    aria: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'workout', label: 'Log', aria: 'Workout Log Tab', Icon: Dumbbell },
    { id: 'library', label: 'Exercises', aria: 'Exercise Library Tab', Icon: List },
    { id: 'history', label: 'History', aria: 'Workout History Tab', Icon: TrendingUp },
  ];

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-canvas/95 backdrop-blur-md border-t border-edge px-4 py-1.5">
      <nav className="max-w-md mx-auto flex items-center justify-around">
        {items.map(({ id, label, aria, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              aria-label={aria}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center gap-1 py-1.5 px-6 rounded-lg transition ${
                active ? 'text-brand-400' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-medium tracking-tight">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
