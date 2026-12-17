import { useEffect, useMemo, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Award, Check, X } from 'lucide-react';
import { db } from '../db';
import type { WorkoutSet } from '../db';
import { parseLocalDate } from '../utils/date';
import { evaluateExerciseRecords, formatSetRecord } from '../utils/prCalculator';
import type { SetRecord } from '../utils/prCalculator';
import { compareSessions, findPreviousWorkingSession, weekDates, workingSets } from '../utils/progress';
import { trackingTypeOf } from '../utils/tracking';
import { formatMeasurement } from '../utils/units';

interface WorkoutSummaryProps {
  date: string;
  weightUnit: string;
  distanceUnit: 'miles' | 'km';
  onClose: () => void;
}

const weekdayArt = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function groupByExercise(sets: readonly WorkoutSet[]): Map<string, WorkoutSet[]> {
  const groups = new Map<string, WorkoutSet[]>();
  for (const set of sets) {
    const group = groups.get(set.exerciseId);
    if (group) group.push(set);
    else groups.set(set.exerciseId, [set]);
  }
  return groups;
}

export function WorkoutSummary({ date, weightUnit, distanceUnit, onClose }: WorkoutSummaryProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const week = useMemo(() => weekDates(date), [date]);
  const workoutDate = parseLocalDate(date);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const data = useLiveQuery(
    () => db.transaction('r', db.exercises, db.workoutSets, async () => {
      const weekSets = await db.workoutSets.where('date').between(week[0], week[6], true, true).toArray();
      const completed = weekSets.filter((set) => set.isCompleted);
      const daySets = groupByExercise(completed.filter((set) => set.date === date));
      const exerciseIds = [...daySets.keys()];
      const exercises = await db.exercises.bulkGet(exerciseIds);
      const allExerciseSets = exerciseIds.length
        ? await db.workoutSets.where('exerciseId').anyOf(exerciseIds).toArray()
        : [];

      return {
        daySets,
        exercises,
        exerciseSets: groupByExercise(allExerciseSets.filter((set) => set.date <= date)),
        completedDates: new Set(completed.map((set) => set.date)),
        date,
      };
    }),
    [date, week],
  );

  const summary = useMemo(() => {
    if (data?.date !== date) return undefined;
    let setCount = 0;
    let volume = 0;

    const exercises = [...data.daySets.entries()].map(([id, sets], index) => {
      const exercise = data.exercises[index];
      const type = exercise ? trackingTypeOf(exercise) : 'weight_reps';
      const history = data.exerciseSets.get(id) ?? [];
      const previous = findPreviousWorkingSession(history, date);
      const comparisons = previous ? compareSessions(sets, previous.sets, type, weightUnit, distanceUnit) : [];
      const records = new Map<string, SetRecord>();

      setCount += sets.length;
      if (type === 'weight_reps' || type === 'bodyweight_reps') {
        for (const set of workingSets(sets)) {
          const setVolume = set.weight * set.reps;
          if (setVolume > 0 && Number.isFinite(setVolume)) volume += setVolume;
        }
      }

      for (const evaluation of evaluateExerciseRecords(history, type)) {
        if (evaluation.set.date !== date) continue;
        for (const record of evaluation.records) {
          if (record.status !== 'new') continue;
          // Keep the final improvement per metric, or per load for a rep record.
          const key = record.metric === 'reps' ? `reps-${record.weight}` : record.metric;
          records.set(key, record);
        }
      }

      return {
        id,
        name: exercise?.name ?? sets[0].exerciseName,
        setCount: sets.length,
        previous,
        comparisons,
        records: [...records.values()].map((record) => formatSetRecord(record, type, weightUnit, distanceUnit)),
      };
    });

    return {
      exercises,
      setCount,
      volume,
      recordCount: exercises.reduce((sum, exercise) => sum + exercise.records.length, 0),
      activeDays: data.completedDates,
    };
  }, [data, date, weightUnit, distanceUnit]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="workout-summary-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 mx-auto w-full max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:inset-0 sm:m-auto sm:rounded-3xl border border-edge bg-canvas p-0 text-zinc-100 shadow-2xl backdrop:bg-black/65"
    >
      <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
        <div className="relative isolate overflow-hidden rounded-2xl min-h-36 flex items-end p-4 bg-card">
          <img
            src={`${import.meta.env.BASE_URL}headers/${weekdayArt[workoutDate.getDay()]}.svg`}
            alt=""
            className="absolute inset-0 -z-10 h-full w-full object-cover"
          />
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-zinc-950/80 via-zinc-950/35 to-transparent" />
          <div className="pr-12">
            <h2 id="workout-summary-title" className="text-2xl sm:text-3xl font-bold tracking-tight">Workout summary</h2>
            <time dateTime={date} className="mt-0.5 block text-sm text-zinc-200">
              {workoutDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </time>
          </div>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label="Close workout summary"
            className="absolute top-2 right-2 grid h-11 w-11 place-items-center rounded-full bg-well/80 text-zinc-100 hover:bg-card transition"
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        </div>

        {summary ? (
          <>
            <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                ['Exercises', summary.exercises.length],
                ['Completed sets', summary.setCount],
                ['Working volume', `${formatMeasurement(summary.volume)} ${weightUnit}`],
                ['PRs', summary.recordCount],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-xl bg-surface border border-edge p-3">
                  <dt className="text-xs text-zinc-400">{label}</dt>
                  <dd className="mt-0.5 font-bold text-lg leading-tight text-brand-400 break-words">{value}</dd>
                </div>
              ))}
            </dl>

            {summary.exercises.length > 0 ? (
              <section aria-labelledby="summary-exercises-title" className="mt-5">
                <h3 id="summary-exercises-title" className="text-sm font-semibold mb-2">Exercises</h3>
                <ul className="space-y-2">
                  {summary.exercises.map((exercise) => (
                    <li key={exercise.id} className="rounded-xl bg-surface border border-edge p-3">
                      <div className="flex items-start justify-between gap-3">
                        <h4 className="min-w-0 break-words font-semibold text-sm">{exercise.name}</h4>
                        <span className="shrink-0 text-xs text-zinc-400">
                          {exercise.setCount} {exercise.setCount === 1 ? 'set' : 'sets'}
                        </span>
                      </div>
                      {exercise.records.length > 0 && (
                        <ul aria-label="Personal records" className="flex flex-wrap gap-1.5 mt-2">
                          {exercise.records.map((record) => (
                            <li key={record} className="inline-flex items-center gap-1 rounded-md border border-brand-500/25 bg-brand-500/10 px-2 py-1 text-[11px] font-semibold text-brand-400">
                              <Award aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                              <span>PR · {record}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {exercise.comparisons.length > 0 && exercise.previous && (
                        <div className="mt-2.5 border-t border-edge pt-2">
                          <p className="text-[11px] text-zinc-400 mb-1">
                            Compared with{' '}
                            <time dateTime={exercise.previous.date}>
                              {parseLocalDate(exercise.previous.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                            </time>
                          </p>
                          <dl className="space-y-1 text-xs">
                            {exercise.comparisons.map(({ label, current, previous, change, direction }) => (
                              <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-2">
                                <dt className="text-zinc-400">{label}</dt>
                                <dd className="font-semibold text-zinc-100">
                                  <span className="sr-only">Previously {previous}, now </span>
                                  {current}
                                  <span className="mx-1.5 text-zinc-500">·</span>
                                  <span className={direction === 'up' ? 'text-secondary' : 'text-zinc-400'}>{change}</span>
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <p className="my-4 text-sm text-zinc-400">No completed sets for this day.</p>
            )}

            <section aria-labelledby="summary-week-title" className="mt-5 rounded-xl border border-edge bg-surface p-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 mb-3">
                <h3 id="summary-week-title" className="text-sm font-semibold">Weekly activity</h3>
                <p className="text-xs text-zinc-400">
                  {summary.activeDays.size} {summary.activeDays.size === 1 ? 'workout' : 'workouts'}
                </p>
              </div>
              <ul className="grid grid-cols-7 gap-1">
                {week.map((day) => {
                  const parsed = parseLocalDate(day);
                  const active = summary.activeDays.has(day);
                  return (
                    <li key={day} className="flex flex-col items-center gap-1">
                      <time dateTime={day} className="text-[11px] text-zinc-400">
                        <span aria-hidden="true">{parsed.toLocaleDateString('en-US', { weekday: 'narrow' })}</span>
                        <span className="sr-only">
                          {parsed.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                          {day === date ? ', selected day' : ''}
                          {active ? ', workout logged' : ', no workout logged'}
                        </span>
                      </time>
                      <span aria-hidden="true" className={`grid h-7 w-7 place-items-center rounded-full border ${day === date ? 'border-brand-500' : 'border-edge'} ${active ? 'bg-brand-500/15 text-brand-400' : 'bg-well text-zinc-500'}`}>
                        {active ? <Check className="w-3.5 h-3.5" /> : <span className="h-1 w-1 rounded-full bg-current" />}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        ) : <p role="status" className="mt-4 text-sm text-zinc-400">Loading workout summary…</p>}

        <button type="button" className="log-action mt-4" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  );
}
