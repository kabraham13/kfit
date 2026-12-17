import type { TrackingType, WorkoutSet } from '../db';
import { parseLocalDate, toLocalISODate } from './date';
import { calculate1RM } from './prCalculator';
import { distanceUnitShort, formatDuration } from './tracking';
import { formatMeasurement } from './units';

interface Session {
  date: string;
  sets: WorkoutSet[];
}

export interface SessionComparison {
  label: string;
  current: string;
  previous: string;
  change: string;
  direction: 'up' | 'down' | 'even';
}

export function workingSets(sets: readonly WorkoutSet[]): WorkoutSet[] {
  return sets.filter((set) => set.isCompleted && !set.isWarmup);
}

export function findPreviousWorkingSession(
  sets: readonly WorkoutSet[],
  beforeDate: string,
): Session | null {
  const earlier = workingSets(sets).filter((set) => set.date < beforeDate);
  const date = earlier.reduce((latest, set) => set.date > latest ? set.date : latest, '');
  return date ? { date, sets: earlier.filter((set) => set.date === date) } : null;
}

function maxValue(sets: readonly WorkoutSet[], readValue: (set: WorkoutSet) => number): number {
  return sets.reduce((best, set) => {
    const value = readValue(set);
    return Number.isFinite(value) ? Math.max(best, value) : best;
  }, 0);
}

export function compareSessions(
  currentSets: readonly WorkoutSet[],
  previousSets: readonly WorkoutSet[],
  type: TrackingType,
  weightUnit: string,
  distanceUnit: 'miles' | 'km',
): SessionComparison[] {
  const current = workingSets(currentSets);
  const previous = workingSets(previousSets);
  if (!current.length || !previous.length) return [];

  const comparisons: SessionComparison[] = [];

  const compare = (
    label: string,
    currentValue: number,
    previousValue: number,
    format: (value: number) => string,
    formatChange = format,
  ) => {
    if (currentValue <= 0 || previousValue <= 0) return;
    const delta = currentValue - previousValue;
    const magnitude = Math.abs(delta);
    const noChange = magnitude < Math.max(Math.abs(currentValue), Math.abs(previousValue)) * 1e-9;
    comparisons.push({
      label,
      current: format(currentValue),
      previous: format(previousValue),
      change: noChange ? 'Same' : `${delta > 0 ? '+' : '−'}${formatChange(magnitude)}`,
      direction: noChange ? 'even' : delta > 0 ? 'up' : 'down',
    });
  };

  if (type === 'cardio') {
    const distance = (set: WorkoutSet) => set.distance ?? 0;
    const duration = (set: WorkoutSet) => set.timeSeconds ?? 0;
    compare('Distance', maxValue(current, distance), maxValue(previous, distance), (value) =>
      `${formatMeasurement(value)} ${distanceUnitShort(distanceUnit)}`,
    );
    compare('Duration', maxValue(current, duration), maxValue(previous, duration), formatDuration);
    return comparisons;
  }

  // Match the highest load present in both sessions before comparing reps or hold time.
  const result = (set: WorkoutSet) => type === 'time' ? set.timeSeconds ?? 0 : set.reps;
  const priorLoads = new Set(previous.filter((set) => result(set) > 0).map((set) => set.weight ?? 0));
  const matchedLoad = current.reduce<number | undefined>((highest, set) => {
    const load = set.weight ?? 0;
    if (result(set) <= 0 || !priorLoads.has(load)) return highest;
    return highest === undefined ? load : Math.max(highest, load);
  }, undefined);

  if (matchedLoad !== undefined) {
    const currentAtLoad = maxValue(current.filter((set) => (set.weight ?? 0) === matchedLoad), result);
    const previousAtLoad = maxValue(previous.filter((set) => (set.weight ?? 0) === matchedLoad), result);
    const weight = formatMeasurement(matchedLoad);
    const loadLabel = matchedLoad === 0 ? '' : ` at ${matchedLoad > 0 && type !== 'weight_reps' ? '+' : ''}${weight} ${weightUnit}`;
    const reps = (value: number) => `${formatMeasurement(value)} ${value === 1 ? 'rep' : 'reps'}`;

    if (type === 'time') {
      compare(`Hold${loadLabel}`, currentAtLoad, previousAtLoad, formatDuration);
    } else {
      const formatReps = type === 'weight_reps' && matchedLoad > 0
        ? (value: number) => `${weight} × ${formatMeasurement(value)}`
        : reps;
      compare(type === 'weight_reps' ? 'Reps at same weight' : `Reps${loadLabel}`, currentAtLoad, previousAtLoad, formatReps, reps);
    }
  }

  if (type === 'weight_reps') {
    const estimatedMax = (set: WorkoutSet) => calculate1RM(set.weight, set.reps);
    compare('Est. 1RM', maxValue(current, estimatedMax), maxValue(previous, estimatedMax), (value) =>
      `${formatMeasurement(value)} ${weightUnit}`,
    );
  }
  return comparisons;
}

export function weekDates(date: string): string[] {
  const sunday = parseLocalDate(date);
  sunday.setDate(sunday.getDate() - sunday.getDay());

  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(sunday);
    day.setDate(day.getDate() + index);
    return toLocalISODate(day);
  });
}
