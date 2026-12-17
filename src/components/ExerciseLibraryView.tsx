import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, Exercise } from '../db';
import { Plus, Search, Pencil, Star, ArrowRight } from 'lucide-react';
import { currentEntry, updateEntry } from '../utils/navigation';
import { addExerciseToDate } from '../utils/addExercise';
import { logDateLabel } from '../utils/date';
import { ExerciseFormModal } from './ExerciseFormModal';
import { trackingTypeMeta, trackingTypeOf } from '../utils/tracking';

interface ExerciseLibraryViewProps {
  weightUnit: string;
  selectedDate: string;
  onOpenExercise: (id: string) => void;
  onSelectExerciseHistory: (exerciseId: string) => void;
}

export const ExerciseLibraryView: React.FC<ExerciseLibraryViewProps> = ({
  weightUnit,
  selectedDate,
  onOpenExercise,
  onSelectExerciseHistory,
}) => {
  const [searchQuery, setSearchQuery] = useState(() => currentEntry().query ?? '');
  const [selectedCategory, setSelectedCategory] = useState(() => currentEntry().filter ?? null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);

  const categories = useLiveQuery(() => db.categories.toArray());
  const exercises = useLiveQuery(() => db.exercises.toArray());
  const planned = useLiveQuery(async () => {
    const sets = await db.workoutSets.where('date').equals(selectedDate).toArray();
    return new Set(sets.map(set => set.exerciseId));
  }, [selectedDate]);

  const filter = (category: string | null) => {
    setSelectedCategory(category);
    updateEntry({ filter: category });
  };

  const openExercise = async (exercise: Exercise) => {
    if (adding) return;
    setAdding(true);
    setError('');
    try {
      await addExerciseToDate(exercise, selectedDate);
      if (currentEntry().tab === 'library') onOpenExercise(exercise.id);
    } catch {
      setError('Could not add this exercise. Try again.');
    } finally {
      setAdding(false);
    }
  };

  const filteredExercises = exercises
    ?.filter((ex) => {
      const matchesSearch = ex.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory = selectedCategory === 'favorites'
        ? ex.favorite : !selectedCategory || ex.categoryId === selectedCategory;
      return matchesSearch && matchesCategory;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 pb-28">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="page-title">Exercises</h1>
          <p className="text-xs text-zinc-500">
            Tap a name for history. Use + to log for {logDateLabel(selectedDate)}.
          </p>
        </div>

        <button
          onClick={() => setIsAddModalOpen(true)}
          className="px-3.5 py-2 rounded-lg bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 transition"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>New</span>
        </button>
      </div>

      {/* Search */}
      <div className="relative mb-3">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
        <input
          type="text"
          placeholder="Search exercises..."
          aria-label="Search exercises"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            updateEntry({ query: e.target.value });
          }}
          className="w-full bg-surface border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 pl-10 pr-4 py-2.5 rounded-lg text-sm outline-none transition"
        />
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mb-5">
        <button
          onClick={() => filter(null)}
          aria-pressed={selectedCategory === null}
          aria-label="Filter by All categories"
          className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition border ${
            selectedCategory === null
              ? 'bg-brand-500 border-brand-500 text-zinc-950 font-semibold'
              : 'bg-surface border-edge text-zinc-400 hover:text-zinc-200'
          }`}
        >
          All ({exercises?.length || 0})
        </button>
        <button
          onClick={() => filter('favorites')}
          aria-pressed={selectedCategory === 'favorites'}
          className="flex gap-1 items-center px-3 py-1.5 rounded-lg text-xs font-medium border bg-surface border-edge text-zinc-300 aria-pressed:bg-brand-500 aria-pressed:text-zinc-950"
        >
          <Star size={13} /> Favorites
        </button>
        {categories?.map((cat) => (
          <button
            key={cat.id}
            onClick={() => filter(cat.id)}
            aria-pressed={selectedCategory === cat.id}
            aria-label={`Filter by ${cat.name}`}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition border ${
              selectedCategory === cat.id
                ? 'bg-brand-500 border-brand-500 text-zinc-950 font-semibold'
                : 'bg-surface border-edge text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {/* Exercise Rows */}
      {error && <p role="alert" className="mb-3 text-red-300 text-sm">{error}</p>}
      <div className="library-grid">
        {filteredExercises?.map((ex) => {
          const inLog = planned?.has(ex.id);
          const type = trackingTypeOf(ex);
          const typeMeta = trackingTypeMeta(type);

          return (
            <div
              key={ex.id}
              className="rounded-2xl bg-card border border-edge hover:border-zinc-700 flex items-center justify-between transition pr-1"
            >
              <button
                aria-label={`Favorite ${ex.name}`}
                aria-pressed={!!ex.favorite}
                onClick={() => void db.exercises.update(ex.id, { favorite: !ex.favorite })
                  .catch(() => setError('Could not save favorite. Try again.'))}
                className="w-11 h-11 grid place-items-center shrink-0 text-zinc-500 aria-pressed:text-brand-500"
              >
                <Star size={18} fill={ex.favorite ? 'currentColor' : 'none'} />
              </button>
              <button
                onClick={() => onSelectExerciseHistory(ex.id)}
                aria-label={`View history for ${ex.name}`}
                className="flex-1 min-w-0 text-left py-3 group"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-zinc-100 group-hover:text-brand-400 transition break-words">
                    {ex.name}
                  </div>
                  <div className="text-xs text-zinc-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span>{ex.categoryName}</span>
                    {type !== 'weight_reps' && (
                      <>
                        <span>·</span>
                        <span className="text-brand-400/90 font-medium">
                          {typeMeta.shortLabel}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </button>

              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingExercise(ex)}
                  aria-label={`Edit ${ex.name}`}
                  title={`Edit ${ex.name}`}
                  className="w-11 h-11 grid place-items-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-surface transition"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={adding}
                  onClick={() => void openExercise(ex)}
                  aria-label={`${inLog ? 'Open' : 'Add'} ${ex.name} for ${logDateLabel(selectedDate)}`}
                  className="w-11 h-11 grid place-items-center rounded-xl text-brand-500 hover:bg-brand-500/10 transition"
                >
                  {inLog ? <ArrowRight size={20} /> : <Plus size={20} />}
                </button>
              </div>
            </div>
          );
        })}

        {selectedCategory === 'favorites' && !exercises?.some(ex => ex.favorite) ? (
          <p className="text-center text-sm text-zinc-400 px-4 py-8">Star an exercise in All to pin it here and in Add exercise.</p>
        ) : filteredExercises && filteredExercises.length === 0 && (
          <div className="text-center py-10 bg-surface border border-edge rounded-xl">
            <p className="text-sm text-zinc-400 mb-3">
              No exercises matching “{searchQuery}”
            </p>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="px-4 py-2 rounded-lg bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-xs transition"
            >
              Create “{searchQuery || 'New Exercise'}”
            </button>
          </div>
        )}
      </div>

      {/* Create Modal */}
      {isAddModalOpen && (
        <ExerciseFormModal
          initialName={searchQuery}
          initialCategoryId={selectedCategory === 'favorites' ? undefined : selectedCategory ?? undefined}
          weightUnit={weightUnit}
          onClose={() => setIsAddModalOpen(false)}
        />
      )}

      {/* Edit Modal */}
      {editingExercise && (
        <ExerciseFormModal
          exercise={editingExercise}
          weightUnit={weightUnit}
          onClose={() => setEditingExercise(null)}
        />
      )}
    </div>
  );
};
