import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, X } from 'lucide-react';
import { parseLocalDate, todayISO } from '../utils/date';
import { recentWorkouts, repeatWorkout, type CopiedWorkout } from '../utils/repeatWorkout';

interface Props {
  date: string;
  onClose: () => void;
  onRepeated: (copy: CopiedWorkout) => void;
}

export function RepeatWorkout({ date, onClose, onRepeated }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const days = useLiveQuery(() => recentWorkouts(date), [date]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const copy = async (from: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const sets = await repeatWorkout(from, date);
      if (dialog.current?.open) onRepeated(sets);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy this workout.');
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="repeat-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}
      onClick={event => { if (event.target === event.currentTarget && !saving) onClose(); }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-md max-h-[88dvh] rounded-3xl bg-surface text-zinc-100 border border-edge backdrop:bg-black/70"
    >
      <div className="p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="repeat-title" className="section-title">Repeat a workout</h2>
          <button disabled={saving} aria-label="Close repeat workouts" onClick={onClose} className="p-3 rounded-full hover:bg-card"><X size={19} /></button>
        </div>
        <p className="text-sm text-zinc-400 mb-4">
          Choose a session to copy to {date === todayISO() ? 'today' : parseLocalDate(date).toLocaleDateString('en-US', { dateStyle: 'medium' })}.
          {' '}Completed sets and warmups start unchecked. Exercises already in the log stay as they are.
        </p>
        {error && <p role="alert" className="mb-2 text-red-300 text-sm">{error}</p>}
        {!days ? <p>Loading workouts…</p> : !days.length ? (
          <p className="text-sm text-zinc-300">Your last seven workouts will appear here after you complete some sets.</p>
        ) : (
          <div className="space-y-2">
            {days.map(day => (
              <button
                key={day.date}
                onClick={() => void copy(day.date)}
                disabled={saving}
                className="flex items-center gap-3 w-full p-3.5 bg-card border border-edge rounded-2xl text-left hover:border-brand-500 disabled:opacity-60"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold">
                    {parseLocalDate(day.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                    <span className="ml-2 text-xs text-brand-400 font-medium">{day.count} {day.count === 1 ? 'set' : 'sets'}</span>
                  </span>
                  <span className="block mt-1 text-xs leading-relaxed text-zinc-400 break-words">{day.names.join(' · ')}</span>
                </span>
                <ChevronRight size={18} className="text-brand-500" />
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}
