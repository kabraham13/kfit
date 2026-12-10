import React from 'react';
import { HeartPulse, Timer, Dumbbell } from 'lucide-react';

interface CategoryIconProps {
  categoryName?: string;
  categoryId?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

function getCategoryMonogram(categoryName: string, categoryId: string): string | null {
  const key = `${categoryName} ${categoryId}`.toLowerCase();
  if (key.includes('chest')) return 'CH';
  if (key.includes('back')) return 'BK';
  if (key.includes('leg')) return 'LG';
  if (key.includes('shoulder')) return 'SH';
  if (key.includes('bicep')) return 'BI';
  if (key.includes('tricep')) return 'TR';
  if (key.includes('bodyweight')) return 'BW';
  if (key.includes('core') || key.includes('abs')) return 'CR';
  if (key.includes('cardio')) return null;
  if (key.includes('timed')) return null;
  const trimmed = categoryName.trim();
  if (trimmed.length >= 2) return trimmed.slice(0, 2).toUpperCase();
  return null;
}

/**
 * Clean, understated category mark: crisp 2-letter typographic monograms for
 * muscle groups and dedicated icons for Cardio / Timed / Fallback.
 */
export const CategoryIcon: React.FC<CategoryIconProps> = ({
  categoryName = '',
  categoryId = '',
  className = '',
  size = 'md',
}) => {
  const key = `${categoryName} ${categoryId}`.toLowerCase();

  const iconSizes = {
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
    lg: 'w-5 h-5',
  };

  const textSizes = {
    sm: 'text-[10px]',
    md: 'text-[11px]',
    lg: 'text-xs',
  };

  if (key.includes('cardio')) {
    return <HeartPulse className={`${iconSizes[size]} ${className}`} />;
  }
  if (key.includes('timed')) {
    return <Timer className={`${iconSizes[size]} ${className}`} />;
  }

  const mono = getCategoryMonogram(categoryName, categoryId);
  if (mono) {
    return (
      <span
        className={`font-mono font-bold tracking-tight leading-none select-none ${textSizes[size]} ${className}`}
        aria-hidden="true"
      >
        {mono}
      </span>
    );
  }

  return <Dumbbell className={`${iconSizes[size]} ${className}`} />;
};

/**
 * Subtle, restrained badge surface. Avoids loud neon rainbow fills in favor of
 * a cohesive dark surface with understated semantic text accents.
 */
export const getCategoryBadgeStyle = (categoryName: string = '', categoryId: string = '') => {
  const key = `${categoryName} ${categoryId}`.toLowerCase();

  if (key.includes('cardio')) {
    return 'bg-card border-edge text-rose-400';
  }
  if (key.includes('bodyweight') || key.includes('abs') || key.includes('core')) {
    return 'bg-card border-edge text-brand-400';
  }
  return 'bg-card border-edge text-zinc-300';
};
