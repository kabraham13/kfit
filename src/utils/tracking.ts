import type { Exercise, TrackingType } from '../db';
import { equipmentOf } from './plates';

export interface TrackingTypeMeta {
  value: TrackingType;
  label: string;
  shortLabel: string;
  description: string;
}

export const TRACKING_TYPE_OPTIONS: TrackingTypeMeta[] = [
  {
    value: 'weight_reps',
    label: 'Weight & Reps',
    shortLabel: 'Weighted',
    description: 'Barbells, dumbbells, cables, machines',
  },
  {
    value: 'bodyweight_reps',
    label: 'Bodyweight',
    shortLabel: 'Bodyweight',
    description: 'Reps-first with optional +weight',
  },
  {
    value: 'time',
    label: 'Timed (Seconds)',
    shortLabel: 'Timed',
    description: 'Holds & carries with built-in stopwatch',
  },
  {
    value: 'cardio',
    label: 'Cardio',
    shortLabel: 'Cardio',
    description: 'Distance & duration',
  },
];

export function trackingTypeMeta(type: TrackingType): TrackingTypeMeta {
  return (
    TRACKING_TYPE_OPTIONS.find((opt) => opt.value === type) ||
    TRACKING_TYPE_OPTIONS[0]
  );
}

/**
 * Infers how an exercise should be tracked when `trackingType` has not been
 * explicitly set (e.g. seeded or CSV-imported exercises).
 */
export function inferTrackingType(
  exercise: Pick<Exercise, 'name' | 'isCardio' | 'categoryId' | 'equipment'>
): TrackingType {
  if (exercise.isCardio) return 'cardio';

  const name = exercise.name.toLowerCase();

  // Isometric holds & timed carries
  if (
    /\b(planks?|dead hang|wall sit|hollow hold|l-sit|isometric|hold|hang|farmer'?s? (walk|carry))\b/.test(
      name
    )
  ) {
    return 'time';
  }

  if (
    exercise.categoryId === 'bodyweight' ||
    equipmentOf(exercise) === 'bodyweight'
  ) {
    return 'bodyweight_reps';
  }

  return 'weight_reps';
}

export function trackingTypeOf(
  exercise: Pick<
    Exercise,
    'name' | 'isCardio' | 'categoryId' | 'equipment' | 'trackingType'
  >
): TrackingType {
  return exercise.trackingType ?? inferTrackingType(exercise);
}

/** Formats seconds cleanly: 45 -> "45s", 90 -> "1:30", 3665 -> "1:01:05". */
export function formatDuration(totalSeconds?: number | null): string {
  const secs = Math.max(0, Math.round(totalSeconds || 0));
  if (secs < 60) return `${secs}s`;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function distanceUnitShort(unit?: 'miles' | 'km' | string): string {
  return unit === 'km' ? 'km' : 'mi';
}
