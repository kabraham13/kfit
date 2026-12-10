import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, Exercise } from '../db';
import { Plus, Search, Pencil, ChevronRight } from 'lucide-react';
import { CategoryIcon, getCategoryBadgeStyle } from './CategoryIcon';
import { ExerciseFormModal } from './ExerciseFormModal';
import { trackingTypeMeta, trackingTypeOf } from '../utils/tracking';

interface ExerciseLibraryViewProps {
  weightUnit: string;
  onSelectExerciseHistory: (exerciseId: string) => void;
}

export const ExerciseLibraryView: React.FC<ExerciseLibraryViewProps> = ({
  weightUnit,
  onSelectExerciseHistory,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);

  const categories = useLiveQuery(() => db.categories.toArray());
  const exercises = useLiveQuery(() => db.exercises.toArray());

  const filteredExercises = exercises
    ?.filter((ex) => {
      const matchesSearch = ex.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory = selectedCategory ? ex.categoryId === selectedCategory : true;
      return matchesSearch && matchesCategory;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 pb-28">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-zinc-100">Exercises</h2>
          <p className="text-xs text-zinc-500">
            Tap to view history · pencil to edit type or name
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
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-surface border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 pl-10 pr-4 py-2.5 rounded-lg text-sm outline-none transition"
        />
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mb-5">
        <button
          onClick={() => setSelectedCategory(null)}
          aria-label="Filter by All categories"
          className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition border ${
            selectedCategory === null
              ? 'bg-brand-500 border-brand-500 text-zinc-950 font-semibold'
              : 'bg-surface border-edge text-zinc-400 hover:text-zinc-200'
          }`}
        >
          All ({exercises?.length || 0})
        </button>
        {categories?.map((cat) => (
          <button
            key={cat.id}
            onClick={() => setSelectedCategory(cat.id)}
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
      <div className="space-y-2">
        {filteredExercises?.map((ex) => {
          const badgeStyle = getCategoryBadgeStyle(ex.categoryName, ex.categoryId);
          const type = trackingTypeOf(ex);
          const typeMeta = trackingTypeMeta(type);

          return (
            <div
              key={ex.id}
              className="rounded-xl bg-surface border border-edge hover:border-zinc-700 flex items-center justify-between transition"
            >
              <button
                onClick={() => onSelectExerciseHistory(ex.id)}
                aria-label={`View history for ${ex.name}`}
                className="flex-1 min-w-0 text-left p-3 flex items-center gap-3 group"
              >
                <div
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${badgeStyle}`}
                >
                  <CategoryIcon
                    categoryName={ex.categoryName}
                    categoryId={ex.categoryId}
                    size="md"
                  />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-zinc-100 group-hover:text-brand-400 transition truncate">
                    {ex.name}
                  </div>
                  <div className="text-xs text-zinc-500 flex items-center gap-1.5 mt-0.5">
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

              <div className="flex items-center gap-1 pr-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingExercise(ex)}
                  aria-label={`Edit ${ex.name}`}
                  title={`Edit ${ex.name}`}
                  className="p-2 rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-card transition"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectExerciseHistory(ex.id)}
                  aria-label={`Open history for ${ex.name}`}
                  className="p-2 rounded-lg text-zinc-600 hover:text-brand-400 transition"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}

        {filteredExercises && filteredExercises.length === 0 && (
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
          initialCategoryId={selectedCategory ?? undefined}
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
