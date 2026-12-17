import { db, Exercise, WorkoutSet } from '../db';
import { trackingTypeOf } from './tracking';

export interface PreviousSession {
  date: string;
  sets: WorkoutSet[];
}

export async function findPreviousSession(
  exerciseId: string,
  beforeDate: string,
  requiresWorkingSets = false
): Promise<PreviousSession | null> {
  const rows = await db.workoutSets.where('exerciseId').equals(exerciseId).toArray();
  const prior = rows.filter((set) => set.date < beforeDate && set.isCompleted);
  const candidates = requiresWorkingSets ? prior.filter((set) => !set.isWarmup) : prior;
  if (candidates.length === 0) return null;

  const latest = candidates.reduce((max, set) => (set.date > max ? set.date : max), candidates[0].date);
  return {
    date: latest,
    sets: prior.filter((set) => set.date === latest).sort((a, b) => a.setOrder - b.setOrder),
  };
}

export async function addExerciseToDate(exercise: Exercise, selectedDate: string): Promise<void> {
  await db.transaction('rw', db.workoutSets, async () => {
    const existing = await db.workoutSets
      .where('[date+exerciseId]')
      .equals([selectedDate, exercise.id])
      .count();
    if (existing > 0) return;

    const type = trackingTypeOf(exercise);
    const prior = await findPreviousSession(exercise.id, selectedDate);
    const lastSet = prior?.sets[prior.sets.length - 1];
    await db.workoutSets.add({
      workoutId: selectedDate,
      date: selectedDate,
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      setOrder: 1,
      weight: type === 'cardio' ? 0 : lastSet?.weight ?? 0,
      reps: type === 'weight_reps' || type === 'bodyweight_reps' ? lastSet?.reps ?? 10 : 0,
      distance: type === 'cardio' ? lastSet?.distance ?? 1 : undefined,
      timeSeconds: type === 'cardio' ? lastSet?.timeSeconds ?? 900 : type === 'time' ? lastSet?.timeSeconds ?? 60 : undefined,
      isCompleted: false,
      isPlaceholder: true,
      timestamp: Date.now(),
    });
  });
}
