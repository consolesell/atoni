import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Activity,
  BarChart3,
  Globe,
  Bot,
  Box,
  Settings,
  Bell,
  Maximize2,
  RefreshCw,
  ArrowRight,
  Command,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { DERIV_SYMBOLS } from '../lib/derivSymbols';
import { SettingsCategory } from './SettingsDrawer';

export interface CommandPaletteAction {
  id: string;
  label: string;
  subtitle: string;
  group: 'Navigation' | 'Markets' | 'Workspace' | 'Settings';
  keywords?: string;
  onExecute: () => void;
  icon: React.ElementType;
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: 'terminal' | 'analytics' | 'copilot' | 'markets' | 'blackbox';
  onTabChange: (tab: 'terminal' | 'analytics' | 'copilot' | 'markets' | 'blackbox') => void;
  selectedSymbol: string;
  onSymbolChange: (symbol: string) => void;
  onOpenSettings: (category?: SettingsCategory) => void;
  onOpenActivityCenter: () => void;
  onOpenAlerts: () => void;
  onOpenFullscreen: () => void;
  onRefreshMarket: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  activeTab,
  onTabChange,
  selectedSymbol,
  onSymbolChange,
  onOpenSettings,
  onOpenActivityCenter,
  onOpenAlerts,
  onOpenFullscreen,
  onRefreshMarket,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo<CommandPaletteAction[]>(() => {
    const navActions: CommandPaletteAction[] = [
      {
        id: 'nav-terminal',
        label: 'Go to Terminal',
        subtitle: activeTab === 'terminal' ? 'Currently active' : 'Chart, execution, positions & autonomy',
        group: 'Navigation',
        keywords: 'trade chart execution terminal',
        icon: Activity,
        onExecute: () => onTabChange('terminal'),
      },
      {
        id: 'nav-analytics',
        label: 'Go to Analytics',
        subtitle: 'Performance ledger, P/L telemetry, indicators & strategy review',
        group: 'Navigation',
        keywords: 'analytics pnl stats indicators history',
        icon: BarChart3,
        onExecute: () => onTabChange('analytics'),
      },
      {
        id: 'nav-markets',
        label: 'Go to Markets (ASIRE)',
        subtitle: 'Multi-symbol scanner, suitability vs eligibility & cooldowns',
        group: 'Navigation',
        keywords: 'markets scanner asire symbol rotation matrix',
        icon: Globe,
        onExecute: () => onTabChange('markets'),
      },
      {
        id: 'nav-copilot',
        label: 'Go to Copilot',
        subtitle: 'AI advisor, structured prompts & conversational tools',
        group: 'Navigation',
        keywords: 'ai chat copilot gemini',
        icon: Bot,
        onExecute: () => onTabChange('copilot'),
      },
      {
        id: 'nav-blackbox',
        label: 'Go to Blackbox',
        subtitle: 'Autonomous telemetry, multi-agent brain & spatial analytics',
        group: 'Navigation',
        keywords: 'blackbox 3d spatial agents telemetry',
        icon: Box,
        onExecute: () => onTabChange('blackbox'),
      },
    ];

    const workspaceActions: CommandPaletteAction[] = [
      {
        id: 'ws-activity',
        label: 'Open Activity Center',
        subtitle: 'Unified execution log, autonomy decisions, safeguards & alerts',
        group: 'Workspace',
        keywords: 'logs audit history activity alerts events',
        icon: ShieldAlert,
        onExecute: onOpenActivityCenter,
      },
      {
        id: 'ws-alerts',
        label: 'Manage Alert Rules',
        subtitle: 'Configure price, RSI, regime & daily risk threshold alerts',
        group: 'Workspace',
        keywords: 'alerts bell notifications rules',
        icon: Bell,
        onExecute: onOpenAlerts,
      },
      {
        id: 'ws-fullscreen',
        label: 'Fullscreen Terminal',
        subtitle: 'Focused distraction-free chart and trade panel',
        group: 'Workspace',
        keywords: 'fullscreen expand focus',
        icon: Maximize2,
        onExecute: onOpenFullscreen,
      },
      {
        id: 'ws-refresh',
        label: 'Refresh Market Feed',
        subtitle: `Resync live ticks & candles for ${selectedSymbol}`,
        group: 'Workspace',
        keywords: 'refresh sync reload market feed',
        icon: RefreshCw,
        onExecute: onRefreshMarket,
      },
    ];

    const settingsActions: CommandPaletteAction[] = [
      {
        id: 'set-general',
        label: 'Settings: General & Defaults',
        subtitle: 'Default symbol, stake, duration and refresh cadence',
        group: 'Settings',
        keywords: 'settings general defaults',
        icon: Settings,
        onExecute: () => onOpenSettings('general'),
      },
      {
        id: 'set-risk',
        label: 'Settings: Risk & Protection',
        subtitle: 'Daily loss cap, sizing mode, trailing stop & early exit',
        group: 'Settings',
        keywords: 'settings risk kelly stop loss early exit',
        icon: Settings,
        onExecute: () => onOpenSettings('risk'),
      },
      {
        id: 'set-autonomy',
        label: 'Settings: Autonomy & Intelligence',
        subtitle: 'SBAgent autonomy, ASIRE symbol rotation & strategy rules',
        group: 'Settings',
        keywords: 'settings autonomy sbagent asire',
        icon: Settings,
        onExecute: () => onOpenSettings('sbagent'),
      },
      {
        id: 'set-appearance',
        label: 'Settings: Chart & Appearance',
        subtitle: '6 themes, accent colors, density & reduced motion',
        group: 'Settings',
        keywords: 'settings theme light dark neon appearance motion',
        icon: Settings,
        onExecute: () => onOpenSettings('theme'),
      },
      {
        id: 'set-voice',
        label: 'Settings: Voice & Feedback',
        subtitle: 'Haptics, TTS voice engine, volume & sound alerts',
        group: 'Settings',
        keywords: 'settings voice audio sound haptics',
        icon: Settings,
        onExecute: () => onOpenSettings('voice'),
      },
    ];

    const marketActions: CommandPaletteAction[] = DERIV_SYMBOLS.map((sym) => ({
      id: `sym-${sym.symbol}`,
      label: `${sym.symbol} — ${sym.displayName}`,
      subtitle:
        sym.symbol === selectedSymbol
          ? 'Active chart symbol'
          : `${sym.market.replace('_', ' ')} · ${sym.decimals} decimals`,
      group: 'Markets',
      keywords: `${sym.symbol} ${sym.displayName} ${sym.market} ${sym.submarket}`,
      icon: TrendingUp,
      onExecute: () => {
        onSymbolChange(sym.symbol);
        if (activeTab !== 'terminal') onTabChange('terminal');
      },
    }));

    return [...navActions, ...workspaceActions, ...settingsActions, ...marketActions];
  }, [
    activeTab,
    onOpenActivityCenter,
    onOpenAlerts,
    onOpenFullscreen,
    onOpenSettings,
    onRefreshMarket,
    onSymbolChange,
    onTabChange,
    selectedSymbol,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 14);
    return actions.filter((a) => {
      const hay = `${a.label} ${a.subtitle} ${a.group} ${a.keywords || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [actions, query]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (filtered.length ? (idx + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => (filtered.length ? (idx - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onExecute();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, filtered, activeIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-start justify-center pt-[10vh] sm:pt-[14vh] px-3 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl surface-card border border-theme shadow-2xl overflow-hidden animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search header */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-theme">
          <Search className="w-4 h-4 text-theme-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view, symbol (e.g. R_25), action, or setting..."
            className="w-full bg-transparent text-sm text-theme-primary placeholder:text-theme-muted focus:outline-none"
            aria-label="Search commands, symbols, and settings"
          />
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-theme-secondary hover:surface-elevated transition-colors cursor-pointer"
            aria-label="Close command palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-theme/50 p-1.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-theme-secondary">
              No matching commands or symbols for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.onExecute();
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-left transition-colors cursor-pointer ${
                    isSelected ? 'surface-elevated' : 'hover:surface-elevated/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg surface-muted border border-theme flex items-center justify-center shrink-0 text-cyan-400">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-theme-primary truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-theme-secondary truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-medium text-theme-muted uppercase tracking-wider">
                      {item.group}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-theme-muted" />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer hint */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-theme surface-muted text-[11px] text-theme-muted">
          <span className="inline-flex items-center gap-1.5">
            <Command className="w-3 h-3" />
            <span>Up/Down to navigate · Enter to run</span>
          </span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
};
