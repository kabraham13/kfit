import React, { useState, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, WorkoutSet, Exercise, Category } from '../db';
import {
  Plus,
  Check,
  Dumbbell,
  ArrowLeft,
  ChevronRight,
  History,
  Play,
  Pause,
  RotateCcw,
  Square,
  Calendar as CalendarIcon,
  Pencil,
  Timer,
  MessageSquare,
} from 'lucide-react';
import { checkAndCelebratePR } from '../utils/prCalculator';
import { WeightIllustration } from './WeightIllustration';
import { ExerciseSelectorView } from './ExerciseSelectorView';
import { SwipeToDelete } from './SwipeToDelete';
import { CategoryIcon, getCategoryBadgeStyle } from './CategoryIcon';
import { parseLocalDate, toLocalISODate } from '../utils/date';
import { pushAppState, replaceAppState } from '../utils/navigation';
import { PlateLoadBar } from './PlateLoadBar';
import { equipmentOf, defaultPlatesFor } from '../utils/plates';
import { ExerciseNoteField } from './ExerciseNoteField';
import { MonthCalendarModal } from './MonthCalendarModal';
import { triggerAutoBackupIfEnabled } from '../utils/googleDriveBackup';
import {
  distanceUnitShort,
  formatDuration,
  trackingTypeMeta,
  trackingTypeOf,
} from '../utils/tracking';
import { ExerciseFormModal } from './ExerciseFormModal';
import { HoldStopwatch } from './HoldStopwatch';
import { Toast, ToastMessage } from './Toast';

interface WorkoutLogViewProps {
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  onStartTimer: (seconds?: number) => void;
  weightUnit: string;
  distanceUnit: 'miles' | 'km';
  onSelectExerciseHistory: (exerciseId: string) => void;
  timerSecondsLeft: number | null;
  totalTimerSeconds: number;
  isTimerActive: boolean;
  onPauseToggleTimer: () => void;
  onResetTimer: () => void;
  onAddTimerSeconds: (sec: number) => void;
  onCloseTimer: () => void;
  /** Increments when the brand button is tapped; closes any open sub-view. */
  goHomeSignal: number;
  /** Notifies App when entering/leaving the in-exercise view so Header avoids duplicating the rest timer. */
  onInExerciseChange?: (inExercise: boolean) => void;
}

type LogSubView =
  | { type: 'overview' }
  | { type: 'selector-categories' }
  | { type: 'selector-exercises'; category: Category }
  | { type: 'in-exercise'; exerciseId: string };

export interface PreviousSession {
  date: string;
  sets: WorkoutSet[];
}

/**
 * The most recent completed session for an exercise strictly before `beforeDate`.
 * Ordering is by date, never by insertion order.
 */
async function findPreviousSession(
  exerciseId: string,
  beforeDate: string
): Promise<PreviousSession | null> {
  const rows = await db.workoutSets.where('exerciseId').equals(exerciseId).toArray();
  const prior = rows.filter((s) => s.date < beforeDate && s.isCompleted);
  if (prior.length === 0) return null;

  const latest = prior.reduce((max, s) => (s.date > max ? s.date : max), prior[0].date);
  return {
    date: latest,
    sets: prior.filter((s) => s.date === latest).sort((a, b) => a.setOrder - b.setOrder),
  };
}

function subViewFromHistoryState(s: any): LogSubView {
  if (!s || !s.subViewType) return { type: 'overview' };
  if (s.subViewType === 'in-exercise' && s.exerciseId) {
    return { type: 'in-exercise', exerciseId: s.exerciseId };
  }
  if (s.subViewType === 'selector-exercises' && s.category) {
    return { type: 'selector-exercises', category: s.category };
  }
  if (s.subViewType === 'selector-categories') return { type: 'selector-categories' };
  return { type: 'overview' };
}

export const WorkoutLogView: React.FC<WorkoutLogViewProps> = ({
  selectedDate,
  onSelectDate,
  onStartTimer,
  weightUnit,
  distanceUnit,
  onSelectExerciseHistory,
  timerSecondsLeft,
  totalTimerSeconds,
  isTimerActive,
  onPauseToggleTimer,
  onResetTimer,
  onAddTimerSeconds,
  onCloseTimer,
  goHomeSignal,
  onInExerciseChange,
}) => {
  const [subView, setSubView] = useState<LogSubView>(() =>
    subViewFromHistoryState(window.history.state)
  );
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);
  const [addedWeightOverride, setAddedWeightOverride] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: Omit<ToastMessage, 'id'>, durationMs = 4500) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ ...msg, id: Date.now() });
    toastTimerRef.current = window.setTimeout(() => setToast(null), durationMs);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    onInExerciseChange?.(subView.type === 'in-exercise');
    return () => onInExerciseChange?.(false);
  }, [subView.type, onInExerciseChange]);

  const lastGoHomeSignal = useRef(goHomeSignal);
  useEffect(() => {
    if (goHomeSignal === lastGoHomeSignal.current) return;
    lastGoHomeSignal.current = goHomeSignal;
    setSubView({ type: 'overview' });
  }, [goHomeSignal]);

  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      setSubView(subViewFromHistoryState(e.state));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openAddExerciseCategories = () => {
    pushAppState({ subViewType: 'selector-categories' });
    setSubView({ type: 'selector-categories' });
  };

  const selectCategory = (category: Category) => {
    pushAppState({ subViewType: 'selector-exercises', category });
    setSubView({ type: 'selector-exercises', category });
  };

  const openInExercise = (exerciseId: string) => {
    pushAppState({ subViewType: 'in-exercise', exerciseId });
    setSubView({ type: 'in-exercise', exerciseId });
  };

  const navigateSubViewBack = () => {
    window.history.back();
  };

  const workoutSets = useLiveQuery(
    () => db.workoutSets.where('date').equals(selectedDate).toArray(),
    [selectedDate]
  );

  const activeExerciseId = subView.type === 'in-exercise' ? subView.exerciseId : null;
  const previousSession = useLiveQuery(
    () => (activeExerciseId ? findPreviousSession(activeExerciseId, selectedDate) : null),
    [activeExerciseId, selectedDate]
  );
  const previousNote = useLiveQuery(
    () =>
      activeExerciseId && previousSession?.date
        ? db.exerciseNotes.get([previousSession.date, activeExerciseId])
        : undefined,
    [activeExerciseId, previousSession?.date]
  );

  const allLogs = useLiveQuery(() => db.workoutLogs.toArray());
  const exercises = useLiveQuery(() => db.exercises.toArray());
  const settings = useLiveQuery(() => db.userSettings.get('default'));

  const exerciseGroupMap = new Map<string, WorkoutSet[]>();
  if (workoutSets) {
    for (const set of workoutSets) {
      if (!exerciseGroupMap.has(set.exerciseId)) {
        exerciseGroupMap.set(set.exerciseId, []);
      }
      exerciseGroupMap.get(set.exerciseId)!.push(set);
    }
    for (const list of exerciseGroupMap.values()) {
      list.sort((a, b) => a.setOrder - b.setOrder);
    }
  }

  const activeDatesSet = new Set<string>();
  if (allLogs) {
    for (const log of allLogs) {
      activeDatesSet.add(log.date);
    }
  }

  const today = new Date();
  const formatDate = toLocalISODate;

  const getWeekDays = (baseDateStr: string) => {
    const d = parseLocalDate(baseDateStr);
    const sunday = new Date(d);
    sunday.setDate(d.getDate() - d.getDay());

    const week = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(sunday);
      day.setDate(sunday.getDate() + i);
      const dateStr = formatDate(day);
      week.push({
        dateStr,
        dayName: day.toLocaleDateString('en-US', { weekday: 'narrow' }),
        dayNum: day.getDate(),
        isToday: dateStr === formatDate(today),
        isSelected: dateStr === selectedDate,
        hasWorkout: activeDatesSet.has(dateStr),
      });
    }
    return week;
  };

  const weekDays = getWeekDays(selectedDate);
  const workoutsThisWeek = weekDays.filter((d) => d.hasWorkout).length;

  const addExerciseToDate = async (exercise: Exercise) => {
    // If this exercise is already logged today, open it directly instead of duplicating set #1.
    const alreadyToday = await db.workoutSets
      .where('[date+exerciseId]')
      .equals([selectedDate, exercise.id])
      .count();

    if (alreadyToday > 0) {
      replaceAppState({ subViewType: 'in-exercise', exerciseId: exercise.id });
      setSubView({ type: 'in-exercise', exerciseId: exercise.id });
      return;
    }

    const type = trackingTypeOf(exercise);
    const prior = await findPreviousSession(exercise.id, selectedDate);
    const lastSet = prior ? prior.sets[prior.sets.length - 1] : null;

    await db.workoutSets.add({
      workoutId: selectedDate,
      date: selectedDate,
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      setOrder: 1,
      weight:
        type === 'cardio'
          ? 0
          : lastSet
          ? lastSet.weight
          : 0,
      reps:
        type === 'weight_reps' || type === 'bodyweight_reps'
          ? lastSet
            ? lastSet.reps
            : 10
          : 0,
      distance: type === 'cardio' ? lastSet?.distance ?? 1.0 : undefined,
      timeSeconds:
        type === 'cardio'
          ? lastSet?.timeSeconds ?? 900
          : type === 'time'
          ? lastSet?.timeSeconds ?? 60
          : undefined,
      isCompleted: false,
      timestamp: Date.now(),
    });

    replaceAppState({ subViewType: 'in-exercise', exerciseId: exercise.id });
    setSubView({ type: 'in-exercise', exerciseId: exercise.id });
  };

  const addSetToExercise = async (exerciseId: string, exerciseName: string, exInfo?: Exercise) => {
    const existingSets = await db.workoutSets
      .where('[date+exerciseId]')
      .equals([selectedDate, exerciseId])
      .sortBy('setOrder');

    const lastSet = existingSets.length > 0 ? existingSets[existingSets.length - 1] : null;
    const type = exInfo ? trackingTypeOf(exInfo) : 'weight_reps';
    const nextOrder =
      existingSets.length > 0
        ? Math.max(...existingSets.map((s) => s.setOrder)) + 1
        : 1;

    await db.workoutSets.add({
      workoutId: selectedDate,
      date: selectedDate,
      exerciseId,
      exerciseName,
      setOrder: nextOrder,
      weight: lastSet ? lastSet.weight : 0,
      reps:
        type === 'weight_reps' || type === 'bodyweight_reps'
          ? lastSet
            ? lastSet.reps
            : 10
          : 0,
      distance: type === 'cardio' ? lastSet?.distance ?? 1.0 : undefined,
      timeSeconds:
        type === 'cardio'
          ? lastSet?.timeSeconds ?? 900
          : type === 'time'
          ? lastSet?.timeSeconds ?? 60
          : undefined,
      isCompleted: false,
      timestamp: Date.now(),
    });
  };

  const updateSet = async (setId: number, updates: Partial<WorkoutSet>) => {
    await db.workoutSets.update(setId, updates);
  };

  const syncWorkoutLogForDate = async (date: string) => {
    const setsForDate = await db.workoutSets.where('date').equals(date).toArray();
    const hasCompleted = setsForDate.some((s) => s.isCompleted);
    const log = await db.workoutLogs.get(date);

    if (hasCompleted && !log) {
      await db.workoutLogs.add({ id: date, date });
    } else if (!hasCompleted && log && !log.notes) {
      await db.workoutLogs.delete(date);
    }
  };

  const toggleSetComplete = async (set: WorkoutSet, exInfo?: Exercise) => {
    if (!set.id) return;
    const nextState = !set.isCompleted;
    await db.workoutSets.update(set.id, { isCompleted: nextState });
    await syncWorkoutLogForDate(selectedDate);

    if (nextState) {
      onStartTimer();
      const type = exInfo ? trackingTypeOf(exInfo) : 'weight_reps';
      const pr = await checkAndCelebratePR(
        { ...set, isCompleted: true },
        type,
        weightUnit,
        distanceUnit
      );
      if (pr.isAnyPR && pr.prLabel) {
        showToast({ kind: 'pr', message: pr.prLabel }, 4500);
      }

      triggerAutoBackupIfEnabled();
    }
  };

  const deleteSet = async (setId: number) => {
    const deleted = await db.workoutSets.get(setId);
    if (!deleted) return;
    await db.workoutSets.delete(setId);
    await syncWorkoutLogForDate(deleted.date);

    const { id: _ignored, ...rest } = deleted;
    showToast(
      {
        kind: 'undo',
        message: 'Set deleted',
        onUndo: () => {
          void (async () => {
            await db.workoutSets.add(rest);
            await syncWorkoutLogForDate(deleted.date);
          })();
        },
      },
      4500
    );
  };

  const formatTimerTime = (secs: number) => {
    const m = Math.floor(Math.max(0, secs) / 60);
    const s = Math.max(0, secs) % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // -------------------------------------------------------------
  // FULL-PAGE MODE A: 2-STEP EXERCISE SELECTOR VIEW
  // -------------------------------------------------------------
  if (subView.type === 'selector-categories' || subView.type === 'selector-exercises') {
    const selectedCat = subView.type === 'selector-exercises' ? subView.category : null;
    return (
      <ExerciseSelectorView
        selectedCategory={selectedCat}
        weightUnit={weightUnit}
        onSelectCategory={selectCategory}
        onSelectExercise={addExerciseToDate}
        onBack={navigateSubViewBack}
      />
    );
  }

  // -------------------------------------------------------------
  // FULL-PAGE MODE B: DEDICATED IN-EXERCISE VIEW
  // -------------------------------------------------------------
  if (subView.type === 'in-exercise') {
    const sets = exerciseGroupMap.get(activeExerciseId!) || [];
    const exInfo = exercises?.find((e) => e.id === activeExerciseId);
    const type = exInfo ? trackingTypeOf(exInfo) : 'weight_reps';
    const distShort = distanceUnitShort(distanceUnit);

    const prevDateLabel = previousSession
      ? parseLocalDate(previousSession.date).toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        })
      : null;

    const exerciseName = exInfo?.name || sets[0]?.exerciseName || 'Exercise';
    const badgeStyle = getCategoryBadgeStyle(exInfo?.categoryName, exInfo?.categoryId);

    const unitDefaults = defaultPlatesFor(weightUnit === 'kg' ? 'kg' : 'lbs');
    const availablePlates = settings?.availablePlates?.length
      ? settings.availablePlates
      : unitDefaults.plates;
    const barWeight = exInfo?.barWeight ?? settings?.defaultBarWeight ?? unitDefaults.bar;
    const showPlates = type === 'weight_reps' && exInfo != null && equipmentOf(exInfo) === 'barbell';

    // Optional +Weight toggle for bodyweight_reps and time exercises
    const supportsOptionalWeight = type === 'bodyweight_reps' || type === 'time';
    const hasWeightedData =
      sets.some((s) => (s.weight || 0) > 0) ||
      (previousSession?.sets.some((s) => (s.weight || 0) > 0) ?? false);
    const showAddedWeight = supportsOptionalWeight
      ? addedWeightOverride[activeExerciseId!] ?? (exInfo?.showAddedWeight || hasWeightedData)
      : false;

    const toggleAddedWeight = () => {
      if (!activeExerciseId) return;
      const next = !showAddedWeight;
      setAddedWeightOverride((prev) => ({ ...prev, [activeExerciseId]: next }));
      if (exInfo) {
        void db.exercises.update(exInfo.id, { showAddedWeight: next });
      }
    };

    const handleLogStopwatchSeconds = async (seconds: number) => {
      const target = sets.find((s) => !s.isCompleted);
      if (target && target.id) {
        await updateSet(target.id, { timeSeconds: seconds });
      } else {
        const nextOrder =
          sets.length > 0 ? Math.max(...sets.map((s) => s.setOrder)) + 1 : 1;
        await db.workoutSets.add({
          workoutId: selectedDate,
          date: selectedDate,
          exerciseId: activeExerciseId!,
          exerciseName,
          setOrder: nextOrder,
          weight: sets[sets.length - 1]?.weight ?? 0,
          reps: 0,
          timeSeconds: seconds,
          isCompleted: false,
          timestamp: Date.now(),
        });
      }
    };

    // Working-set numbering (warmups show "W")
    let workingIndex = 0;

    return (
      <div className="max-w-3xl mx-auto px-4 py-4 pb-28">
        {/* Top Action Bar */}
        <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-edge">
          <button
            onClick={navigateSubViewBack}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-edge hover:border-zinc-700 text-zinc-200 text-xs font-semibold transition"
          >
            <ArrowLeft className="w-4 h-4 text-zinc-400" />
            <span>Workout Log</span>
          </button>

          <div className="flex items-center gap-1.5">
            {exInfo && (
              <button
                onClick={() => setEditingExercise(exInfo)}
                aria-label="Edit exercise settings"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-edge hover:border-zinc-700 text-zinc-300 hover:text-zinc-100 text-xs font-medium transition"
              >
                <Pencil className="w-3.5 h-3.5 text-zinc-400" />
                <span>Edit</span>
              </button>
            )}
            <button
              onClick={() => onSelectExerciseHistory(activeExerciseId!)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-edge hover:border-zinc-700 text-zinc-300 hover:text-zinc-100 text-xs font-medium transition"
            >
              <History className="w-3.5 h-3.5 text-zinc-400" />
              <span>History</span>
            </button>
          </div>
        </div>

        {/* Exercise Header Card */}
        <div className="bg-surface border border-edge rounded-xl p-4 mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-lg border flex items-center justify-center shrink-0 ${badgeStyle}`}
            >
              <CategoryIcon
                categoryName={exInfo?.categoryName}
                categoryId={exInfo?.categoryId}
                size="lg"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  {exInfo?.categoryName || 'General'}
                </span>
                {type !== 'weight_reps' && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-brand-400">
                      {trackingTypeMeta(type).shortLabel}
                    </span>
                  </>
                )}
              </div>
              <h2 className="text-xl font-bold text-zinc-100 leading-tight truncate mt-0.5">
                {exerciseName}
              </h2>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-sm font-mono font-bold text-zinc-100">
              {sets.filter((s) => s.isCompleted).length}/{sets.length}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-medium">
              Sets
            </div>
          </div>
        </div>

        {/* Last Session Reference + Note */}
        {previousSession && previousSession.sets.length > 0 && (
          <div className="bg-surface border border-edge rounded-xl px-4 py-3 mb-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Last Time
              </span>
              <span className="text-[11px] font-medium text-zinc-500">{prevDateLabel}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {previousSession.sets.map((s, i) => (
                <span
                  key={s.id ?? i}
                  className={`px-2.5 py-1 rounded-md bg-well border font-mono text-xs font-semibold ${
                    s.isWarmup
                      ? 'border-brand-500/30 text-brand-400/80'
                      : 'border-edge text-zinc-300'
                  }`}
                >
                  {s.isWarmup && <span className="mr-1 text-[10px]">W</span>}
                  {type === 'cardio' ? (
                    <>
                      {s.distance ?? 0} {distShort} · {formatDuration(s.timeSeconds)}
                    </>
                  ) : type === 'time' ? (
                    <>
                      {s.weight > 0 ? `+${s.weight} ${weightUnit} · ` : ''}
                      {formatDuration(s.timeSeconds)}
                    </>
                  ) : type === 'bodyweight_reps' ? (
                    <>
                      {s.weight > 0 ? `+${s.weight} × ` : ''}
                      {s.reps} reps
                    </>
                  ) : (
                    <>
                      {s.weight} × {s.reps}
                    </>
                  )}
                </span>
              ))}
            </div>
            {previousNote?.text && (
              <div className="mt-2.5 pt-2.5 border-t border-edge flex items-start gap-2 text-xs text-zinc-400">
                <MessageSquare className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{previousNote.text}</span>
              </div>
            )}
          </div>
        )}

        {/* Built-in Hold Stopwatch / Countdown for Timed Exercises */}
        {type === 'time' && <HoldStopwatch onLogSeconds={handleLogStopwatchSeconds} />}

        {/* Active Rest Timer Card */}
        {timerSecondsLeft !== null && (
          <div className="bg-surface border border-brand-500/40 rounded-xl p-4 mb-4">
            <div className="w-full bg-well rounded-full h-1 mb-3 overflow-hidden">
              <div
                className="bg-brand-500 h-full transition-all duration-1000 ease-linear rounded-full"
                style={{
                  width: `${
                    totalTimerSeconds > 0
                      ? ((totalTimerSeconds - timerSecondsLeft) / totalTimerSeconds) * 100
                      : 0
                  }%`,
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-brand-500/15 text-brand-400 flex items-center justify-center">
                  <Timer className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Rest Timer
                  </div>
                  <div className="text-2xl font-bold text-zinc-100 font-mono leading-tight">
                    {formatTimerTime(timerSecondsLeft)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => onAddTimerSeconds(-15)}
                  className="px-2 py-1.5 text-xs font-mono font-semibold text-zinc-400 hover:text-zinc-100 bg-card border border-edge rounded-lg transition"
                >
                  -15s
                </button>
                <button
                  onClick={() => onAddTimerSeconds(30)}
                  className="px-2 py-1.5 text-xs font-mono font-semibold text-zinc-400 hover:text-zinc-100 bg-card border border-edge rounded-lg transition"
                >
                  +30s
                </button>
                <button
                  onClick={onPauseToggleTimer}
                  aria-label={isTimerActive ? 'Pause rest timer' : 'Resume rest timer'}
                  className="p-2 rounded-lg bg-card border border-edge text-zinc-200 hover:text-white transition"
                >
                  {isTimerActive ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                </button>
                <button
                  onClick={onResetTimer}
                  aria-label="Reset rest timer"
                  className="p-2 text-zinc-400 hover:text-zinc-100 bg-card border border-edge rounded-lg transition"
                  title="Reset Timer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  onClick={onCloseTimer}
                  aria-label="Stop rest timer"
                  className="p-2 text-zinc-400 hover:text-red-400 bg-card border border-edge rounded-lg transition"
                  title="Stop Timer"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Sets Table */}
        <div className="bg-surface border border-edge rounded-xl p-3.5 mb-4">
          {/* Optional +Weight Toggle Bar for Bodyweight / Timed */}
          {supportsOptionalWeight && (
            <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-edge">
              <span className="text-[11px] text-zinc-500">
                Tap set # to mark warmup · swipe row to delete
              </span>
              <button
                type="button"
                onClick={toggleAddedWeight}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition ${
                  showAddedWeight
                    ? 'bg-brand-500/15 border-brand-500/40 text-brand-400'
                    : 'bg-card border-edge text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {showAddedWeight ? `✓ +Weight (${weightUnit})` : `+ Weight`}
              </button>
            </div>
          )}

          {/* Column Headers */}
          <div className="grid grid-cols-12 items-center text-[10px] font-semibold uppercase tracking-wider text-zinc-500 px-1.5 pb-2 mb-2 border-b border-edge">
            <div className="col-span-2">Set</div>

            {type === 'weight_reps' && (
              <>
                <div className={showPlates ? 'col-span-3' : 'col-span-4'}>
                  {showPlates ? `Wt (${weightUnit})` : `Weight (${weightUnit})`}
                </div>
                {showPlates && <div className="col-span-3">Plates</div>}
                <div className={showPlates ? 'col-span-2' : 'col-span-4'}>Reps</div>
              </>
            )}

            {type === 'bodyweight_reps' && (
              <>
                {showAddedWeight && (
                  <div className="col-span-4">+Wt ({weightUnit})</div>
                )}
                <div className={showAddedWeight ? 'col-span-4' : 'col-span-8'}>
                  Reps
                </div>
              </>
            )}

            {type === 'time' && (
              <>
                {showAddedWeight && (
                  <div className="col-span-4">+Wt ({weightUnit})</div>
                )}
                <div className={showAddedWeight ? 'col-span-4' : 'col-span-8'}>
                  Seconds
                </div>
              </>
            )}

            {type === 'cardio' && (
              <>
                <div className="col-span-4">Dist ({distShort})</div>
                <div className="col-span-4">Time (m : s)</div>
              </>
            )}

            <div className="col-span-2 text-right">Done</div>
          </div>

          {sets.length === 0 ? (
            <div className="text-center py-8 text-zinc-500 text-sm">
              No sets yet. Tap “Add Set” below.
            </div>
          ) : (
            <div className="space-y-2">
              {sets.map((set, index) => {
                if (!set.isWarmup) workingIndex += 1;
                const badgeLabel = set.isWarmup ? 'W' : String(workingIndex);

                const cardioMins = Math.floor((set.timeSeconds || 0) / 60);
                const cardioSecs = (set.timeSeconds || 0) % 60;

                return (
                  <SwipeToDelete
                    key={set.id || index}
                    onDelete={() => set.id && deleteSet(set.id)}
                  >
                    <div
                      className={`px-2 py-2.5 rounded-xl border transition ${
                        set.isCompleted
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
                          : 'bg-card border-edge text-zinc-100'
                      }`}
                    >
                      <div className="grid grid-cols-12 items-center gap-1.5">
                        {/* Set Number / Warmup Toggle */}
                        <div className="col-span-2 flex items-center">
                          <button
                            type="button"
                            onClick={() =>
                              set.id && updateSet(set.id, { isWarmup: !set.isWarmup })
                            }
                            aria-label={`Set ${index + 1}: ${set.isWarmup ? 'warmup' : 'working'}. Tap to toggle warmup`}
                            title="Tap to toggle warmup set"
                            className={`w-8 h-9 rounded-lg font-mono text-xs font-bold border transition ${
                              set.isWarmup
                                ? 'bg-brand-500/15 border-brand-500/40 text-brand-400'
                                : 'bg-well border-edge text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {badgeLabel}
                          </button>
                        </div>

                        {/* WEIGHT & REPS */}
                        {type === 'weight_reps' && (
                          <>
                            <div className={showPlates ? 'col-span-3' : 'col-span-4'}>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="2.5"
                                aria-label={`Set ${index + 1} weight in ${weightUnit}`}
                                value={set.weight || ''}
                                placeholder="0"
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  set.id &&
                                  updateSet(set.id, {
                                    weight: parseFloat(e.target.value) || 0,
                                  })
                                }
                                className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                              />
                            </div>

                            {showPlates && (
                              <div className="col-span-3">
                                {set.weight > 0 && (
                                  <PlateLoadBar
                                    weight={set.weight}
                                    barWeight={barWeight}
                                    availablePlates={availablePlates}
                                    weightUnit={weightUnit}
                                  />
                                )}
                              </div>
                            )}

                            <div className={showPlates ? 'col-span-2' : 'col-span-4'}>
                              <input
                                type="number"
                                inputMode="numeric"
                                aria-label={`Set ${index + 1} reps`}
                                value={set.reps || ''}
                                placeholder="0"
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  set.id &&
                                  updateSet(set.id, {
                                    reps: parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                              />
                            </div>
                          </>
                        )}

                        {/* BODYWEIGHT REPS (+ optional weight) */}
                        {type === 'bodyweight_reps' && (
                          <>
                            {showAddedWeight && (
                              <div className="col-span-4">
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="2.5"
                                  aria-label={`Set ${index + 1} added weight in ${weightUnit}`}
                                  value={set.weight || ''}
                                  placeholder="0"
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) =>
                                    set.id &&
                                    updateSet(set.id, {
                                      weight: parseFloat(e.target.value) || 0,
                                    })
                                  }
                                  className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                                />
                              </div>
                            )}
                            <div className={showAddedWeight ? 'col-span-4' : 'col-span-8'}>
                              <input
                                type="number"
                                inputMode="numeric"
                                aria-label={`Set ${index + 1} reps`}
                                value={set.reps || ''}
                                placeholder="0"
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  set.id &&
                                  updateSet(set.id, {
                                    reps: parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                              />
                            </div>
                          </>
                        )}

                        {/* TIMED / SECONDS (+ optional weight) */}
                        {type === 'time' && (
                          <>
                            {showAddedWeight && (
                              <div className="col-span-4">
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="2.5"
                                  aria-label={`Set ${index + 1} added weight in ${weightUnit}`}
                                  value={set.weight || ''}
                                  placeholder="0"
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) =>
                                    set.id &&
                                    updateSet(set.id, {
                                      weight: parseFloat(e.target.value) || 0,
                                    })
                                  }
                                  className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                                />
                              </div>
                            )}
                            <div className={showAddedWeight ? 'col-span-4' : 'col-span-8'}>
                              <div className="relative">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  aria-label={`Set ${index + 1} duration in seconds`}
                                  value={set.timeSeconds || ''}
                                  placeholder="60"
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) =>
                                    set.id &&
                                    updateSet(set.id, {
                                      timeSeconds: Math.max(0, parseInt(e.target.value, 10) || 0),
                                    })
                                  }
                                  className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 pr-6 rounded-lg text-sm outline-none transition"
                                />
                                <span className="absolute right-2.5 top-2.5 text-xs font-mono text-zinc-500 pointer-events-none">
                                  s
                                </span>
                              </div>
                            </div>
                          </>
                        )}

                        {/* CARDIO (Distance + Min:Sec) */}
                        {type === 'cardio' && (
                          <>
                            <div className="col-span-4">
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.1"
                                aria-label={`Set ${index + 1} distance in ${distShort}`}
                                value={set.distance ?? ''}
                                placeholder="0"
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  set.id &&
                                  updateSet(set.id, {
                                    distance: parseFloat(e.target.value) || 0,
                                  })
                                }
                                className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                              />
                            </div>
                            <div className="col-span-4 flex items-center gap-1">
                              <input
                                type="number"
                                inputMode="numeric"
                                aria-label={`Set ${index + 1} minutes`}
                                value={cardioMins || ''}
                                placeholder="0"
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => {
                                  if (!set.id) return;
                                  const m = Math.max(0, parseInt(e.target.value, 10) || 0);
                                  void updateSet(set.id, {
                                    timeSeconds: m * 60 + cardioSecs,
                                  });
                                }}
                                className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                              />
                              <span className="text-zinc-500 font-mono font-bold text-xs">:</span>
                              <input
                                type="number"
                                inputMode="numeric"
                                min="0"
                                max="59"
                                aria-label={`Set ${index + 1} seconds`}
                                value={cardioSecs ? String(cardioSecs).padStart(2, '0') : ''}
                                placeholder="00"
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => {
                                  if (!set.id) return;
                                  const s = Math.min(59, Math.max(0, parseInt(e.target.value, 10) || 0));
                                  void updateSet(set.id, {
                                    timeSeconds: cardioMins * 60 + s,
                                  });
                                }}
                                className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono font-bold text-center py-2 rounded-lg text-sm outline-none transition"
                              />
                            </div>
                          </>
                        )}

                        {/* Complete Check Button */}
                        <div className="col-span-2 flex items-center justify-end">
                          <button
                            onClick={() => toggleSetComplete(set, exInfo)}
                            aria-label={`Mark set ${index + 1} as ${set.isCompleted ? 'incomplete' : 'complete'}`}
                            className={`w-10 h-10 rounded-lg flex items-center justify-center transition ${
                              set.isCompleted
                                ? 'bg-emerald-500 text-zinc-950'
                                : 'bg-well border border-edge text-zinc-500 hover:text-zinc-200 hover:border-zinc-700'
                            }`}
                          >
                            <Check className="w-5 h-5 stroke-[2.5]" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </SwipeToDelete>
                );
              })}
            </div>
          )}
        </div>

        {/* Add Set Button */}
        <button
          onClick={() => addSetToExercise(activeExerciseId!, exerciseName, exInfo)}
          className="w-full py-3 rounded-xl bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-1.5 transition"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Add Set</span>
        </button>

        {/* Session Note */}
        <div className="mt-5">
          <ExerciseNoteField date={selectedDate} exerciseId={activeExerciseId!} />
        </div>

        {/* Edit Exercise Modal */}
        {editingExercise && (
          <ExerciseFormModal
            exercise={editingExercise}
            weightUnit={weightUnit}
            onClose={() => setEditingExercise(null)}
            onDeleted={() => {
              setEditingExercise(null);
              navigateSubViewBack();
            }}
          />
        )}

        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </div>
    );
  }

  // -------------------------------------------------------------
  // MAIN MODE: DAILY WORKOUT OVERVIEW
  // -------------------------------------------------------------
  const completedSets = workoutSets?.filter(set => set.isCompleted).length ?? 0;
  const dateLabel = parseLocalDate(selectedDate).toLocaleDateString('en-US', {
    weekday: 'long', month: 'short', day: 'numeric',
  });
  return (
    <div className="overview shell-width mx-auto px-4 pb-28">
      <section className="log-hero">
        <div className="log-heading">
          <p className="hero-date"><span aria-hidden="true" />{dateLabel}</p>
          <h1>Workout log</h1>
          <p className="hero-stats">
            <span><strong>{exerciseGroupMap.size}</strong> {exerciseGroupMap.size === 1 ? 'exercise' : 'exercises'}</span>
            <span><strong>{completedSets}</strong> {completedSets === 1 ? 'set' : 'sets'} done</span>
          </p>
        </div>
        <div className="hero-art" aria-hidden="true"><WeightIllustration /></div>
      </section>

      <div className="overview-grid">
        <section className="week-panel">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="section-title">Weekly activity</h2>
              <p className="text-xs text-zinc-400 mt-1">{workoutsThisWeek} {workoutsThisWeek === 1 ? 'workout' : 'workouts'} this week</p>
            </div>

            <button
              onClick={() => setIsCalendarOpen(true)}
              aria-label="Open Month Calendar"
              className="shrink-0 px-3 py-2 rounded-lg bg-card border border-edge hover:border-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition"
            >
              <CalendarIcon className="w-3.5 h-3.5 text-zinc-400" />
              <span>Month</span>
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {weekDays.map((day) => (
              <button
                key={day.dateStr}
                onClick={() => onSelectDate(day.dateStr)}
                aria-label={`Select ${parseLocalDate(day.dateStr).toLocaleDateString('en-US', { dateStyle: 'full' })}`}
                aria-pressed={day.isSelected}
                className={`py-2 px-1 rounded-lg flex flex-col items-center justify-center transition border ${
                  day.isSelected
                    ? 'bg-brand-500 border-brand-500 text-zinc-950 font-bold'
                    : day.hasWorkout
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:border-emerald-400'
                    : 'bg-well border-edge text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <span className="text-[10px] font-semibold uppercase opacity-75">
                  {day.dayName}
                </span>
                <span className="text-base font-bold mt-1 font-mono">{day.dayNum}</span>
                <div className="mt-1">
                  <div
                    className={`w-1.5 h-1.5 rounded-full ${
                      day.isSelected
                        ? day.hasWorkout
                          ? 'bg-zinc-950'
                          : 'bg-zinc-950/30'
                        : day.hasWorkout
                        ? 'bg-emerald-400'
                        : 'bg-zinc-800'
                    }`}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>

        {isCalendarOpen && (
          <MonthCalendarModal
            selectedDate={selectedDate}
            onSelectDate={onSelectDate}
            onClose={() => setIsCalendarOpen(false)}
          />
        )}

        {/* Daily Exercises Overview */}
        <section className="session-panel">
          <h2 className="section-title">Session exercises</h2>
          {exerciseGroupMap.size === 0 ? (
            <div className="empty-session">
              <div className="empty-glyph"><Dumbbell aria-hidden="true" size={21} /></div>
              <h3 className="text-base font-semibold text-zinc-100">No exercises yet</h3>
              <p className="text-zinc-400 text-sm mt-1 mb-4">Add your first exercise to start logging sets.</p>
              <button
                onClick={openAddExerciseCategories}
                className="px-4 py-2.5 rounded-lg bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-sm inline-flex items-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Add Exercise</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {Array.from(exerciseGroupMap.entries()).map(([exerciseId, sets]) => {
                const exInfo = exercises?.find((e) => e.id === exerciseId);
                const type = exInfo ? trackingTypeOf(exInfo) : 'weight_reps';
                const completedCount = sets.filter((s) => s.isCompleted).length;
                const badgeStyle = getCategoryBadgeStyle(exInfo?.categoryName, exInfo?.categoryId);

                let statSummary = '';
                if (type === 'cardio') {
                  const maxDist = Math.max(...sets.map((s) => s.distance || 0));
                  if (maxDist > 0) statSummary = `${maxDist} ${distanceUnitShort(distanceUnit)}`;
                } else if (type === 'time') {
                  const maxSec = Math.max(...sets.map((s) => s.timeSeconds || 0));
                  if (maxSec > 0) statSummary = `best ${formatDuration(maxSec)}`;
                } else if (type === 'bodyweight_reps') {
                  const maxReps = Math.max(...sets.map((s) => s.reps || 0));
                  if (maxReps > 0) statSummary = `max ${maxReps} reps`;
                } else {
                  const maxW = Math.max(...sets.map((s) => s.weight || 0));
                  if (maxW > 0) statSummary = `${maxW} ${weightUnit} max`;
                }

                return (
                  <button
                    key={exerciseId}
                    onClick={() => openInExercise(exerciseId)}
                    className="w-full text-left bg-surface border border-edge hover:border-zinc-700 rounded-xl p-3.5 flex items-center justify-between transition group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${badgeStyle}`}
                      >
                        <CategoryIcon
                          categoryName={exInfo?.categoryName}
                          categoryId={exInfo?.categoryId}
                          size="md"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-100 text-sm group-hover:text-brand-400 transition truncate">
                          {exInfo?.name || sets[0]?.exerciseName}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{exInfo?.categoryName || 'General'}</span>
                          <span>·</span>
                          <span
                            className={
                              completedCount === sets.length && sets.length > 0
                                ? 'text-emerald-400 font-medium'
                                : 'text-zinc-400'
                            }
                          >
                            {completedCount}/{sets.length} sets
                          </span>
                          {statSummary && (
                            <>
                              <span>·</span>
                              <span className="font-mono text-zinc-300">{statSummary}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-zinc-300 transition shrink-0" />
                  </button>
                );
              })}

              <div className="pt-2">
                <button
                  onClick={openAddExerciseCategories}
                  className="w-full py-3 rounded-xl bg-surface border border-edge hover:border-brand-500/50 text-zinc-200 hover:text-brand-400 font-semibold text-sm flex items-center justify-center gap-1.5 transition"
                >
                  <Plus className="w-4 h-4 text-brand-400" />
                  <span>Add Exercise</span>
                </button>
              </div>
            </div>
          )}

        </section>
      </div>
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
