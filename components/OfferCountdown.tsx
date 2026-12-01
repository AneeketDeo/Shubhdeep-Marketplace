'use client';

import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';

function getSecondsUntilMidnight(): number {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return Math.max(60, Math.floor((midnight.getTime() - now.getTime()) / 1000));
}

function formatParts(totalSeconds: number) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return {
    hh: String(hrs).padStart(2, '0'),
    mm: String(mins).padStart(2, '0'),
    ss: String(secs).padStart(2, '0'),
  };
}

export function OfferCountdown() {
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    setRemaining(getSecondsUntilMidnight());
    const id = setInterval(() => {
      setRemaining((prev) => {
        if (prev === null || prev <= 1) {
          return getSecondsUntilMidnight();
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const parts = remaining === null ? { hh: '06', mm: '45', ss: '00' } : formatParts(remaining);

  return (
    <div className="inline-flex items-center gap-2.5 bg-surface-warm border border-amber-200 rounded-xl px-4 py-2 shadow-sm">
      <div className="flex items-center gap-1.5 text-amber-ink font-semibold text-xs uppercase tracking-wider">
        <Timer className="h-4 w-4 text-amber-600" />
        <span>Offer Closes In</span>
      </div>
      <div className="flex items-center gap-1 font-mono font-bold text-sm text-navy-ink tabular-nums">
        <span className="bg-primary-deep text-white px-2 py-1 rounded-md min-w-[30px] text-center">
          {parts.hh}
        </span>
        <span className="text-amber-700 font-bold">:</span>
        <span className="bg-primary-deep text-white px-2 py-1 rounded-md min-w-[30px] text-center">
          {parts.mm}
        </span>
        <span className="text-amber-700 font-bold">:</span>
        <span className="bg-amber-gold text-amber-ink px-2 py-1 rounded-md min-w-[30px] text-center">
          {parts.ss}
        </span>
      </div>
    </div>
  );
}
