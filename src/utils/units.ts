import { db, DEFAULT_USER_SETTINGS, type UserSettings } from '../db';
import { defaultPlatesFor } from './plates';

export type WeightUnit = UserSettings['weightUnit'];
export type DistanceUnit = UserSettings['distanceUnit'];
export type UnitChange =
  | { field: 'weightUnit'; from: WeightUnit; to: WeightUnit }
  | { field: 'distanceUnit'; from: DistanceUnit; to: DistanceUnit };

const LB_IN_KG = 0.45359237;
const MILE_IN_KM = 1.609344;

// Keep substantially more precision than the UI displays, while trimming the
// floating-point noise from multiplying and dividing by the same factor.
export const convertWeight = (value: number, from: WeightUnit, to: WeightUnit) =>
  from === to ? value : Number((from === 'lbs' ? value * LB_IN_KG : value / LB_IN_KG).toPrecision(15));

export const convertDistance = (value: number, from: DistanceUnit, to: DistanceUnit) =>
  from === to ? value : Number((from === 'miles' ? value * MILE_IN_KM : value / MILE_IN_KM).toPrecision(15));

export function formatMeasurement(value: number): string {
  if (value !== 0 && Math.abs(value) < 0.01) return String(Number(value.toPrecision(2)));
  return String(Number(value.toFixed(2)));
}

export async function changeUnits(change: UnitChange, mode: 'convert' | 'relabel') {
  return db.transaction('rw', [db.userSettings, db.workoutSets, db.exercises], async () => {
    const settings = await db.userSettings.get('default') ?? DEFAULT_USER_SETTINGS;
    if (settings[change.field] !== change.from) {
      throw new Error('Units changed in another window. Reopen Settings and try again.');
    }

    if (change.field === 'distanceUnit') {
      if (mode === 'convert') {
        await db.workoutSets.toCollection().modify((set) => {
          if (typeof set.distance === 'number') {
            set.distance = convertDistance(set.distance, change.from, change.to);
          }
        });
      }
      await db.userSettings.put({ ...settings, distanceUnit: change.to });
      return;
    }

    const convert = (value: number) => convertWeight(value, change.from, change.to);
    if (mode === 'convert') {
      await db.workoutSets.toCollection().modify((set) => {
        if (set.weight !== 0) set.weight = convert(set.weight);
      });
    }
    await db.exercises.toCollection().modify((exercise) => {
      if (mode === 'convert') {
        if (exercise.barWeight !== undefined) exercise.barWeight = convert(exercise.barWeight);
        if (exercise.weightIncrement !== undefined) exercise.weightIncrement = convert(exercise.weightIncrement);
      }
      if (exercise.defaultUnit === change.from) exercise.defaultUnit = change.to;
    });

    const { plates, bar } = defaultPlatesFor(change.from);
    const currentPlates = settings.availablePlates ?? plates;
    const currentBar = settings.defaultBarWeight ?? bar;
    await db.userSettings.put({
      ...settings,
      weightUnit: change.to,
      availablePlates: mode === 'convert' ? currentPlates.map(convert) : currentPlates,
      defaultBarWeight: mode === 'convert' ? convert(currentBar) : currentBar,
    });
  });
}

export function defaultWeightIncrement(weightUnit: string): number {
  return weightUnit === 'kg' ? 2.5 : 5;
}
