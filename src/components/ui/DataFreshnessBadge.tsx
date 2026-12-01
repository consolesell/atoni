import React from 'react';
import { Wifi, WifiOff, Clock, AlertTriangle, CheckCircle2 } from 'lucide-react';

export type FreshnessStatus =
  | 'LIVE'
  | 'UPDATING'
  | 'DELAYED'
  | 'STALE'
  | 'OFFLINE'
  | 'UNAVAILABLE';

interface DataFreshnessBadgeProps {
  status: FreshnessStatus;
  latencyMs?: number | null;
  ageMs?: number | null;
  label?: string;
  compact?: boolean;
  className?: string;
}

function formatAge(ageMs?: number | null): string | null {
  if (typeof ageMs !== 'number' || !Number.isFinite(ageMs) || ageMs < 0) return null;
  if (ageMs < 1500) return 'now';
  const secs = Math.floor(ageMs / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  return `${mins}m`;
}

export const DataFreshnessBadge: React.FC<DataFreshnessBadgeProps> = ({
  status,
  latencyMs,
  ageMs,
  label,
  compact = false,
  className = '',
}) => {
  const ageText = formatAge(ageMs);
  const hasLatency = typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs > 0;

  const styleMap: Record<
    FreshnessStatus,
    { text: string; colorClass: string; dotClass: string; Icon: React.ElementType }
  > = {
    LIVE: {
      text: label || 'LIVE',
      colorClass: 'text-emerald-400',
      dotClass: 'bg-emerald-400',
      Icon: CheckCircle2,
    },
    UPDATING: {
      text: label || 'SYNCING',
      colorClass: 'text-cyan-400',
      dotClass: 'bg-cyan-400',
      Icon: Wifi,
    },
    DELAYED: {
      text: label || 'DELAYED',
      colorClass: 'text-amber-400',
      dotClass: 'bg-amber-400',
      Icon: Clock,
    },
    STALE: {
      text: label || 'STALE',
      colorClass: 'text-amber-400',
      dotClass: 'bg-amber-500',
      Icon: AlertTriangle,
    },
    OFFLINE: {
      text: label || 'OFFLINE',
      colorClass: 'text-rose-400',
      dotClass: 'bg-rose-500',
      Icon: WifiOff,
    },
    UNAVAILABLE: {
      text: label || 'UNAVAILABLE',
      colorClass: 'text-theme-muted',
      dotClass: 'bg-slate-500',
      Icon: WifiOff,
    },
  };

  const cfg = styleMap[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tabular-nums ${cfg.colorClass} ${className}`}
      title={
        hasLatency
          ? `${cfg.text} · Latency ${Math.round(latencyMs!)}ms${ageText ? ` · Age ${ageText}` : ''}`
          : cfg.text
      }
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dotClass}`} aria-hidden="true" />
      <span>{cfg.text}</span>
      {!compact && hasLatency && status === 'LIVE' && (
        <span className="text-theme-muted font-normal">{Math.round(latencyMs!)}ms</span>
      )}
      {!compact && ageText && (status === 'STALE' || status === 'DELAYED') && (
        <span className="text-theme-muted font-normal">({ageText})</span>
      )}
    </span>
  );
};
