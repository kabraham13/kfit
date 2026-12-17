import confetti from 'canvas-confetti';
import { db } from '../db';
import type { TrackingType, WorkoutSet } from '../db';
import { formatDuration, distanceUnitShort } from './tracking';
import { formatMeasurement } from './units';

type RecordMetric = 'weight' | 'estimatedMax' | 'reps' | 'hold' | 'distance' | 'duration';

export interface SetRecord {
  metric: RecordMetric;
  status: 'new' | 'tie';
  value: number;
  weight?: number;
}

export interface PREvaluation {
  isAnyPR: boolean;
  isMaxWeightPR: boolean;
  is1RMPR: boolean;
  isRepsPR: boolean;
  isTimePR: boolean;
  isDistancePR: boolean;
  previousMaxWeight: number;
  previous1RM: number;
  calculated1RM: number;
  prLabel: string | null;
}

interface RecordEvaluation {
  set: WorkoutSet;
  isBaseline: boolean;
  records: SetRecord[];
  previousMaxWeight: number;
  previous1RM: number;
  calculated1RM: number;
}

export function calculate1RM(weight: number, reps: number): number {
  if (reps <= 0 || weight <= 0 || !Number.isFinite(weight) || !Number.isFinite(reps)) return 0;
  if (reps === 1) return weight;
  // Cap effective reps at 12 to prevent wild 1RM overestimations on high-rep sets.
  const effectiveReps = Math.min(reps, 12);
  return Math.round(weight * (1 + effectiveReps / 30) * 10) / 10;
}

function compareSetOrder(a: WorkoutSet, b: WorkoutSet): number {
  return a.date.localeCompare(b.date) || a.setOrder - b.setOrder || (a.id ?? a.timestamp) - (b.id ?? b.timestamp);
}

/**
 * Projects an exercise's record timeline in calendar and set order. The first
 * valid result establishes a baseline, then strict improvements and ties are
 * tracked against sets that came before them.
 */
export function evaluateExerciseRecords(
  sets: readonly WorkoutSet[],
  type: TrackingType,
): RecordEvaluation[] {
  const workingSets = sets.filter((set) => set.isCompleted && !set.isWarmup).sort(compareSetOrder);
  const bestByMetric = new Map<RecordMetric, number>();
  const bestRepsByWeight = new Map<number, number>();
  let hasBaseline = false;

  return workingSets.map((set) => {
    const records: SetRecord[] = [];
    const weight = Number.isFinite(set.weight) ? set.weight : 0;
    const previousMaxWeight = bestByMetric.get('weight') ?? 0;
    const previous1RM = bestByMetric.get('estimatedMax') ?? 0;
    const calculated1RM = type === 'weight_reps' ? calculate1RM(weight, set.reps) : 0;
    let hasResult = false;

    const compareMetric = (
      metric: RecordMetric,
      value: number,
      previous = bestByMetric.get(metric) ?? 0,
      load?: number,
    ) => {
      if (!Number.isFinite(value) || value <= 0) return;

      hasResult = true;
      // Allow insignificant floating-point error when measurements have been converted.
      const tied = Math.abs(value - previous) <= Math.max(Math.abs(value), Math.abs(previous)) * 1e-9;
      if (previous > 0 && (value > previous || tied)) {
        records.push({ metric, status: tied ? 'tie' : 'new', value, weight: load });
      }
      if (metric !== 'reps' && value > previous) bestByMetric.set(metric, value);
    };

    if (type === 'weight_reps' || type === 'bodyweight_reps') {
      if (Number.isFinite(set.reps) && set.reps > 0 && (type === 'bodyweight_reps' || weight > 0)) {
        compareMetric('weight', weight);
        if (type === 'weight_reps') compareMetric('estimatedMax', calculated1RM);

        const bestAtWeight = bestRepsByWeight.get(weight) ?? 0;
        let bestComparableReps = bestAtWeight;
        if (type === 'bodyweight_reps') {
          for (const [load, reps] of bestRepsByWeight) {
            if (load > weight) bestComparableReps = Math.max(bestComparableReps, reps);
          }
        }
        compareMetric('reps', set.reps, bestComparableReps, weight);
        if (set.reps > bestAtWeight) bestRepsByWeight.set(weight, set.reps);
      }
    } else if (type === 'time') {
      compareMetric('hold', set.timeSeconds ?? 0);
    } else {
      compareMetric('distance', set.distance ?? 0);
      compareMetric('duration', set.timeSeconds ?? 0);
    }

    const isBaseline = hasResult && !hasBaseline;
    hasBaseline ||= hasResult;
    return { set, isBaseline, records, previousMaxWeight, previous1RM, calculated1RM };
  });
}

export function formatSetRecord(
  record: SetRecord,
  type: TrackingType,
  weightUnit: string,
  distanceUnit: 'miles' | 'km',
): string {
  const value = formatMeasurement(record.value);
  const load = formatMeasurement(record.weight ?? 0);
  const unit = distanceUnitShort(distanceUnit);

  switch (record.metric) {
    case 'weight':
      return type === 'bodyweight_reps' ? `Added weight · +${value} ${weightUnit}` : `Weight · ${value} ${weightUnit}`;
    case 'estimatedMax':
      return `Est. 1RM · ${value} ${weightUnit}`;
    case 'reps':
      return record.weight
        ? `Reps · ${value} reps @ ${type === 'bodyweight_reps' && record.weight > 0 ? '+' : ''}${load} ${weightUnit}`
        : `Reps · ${value} reps`;
    case 'hold':
      return `Hold · ${formatDuration(record.value)}`;
    case 'distance':
      return `Distance · ${value} ${unit}`;
    case 'duration':
      return `Duration · ${formatDuration(record.value)}`;
  }
}

export async function checkAndCelebratePR(
  set: WorkoutSet,
  trackingType: TrackingType,
  weightUnit: string,
  distanceUnit: 'miles' | 'km' = 'miles',
): Promise<PREvaluation> {
  const priorSets = set.isCompleted && !set.isWarmup
    ? await db.workoutSets.where('exerciseId').equals(set.exerciseId).toArray()
    : [];

  const evaluation = evaluateExerciseRecords(
    [...priorSets.filter((prior) => prior.id !== set.id && compareSetOrder(prior, set) < 0), set],
    trackingType,
  ).find((item) => item.set === set);
  const newRecords = evaluation?.records.filter((record) => record.status === 'new') ?? [];
  const bestRecord = newRecords[0];
  let prLabel = null;

  if (bestRecord) {
    const detail = formatSetRecord(bestRecord, trackingType, weightUnit, distanceUnit);
    const divider = detail.indexOf(' · ');
    prLabel = `New ${detail.slice(0, divider)} PR${detail.slice(divider)}`;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      confetti({
        particleCount: 70,
        spread: 65,
        origin: { y: 0.72 },
        colors: ['#debee9', '#e8cbf3', '#a6c9eb', '#f4f4f5'],
        disableForReducedMotion: true,
      });
    }
  }

  return {
    isAnyPR: Boolean(bestRecord),
    isMaxWeightPR: newRecords.some((record) => record.metric === 'weight'),
    is1RMPR: newRecords.some((record) => record.metric === 'estimatedMax'),
    isRepsPR: newRecords.some((record) => record.metric === 'reps'),
    isTimePR: newRecords.some((record) => record.metric === 'hold' || record.metric === 'duration'),
    isDistancePR: newRecords.some((record) => record.metric === 'distance'),
    previousMaxWeight: evaluation?.previousMaxWeight ?? 0,
    previous1RM: evaluation?.previous1RM ?? 0,
    calculated1RM: evaluation?.calculated1RM ?? 0,
    prLabel,
  };
}
