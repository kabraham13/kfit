import { db, type WorkoutSet } from '../db';

export type CopiedWorkout = (WorkoutSet & { id: number })[];

export async function recentWorkouts(before: string) {
  const dates = await db.workoutLogs.where('date').below(before).reverse().primaryKeys();
  const workouts: { date: string; names: string[]; count: number }[] = [];
  for (const date of dates) {
    const sets = await db.workoutSets.where('date').equals(date).filter(s => s.isCompleted).toArray();
    if (!sets.length) continue;
    workouts.push({ date, names: [...new Set(sets.map(s => s.exerciseName))], count: sets.length });
    if (workouts.length === 7) break;
  }
  return workouts;
}

/** Read again inside the write transaction, even if the picker was open during an edit. */
export async function repeatWorkout(from: string, date: string): Promise<CopiedWorkout> {
  if (from >= date) throw new Error('Choose a workout before this date.');
  return db.transaction('rw', [db.workoutSets, db.exercises], async () => {
    const sets = await db.workoutSets.where('date').equals(from).filter(s => s.isCompleted).toArray();
    const existing = await db.workoutSets.where('date').equals(date).toArray();
    const skip = new Set(existing.map(s => s.exerciseId));
    const groups = new Map<string, WorkoutSet[]>();
    for (const set of sets) {
      if (skip.has(set.exerciseId)) continue;
      if (!groups.has(set.exerciseId)) groups.set(set.exerciseId, []);
      groups.get(set.exerciseId)!.push(set);
    }
    const copies: WorkoutSet[] = [];
    const start = Date.now();
    for (const [id, rows] of groups) {
      const exercise = await db.exercises.get(id);
      if (!exercise) continue;
      rows.sort((a, b) => a.setOrder - b.setOrder).forEach((row, index) => {
        copies.push({
          workoutId: date, date, exerciseId: id, exerciseName: exercise.name,
          weight: row.weight, reps: row.reps, distance: row.distance, timeSeconds: row.timeSeconds,
          isWarmup: row.isWarmup, setOrder: index + 1, isCompleted: false, timestamp: start + copies.length,
        });
      });
    }
    if (!copies.length) throw new Error('No new exercises to add from this workout.');
    const ids = await db.workoutSets.bulkAdd(copies, { allKeys: true });
    return copies.map((set, index) => ({ ...set, id: ids[index] }));
  });
}

// All or nothing. Don't partially remove a copied exercise after someone starts logging.
export async function undoRepeat(copies: CopiedWorkout) {
  return db.transaction('rw', db.workoutSets, async () => {
    const ids = copies.map(set => set.id);
    const rows = await db.workoutSets.bulkGet(ids);
    if (!rows.every((row, i) => row && JSON.stringify(row) === JSON.stringify(copies[i]))) {
      return false;
    }
    await db.workoutSets.bulkDelete(ids);
    return true;
  });
}
