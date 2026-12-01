import { Star } from 'lucide-react';

type StarRatingProps = {
  rating: number;
  count?: number;
  size?: 'sm' | 'md';
  showCount?: boolean;
};

export function StarRating({
  rating,
  count,
  size = 'sm',
  showCount = true,
}: StarRatingProps) {
  const clamped = Math.min(5, Math.max(0, Number(rating || 0)));
  const fullStars = Math.floor(clamped);
  const hasHalf = clamped - fullStars >= 0.4;
  const iconSize = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';

  return (
    <div className="inline-flex items-center gap-1.5" aria-label={`Rated ${clamped.toFixed(1)} out of 5`}>
      <div className="flex items-center gap-0.5 text-amber-500">
        {Array.from({ length: 5 }).map((_, idx) => {
          const filled = idx < fullStars || (idx === fullStars && hasHalf);
          return (
            <Star
              key={idx}
              className={`${iconSize} ${
                filled ? 'fill-amber-400 text-amber-500' : 'fill-gray-100 text-gray-300'
              }`}
            />
          );
        })}
      </div>
      <span className="text-xs font-semibold text-gray-800 tabular-nums">
        {clamped.toFixed(1)}
      </span>
      {showCount && typeof count === 'number' && (
        <span className="text-xs text-gray-500 tabular-nums">({count})</span>
      )}
    </div>
  );
}
