import {
  db,
  type Category,
  type Exercise,
  type ExerciseNote,
  type UserSettings,
  type WorkoutLog,
  type WorkoutSet,
} from '../db';

const backupTables = [db.categories, db.exercises, db.workoutLogs, db.workoutSets, db.exerciseNotes, db.userSettings];

interface BackupData {
  categories: Category[];
  exercises: Exercise[];
  workoutLogs: WorkoutLog[];
  workoutSets: WorkoutSet[];
  exerciseNotes: ExerciseNote[];
  userSettings: UserSettings[];
}

export interface DataBackup {
  format: 'kfit-backup';
  version: 1;
  createdAt: string;
  data: BackupData;
}

export async function readBackupData(): Promise<BackupData> {
  return db.transaction('r', backupTables, async () => ({
    categories: await db.categories.toArray(),
    exercises: await db.exercises.toArray(),
    workoutLogs: await db.workoutLogs.toArray(),
    workoutSets: await db.workoutSets.toArray(),
    exerciseNotes: await db.exerciseNotes.toArray(),
    userSettings: await db.userSettings.toArray(),
  }));
}

export async function exportDataBackup(): Promise<string> {
  const backup: DataBackup = {
    format: 'kfit-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    data: await readBackupData(),
  };
  return JSON.stringify(backup);
}

export type RecordData = Record<string, unknown>;

export function isRecord(value: unknown): value is RecordData {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isOptionalNumber(value: unknown): boolean {
  return value == null || isNumber(value);
}

export function isCategory(row: unknown): row is Category {
  return isRecord(row) && hasText(row.id) && hasText(row.name) && typeof row.isCardio === 'boolean';
}

export function isExercise(row: unknown): row is Exercise {
  return isRecord(row) && hasText(row.id) && hasText(row.name) && hasText(row.categoryId)
    && typeof row.categoryName === 'string' && typeof row.isCardio === 'boolean'
    && (row.barWeight === undefined || isNumber(row.barWeight))
    && (row.weightIncrement === undefined || isNumber(row.weightIncrement))
    && (row.restSeconds === undefined || isNumber(row.restSeconds));
}

export function isWorkoutLog(row: unknown): row is WorkoutLog {
  return isRecord(row) && hasText(row.id) && isDate(row.date)
    && (row.notes === undefined || typeof row.notes === 'string');
}

export function isExerciseNote(row: unknown): row is ExerciseNote {
  return isRecord(row) && isDate(row.date) && hasText(row.exerciseId)
    && typeof row.text === 'string' && isNumber(row.updatedAt);
}

function isWorkoutSet(row: unknown): row is WorkoutSet {
  return isRecord(row) && isNumber(row.id) && hasText(row.workoutId) && isDate(row.date)
    && hasText(row.exerciseId) && typeof row.exerciseName === 'string' && isNumber(row.setOrder)
    && isNumber(row.weight) && isNumber(row.reps) && typeof row.isCompleted === 'boolean'
    && isNumber(row.timestamp) && isOptionalNumber(row.distance) && isOptionalNumber(row.timeSeconds);
}

function isUserSettings(row: unknown): row is UserSettings {
  return isRecord(row) && hasText(row.id)
    && (row.weightUnit === 'lbs' || row.weightUnit === 'kg')
    && (row.distanceUnit === 'miles' || row.distanceUnit === 'km')
    && isNumber(row.defaultRestTimerSeconds)
    && typeof row.soundEnabled === 'boolean' && typeof row.vibrationEnabled === 'boolean'
    && (row.defaultBarWeight === undefined || isNumber(row.defaultBarWeight))
    && (row.availablePlates === undefined || (Array.isArray(row.availablePlates) && row.availablePlates.every(isNumber)));
}

function validatedRows<T>(
  table: string,
  rows: unknown,
  validate: (value: unknown) => value is T,
  key: (value: T) => string | number | undefined,
): T[] {
  if (!Array.isArray(rows)) throw new Error(`Backup is missing ${table}.`);

  const seen = new Set<string | number>();
  return rows.map((row, index) => {
    if (!validate(row)) throw new Error(`Invalid record ${index + 1} in ${table}.`);
    const id = key(row);
    if (id === undefined || seen.has(id)) throw new Error(`Duplicate or missing key in ${table}.`);
    seen.add(id);
    return row;
  });
}

export function parseDataBackup(text: string): DataBackup {
  let backup: unknown;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error('This file could not be read as a kfit backup.');
  }
  if (!isRecord(backup) || backup.format !== 'kfit-backup' || backup.version !== 1) {
    throw new Error('This file is not a supported kfit backup.');
  }
  if (typeof backup.createdAt !== 'string' || !Number.isFinite(Date.parse(backup.createdAt)) || !isRecord(backup.data)) {
    throw new Error('The backup is incomplete.');
  }
  const data = backup.data;
  const parsed: BackupData = {
    categories: validatedRows('categories', data.categories, isCategory, (row) => row.id),
    exercises: validatedRows('exercises', data.exercises, isExercise, (row) => row.id),
    workoutLogs: validatedRows('workout logs', data.workoutLogs, isWorkoutLog, (row) => row.id),
    workoutSets: validatedRows('workout sets', data.workoutSets, isWorkoutSet, (row) => row.id),
    exerciseNotes: validatedRows('exercise notes', data.exerciseNotes, isExerciseNote, (row) => JSON.stringify([row.date, row.exerciseId])),
    userSettings: validatedRows('user settings', data.userSettings, isUserSettings, (row) => row.id),
  };
  if (!parsed.userSettings.some((row) => row.id === 'default')) {
    throw new Error('The backup is missing its default settings.');
  }
  return { format: 'kfit-backup', version: 1, createdAt: backup.createdAt, data: parsed };
}

export async function restoreDataBackup(backup: DataBackup): Promise<UserSettings> {
  const { data } = backup;
  const settings = data.userSettings.find((row) => row.id === 'default');
  if (!settings) throw new Error('The backup is missing its default settings.');

  await db.transaction('rw', backupTables, async () => {
    await Promise.all(backupTables.map((table) => table.clear()));
    await Promise.all([
      db.categories.bulkAdd(data.categories),
      db.exercises.bulkAdd(data.exercises),
      db.workoutLogs.bulkAdd(data.workoutLogs),
      db.workoutSets.bulkAdd(data.workoutSets),
      db.exerciseNotes.bulkAdd(data.exerciseNotes),
      db.userSettings.bulkAdd(data.userSettings),
    ]);
  });
  return settings;
}
