import { TrendingUp } from 'lucide-react';
import type { TrackingType, WorkoutSet } from '../db';
import { parseLocalDate } from '../utils/date';
import { compareSessions } from '../utils/progress';

interface SetComparisonProps {
  date: string;
  sets: WorkoutSet[];
  previousSession: { date: string; sets: WorkoutSet[] } | null | undefined;
  trackingType: TrackingType;
  weightUnit: string;
  distanceUnit: 'miles' | 'km';
}

export function SetComparison({
  date,
  sets,
  previousSession,
  trackingType,
  weightUnit,
  distanceUnit,
}: SetComparisonProps) {
  if (!previousSession || previousSession.date >= date) return null;
  const comparisons = compareSessions(sets, previousSession.sets, trackingType, weightUnit, distanceUnit);
  if (!comparisons.length) return null;

  return (
    <section aria-label="Progress since last time" className="mb-4 rounded-xl border border-edge bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
          <TrendingUp aria-hidden="true" className="w-4 h-4 text-secondary" />
          Since last time
        </h3>
        <time dateTime={previousSession.date} className="text-xs text-zinc-400">
          {parseLocalDate(previousSession.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
        </time>
      </div>
      <dl className="space-y-1.5 text-xs">
        {comparisons.map(({ label, current, previous, change, direction }) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <dt className="text-zinc-400">{label}</dt>
            <dd className="font-semibold text-zinc-100">
              <span className="sr-only">Previously {previous}, now </span>
              {current}
              <span className="mx-1.5 text-zinc-500">·</span>
              <span className={direction === 'up' ? 'text-secondary' : 'text-zinc-400'}>{change}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
