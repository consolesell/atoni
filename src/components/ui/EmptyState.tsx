import React from 'react';
import { LucideIcon, Inbox } from 'lucide-react';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon = Inbox,
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center border border-dashed border-theme rounded-xl surface-muted ${
        compact ? 'px-4 py-5' : 'px-6 py-9'
      } ${className}`}
    >
      <div className="w-10 h-10 rounded-lg surface-elevated border border-theme flex items-center justify-center mb-3 text-theme-secondary">
        <Icon className="w-5 h-5" />
      </div>
      <h4 className="text-sm font-semibold text-theme-primary">{title}</h4>
      <p className="text-xs text-theme-secondary mt-1 max-w-sm leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-3.5 min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold border border-theme surface-card hover:surface-elevated text-theme-primary transition-colors cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
