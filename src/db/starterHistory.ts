import { db, DEFAULT_USER_SETTINGS } from './index';
import { SEED_CATEGORIES, SEED_EXERCISES, SEED_LOGS, SEED_SETS } from './starterSeed';
import { convertDistance, convertWeight } from '../utils/units';

export async function importStarterHistory(): Promise<number> {
  return db.transaction(
    'rw',
    [db.categories, db.exercises, db.workoutLogs, db.workoutSets, db.userSettings],
    async () => {
      const settings = await db.userSettings.get('default') ?? DEFAULT_USER_SETTINGS;
      if (settings.hasImportedStarterHistory) return 0;

      const [categories, exercises, workoutLogs, existingSets] = await Promise.all([
        db.categories.toArray(),
        db.exercises.toArray(),
        db.workoutLogs.toArray(),
        db.workoutSets.where('date').anyOf(SEED_LOGS.map((log) => log.date)).toArray(),
      ]);
      const categoryIds = new Set(categories.map((row) => row.id));
      const exerciseIds = new Set(exercises.map((row) => row.id));
      const logIds = new Set(workoutLogs.map((row) => row.id));
      const occupied = new Set(existingSets.map((row) => JSON.stringify([row.date, row.exerciseId, row.setOrder])));
      const newSets = SEED_SETS.filter(
        (row) => !occupied.has(JSON.stringify([row.date, row.exerciseId, row.setOrder])),
      ).map((row) => ({
        ...row,
        weight: convertWeight(row.weight, 'lbs', settings.weightUnit),
        distance: typeof row.distance === 'number'
          ? convertDistance(row.distance / 1000, 'km', settings.distanceUnit)
          : row.distance,
      }));

      await Promise.all([
        db.categories.bulkAdd(SEED_CATEGORIES.filter((row) => !categoryIds.has(row.id))),
        db.exercises.bulkAdd(SEED_EXERCISES.filter((row) => !exerciseIds.has(row.id))),
        db.workoutLogs.bulkAdd(SEED_LOGS.filter((row) => !logIds.has(row.id))),
        db.workoutSets.bulkAdd(newSets),
        db.userSettings.put({ ...settings, hasImportedStarterHistory: true }),
      ]);
      return newSets.length;
    },
  );
}
