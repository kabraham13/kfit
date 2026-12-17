import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, Category, Exercise } from '../db';
import { ArrowLeft, Search, Plus, ChevronRight, Clock, Star } from 'lucide-react';
import { logDateLabel } from '../utils/date';
import { CategoryIcon } from './CategoryIcon';
import { getCategoryBadgeStyle } from '../utils/categoryBadge';
import { ExerciseFormModal } from './ExerciseFormModal';
import { trackingTypeMeta, trackingTypeOf } from '../utils/tracking';

interface ExerciseSelectorViewProps {
  selectedDate: string;
  selectedCategory: Category | null;
  weightUnit: string;
  onSelectCategory: (category: Category) => void;
  onSelectExercise: (exercise: Exercise) => void;
  onBack: () => void;
}

export const ExerciseSelectorView: React.FC<ExerciseSelectorViewProps> = ({
  selectedDate,
  selectedCategory,
  weightUnit,
  onSelectCategory,
  onSelectExercise,
  onBack,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);

  const categories = useLiveQuery(() => db.categories.toArray());
  const exercises = useLiveQuery(() => db.exercises.toArray());
  const favorites = exercises?.filter(ex => ex.favorite).sort((a, b) => a.name.localeCompare(b.name)) ?? [];
  const recentSets = useLiveQuery(() =>
    db.workoutSets.where('date').belowOrEqual(selectedDate).reverse().filter(s => s.isCompleted).limit(150).toArray(),
    [selectedDate]
  );

  // Top 6 most recently logged exercises for 1-tap adding
  const recentExercises = useMemo(() => {
    if (!exercises || !recentSets) return [];
    const exMap = new Map(exercises.map((e) => [e.id, e]));
    const seen = new Set<string>();
    const list: Exercise[] = [];
    for (const s of recentSets) {
      if (seen.has(s.exerciseId)) continue;
      const ex = exMap.get(s.exerciseId);
      if (ex && !ex.favorite) {
        seen.add(s.exerciseId);
        list.push(ex);
        if (list.length >= 6) break;
      }
    }
    return list;
  }, [exercises, recentSets]);

  const filteredExercises = exercises
    ?.filter((ex) => {
      const matchesSearch = searchQuery
        ? ex.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          ex.categoryName.toLowerCase().includes(searchQuery.toLowerCase())
        : true;
      const matchesCat = selectedCategory ? ex.categoryId === selectedCategory.id : true;
      return matchesSearch && matchesCat;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 pb-28 animate-fade-in">
      <h1 className="page-title">Add exercise</h1>
      <p className="text-sm text-zinc-400 mb-4">Logging for {logDateLabel(selectedDate)}</p>
      {/* Top Navigation */}
      <div className="flex items-center justify-between mb-4 pb-3 border-b border-edge">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-edge hover:border-zinc-700 text-zinc-200 text-xs font-semibold transition"
        >
          <ArrowLeft className="w-4 h-4 text-zinc-400" />
          <span>{selectedCategory ? 'Categories' : 'Workout Log'}</span>
        </button>

        <button
          onClick={() => setIsCustomModalOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-edge hover:border-brand-500/50 text-zinc-200 text-xs font-semibold transition"
        >
          <Plus className="w-3.5 h-3.5 text-brand-400" />
          <span>New Exercise</span>
        </button>
      </div>

      {/* Global Search */}
      <div className="relative mb-5">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
        <input
          type="text"
          placeholder="Search exercises (e.g. Bench Press, Plank, Pull Up)..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-surface border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 pl-10 pr-16 py-2.5 rounded-lg text-sm outline-none transition"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery('')}
            className="absolute right-2.5 top-2 text-zinc-400 hover:text-zinc-100 text-xs font-medium bg-card px-2 py-1 rounded-md"
          >
            Clear
          </button>
        )}
      </div>

      {/* STEP 1: RECENT + CATEGORIES */}
      {!selectedCategory && !searchQuery ? (
        <div className="space-y-6">
          {[
            { label: 'Favorites', Icon: Star, items: favorites },
            { label: 'Recent', Icon: Clock, items: recentExercises },
          ].map(({ label, Icon, items }) => items.length > 0 && (
            <div key={label}>
              <div className="flex items-center gap-1.5 mb-2.5 px-0.5">
                <Icon className="w-3.5 h-3.5 text-brand-500" />
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {label}
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                {items.map((ex) => (
                  <button
                    key={ex.id}
                    onClick={() => onSelectExercise(ex)}
                    className="px-3 py-2 min-h-11 rounded-xl bg-card border border-edge hover:border-brand-500/50 text-xs font-medium text-zinc-200 hover:text-brand-400 flex items-center gap-1.5 transition"
                  >
                    <Plus className="w-3.5 h-3.5 text-brand-400 shrink-0" />
                    <span>{ex.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div>
            <div className="flex items-center justify-between mb-2.5 px-0.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Muscle Groups
              </h2>
              <span className="text-[11px] text-zinc-500 font-mono">
                {categories?.length || 0}
              </span>
            </div>

            <div className="space-y-2">
              {categories?.map((cat) => {
                const exCount =
                  exercises?.filter((e) => e.categoryId === cat.id).length || 0;
                const badgeStyle = getCategoryBadgeStyle(cat.name, cat.id);
                return (
                  <button
                    key={cat.id}
                    onClick={() => onSelectCategory(cat)}
                    className="w-full text-left bg-surface border border-edge hover:border-zinc-700 rounded-xl p-3.5 flex items-center justify-between transition group"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-10 h-10 rounded-lg border flex items-center justify-center ${badgeStyle}`}
                      >
                        <CategoryIcon
                          categoryName={cat.name}
                          categoryId={cat.id}
                          size="md"
                        />
                      </div>
                      <div>
                        <div className="font-semibold text-zinc-100 text-sm group-hover:text-brand-400 transition">
                          {cat.name}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          {exCount} {exCount === 1 ? 'exercise' : 'exercises'}
                        </div>
                      </div>
                    </div>

                    <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-zinc-300 transition" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* STEP 2: EXERCISES LIST */
        <div>
          <div className="mb-3 px-0.5">
            <h2 className="text-base font-bold text-zinc-100">
              {selectedCategory ? selectedCategory.name : 'Search Results'}
            </h2>
          </div>

          <div className="space-y-2">
            {filteredExercises && filteredExercises.length > 0 ? (
              filteredExercises.map((ex) => {
                const badgeStyle = getCategoryBadgeStyle(ex.categoryName, ex.categoryId);
                const type = trackingTypeOf(ex);
                const typeMeta = trackingTypeMeta(type);

                return (
                  <button
                    key={ex.id}
                    onClick={() => onSelectExercise(ex)}
                    className="w-full text-left bg-surface border border-edge hover:border-brand-500/50 rounded-xl p-3.5 flex items-center justify-between transition group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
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
                        <div className="font-semibold text-zinc-100 text-sm group-hover:text-brand-400 transition truncate">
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
                    </div>

                    <div className="w-8 h-8 rounded-lg bg-card border border-edge group-hover:bg-brand-500 group-hover:border-brand-500 text-zinc-400 group-hover:text-zinc-950 flex items-center justify-center transition shrink-0">
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="text-center py-10 bg-surface border border-edge rounded-xl">
                <p className="text-zinc-400 text-sm mb-3">
                  No exercises found matching “{searchQuery}”
                </p>
                <button
                  onClick={() => setIsCustomModalOpen(true)}
                  className="px-4 py-2 bg-brand-500 hover:bg-brand-400 text-zinc-950 rounded-lg text-xs font-semibold transition"
                >
                  Create “{searchQuery}”
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Unified Create Modal (pre-fills searchQuery & selectedCategory!) */}
      {isCustomModalOpen && (
        <ExerciseFormModal
          initialName={searchQuery}
          initialCategoryId={selectedCategory?.id}
          weightUnit={weightUnit}
          onClose={() => setIsCustomModalOpen(false)}
          onSaved={(newEx) => onSelectExercise(newEx)}
        />
      )}
    </div>
  );
};
