import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { X, Trash2, AlertTriangle } from 'lucide-react';
import { db, Equipment, Exercise, TrackingType } from '../db';
import { TRACKING_TYPE_OPTIONS, trackingTypeOf } from '../utils/tracking';
import { defaultPlatesFor, formatPlate, inferEquipment } from '../utils/plates';
import { defaultWeightIncrement, formatMeasurement } from '../utils/units';

interface ExerciseFormModalProps {
  /** Pass an exercise to edit it; omit to create a new one. */
  exercise?: Exercise | null;
  /** Pre-fill the name when creating from a search query. */
  initialName?: string;
  /** Pre-select a category when creating from inside a category view. */
  initialCategoryId?: string;
  weightUnit: string;
  onClose: () => void;
  onSaved?: (exercise: Exercise) => void;
  onDeleted?: (exerciseId: string) => void;
}

const EQUIPMENT_OPTIONS: Array<{ value: Equipment; label: string }> = [
  { value: 'barbell', label: 'Barbell (shows plates)' },
  { value: 'dumbbell', label: 'Dumbbell' },
  { value: 'machine', label: 'Machine / Cable' },
  { value: 'fixed', label: 'Fixed Weight (no plates)' },
  { value: 'bodyweight', label: 'Bodyweight' },
  { value: 'other', label: 'Other' },
];

export const ExerciseFormModal: React.FC<ExerciseFormModalProps> = ({
  exercise,
  initialName = '',
  initialCategoryId,
  weightUnit,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const isEditing = Boolean(exercise);
  const categories = useLiveQuery(() => db.categories.toArray());
  const settings = useLiveQuery(() => db.userSettings.get('default'));

  const [name, setName] = useState(exercise?.name ?? initialName);
  const [categoryId, setCategoryId] = useState(
    exercise?.categoryId ?? initialCategoryId ?? 'chest'
  );
  const [trackingType, setTrackingType] = useState<TrackingType>(
    exercise ? trackingTypeOf(exercise) : 'weight_reps'
  );
  const [equipment, setEquipment] = useState<Equipment | ''>(
    exercise?.equipment ?? ''
  );
  const [barWeight, setBarWeight] = useState<string>(
    exercise?.barWeight !== undefined ? formatMeasurement(exercise.barWeight) : ''
  );
  const [weightIncrement, setWeightIncrement] = useState(
    exercise?.weightIncrement !== undefined ? formatMeasurement(exercise.weightIncrement) : ''
  );
  const [restSeconds, setRestSeconds] = useState(exercise?.restSeconds?.toString() ?? '');
  const [showAddedWeight, setShowAddedWeight] = useState<boolean>(
    exercise?.showAddedWeight ?? false
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loggedSetCount, setLoggedSetCount] = useState<number | null>(null);

  useEffect(() => {
    if (!exercise) return;
    void db.workoutSets
      .where('exerciseId')
      .equals(exercise.id)
      .count()
      .then(setLoggedSetCount);
  }, [exercise]);

  const unitDefaults = defaultPlatesFor(weightUnit === 'kg' ? 'kg' : 'lbs');
  const defaultBar = settings?.defaultBarWeight ?? unitDefaults.bar;

  const inferredEquipment = inferEquipment({
    name: name || exercise?.name || '',
    isCardio: trackingType === 'cardio',
  });
  const effectiveEquipment: Equipment = equipment || inferredEquipment;

  const handleCategoryChange = (nextCatId: string) => {
    setCategoryId(nextCatId);
    if (!isEditing) {
      const cat = categories?.find((c) => c.id === nextCatId);
      if (cat?.isCardio) {
        setTrackingType('cardio');
      } else if (nextCatId === 'bodyweight') {
        setTrackingType('bodyweight_reps');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const cat = categories?.find((c) => c.id === categoryId);
    const parsedWeightIncrement = weightIncrement === ''
      ? undefined
      : exercise?.weightIncrement !== undefined && weightIncrement === formatMeasurement(exercise.weightIncrement)
        ? exercise.weightIncrement
        : Number(weightIncrement);
    const parsedRestSeconds = restSeconds === '' ? undefined : Number(restSeconds);
    const parsedBarWeight =
      trackingType === 'weight_reps' &&
      effectiveEquipment === 'barbell' &&
      barWeight.trim() !== ''
        ? exercise?.barWeight !== undefined && barWeight === formatMeasurement(exercise.barWeight)
          ? exercise.barWeight
          : Math.max(0, parseFloat(barWeight) || 0)
        : undefined;

    const nextEquipment: Equipment | undefined =
      trackingType === 'weight_reps'
        ? equipment || undefined
        : trackingType === 'bodyweight_reps'
        ? 'bodyweight'
        : 'other';

    if (isEditing && exercise) {
      const updated: Exercise = {
        ...exercise,
        name: trimmedName,
        categoryId,
        categoryName: cat?.name || exercise.categoryName,
        isCardio: trackingType === 'cardio',
        trackingType,
        equipment: nextEquipment,
        barWeight: parsedBarWeight,
        restSeconds: parsedRestSeconds,
        weightIncrement: parsedWeightIncrement,
        showAddedWeight:
          trackingType === 'bodyweight_reps' || trackingType === 'time'
            ? showAddedWeight
            : undefined,
      };

      await db.transaction('rw', [db.exercises, db.workoutSets], async () => {
        await db.exercises.put(updated);
        if (trimmedName !== exercise.name) {
          await db.workoutSets
            .where('exerciseId')
            .equals(exercise.id)
            .modify({ exerciseName: trimmedName });
        }
      });

      onSaved?.(updated);
      onClose();
    } else {
      const slug = trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const newExercise: Exercise = {
        id: `custom-${slug || 'exercise'}-${Date.now()}`,
        name: trimmedName,
        categoryId,
        categoryName: cat?.name || 'Custom',
        isCardio: trackingType === 'cardio',
        trackingType,
        equipment: nextEquipment,
        barWeight: parsedBarWeight,
        restSeconds: parsedRestSeconds,
        weightIncrement: parsedWeightIncrement,
        showAddedWeight:
          trackingType === 'bodyweight_reps' || trackingType === 'time'
            ? showAddedWeight
            : undefined,
        isCustom: true,
      };

      await db.exercises.add(newExercise);
      onSaved?.(newExercise);
      onClose();
    }
  };

  const handleDelete = async () => {
    if (!exercise) return;
    await db.transaction(
      'rw',
      [db.exercises, db.workoutSets, db.exerciseNotes],
      async () => {
        await db.exercises.delete(exercise.id);
        await db.workoutSets.where('exerciseId').equals(exercise.id).delete();
        await db.exerciseNotes.where('exerciseId').equals(exercise.id).delete();
      }
    );
    onDeleted?.(exercise.id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit exercise' : 'New exercise'}
    >
      <div className="bg-surface border border-edge w-full sm:max-w-md rounded-t-2xl sm:rounded-xl p-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-edge">
          <h3 className="text-base font-semibold text-zinc-100">
            {isEditing ? 'Edit Exercise' : 'New Exercise'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-card transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Name */}
          <div>
            <label
              htmlFor="ex-name"
              className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5"
            >
              Exercise Name
            </label>
            <input
              id="ex-name"
              type="text"
              required
              autoFocus={!isEditing}
              placeholder="e.g. Incline Dumbbell Press, Dead Hang"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 px-3.5 py-2.5 rounded-lg text-sm outline-none transition"
            />
          </div>

          {/* Category */}
          <div>
            <label
              htmlFor="ex-category"
              className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5"
            >
              Muscle Group / Category
            </label>
            <select
              id="ex-category"
              value={categoryId}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 px-3.5 py-2.5 rounded-lg text-sm outline-none cursor-pointer transition"
            >
              {categories?.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          {/* Tracking Type */}
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              How it’s tracked
            </span>
            <div className="grid grid-cols-2 gap-2">
              {TRACKING_TYPE_OPTIONS.map((opt) => {
                const active = trackingType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTrackingType(opt.value)}
                    className={`text-left p-2.5 rounded-lg border transition ${
                      active
                        ? 'bg-brand-500/10 border-brand-500 text-zinc-100'
                        : 'bg-well border-edge text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <div
                      className={`text-xs font-semibold ${
                        active ? 'text-brand-400' : 'text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                      {opt.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Equipment & Bar Weight (only for weight_reps) */}
          {trackingType === 'weight_reps' && (
            <div className="space-y-3 pt-1">
              <div>
                <label
                  htmlFor="ex-equipment"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Equipment
                </label>
                <select
                  id="ex-equipment"
                  value={equipment}
                  onChange={(e) => setEquipment(e.target.value as Equipment | '')}
                  className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 px-3.5 py-2.5 rounded-lg text-sm outline-none cursor-pointer transition"
                >
                  <option value="">
                    Auto ({EQUIPMENT_OPTIONS.find((o) => o.value === inferredEquipment)?.label ?? 'Other'})
                  </option>
                  {EQUIPMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {effectiveEquipment === 'barbell' && (
                <div>
                  <label
                    htmlFor="ex-bar-weight"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    Bar Weight Override ({weightUnit})
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="ex-bar-weight"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={barWeight}
                      placeholder={`${formatPlate(defaultBar)} (gym default)`}
                      onChange={(e) => setBarWeight(e.target.value)}
                      className="flex-1 min-w-0 bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono px-3.5 py-2 rounded-lg text-sm outline-none transition"
                    />
                    {barWeight !== '' && (
                      <button
                        type="button"
                        onClick={() => setBarWeight('')}
                        className="px-3 py-2 rounded-lg bg-card border border-edge text-xs font-medium text-zinc-300 hover:text-zinc-100 transition shrink-0"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Optional +Weight default toggle for Bodyweight or Timed */}
          {(trackingType === 'bodyweight_reps' || trackingType === 'time') && (
            <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-well border border-edge cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-zinc-200">
                  Show +Weight column by default
                </div>
                <div className="text-[11px] text-zinc-500">
                  For weighted vests, dip belts, or loaded holds
                </div>
              </div>
              <input
                type="checkbox"
                checked={showAddedWeight}
                onChange={(e) => setShowAddedWeight(e.target.checked)}
                className="w-4 h-4 accent-brand-500 rounded cursor-pointer shrink-0"
              />
            </label>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ex-rest-seconds" className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Rest timer (seconds)
              </label>
              <input
                id="ex-rest-seconds"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={restSeconds}
                placeholder={`${settings?.defaultRestTimerSeconds ?? 90} (default)`}
                onChange={(event) => setRestSeconds(event.currentTarget.value)}
                aria-describedby="ex-rest-seconds-hint"
                className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 px-3.5 py-2 rounded-lg text-sm outline-none transition"
              />
              <p id="ex-rest-seconds-hint" className="mt-1 text-[11px] text-zinc-500">
                Enter 0 to skip automatic rest.
              </p>
            </div>
            {trackingType !== 'cardio' && (
              <div>
                <label htmlFor="ex-weight-increment" className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Weight step ({weightUnit})
                </label>
                <input
                  id="ex-weight-increment"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={weightIncrement}
                  placeholder={`${defaultWeightIncrement(weightUnit)} (default)`}
                  onChange={(event) => {
                    const input = event.currentTarget;
                    input.setCustomValidity(input.valueAsNumber === 0 ? 'Enter a weight step above zero.' : '');
                    setWeightIncrement(input.value);
                  }}
                  className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 px-3.5 py-2 rounded-lg text-sm outline-none transition"
                />
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-edge">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-card text-sm font-medium transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-sm transition"
            >
              {isEditing ? 'Save Changes' : 'Create Exercise'}
            </button>
          </div>
        </form>

        {/* Danger Zone (Edit mode only) */}
        {isEditing && exercise && (
          <div className="mt-4 pt-4 border-t border-edge">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-full py-2 px-3 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center gap-1.5 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Exercise</span>
              </button>
            ) : (
              <div className="p-3 rounded-lg bg-red-950/30 border border-red-500/30 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-red-200">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>
                    Delete <strong>{exercise.name}</strong>
                    {loggedSetCount && loggedSetCount > 0
                      ? ` and its ${loggedSetCount} logged set${loggedSetCount === 1 ? '' : 's'}`
                      : ''}
                    ? This cannot be undone.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="flex-1 py-2 rounded-lg bg-card border border-edge text-zinc-300 text-xs font-medium hover:text-white transition"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition"
                  >
                    Delete Permanently
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
