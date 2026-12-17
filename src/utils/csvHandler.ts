import Papa from 'papaparse';
import { db, DEFAULT_USER_SETTINGS, type WorkoutSet, type Exercise, type Category, type WorkoutLog, type ExerciseNote } from '../db';
import {
  isCategory,
  isExercise,
  isExerciseNote,
  isWorkoutLog,
  readBackupData,
} from './dataBackup';
import { convertDistance, convertWeight, type DistanceUnit, type WeightUnit } from './units';

export interface CSVImportResult {
  workoutsImported: number;
  setsImported: number;
  setsSkipped: number;
  exercisesCreated: number;
  categoriesCreated: number;
  notesImported: number;
  detectedUnit: WeightUnit;
  errors: string[];
  warnings: string[];
}

type CSVRow = Record<string, string | undefined>;

const emptyResult = (): CSVImportResult => ({
  workoutsImported: 0,
  setsImported: 0,
  setsSkipped: 0,
  exercisesCreated: 0,
  categoriesCreated: 0,
  notesImported: 0,
  detectedUnit: 'lbs',
  errors: [],
  warnings: [],
});

function normaliseDate(raw: string): string | null {
  const value = raw.trim().split(' ')[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const slash = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!slash) return null;
  const [, a, b, year] = slash;
  const [month, day] = Number(a) > 12 ? [b, a] : [a, b];
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function asNumber(value?: string): number | undefined {
  if (!value?.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function asFlag(value?: string): boolean | undefined {
  if (/^(true|1|yes)$/i.test(value?.trim() ?? '')) return true;
  if (/^(false|0|no)$/i.test(value?.trim() ?? '')) return false;
  return undefined;
}

function asDuration(value?: string): number | undefined {
  if (!value?.includes(':')) return asNumber(value);
  const parts = value.split(':').map(Number);
  if (parts.length > 3 || parts.some((part) => !Number.isFinite(part))) return undefined;
  return parts.reduce((seconds, part) => seconds * 60 + part, 0);
}

function uniqueId(name: string, existing: Map<string, unknown>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'imported';
  let id = base;
  let suffix = 2;
  while (existing.has(id)) id = `${base}-${suffix++}`;
  return id;
}

const setKey = (set: Pick<WorkoutSet, 'date' | 'exerciseId' | 'setOrder'>) =>
  JSON.stringify([set.date, set.exerciseId, set.setOrder]);

const noteKey = (note: Pick<ExerciseNote, 'date' | 'exerciseId'>) =>
  JSON.stringify([note.date, note.exerciseId]);

function metadata<T>(row: CSVRow, isValid: (value: unknown) => value is T): T {
  const value: unknown = JSON.parse(row['kfit data'] ?? '');
  if (!isValid(value)) throw new Error(`Invalid ${row['kfit record']} in the CSV file.`);
  return value;
}

function convertExercise(exercise: Exercise, from: WeightUnit, to: WeightUnit): Exercise {
  return {
    ...exercise,
    ...(exercise.barWeight !== undefined && { barWeight: convertWeight(exercise.barWeight, from, to) }),
    ...(exercise.weightIncrement !== undefined && { weightIncrement: convertWeight(exercise.weightIncrement, from, to) }),
    ...(exercise.defaultUnit === from && { defaultUnit: to }),
  };
}

export async function parseAndImportWorkoutCSV(csvContent: string): Promise<CSVImportResult> {
  const result = emptyResult();
  try {
    const parsed = Papa.parse<CSVRow>(csvContent, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (header) => header.trim().toLowerCase(),
    });
    const fields = parsed.meta.fields ?? [];
    if (!fields.includes('date') || !fields.includes('exercise')) {
      throw new Error('CSV files need Date and Exercise columns.');
    }
    const parseError = parsed.errors.find((error) => error.type === 'Quotes');
    if (parseError) throw new Error(parseError.message);

    const weightColumn = fields.find((column) => /^weight\s*\((kg|lb|lbs)\)$/.test(column)) ?? 'weight';
    const weightUnit = weightColumn.includes('(kg)') ? 'kg'
      : weightColumn.includes('(lb') ? 'lbs' : undefined;
    const distanceColumn = fields.find((column) => /^distance\s*\((km|mi|miles)\)$/.test(column)) ?? 'distance';
    const distanceHeaderUnit = distanceColumn.includes('(km)') ? 'km'
      : distanceColumn.includes('(mi') ? 'miles' : undefined;
    const rows = parsed.data;

    return await db.transaction(
      'rw',
      [db.categories, db.exercises, db.workoutLogs, db.workoutSets, db.exerciseNotes, db.userSettings],
      async () => {
        const [settings, existingCategories, existingExercises] = await Promise.all([
          db.userSettings.get('default'),
          db.categories.toArray(),
          db.exercises.toArray(),
        ]);
        const targetWeightUnit = settings?.weightUnit ?? DEFAULT_USER_SETTINGS.weightUnit;
        const targetDistanceUnit = settings?.distanceUnit ?? DEFAULT_USER_SETTINGS.distanceUnit;
        const sourceWeightUnit = weightUnit ?? targetWeightUnit;
        result.detectedUnit = sourceWeightUnit;
        if (sourceWeightUnit !== targetWeightUnit) {
          result.warnings.push(`Converted weights from ${sourceWeightUnit} to ${targetWeightUnit}.`);
        }

        const categories = new Map(existingCategories.map((category) => [category.id, category]));
        const exercises = new Map(existingExercises.map((exercise) => [exercise.id, exercise]));
        const newCategories: Category[] = [];
        const newExercises: Exercise[] = [];
        const updatedExercises: Exercise[] = [];
        const logs = new Map<string, WorkoutLog>();
        const notes = new Map<string, ExerciseNote>();

        for (const row of rows) {
          switch (row['kfit record']) {
            case 'category': {
              const category = metadata(row, isCategory);
              if (!categories.has(category.id)) {
                categories.set(category.id, category);
                newCategories.push(category);
              }
              break;
            }
            case 'exercise': {
              const exercise = convertExercise(metadata(row, isExercise), sourceWeightUnit, targetWeightUnit);
              const existing = exercises.get(exercise.id);
              if (!existing) {
                exercises.set(exercise.id, exercise);
                newExercises.push(exercise);
              } else {
                // Restore missing settings over the installed starter library
                // while preserving choices already made on this device.
                const merged = { ...exercise, ...existing };
                exercises.set(exercise.id, merged);
                updatedExercises.push(merged);
              }
              break;
            }
            case 'workout': {
              const log = metadata(row, isWorkoutLog);
              logs.set(log.id, log);
              break;
            }
            case 'note': {
              const note = metadata(row, isExerciseNote);
              notes.set(noteKey(note), note);
              break;
            }
          }
        }

        const categoriesByName = new Map(Array.from(categories.values(), (category) => [category.name.toLowerCase(), category]));
        const exercisesByName = new Map(Array.from(exercises.values(), (exercise) => [exercise.name.toLowerCase(), exercise]));
        const sets: WorkoutSet[] = [];
        const days = new Set(Array.from(logs.values(), (log) => log.date));
        const nextOrder = new Map<string, number>();
        const now = Date.now();
        const changedDistanceUnits = new Set<DistanceUnit>();
        let distanceUnitsAssumed = false;

        for (const [index, row] of rows.entries()) {
          const exerciseName = row.exercise?.trim();
          if (!row.date || !exerciseName) continue;
          const date = normaliseDate(row.date);
          if (!date) {
            if (result.warnings.length < 10) result.warnings.push(`Skipped row ${index + 2} with an unrecognised date.`);
            continue;
          }

          const rawDistance = asNumber(row[distanceColumn]);
          const distanceLabel = row['distance unit']?.trim().toLowerCase();
          const labelledUnit = distanceLabel === 'km' ? 'km'
            : distanceLabel === 'miles' || distanceLabel === 'mi' ? 'miles' : distanceHeaderUnit;
          const sourceDistanceUnit = labelledUnit ?? targetDistanceUnit;
          if (rawDistance) {
            if (sourceDistanceUnit !== targetDistanceUnit) changedDistanceUnits.add(sourceDistanceUnit);
            if (!labelledUnit) distanceUnitsAssumed = true;
          }

          const exerciseId = row['exercise id']?.trim();
          let exercise = exerciseId
            ? exercises.get(exerciseId)
            : exercisesByName.get(exerciseName.toLowerCase());
          if (!exercise) {
            const categoryName = row.category?.trim() || 'Custom';
            const categoryKey = categoryName.toLowerCase();
            let category = categoriesByName.get(categoryKey);
            if (!category) {
              category = {
                id: uniqueId(categoryName, categories),
                name: categoryName,
                isCardio: categoryKey.includes('cardio') || (rawDistance ?? 0) > 0,
                color: '#3b82f6',
              };
              categories.set(category.id, category);
              categoriesByName.set(categoryKey, category);
              newCategories.push(category);
            }
            exercise = {
              id: exerciseId || uniqueId(exerciseName, exercises),
              name: exerciseName,
              categoryId: category.id,
              categoryName: category.name,
              isCardio: category.isCardio || (rawDistance ?? 0) > 0,
              isCustom: true,
            };
            exercises.set(exercise.id, exercise);
            exercisesByName.set(exerciseName.toLowerCase(), exercise);
            newExercises.push(exercise);
          }

          const group = JSON.stringify([date, exercise.id]);
          const setOrder = asNumber(row['set order']) ?? (nextOrder.get(group) ?? 0) + 1;
          nextOrder.set(group, Math.max(setOrder, nextOrder.get(group) ?? 0));
          const isCompleted = asFlag(row.completed) ?? true;
          const workoutId = row['workout id']?.trim() || date;

          if (isCompleted && !logs.has(workoutId)) {
            logs.set(workoutId, { id: workoutId, date });
          }
          days.add(date);

          const text = row.comment?.trim();
          if (text && !notes.has(group)) {
            notes.set(group, { date, exerciseId: exercise.id, text, updatedAt: now });
          }
          if (row['workout notes'] && !logs.get(workoutId)?.notes) {
            logs.set(workoutId, { id: workoutId, date, notes: row['workout notes'] });
          }

          sets.push({
            workoutId,
            date,
            exerciseId: exercise.id,
            exerciseName,
            setOrder,
            weight: convertWeight(asNumber(row[weightColumn]) ?? 0, sourceWeightUnit, targetWeightUnit),
            reps: asNumber(row.reps) ?? 0,
            distance: row[distanceColumn] === 'null' ? null
              : rawDistance === undefined ? undefined
              : convertDistance(rawDistance, sourceDistanceUnit, targetDistanceUnit),
            timeSeconds: row.time === 'null' ? null : asDuration(row.time),
            isCompleted,
            isWarmup: asFlag(row.warmup),
            isPlaceholder: asFlag(row.placeholder),
            timestamp: asNumber(row.timestamp) ?? now + index,
          });
        }
        for (const unit of changedDistanceUnits) {
          result.warnings.push(`Converted distances from ${unit} to ${targetDistanceUnit}.`);
        }
        if (distanceUnitsAssumed) result.warnings.push(`Read unlabelled distances as ${targetDistanceUnit}.`);
        if (!sets.length && !logs.size && !notes.size && !newExercises.length && !updatedExercises.length && !newCategories.length) {
          throw new Error('No workout or exercise records could be read from the CSV.');
        }

        const [existingLogs, existingSets, existingNotes] = await Promise.all([
          db.workoutLogs.bulkGet(Array.from(logs.keys())),
          days.size ? db.workoutSets.where('date').anyOf(Array.from(days)).toArray() : [],
          db.exerciseNotes.bulkGet(Array.from(notes.values(), (note) => [note.date, note.exerciseId])),
        ]);
        const knownLogs = new Map(existingLogs.filter((row) => row !== undefined).map((log) => [log.id, log]));
        const logsToWrite = Array.from(logs.values()).filter((log) => {
          const existing = knownLogs.get(log.id);
          return !existing || (!existing.notes && log.notes);
        });
        const occupied = new Set(existingSets.map(setKey));
        const freshSets = sets.filter((set) => {
          const key = setKey(set);
          if (occupied.has(key)) return false;
          occupied.add(key);
          return true;
        });
        const knownNotes = new Set(existingNotes.filter((row) => row !== undefined).map(noteKey));
        const freshNotes = Array.from(notes.values()).filter((note) => !knownNotes.has(noteKey(note)));

        await Promise.all([
          db.categories.bulkAdd(newCategories),
          db.exercises.bulkPut([...newExercises, ...updatedExercises]),
          db.workoutLogs.bulkPut(logsToWrite),
          db.workoutSets.bulkAdd(freshSets),
          db.exerciseNotes.bulkAdd(freshNotes),
        ]);

        return {
          ...result,
          workoutsImported: new Set([...logsToWrite.map((log) => log.date), ...freshSets.map((set) => set.date)]).size,
          setsImported: freshSets.length,
          setsSkipped: sets.length - freshSets.length,
          exercisesCreated: newExercises.length,
          categoriesCreated: newCategories.length,
          notesImported: freshNotes.length,
        };
      },
    );
  } catch (error) {
    return {
      ...emptyResult(),
      errors: [error instanceof Error ? error.message : 'Error processing CSV file.'],
    };
  }
}

export async function exportWorkoutCSV(): Promise<string> {
  const data = await readBackupData();
  const settings = data.userSettings.find((row) => row.id === 'default') ?? DEFAULT_USER_SETTINGS;
  const weightColumn = `Weight (${settings.weightUnit})`;
  const exercises = new Map(data.exercises.map((exercise) => [exercise.id, exercise]));
  const notes = new Map(data.exerciseNotes.map((note) => [noteKey(note), note.text]));
  const logs = new Map(data.workoutLogs.map((log) => [log.id, log]));
  const metaRow = (type: string, row: Category | Exercise | WorkoutLog | ExerciseNote) => ({
    'kfit Record': type,
    'kfit Data': JSON.stringify(row),
  });
  return Papa.unparse(
    [
      ...data.workoutSets.sort((a, b) =>
        a.date.localeCompare(b.date) || a.exerciseId.localeCompare(b.exerciseId) || a.setOrder - b.setOrder
      ).map((set) => ({
        Date: set.date,
        Exercise: set.exerciseName,
        Category: exercises.get(set.exerciseId)?.categoryName ?? 'General',
        [weightColumn]: set.weight,
        Reps: set.reps,
        Distance: set.distance === null ? 'null' : set.distance ?? '',
        Time: set.timeSeconds === null ? 'null' : set.timeSeconds ?? '',
        Comment: notes.get(noteKey(set)) ?? '',
        'Distance Unit': settings.distanceUnit,
        'Exercise ID': set.exerciseId,
        'Workout ID': set.workoutId,
        'Set Order': set.setOrder,
        Completed: set.isCompleted,
        Warmup: set.isWarmup ?? '',
        Placeholder: set.isPlaceholder ?? '',
        Timestamp: set.timestamp,
        'Workout Notes': logs.get(set.workoutId)?.notes ?? '',
      })),
      ...data.categories.map((row) => metaRow('category', row)),
      ...data.exercises.map((row) => metaRow('exercise', row)),
      ...data.workoutLogs.map((row) => metaRow('workout', row)),
      ...data.exerciseNotes.map((row) => metaRow('note', row)),
    ],
    {
      columns: [
        'Date', 'Exercise', 'Category', weightColumn, 'Reps', 'Distance', 'Time', 'Comment',
        'Distance Unit', 'Exercise ID', 'Workout ID', 'Set Order', 'Completed', 'Warmup', 'Placeholder',
        'Timestamp', 'Workout Notes', 'kfit Record', 'kfit Data',
      ],
    },
  );
}
