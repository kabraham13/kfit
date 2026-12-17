import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Award, Calendar, ChevronRight, MessageSquare, Pencil, TrendingUp } from 'lucide-react';
import { db } from '../db';
import type { TrackingType, WorkoutSet } from '../db';
import { parseLocalDate } from '../utils/date';
import { calculate1RM, evaluateExerciseRecords, formatSetRecord } from '../utils/prCalculator';
import type { SetRecord } from '../utils/prCalculator';
import { workingSets } from '../utils/progress';
import { distanceUnitShort, formatDuration, trackingTypeMeta, trackingTypeOf } from '../utils/tracking';
import { formatMeasurement } from '../utils/units';
import { ExerciseProgressChart } from './ExerciseProgressChart';
import type { ProgressPoint } from './ExerciseProgressChart';
import { ExerciseFormModal } from './ExerciseFormModal';

interface HistoryViewProps {
  initialExerciseId?: string | null;
  onExerciseChange?: (id: string) => void;
  onOpenDate?: (date: string) => void;
  weightUnit: string;
  distanceUnit: 'miles' | 'km';
}

interface HistorySession {
  date: string;
  sets: WorkoutSet[];
  records: SetRecord[];
  isBaseline: boolean;
}

function setLabel(set: WorkoutSet, type: TrackingType, weightUnit: string, distanceUnit: string): string {
  const weight = formatMeasurement(set.weight ?? 0);
  const addedWeight = set.weight ? `${set.weight > 0 ? '+' : ''}${weight} ${weightUnit}` : '';
  if (type === 'cardio') {
    const distance = set.distance == null ? '' : `${formatMeasurement(set.distance)} ${distanceUnit}`;
    const duration = set.timeSeconds ? formatDuration(set.timeSeconds) : '';
    return [distance, duration].filter(Boolean).join(' · ') || 'Cardio';
  }
  if (type === 'time') {
    return [addedWeight, formatDuration(set.timeSeconds)].filter(Boolean).join(' · ');
  }
  if (type === 'bodyweight_reps') {
    return `${addedWeight ? `${addedWeight} × ` : ''}${set.reps} reps`;
  }
  return `${weight} ${weightUnit} × ${set.reps}`;
}

function historyStats(sessions: HistorySession[], type: TrackingType, weightUnit: string, distanceUnit: string) {
  const sets = sessions.flatMap((session) => workingSets(session.sets));
  const max = (value: (set: WorkoutSet) => number) => sets.reduce((best, set) => Math.max(value(set) || 0, best), 0);
  const load = max((set) => set.weight);
  const weight = (value: number) => `${formatMeasurement(value)} ${weightUnit}`;
  const addedWeight = load > 0 ? `+${weight(load)}` : '—';
  const duration = formatDuration(max((set) => set.timeSeconds ?? 0));
  const metrics: Record<TrackingType, [string, string][]> = {
    weight_reps: [['Max weight', weight(load)], ['Est. 1RM', weight(max((set) => calculate1RM(set.weight, set.reps)))]],
    bodyweight_reps: [['Max reps', String(max((set) => set.reps))], ['Max +weight', addedWeight]],
    time: [['Best hold', duration], ['Max +weight', addedWeight]],
    cardio: [['Best distance', `${formatMeasurement(max((set) => set.distance ?? 0))} ${distanceUnit}`], ['Longest', duration]],
  };
  return [...metrics[type], ['Sessions', String(sessions.length)]];
}

function historyChart(sessions: HistorySession[], type: TrackingType, weightUnit: string, distanceUnit: string) {
  const config: Record<TrackingType, { primaryLabel: string; secondaryLabel?: string; unit: string }> = {
    weight_reps: { primaryLabel: 'Top set', secondaryLabel: 'Est. 1RM', unit: weightUnit },
    bodyweight_reps: { primaryLabel: 'Max reps', unit: 'reps' },
    time: { primaryLabel: 'Best hold', unit: 's' },
    cardio: { primaryLabel: 'Distance', unit: distanceUnit },
  };
  const points: ProgressPoint[] = [];
  for (const session of [...sessions].reverse()) {
    const sets = workingSets(session.sets);
    const max = (value: (set: WorkoutSet) => number) => sets.reduce((best, set) => Math.max(value(set) || 0, best), 0);
    const { date } = session;

    if (type === 'weight_reps') {
      const primary = max((set) => set.weight);
      if (primary > 0) points.push({ date, primary, secondary: max((set) => calculate1RM(set.weight, set.reps)) });
    } else {
      const primary = type === 'bodyweight_reps'
        ? max((set) => set.reps)
        : type === 'time' ? max((set) => set.timeSeconds ?? 0) : max((set) => set.distance ?? 0);
      if (primary > 0) points.push({ date, primary });
    }
  }
  return { ...config[type], points };
}

export function HistoryView({
  initialExerciseId,
  onExerciseChange,
  onOpenDate,
  weightUnit,
  distanceUnit,
}: HistoryViewProps) {
  const exercises = useLiveQuery(() => db.exercises.orderBy('name').toArray());
  const [localExerciseId, setLocalExerciseId] = useState(initialExerciseId || '');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const requestedExerciseId = onExerciseChange ? initialExerciseId : localExerciseId;
  const selectedExercise = exercises?.find((exercise) => exercise.id === requestedExerciseId)
    ?? exercises?.find((exercise) => exercise.id === 'flat-barbell-bench-press')
    ?? exercises?.[0];
  const selectedExerciseId = selectedExercise?.id ?? '';
  const type = selectedExercise ? trackingTypeOf(selectedExercise) : 'weight_reps';
  const distShort = distanceUnitShort(distanceUnit);

  useEffect(() => {
    if (!onExerciseChange && initialExerciseId) setLocalExerciseId(initialExerciseId);
  }, [initialExerciseId, onExerciseChange]);

  useEffect(() => {
    if (!selectedExerciseId || selectedExerciseId === requestedExerciseId) return;
    if (onExerciseChange) onExerciseChange(selectedExerciseId);
    else setLocalExerciseId(selectedExerciseId);
  }, [onExerciseChange, requestedExerciseId, selectedExerciseId]);

  const history = useLiveQuery(async () => {
    if (!selectedExerciseId) return undefined;
    return db.transaction('r', db.workoutSets, db.exerciseNotes, async () => {
      const sets = await db.workoutSets.where('exerciseId').equals(selectedExerciseId).toArray();
      const notes = await db.exerciseNotes.where('exerciseId').equals(selectedExerciseId).toArray();
      return { exerciseId: selectedExerciseId, sets, notes };
    });
  }, [selectedExerciseId]);

  const sessions = useMemo(() => {
    if (history?.exerciseId !== selectedExerciseId) return [];
    const sessionsByDate = new Map<string, HistorySession>();
    for (const set of history.sets) {
      if (!set.isCompleted) continue;
      let session = sessionsByDate.get(set.date);
      if (!session) {
        session = { date: set.date, sets: [], records: [], isBaseline: false };
        sessionsByDate.set(set.date, session);
      }
      session.sets.push(set);
    }
    for (const evaluation of evaluateExerciseRecords(history.sets, type)) {
      const session = sessionsByDate.get(evaluation.set.date);
      if (session) {
        session.isBaseline ||= evaluation.isBaseline;
        session.records.push(...evaluation.records);
      }
    }
    return [...sessionsByDate.values()]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((session) => ({ ...session, sets: session.sets.sort((a, b) => a.setOrder - b.setOrder) }));
  }, [history, selectedExerciseId, type]);

  const notesByDate = useMemo(
    () => new Map(history?.notes.map((note) => [note.date, note.text])),
    [history],
  );
  const chart = useMemo(() => historyChart(sessions, type, weightUnit, distShort), [sessions, type, weightUnit, distShort]);
  const stats = useMemo(() => historyStats(sessions, type, weightUnit, distShort), [sessions, type, weightUnit, distShort]);

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 pb-28">
      <h1 className="page-title">History</h1>

      <div className="bg-surface border border-edge rounded-xl p-4 mb-4">
        <label htmlFor="history-exercise-select" className="block text-xs font-semibold text-zinc-400 mb-1.5">
          Exercise
        </label>
        <select
          id="history-exercise-select"
          value={selectedExerciseId}
          disabled={!exercises?.length}
          onChange={(event) => {
            if (onExerciseChange) onExerciseChange(event.target.value);
            else setLocalExerciseId(event.target.value);
          }}
          className="w-full min-h-11 bg-well border border-edge focus:border-brand-500 text-zinc-100 px-3.5 py-2.5 rounded-lg font-semibold text-sm transition cursor-pointer"
        >
          {exercises?.map((exercise) => (
            <option key={exercise.id} value={exercise.id}>
              {exercise.name} ({exercise.categoryName})
            </option>
          ))}
        </select>
      </div>

      {selectedExercise && (
        <section className="bg-surface border border-edge rounded-xl p-4 mb-4" aria-label="Exercise statistics">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-400">
                {selectedExercise.categoryName}
                {type !== 'weight_reps' && <span className="text-brand-400"> · {trackingTypeMeta(type).shortLabel}</span>}
              </p>
              <h2 className="section-title text-zinc-100 mt-0.5 break-words">{selectedExercise.name}</h2>
            </div>
            <button
              type="button"
              onClick={() => setIsEditOpen(true)}
              className="min-h-11 px-3 rounded-lg bg-card border border-edge hover:border-zinc-700 text-zinc-300 hover:text-zinc-100 text-xs font-medium flex items-center gap-1.5 shrink-0 transition"
            >
              <Pencil aria-hidden="true" className="w-3.5 h-3.5 text-zinc-400" />
              Edit
            </button>
          </div>

          <dl className="grid grid-cols-3 gap-2">
            {stats.map(([label, value], index) => (
              <div key={label} className="bg-well rounded-lg p-2.5 sm:p-3 border border-edge">
                <dt className="text-[11px] font-semibold text-zinc-400">{label}</dt>
                <dd className={`text-sm sm:text-base font-bold mt-0.5 break-words ${['text-zinc-100', 'text-secondary', 'text-brand-400'][index]}`}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {chart.points.length > 0 && (
        <section className="bg-surface border border-edge rounded-xl p-4 mb-5">
          <h2 className="text-sm font-semibold text-zinc-100 mb-2 flex items-center gap-1.5">
            <TrendingUp aria-hidden="true" className="w-4 h-4 text-secondary" />
            Progress
          </h2>
          <ExerciseProgressChart {...chart} />
        </section>
      )}

      <section aria-labelledby="history-sessions-title">
        <h2 id="history-sessions-title" className="text-sm font-semibold text-zinc-100 mb-3 flex items-center gap-1.5">
          <Calendar aria-hidden="true" className="w-4 h-4 text-zinc-400" />
          Past sessions
        </h2>

        {sessions.length === 0 && history?.exerciseId === selectedExerciseId && (
          <p className="text-center py-10 px-4 bg-surface border border-edge rounded-xl text-zinc-400 text-sm">
            No completed sessions for this exercise yet.
          </p>
        )}
        {exercises?.length === 0 && (
          <p className="text-center py-10 px-4 bg-surface border border-edge rounded-xl text-zinc-400 text-sm">
            No exercises in the library yet.
          </p>
        )}

        <div className="space-y-2.5">
          {sessions.map(({ date, sets, records, isBaseline }) => {
            const formattedDate = parseLocalDate(date).toLocaleDateString('en-US', {
              weekday: 'short',
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            });
            const pr = records.find((record) => record.status === 'new');
            const tie = records.find((record) => record.status === 'tie');
            const record = pr ?? (isBaseline ? undefined : tie);
            const note = notesByDate.get(date);
            const SessionCard = onOpenDate ? 'button' : 'div';

            return (
              <SessionCard
                key={date}
                type={onOpenDate ? 'button' : undefined}
                onClick={onOpenDate ? () => onOpenDate(date) : undefined}
                className={`block w-full text-left bg-surface border border-edge rounded-xl p-3.5 ${onOpenDate ? 'hover:bg-card hover:border-zinc-700 transition' : ''}`}
              >
                <span className="flex flex-wrap items-center justify-between gap-y-1 gap-x-2 mb-2.5 pb-2 border-b border-edge">
                  <span className="flex flex-wrap items-center gap-2">
                    <time dateTime={date} className="font-semibold text-zinc-100 text-sm">{formattedDate}</time>
                    {record && (
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${pr
                        ? 'bg-brand-500/15 text-brand-400 border-brand-500/30'
                        : 'bg-secondary/10 text-secondary border-secondary/30'}`}>
                        <Award aria-hidden="true" className="w-3.5 h-3.5" />
                        {pr ? 'PR' : 'Tied PR'}
                      </span>
                    )}
                    {!record && isBaseline && <span className="text-[11px] font-semibold text-zinc-400">Baseline</span>}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-zinc-400">
                    {sets.length} {sets.length === 1 ? 'set' : 'sets'}
                    {onOpenDate && <ChevronRight aria-hidden="true" className="w-4 h-4 text-brand-400" />}
                  </span>
                </span>

                <span className="flex flex-wrap gap-1.5">
                  {sets.map((set, index) => (
                    <span
                      key={set.id ?? index}
                      className={`px-2.5 py-1 rounded-md bg-well border text-xs font-semibold ${set.isWarmup
                        ? 'border-brand-500/30 text-brand-400/80' : 'border-edge text-zinc-200'}`}
                    >
                      {set.isWarmup && <span className="mr-1 text-[10px]">Warmup</span>}
                      {setLabel(set, type, weightUnit, distShort)}
                    </span>
                  ))}
                </span>

                {record && (
                  <span className="block mt-2 text-xs text-zinc-400">
                    {formatSetRecord(record, type, weightUnit, distanceUnit)}
                  </span>
                )}

                {note && (
                  <span className="mt-2.5 pt-2.5 border-t border-edge flex items-start gap-2 text-xs text-zinc-400">
                    <MessageSquare aria-hidden="true" className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" />
                    <span className="leading-relaxed whitespace-pre-wrap">{note}</span>
                  </span>
                )}
              </SessionCard>
            );
          })}
        </div>
      </section>

      {isEditOpen && selectedExercise && (
        <ExerciseFormModal
          exercise={selectedExercise}
          weightUnit={weightUnit}
          onClose={() => setIsEditOpen(false)}
        />
      )}
    </div>
  );
}
