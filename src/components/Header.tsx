import React, { useState } from 'react';
import { Settings2, Calendar, ChevronLeft, ChevronRight, Pause, Play, Square, Timer } from 'lucide-react';
import { BottomNav } from './BottomNav';
import { MonthCalendarModal } from './MonthCalendarModal';
import { parseLocalDate, toLocalISODate, todayISO } from '../utils/date';

interface HeaderProps {
  activeTab: 'workout' | 'library' | 'history' | 'settings';
  setActiveTab: (tab: 'workout' | 'library' | 'history' | 'settings') => void;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  timerSecondsLeft: number | null;
  isTimerActive: boolean;
  hideTimerBar?: boolean;
  onPauseToggleTimer: () => void;
  onCloseTimer: () => void;
  /** Resets to today's log: the brand mark doubles as a "home" button. */
  onGoHome: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  selectedDate,
  setSelectedDate,
  timerSecondsLeft,
  isTimerActive,
  hideTimerBar = false,
  onPauseToggleTimer,
  onCloseTimer,
  onGoHome,
}) => {
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const shiftDate = (days: number) => {
    const d = parseLocalDate(selectedDate);
    d.setDate(d.getDate() + days);
    setSelectedDate(toLocalISODate(d));
  };

  const isToday = selectedDate === todayISO();

  const formatDateDisplay = (dateStr: string) => {
    const d = parseLocalDate(dateStr);
    return d.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  };

  const formatTimerTime = (secs: number) => {
    const m = Math.floor(Math.max(0, secs) / 60);
    const s = Math.max(0, secs) % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <>
    <header className="sticky top-0 z-30 bg-canvas">
      <div className="header-row shell-width mx-auto px-4 h-16 flex items-center justify-between gap-2">
        {/* Brand Wordmark */}
        <button
          onClick={onGoHome}
          aria-label="Go to today's workout log"
          title="Today's workout"
          className="flex items-center gap-2 rounded-lg transition hover:opacity-80 active:scale-95"
        >
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="brand-mark" />
          <span className="wordmark">kfit</span>
        </button>
        <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} />

        {/* Date Navigator (Workout tab) */}
        {activeTab === 'workout' && (
          <div className="ml-auto flex items-center">
            <button
              onClick={() => shiftDate(-1)}
              aria-label="Previous Day"
              className="w-9 h-11 grid place-items-center text-zinc-400 hover:text-zinc-100 hover:bg-card rounded-xl transition"
              title="Previous Day"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              onClick={() => setIsCalendarOpen(true)}
              aria-label="Open Month Calendar"
              className="flex items-center gap-1.5 h-11 px-2 text-xs font-semibold text-zinc-200 hover:text-brand-400 transition"
              title="Open Month Calendar"
            >
              <Calendar className={isToday ? 'w-5 h-5' : 'w-5 h-5 hidden sm:block'} />
              <time dateTime={selectedDate} className="contents">
              {!isToday && (
                <span className="sm:hidden whitespace-nowrap">
                  {parseLocalDate(selectedDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                </span>
              )}
              <span className="hidden sm:inline">{isToday ? 'Today' : formatDateDisplay(selectedDate)}</span>
              </time>
            </button>

            <button
              onClick={() => shiftDate(1)}
              aria-label="Next Day"
              className="w-9 h-11 grid place-items-center text-zinc-400 hover:text-zinc-100 hover:bg-card rounded-xl transition"
              title="Next Day"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Settings Button */}
        <button
          onClick={() => setActiveTab(activeTab === 'settings' ? 'workout' : 'settings')}
          aria-label="Settings and Backup"
          className={`w-11 h-11 grid place-items-center rounded-xl transition ${
            activeTab === 'settings'
              ? 'bg-brand-500 text-zinc-950'
              : 'text-zinc-200 hover:text-zinc-100 hover:bg-card'
          }`}
          title="Settings & Backup"
        >
          <Settings2 className="w-5 h-5" />
        </button>
      </div>

      {/* Compact Active Rest Timer Bar (hidden when full timer card is already visible in-exercise) */}
      {timerSecondsLeft !== null && !hideTimerBar && (
        <div className="bg-surface border-t border-edge px-4 py-2">
          <div className="shell-width mx-auto flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-semibold text-zinc-100">
              <Timer className="w-3.5 h-3.5 text-brand-400" />
              <span className="text-zinc-400 uppercase tracking-wider text-[10px]">Rest</span>
              <span className="text-sm font-bold text-brand-400 font-mono">
                {formatTimerTime(timerSecondsLeft)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={onPauseToggleTimer}
                className="px-2.5 py-1 rounded-md bg-card border border-edge text-zinc-200 hover:text-white text-xs font-medium flex items-center gap-1 transition"
              >
                {isTimerActive ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
                <span>{isTimerActive ? 'Pause' : 'Resume'}</span>
              </button>

              <button
                onClick={onCloseTimer}
                className="px-2.5 py-1 rounded-md bg-card border border-edge text-zinc-400 hover:text-red-400 text-xs font-medium flex items-center gap-1 transition"
                title="Stop Timer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </header>

    {/* Month Calendar Modal */}
    {isCalendarOpen && (
      <MonthCalendarModal
        selectedDate={selectedDate}
        onSelectDate={(d) => setSelectedDate(d)}
        onClose={() => setIsCalendarOpen(false)}
      />
    )}
    </>
  );
};
