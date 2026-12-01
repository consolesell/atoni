import React from 'react';
import { Cpu, Sparkles } from 'lucide-react';

export const BlackboxSkeleton: React.FC = () => {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 surface-card border border-theme rounded-2xl">
      {/* Top Banner Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 surface-muted rounded-xl border border-theme">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-950/40 border border-cyan-800/40 flex items-center justify-center">
            <Cpu className="w-5 h-5 text-cyan-400/70" />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="h-4 w-44 skeleton-shimmer rounded" />
            <div className="h-3 w-64 skeleton-shimmer rounded" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-28 skeleton-shimmer rounded-lg" />
          <div className="h-8 w-24 skeleton-shimmer rounded-lg" />
        </div>
      </div>

      {/* 3D Holographic Canvas Placeholder */}
      <div className="relative h-72 sm:h-96 w-full rounded-2xl surface-muted border border-theme overflow-hidden flex flex-col items-center justify-center text-center p-6">
        <div className="relative z-10 flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full border-2 border-cyan-500/40 border-t-cyan-400 animate-spin flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-cyan-400" />
          </div>
          <p className="text-xs font-mono font-bold text-theme-primary">
            Initializing 3D Phase-Space Attractor Manifolds...
          </p>
          <span className="text-[10px] font-mono text-theme-muted">
            WebGL context loading in background
          </span>
        </div>
      </div>

      {/* Control Strip Skeletons */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-28 surface-muted rounded-xl border border-theme p-4 flex flex-col gap-2">
          <div className="h-3 w-24 skeleton-shimmer rounded" />
          <div className="h-6 w-36 skeleton-shimmer rounded mt-auto" />
        </div>
        <div className="h-28 surface-muted rounded-xl border border-theme p-4 flex flex-col gap-2">
          <div className="h-3 w-28 skeleton-shimmer rounded" />
          <div className="h-6 w-32 skeleton-shimmer rounded mt-auto" />
        </div>
        <div className="h-28 surface-muted rounded-xl border border-theme p-4 flex flex-col gap-2">
          <div className="h-3 w-20 skeleton-shimmer rounded" />
          <div className="h-6 w-28 skeleton-shimmer rounded mt-auto" />
        </div>
      </div>
    </div>
  );
};
