import { Activity, Dumbbell, HeartPulse, Timer } from 'lucide-react';

interface CategoryIconProps {
  categoryName?: string;
  categoryId?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

// Small, single-stroke muscle studies for the exercise index.
const musclePaths = {
  chest: 'M3 7l5-3 4 2 4-2 5 3-1 8-5 2-3-2-3 2-5-2z M12 6v9',
  back: 'M3 5l5-1 4 3 4-3 5 1-2 8-4 7H9l-4-7z M12 7v10 M6 8l3 3m9-3-3 3',
  shoulder: 'M3 17l2-7q3-6 7-6t7 6l2 7-4 1-2-6H9l-2 6z M8 6l1 6m7-6-1 6',
  bicep: 'M3 17l3-9 2-4 4 1 1 3-3 1-1 4q5-4 9-1 4 2 2 6-5 4-13 2z',
  tricep: 'M8 3q6-1 8 4l3 9-2 5-4-1-1-5-5-5z M11 7l4 7',
  leg: 'M8 3h7l-1 7 3 3-4 7H8l4-7-5-4z',
  core: 'M5 4l4 1h6l4-1-2 9-1 6-4 2-4-2-1-6z M12 6v12 M9 10h6m-6 4h6',
};

export function CategoryIcon({ categoryName = '', categoryId = '', className = '', size = 'md' }: CategoryIconProps) {
  const key = `${categoryId} ${categoryName}`.toLowerCase();
  const dimensions = { sm: 15, md: 19, lg: 23 }[size];
  const props = { width: dimensions, height: dimensions, className, 'aria-hidden': true } as const;
  const muscle = Object.entries(musclePaths).find(([name]) => key.includes(name));
  if (muscle) {
    return <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={muscle[1]} /></svg>;
  }
  const Icon = key.includes('cardio') ? HeartPulse : key.includes('timed') ? Timer : key.includes('bodyweight') ? Activity : Dumbbell;
  return <Icon {...props} />;
}

export function getCategoryBadgeStyle(categoryName = '', categoryId = '') {
  const key = `${categoryId} ${categoryName}`.toLowerCase();
  if (key.includes('cardio')) return 'bg-[#382d28] border-[#544035] text-[#e6b697]';
  if (/back|leg|core|bodyweight/.test(key)) return 'bg-[#263532] border-[#394b46] text-[#a6cdc0]';
  return 'bg-[#323829] border-[#454c39] text-[#d1ddac]';
}
