import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { parseLocalDate, todayISO } from '../utils/date';

interface MonthCalendarModalProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  onClose: () => void;
}

export const MonthCalendarModal: React.FC<MonthCalendarModalProps> = ({
  selectedDate,
  onSelectDate,
  onClose,
}) => {
  const initialDate = parseLocalDate(selectedDate);
  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth() + 1);

  const allLogs = useLiveQuery(() => db.workoutLogs.toArray());
  const workoutDatesSet = new Set<string>(allLogs?.map((l) => l.date) || []);

  const todayStr = todayISO();

  const shiftMonth = (delta: number) => {
    let newM = viewMonth + delta;
    let newY = viewYear;
    if (newM > 12) {
      newM = 1;
      newY += 1;
    } else if (newM < 1) {
      newM = 12;
      newY -= 1;
    }
    setViewMonth(newM);
    setViewYear(newY);
  };

  const jumpToToday = () => {
    const today = new Date();
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth() + 1);
    onSelectDate(todayStr);
    onClose();
  };

  const generateMonthGrid = () => {
    const firstDay = new Date(viewYear, viewMonth - 1, 1);
    const lastDay = new Date(viewYear, viewMonth, 0);
    const totalDays = lastDay.getDate();
    const startDayOfWeek = firstDay.getDay();

    const grid = [];
    for (let i = 0; i < startDayOfWeek; i++) {
      grid.push(null);
    }

    for (let d = 1; d <= totalDays; d++) {
      const monthPadded = String(viewMonth).padStart(2, '0');
      const dayPadded = String(d).padStart(2, '0');
      const dateStr = `${viewYear}-${monthPadded}-${dayPadded}`;
      grid.push({
        dayNum: d,
        dateStr,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDate,
        hasWorkout: workoutDatesSet.has(dateStr),
      });
    }

    return grid;
  };

  const monthGrid = generateMonthGrid();
  const monthName = new Date(viewYear, viewMonth - 1, 1).toLocaleString('en-US', {
    month: 'long',
  });
  const workoutsInMonthCount = monthGrid.filter((cell) => cell && cell.hasWorkout).length;

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-surface border border-edge w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl p-5 space-y-4"
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between border-b border-edge pb-3">
          <div>
            <h3 className="text-base font-semibold text-zinc-100">Calendar</h3>
            <p className="text-xs text-zinc-500">
              {workoutsInMonthCount} {workoutsInMonthCount === 1 ? 'workout' : 'workouts'} in {monthName}
            </p>
          </div>

          <button
            onClick={onClose}
            aria-label="Close Month Calendar"
            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-card rounded-lg transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Month Navigator */}
        <div className="flex items-center justify-between">
          <button
            onClick={() => shiftMonth(-1)}
            aria-label="Previous Month"
            className="p-2 rounded-lg bg-card border border-edge hover:border-zinc-700 text-zinc-300 transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="text-sm font-semibold text-zinc-100">
            {monthName} <span className="font-mono text-zinc-400">{viewYear}</span>
          </div>

          <button
            onClick={() => shiftMonth(1)}
            aria-label="Next Month"
            className="p-2 rounded-lg bg-card border border-edge hover:border-zinc-700 text-zinc-300 transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Week Day Labels */}
        <div className="grid grid-cols-7 text-center text-[11px] font-medium text-zinc-500 uppercase tracking-wider py-1 border-b border-edge">
          <span>Sun</span>
          <span>Mon</span>
          <span>Tue</span>
          <span>Wed</span>
          <span>Thu</span>
          <span>Fri</span>
          <span>Sat</span>
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 gap-1.5">
          {monthGrid.map((cell, idx) => {
            if (!cell) {
              return <div key={`empty-${idx}`} className="h-10" />;
            }

            return (
              <button
                key={cell.dateStr}
                onClick={() => {
                  onSelectDate(cell.dateStr);
                  onClose();
                }}
                aria-label={`Select ${cell.dateStr}`}
                className={`h-10 rounded-lg flex flex-col items-center justify-center transition border relative ${
                  cell.isSelected
                    ? 'bg-brand-500 border-brand-500 text-zinc-950 font-bold'
                    : cell.isToday
                    ? 'bg-card border-brand-500/50 text-brand-400 font-semibold'
                    : cell.hasWorkout
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:border-emerald-400'
                    : 'bg-well border-edge text-zinc-400 hover:bg-card hover:text-zinc-200'
                }`}
              >
                <span className="text-xs font-mono">{cell.dayNum}</span>
                {cell.hasWorkout && (
                  <div
                    className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                      cell.isSelected ? 'bg-zinc-950' : 'bg-emerald-400'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-edge">
          <button
            onClick={jumpToToday}
            className="px-3 py-1.5 rounded-lg bg-card border border-edge text-zinc-300 font-medium text-xs hover:text-white transition"
          >
            Jump to Today
          </button>

          <div className="flex items-center gap-3 text-[11px] text-zinc-500">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400" /> Logged
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-brand-500" /> Selected
            </span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
