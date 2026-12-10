import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, WorkoutSet } from '../db';
import { Award, Calendar, TrendingUp, Pencil, MessageSquare } from 'lucide-react';
import { calculate1RM } from '../utils/prCalculator';
import { ExerciseProgressChart, ProgressPoint } from './ExerciseProgressChart';
import { parseLocalDate } from '../utils/date';
import {
  distanceUnitShort,
  formatDuration,
  trackingTypeMeta,
  trackingTypeOf,
} from '../utils/tracking';
import { ExerciseFormModal } from './ExerciseFormModal';

interface HistoryViewProps {
  initialExerciseId?: string | null;
  weightUnit: string;
  distanceUnit: 'miles' | 'km';
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  initialExerciseId,
  weightUnit,
  distanceUnit,
}) => {
  const exercises = useLiveQuery(() => db.exercises.toArray());
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>(
    initialExerciseId || ''
  );
  const [isEditOpen, setIsEditOpen] = useState(false);

  // Sync if user navigates here from another exercise
  useEffect(() => {
    if (initialExerciseId) {
      setSelectedExerciseId(initialExerciseId);
    }
  }, [initialExerciseId]);

  // Ensure a valid default exercise is selected (fixes the old broken 'barbell-bench-press' default)
  useEffect(() => {
    if (!exercises || exercises.length === 0) return;
    if (selectedExerciseId && exercises.some((e) => e.id === selectedExerciseId)) return;
    const preferred =
      exercises.find((e) => e.id === 'flat-barbell-bench-press') || exercises[0];
    setSelectedExerciseId(preferred.id);
  }, [exercises, selectedExerciseId]);

  const sortedExercises = useMemo(
    () => (exercises ? [...exercises].sort((a, b) => a.name.localeCompare(b.name)) : []),
    [exercises]
  );

  const selectedExercise = exercises?.find((e) => e.id === selectedExerciseId);
  const type = selectedExercise ? trackingTypeOf(selectedExercise) : 'weight_reps';
  const distShort = distanceUnitShort(distanceUnit);

  const exerciseSets = useLiveQuery(
    () =>
      selectedExerciseId
        ? db.workoutSets
            .where('exerciseId')
            .equals(selectedExerciseId)
            .reverse()
            .toArray()
        : [],
    [selectedExerciseId]
  );

  const exerciseNotes = useLiveQuery(
    () =>
      selectedExerciseId
        ? db.exerciseNotes.where('exerciseId').equals(selectedExerciseId).toArray()
        : [],
    [selectedExerciseId]
  );

  const noteByDate = useMemo(() => {
    const map = new Map<string, string>();
    if (exerciseNotes) {
      for (const n of exerciseNotes) {
        if (n.text) map.set(n.date, n.text);
      }
    }
    return map;
  }, [exerciseNotes]);

  // Group completed sets by date (newest first)
  const { dateEntries, stats } = useMemo(() => {
    const map = new Map<string, WorkoutSet[]>();
    let maxWeight = 0;
    let max1RM = 0;
    let maxReps = 0;
    let maxTime = 0;
    let maxDistance = 0;

    if (exerciseSets) {
      for (const set of exerciseSets) {
        if (!set.isCompleted) continue;
        if (!set.isWarmup) {
          if (set.weight > maxWeight) maxWeight = set.weight;
          const est = calculate1RM(set.weight, set.reps);
          if (est > max1RM) max1RM = est;
          if (set.reps > maxReps) maxReps = set.reps;
          if ((set.timeSeconds || 0) > maxTime) maxTime = set.timeSeconds || 0;
          if ((set.distance || 0) > maxDistance) maxDistance = set.distance || 0;
        }

        if (!map.has(set.date)) map.set(set.date, []);
        map.get(set.date)!.push(set);
      }
    }

    const entries = Array.from(map.entries())
      .map(([date, sets]) => [date, sets.sort((a, b) => a.setOrder - b.setOrder)] as [string, WorkoutSet[]])
      .sort((a, b) => b[0].localeCompare(a[0]));

    return {
      dateEntries: entries,
      stats: { maxWeight, max1RM, maxReps, maxTime, maxDistance },
    };
  }, [exerciseSets]);

  // Oldest -> newest progress points tailored to tracking type
  const chartConfig = useMemo<{
    points: ProgressPoint[];
    primaryLabel: string;
    secondaryLabel?: string;
    unit: string;
  }>(() => {
    const chronological = [...dateEntries].sort((a, b) => a[0].localeCompare(b[0]));

    if (type === 'bodyweight_reps') {
      return {
        primaryLabel: 'Max Reps',
        unit: 'reps',
        points: chronological.map(([date, sets]) => {
          const working = sets.filter((s) => !s.isWarmup);
          const pool = working.length > 0 ? working : sets;
          return {
            date,
            primary: Math.max(...pool.map((s) => s.reps || 0)),
          };
        }),
      };
    }

    if (type === 'time') {
      return {
        primaryLabel: 'Best Hold',
        unit: 's',
        points: chronological.map(([date, sets]) => {
          const working = sets.filter((s) => !s.isWarmup);
          const pool = working.length > 0 ? working : sets;
          return {
            date,
            primary: Math.max(...pool.map((s) => s.timeSeconds || 0)),
          };
        }),
      };
    }

    if (type === 'cardio') {
      return {
        primaryLabel: 'Distance',
        unit: distShort,
        points: chronological.map(([date, sets]) => ({
          date,
          primary: Math.max(...sets.map((s) => s.distance || 0)),
        })),
      };
    }

    return {
      primaryLabel: 'Top Set',
      secondaryLabel: 'Est. 1RM',
      unit: weightUnit,
      points: chronological.map(([date, sets]) => {
        const working = sets.filter((s) => !s.isWarmup);
        const pool = working.length > 0 ? working : sets;
        return {
          date,
          primary: Math.max(...pool.map((s) => s.weight || 0)),
          secondary: Math.max(...pool.map((s) => calculate1RM(s.weight, s.reps))),
        };
      }),
    };
  }, [dateEntries, type, weightUnit, distShort]);

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 pb-28">
      <h1 className="page-title">History</h1>
      {/* Exercise Picker */}
      <div className="bg-surface border border-edge rounded-xl p-4 mb-5">
        <label
          htmlFor="history-exercise-select"
          className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5"
        >
          Exercise
        </label>
        <select
          id="history-exercise-select"
          value={selectedExerciseId}
          onChange={(e) => setSelectedExerciseId(e.target.value)}
          className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 px-3.5 py-2.5 rounded-lg font-semibold text-sm outline-none transition cursor-pointer"
        >
          {sortedExercises.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name} ({ex.categoryName})
            </option>
          ))}
        </select>
      </div>

      {/* Summary Header Card */}
      {selectedExercise && (
        <div className="bg-surface border border-edge rounded-xl p-4 mb-5">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {selectedExercise.categoryName}
                </span>
                {type !== 'weight_reps' && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-400">
                      {trackingTypeMeta(type).shortLabel}
                    </span>
                  </>
                )}
              </div>
              <h2 className="text-xl font-bold text-zinc-100 mt-0.5 truncate">
                {selectedExercise.name}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setIsEditOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-card border border-edge hover:border-zinc-700 text-zinc-300 hover:text-zinc-100 text-xs font-medium flex items-center gap-1.5 shrink-0 transition"
            >
              <Pencil className="w-3.5 h-3.5 text-zinc-400" />
              <span>Edit</span>
            </button>
          </div>

          {/* Tracking-Type-Aware Metrics */}
          <div className="grid grid-cols-3 gap-2.5">
            {type === 'weight_reps' && (
              <>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Max Weight
                  </div>
                  <div className="text-base font-bold text-zinc-100 font-mono mt-0.5">
                    {stats.maxWeight}{' '}
                    <span className="text-xs text-zinc-500 font-normal">{weightUnit}</span>
                  </div>
                </div>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Est. 1RM
                  </div>
                  <div className="text-base font-bold text-emerald-400 font-mono mt-0.5">
                    {stats.max1RM}{' '}
                    <span className="text-xs text-zinc-500 font-normal">{weightUnit}</span>
                  </div>
                </div>
              </>
            )}

            {type === 'bodyweight_reps' && (
              <>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Max Reps
                  </div>
                  <div className="text-base font-bold text-zinc-100 font-mono mt-0.5">
                    {stats.maxReps}
                  </div>
                </div>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Max +Wt
                  </div>
                  <div className="text-base font-bold text-emerald-400 font-mono mt-0.5">
                    {stats.maxWeight > 0 ? `+${stats.maxWeight}` : 'BW'}{' '}
                    {stats.maxWeight > 0 && (
                      <span className="text-xs text-zinc-500 font-normal">{weightUnit}</span>
                    )}
                  </div>
                </div>
              </>
            )}

            {type === 'time' && (
              <>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Best Hold
                  </div>
                  <div className="text-base font-bold text-zinc-100 font-mono mt-0.5">
                    {formatDuration(stats.maxTime)}
                  </div>
                </div>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Max +Wt
                  </div>
                  <div className="text-base font-bold text-emerald-400 font-mono mt-0.5">
                    {stats.maxWeight > 0 ? `+${stats.maxWeight} ${weightUnit}` : 'BW'}
                  </div>
                </div>
              </>
            )}

            {type === 'cardio' && (
              <>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Best Dist
                  </div>
                  <div className="text-base font-bold text-zinc-100 font-mono mt-0.5">
                    {stats.maxDistance}{' '}
                    <span className="text-xs text-zinc-500 font-normal">{distShort}</span>
                  </div>
                </div>
                <div className="bg-well rounded-lg p-3 border border-edge">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Longest
                  </div>
                  <div className="text-base font-bold text-emerald-400 font-mono mt-0.5">
                    {formatDuration(stats.maxTime)}
                  </div>
                </div>
              </>
            )}

            <div className="bg-well rounded-lg p-3 border border-edge">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Sessions
              </div>
              <div className="text-base font-bold text-brand-400 font-mono mt-0.5">
                {dateEntries.length}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Progress Chart */}
      {selectedExercise && chartConfig.points.length > 0 && (
        <div className="bg-surface border border-edge rounded-xl p-4 mb-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-brand-400" />
            <span>Progress</span>
          </h3>
          <ExerciseProgressChart
            points={chartConfig.points}
            primaryLabel={chartConfig.primaryLabel}
            secondaryLabel={chartConfig.secondaryLabel}
            unit={chartConfig.unit}
          />
        </div>
      )}

      {/* Past Sessions List */}
      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-3 flex items-center gap-1.5 px-0.5">
        <Calendar className="w-3.5 h-3.5 text-zinc-500" />
        <span>Past Sessions</span>
      </h3>

      {dateEntries.length === 0 ? (
        <div className="text-center py-10 px-4 bg-surface border border-edge rounded-xl">
          <div className="text-zinc-500 text-sm">
            No completed sessions logged yet for this exercise.
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {dateEntries.map(([dateStr, sets]) => {
            const formattedDate = parseLocalDate(dateStr).toLocaleDateString('en-US', {
              weekday: 'short',
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            });

            const working = sets.filter((s) => !s.isWarmup);
            const pool = working.length > 0 ? working : sets;
            let isDayPR = false;
            if (type === 'weight_reps') {
              isDayPR =
                stats.maxWeight > 0 &&
                Math.max(...pool.map((s) => s.weight || 0)) === stats.maxWeight;
            } else if (type === 'bodyweight_reps') {
              isDayPR =
                stats.maxReps > 0 &&
                Math.max(...pool.map((s) => s.reps || 0)) === stats.maxReps;
            } else if (type === 'time') {
              isDayPR =
                stats.maxTime > 0 &&
                Math.max(...pool.map((s) => s.timeSeconds || 0)) === stats.maxTime;
            } else if (type === 'cardio') {
              isDayPR =
                stats.maxDistance > 0 &&
                Math.max(...pool.map((s) => s.distance || 0)) === stats.maxDistance;
            }

            const sessionNote = noteByDate.get(dateStr);

            return (
              <div
                key={dateStr}
                className="bg-surface border border-edge rounded-xl p-3.5"
              >
                <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-edge">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-zinc-100 text-sm">
                      {formattedDate}
                    </span>
                    {isDayPR && (
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md bg-brand-500/15 text-brand-400 border border-brand-500/30 flex items-center gap-1">
                        <Award className="w-3 h-3" /> PR
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono text-zinc-500">
                    {sets.length} {sets.length === 1 ? 'set' : 'sets'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {sets.map((set, idx) => (
                    <div
                      key={set.id || idx}
                      className={`px-2.5 py-1 rounded-md bg-well border font-mono text-xs font-semibold ${
                        set.isWarmup
                          ? 'border-brand-500/30 text-brand-400/80'
                          : 'border-edge text-zinc-200'
                      }`}
                    >
                      {set.isWarmup && <span className="mr-1 text-[10px]">W</span>}
                      {type === 'cardio' ? (
                        <span>
                          {set.distance ?? 0} {distShort} · {formatDuration(set.timeSeconds)}
                        </span>
                      ) : type === 'time' ? (
                        <span>
                          {set.weight > 0 ? `+${set.weight} ${weightUnit} · ` : ''}
                          {formatDuration(set.timeSeconds)}
                        </span>
                      ) : type === 'bodyweight_reps' ? (
                        <span>
                          {set.weight > 0 ? `+${set.weight} ${weightUnit} × ` : ''}
                          {set.reps} reps
                        </span>
                      ) : (
                        <span>
                          {set.weight} {weightUnit} × {set.reps}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {sessionNote && (
                  <div className="mt-2.5 pt-2.5 border-t border-edge flex items-start gap-2 text-xs text-zinc-400">
                    <MessageSquare className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{sessionNote}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {isEditOpen && selectedExercise && (
        <ExerciseFormModal
          exercise={selectedExercise}
          weightUnit={weightUnit}
          onClose={() => setIsEditOpen(false)}
          onDeleted={() => setSelectedExerciseId('')}
        />
      )}
    </div>
  );
};
