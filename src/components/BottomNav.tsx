import React from 'react';
import { NotebookPen, Layers3, ChartNoAxesColumnIncreasing } from 'lucide-react';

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
    { id: 'workout', label: 'Workout log', aria: 'Workout Log Tab', Icon: NotebookPen },
    { id: 'library', label: 'Exercises', aria: 'Exercise Library Tab', Icon: Layers3 },
    { id: 'history', label: 'History', aria: 'Workout History Tab', Icon: ChartNoAxesColumnIncreasing },
  ];

  return (
    <nav className="main-nav" aria-label="Main navigation">
      {items.map(({ id, label, aria, Icon }) => {
        const active = activeTab === id;
        return (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            aria-label={aria}
            aria-current={active ? 'page' : undefined}
            className="nav-item"
          >
            <Icon className="w-5 h-5" />
            <span className="text-[11px] font-medium tracking-tight">{label}</span>
          </button>
        );
      })}
    </nav>
  );
};
