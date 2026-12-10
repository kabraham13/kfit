import confetti from 'canvas-confetti';
import { db, TrackingType, WorkoutSet } from '../db';
import { formatDuration, distanceUnitShort } from './tracking';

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

export function calculate1RM(weight: number, reps: number): number {
  if (reps <= 0 || weight <= 0) return 0;
  if (reps === 1) return weight;
  // Cap effective reps at 12 to prevent wild 1RM overestimations on high-rep sets
  const effectiveReps = Math.min(reps, 12);
  return Math.round(weight * (1 + effectiveReps / 30) * 10) / 10;
}

export async function checkAndCelebratePR(
  set: WorkoutSet,
  trackingType: TrackingType,
  weightUnit: string,
  distanceUnit: 'miles' | 'km' = 'miles'
): Promise<PREvaluation> {
  const empty: PREvaluation = {
    isAnyPR: false,
    isMaxWeightPR: false,
    is1RMPR: false,
    isRepsPR: false,
    isTimePR: false,
    isDistancePR: false,
    previousMaxWeight: 0,
    previous1RM: 0,
    calculated1RM: 0,
    prLabel: null,
  };

  // Warmup sets never count as PRs
  if (set.isWarmup) return empty;

  const previousSets = await db.workoutSets
    .where('exerciseId')
    .equals(set.exerciseId)
    .toArray();

  const historicalSets = previousSets.filter(
    (s) => s.id !== set.id && s.isCompleted && !s.isWarmup
  );

  // Only trigger PR when prior history exists for this exercise
  if (historicalSets.length === 0) return empty;

  let isMaxWeightPR = false;
  let is1RMPR = false;
  let isRepsPR = false;
  let isTimePR = false;
  let isDistancePR = false;
  let prevMaxWeight = 0;
  let prevMax1RM = 0;
  let calculated1RM = 0;
  let prLabel: string | null = null;

  if (trackingType === 'weight_reps') {
    if (set.weight <= 0 || set.reps <= 0) return empty;

    let prevMaxRepsAtWeight = 0;
    for (const s of historicalSets) {
      if (s.weight > prevMaxWeight) prevMaxWeight = s.weight;
      const est = calculate1RM(s.weight, s.reps);
      if (est > prevMax1RM) prevMax1RM = est;
      if (s.weight === set.weight && s.reps > prevMaxRepsAtWeight) {
        prevMaxRepsAtWeight = s.reps;
      }
    }

    calculated1RM = calculate1RM(set.weight, set.reps);
    isMaxWeightPR = set.weight > prevMaxWeight && prevMaxWeight > 0;
    is1RMPR = calculated1RM > prevMax1RM && prevMax1RM > 0;
    isRepsPR = set.reps > prevMaxRepsAtWeight && prevMaxRepsAtWeight > 0;

    if (isMaxWeightPR) {
      prLabel = `New Weight PR · ${set.weight} ${weightUnit}`;
    } else if (is1RMPR) {
      prLabel = `New Est. 1RM PR · ${calculated1RM} ${weightUnit}`;
    } else if (isRepsPR) {
      prLabel = `New Rep PR · ${set.reps} reps @ ${set.weight} ${weightUnit}`;
    }
  } else if (trackingType === 'bodyweight_reps') {
    if (set.reps <= 0) return empty;

    let prevMaxRepsAtOrAboveWeight = 0;
    for (const s of historicalSets) {
      if (s.weight > prevMaxWeight) prevMaxWeight = s.weight;
      if ((s.weight || 0) >= (set.weight || 0) && s.reps > prevMaxRepsAtOrAboveWeight) {
        prevMaxRepsAtOrAboveWeight = s.reps;
      }
    }

    isMaxWeightPR = set.weight > prevMaxWeight && prevMaxWeight > 0;
    isRepsPR = set.reps > prevMaxRepsAtOrAboveWeight && prevMaxRepsAtOrAboveWeight > 0;

    if (isMaxWeightPR) {
      prLabel = `New Added Weight PR · +${set.weight} ${weightUnit}`;
    } else if (isRepsPR) {
      prLabel =
        set.weight > 0
          ? `New Rep PR · ${set.reps} reps (+${set.weight} ${weightUnit})`
          : `New Rep PR · ${set.reps} reps`;
    }
  } else if (trackingType === 'time') {
    const secs = set.timeSeconds || 0;
    if (secs <= 0) return empty;

    let prevMaxTime = 0;
    for (const s of historicalSets) {
      if ((s.timeSeconds || 0) > prevMaxTime) prevMaxTime = s.timeSeconds || 0;
    }

    isTimePR = secs > prevMaxTime && prevMaxTime > 0;
    if (isTimePR) {
      prLabel = `New Hold PR · ${formatDuration(secs)}`;
    }
  } else if (trackingType === 'cardio') {
    const dist = set.distance || 0;
    const secs = set.timeSeconds || 0;
    let prevMaxDist = 0;
    let prevMaxTime = 0;
    for (const s of historicalSets) {
      if ((s.distance || 0) > prevMaxDist) prevMaxDist = s.distance || 0;
      if ((s.timeSeconds || 0) > prevMaxTime) prevMaxTime = s.timeSeconds || 0;
    }

    isDistancePR = dist > prevMaxDist && prevMaxDist > 0;
    isTimePR = secs > prevMaxTime && prevMaxTime > 0;

    if (isDistancePR) {
      prLabel = `New Distance PR · ${dist} ${distanceUnitShort(distanceUnit)}`;
    } else if (isTimePR) {
      prLabel = `New Duration PR · ${formatDuration(secs)}`;
    }
  }

  const isAnyPR = isMaxWeightPR || is1RMPR || isRepsPR || isTimePR || isDistancePR;

  if (isAnyPR) {
    confetti({
      particleCount: 70,
      spread: 65,
      origin: { y: 0.72 },
      colors: ['#d5ee82', '#e4f79f', '#76c5b5', '#f4f4f5'],
    });
  }

  return {
    isAnyPR,
    isMaxWeightPR,
    is1RMPR,
    isRepsPR,
    isTimePR,
    isDistancePR,
    previousMaxWeight: prevMaxWeight,
    previous1RM: prevMax1RM,
    calculated1RM,
    prLabel,
  };
}
