import Dexie, { Table } from 'dexie';
import { defaultPlatesFor } from '../utils/plates';

export interface Category {
  id: string;
  name: string;
  isCardio: boolean;
  color?: string;
}

export type TrackingType =
  | 'weight_reps'
  | 'bodyweight_reps'
  | 'time'
  | 'cardio';

export interface Exercise {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  isCardio: boolean;
  /**
   * How sets are captured and charted. Left unset on older seeded/imported
   * exercises, where it is inferred from name/category — see utils/tracking.ts.
   */
  trackingType?: TrackingType;
  /**
   * For bodyweight_reps or time exercises, whether the optional +Weight column
   * is expanded by default (e.g. weighted pull-ups or dips).
   */
  showAddedWeight?: boolean;
  defaultUnit?: string; // 'lbs' | 'kg'
  primaryMuscle?: string;
  notes?: string;
  isCustom?: boolean;
  /**
   * How the weight is loaded. Drives whether a plate breakdown is shown at all.
   * Left unset on seeded and imported exercises, where it is inferred from the
   * name — see utils/plates.ts. Set explicitly only when the user overrides it.
   */
  equipment?: Equipment;
  /** Overrides the global bar weight: EZ bar, trap bar, safety squat bar. */
  barWeight?: number;
  favorite?: boolean;
  restSeconds?: number;
  weightIncrement?: number;
}

export type Equipment =
  | 'barbell'
  /** Loaded by the user, but not symmetrically — no per-side plate maths. */
  | 'fixed'
  | 'dumbbell'
  | 'machine'
  | 'bodyweight'
  | 'other';

/**
 * A free-text note attached to one exercise on one day, e.g. "left elbow ached"
 * or "belt from set 3". Deliberately per exercise-day rather than per workout:
 * feedback you want later is almost always about a specific lift.
 *
 * Round-trips through the CSV `Comment` column.
 */
export interface ExerciseNote {
  date: string; // YYYY-MM-DD
  exerciseId: string;
  text: string;
  updatedAt: number;
}

export interface WorkoutLog {
  id: string;
  date: string; // YYYY-MM-DD
  notes?: string;
}

export interface WorkoutSet {
  id?: number;
  workoutId: string; // link to date (YYYY-MM-DD)
  date: string; // YYYY-MM-DD
  exerciseId: string;
  exerciseName: string;
  setOrder: number;
  weight: number; // in the stored weight unit
  reps: number;
  distance?: number | null; // for cardio
  timeSeconds?: number | null; // for cardio
  isCompleted: boolean;
  isWarmup?: boolean;
  isPlaceholder?: boolean;
  timestamp: number;
}

export interface UserSettings {
  id: string;
  weightUnit: 'lbs' | 'kg';
  distanceUnit: 'miles' | 'km';
  defaultRestTimerSeconds: number;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  /**
   * Plate sizes on hand, one side's worth, in the user's weight unit. Gyms
   * differ, so this is not hardcoded.
   */
  availablePlates?: number[];
  /** Weight of the standard barbell, before any per-exercise override. */
  defaultBarWeight?: number;
  /**
   * Holds a silent audio loop for the duration of a rest so the chime still
   * fires with the screen off. Costs audio focus, which dims other apps' music,
   * so it is opt-in rather than the default.
   */
  keepAudioAliveInBackground?: boolean;
  /** Legacy marker for initialization of the starter library. */
  hasSeeded?: boolean;
  hasImportedStarterHistory?: boolean;
}

class KFitDatabase extends Dexie {
  categories!: Table<Category, string>;
  exercises!: Table<Exercise, string>;
  workoutLogs!: Table<WorkoutLog, string>;
  workoutSets!: Table<WorkoutSet, number>;
  userSettings!: Table<UserSettings, string>;
  exerciseNotes!: Table<ExerciseNote, [string, string]>;

  constructor() {
    super('kfit_database');
    this.version(1).stores({
      categories: 'id, name, isCardio',
      exercises: 'id, name, categoryId, categoryName, isCardio',
      workoutLogs: 'id, date',
      workoutSets: '++id, workoutId, date, exerciseId, [date+exerciseId]',
      userSettings: 'id'
    });

    // v2 adds per-exercise-day notes. Dexie carries forward every table not
    // named here, and the new optional Exercise/UserSettings fields need no
    // migration because they are not indexed.
    this.version(2).stores({
      exerciseNotes: '[date+exerciseId], date, exerciseId'
    });

    // Run the legacy orphan cleanup once. Subsequent backups can restore
    // every workout record without another startup sweep changing them.
    this.version(3).stores({}).upgrade(async (tx) => {
      const logs = tx.table<WorkoutLog, string>('workoutLogs');
      const sets = tx.table<WorkoutSet, number>('workoutSets');
      const completedDates = new Set<string>();
      await sets.each((set) => {
        if (set.isCompleted) completedDates.add(set.date);
      });
      const orphans = await logs.filter((log) => !log.notes && !completedDates.has(log.date)).primaryKeys();
      await logs.bulkDelete(orphans);
    });
  }
}

export const db = new KFitDatabase();


export const DEFAULT_USER_SETTINGS: UserSettings = {
  id: 'default',
  weightUnit: 'lbs',
  distanceUnit: 'miles',
  defaultRestTimerSeconds: 90,
  soundEnabled: true,
  vibrationEnabled: true,
  availablePlates: defaultPlatesFor('lbs').plates,
  defaultBarWeight: defaultPlatesFor('lbs').bar,
  keepAudioAliveInBackground: false,
  hasSeeded: true,
};

export async function initDatabaseDefaults() {
  const existing = await db.userSettings.get('default');
  if (existing?.hasSeeded && existing.availablePlates !== undefined && existing.defaultBarWeight !== undefined) {
    return;
  }

  const starter = existing ? null : await import('./starterSeed');
  await db.transaction(
    'rw',
    [db.categories, db.exercises, db.workoutLogs, db.workoutSets, db.exerciseNotes, db.userSettings],
    async () => {
      const current = await db.userSettings.get('default');
      if (!current) {
        const counts = await Promise.all([
          db.categories.count(),
          db.exercises.count(),
          db.workoutLogs.count(),
          db.workoutSets.count(),
          db.exerciseNotes.count(),
        ]);
        if (starter && counts.every((count) => count === 0)) {
          await db.categories.bulkAdd(starter.SEED_CATEGORIES);
          await db.exercises.bulkAdd(starter.SEED_EXERCISES);
        }
        await db.userSettings.add(DEFAULT_USER_SETTINGS);
      } else {
        const { plates, bar } = defaultPlatesFor(current.weightUnit);
        await db.userSettings.update('default', {
          availablePlates: current.availablePlates ?? plates,
          defaultBarWeight: current.defaultBarWeight ?? bar,
          hasSeeded: true,
        });
      }
    },
  );
}
