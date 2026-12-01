import React, { useEffect, useMemo, useState } from 'react';
import { DERIV_SYMBOLS } from '../lib/derivSymbols';
import { MarketRegime, ConnectionState } from '../types/trading';
import {
  TrendingUp,
  TrendingDown,
  Activity,
  Compass,
  Zap,
  ChevronDown,
  BarChart3,
  Search,
  X,
  Check,
} from 'lucide-react';
import { DataFreshnessBadge, FreshnessStatus } from './ui/DataFreshnessBadge';

interface LivePriceHeaderProps {
  selectedSymbol: string;
  onSymbolChange: (sym: string) => void;
  currentPrice: number;
  prevPrice: number;
  regime: MarketRegime;
  volatility: number | null | undefined;
  decimals?: number;
  onOpenMarketMatrix?: () => void;
  connectionState?: ConnectionState;
  lastTickAt?: number | null;
  asireEnabled?: boolean;
}

const SYMBOL_GROUPS: { key: string; label: string; match: (submarket: string, symbol: string) => boolean }[] = [
  {
    key: '1s',
    label: 'Volatility (1s)',
    match: (_sub, sym) => sym.startsWith('1HZ'),
  },
  {
    key: 'vol',
    label: 'Volatility Indices',
    match: (sub, sym) => sub === 'random_index' && !sym.startsWith('1HZ'),
  },
  {
    key: 'step_crash',
    label: 'Step, Boom & Crash',
    match: (sub) => sub === 'step_index' || sub === 'crash_boom',
  },
  {
    key: 'forex',
    label: 'Major Forex',
    match: (sub) => sub === 'major_pairs',
  },
];

export const LivePriceHeader: React.FC<LivePriceHeaderProps> = ({
  selectedSymbol,
  onSymbolChange,
  currentPrice,
  prevPrice,
  regime,
  volatility,
  decimals = 3,
  onOpenMarketMatrix,
  connectionState = 'ONLINE',
  lastTickAt = null,
  asireEnabled,
}) => {
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!currentPrice || !prevPrice || currentPrice === prevPrice) return;
    setPriceFlash(currentPrice > prevPrice ? 'up' : 'down');
    const timer = setTimeout(() => setPriceFlash(null), 420);
    return () => clearTimeout(timer);
  }, [currentPrice, prevPrice]);

  useEffect(() => {
    if (!isPickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPickerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPickerOpen]);

  const activeSymbolObj =
    DERIV_SYMBOLS.find((s) => s.symbol === selectedSymbol) || DERIV_SYMBOLS[0];

  const hasValidPrices = currentPrice > 0 && prevPrice > 0;
  const priceDiff = hasValidPrices ? currentPrice - prevPrice : 0;
  const pricePct = hasValidPrices && prevPrice > 0 ? (priceDiff / prevPrice) * 100 : 0;
  const isUp = priceDiff >= 0;

  const ageMs = lastTickAt ? Date.now() - lastTickAt : null;
  const freshness: FreshnessStatus =
    connectionState === 'OFFLINE'
      ? 'OFFLINE'
      : connectionState === 'CONNECTING' || connectionState === 'RECONNECTING'
        ? 'UPDATING'
        : currentPrice <= 0
          ? 'UPDATING'
          : ageMs !== null && ageMs > 15_000
            ? 'STALE'
            : ageMs !== null && ageMs > 5_000
              ? 'DELAYED'
              : 'LIVE';

  const regimeMeta = useMemo(() => {
    switch (regime?.type) {
      case 'STRONG_UPTREND':
        return {
          label: 'Strong Uptrend',
          color: 'text-emerald-400',
          Icon: TrendingUp,
        };
      case 'UPTREND':
        return {
          label: 'Uptrend',
          color: 'text-emerald-400',
          Icon: TrendingUp,
        };
      case 'STRONG_DOWNTREND':
        return {
          label: 'Strong Downtrend',
          color: 'text-rose-400',
          Icon: TrendingDown,
        };
      case 'DOWNTREND':
        return {
          label: 'Downtrend',
          color: 'text-rose-400',
          Icon: TrendingDown,
        };
      case 'HIGH_VOLATILITY':
        return {
          label: 'High Volatility',
          color: 'text-amber-400',
          Icon: Zap,
        };
      case 'CONSOLIDATION':
      case 'SIDEWAYS':
        return {
          label: 'Consolidation',
          color: 'text-indigo-400',
          Icon: Activity,
        };
      case 'INSUFFICIENT_DATA':
        return {
          label: 'Warming Up',
          color: 'text-theme-muted',
          Icon: Compass,
        };
      default:
        return {
          label: 'Equilibrium',
          color: 'text-theme-secondary',
          Icon: Compass,
        };
    }
  }, [regime?.type]);

  const groupedSymbols = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = DERIV_SYMBOLS.filter((s) => {
      if (!q) return true;
      return (
        s.symbol.toLowerCase().includes(q) ||
        s.displayName.toLowerCase().includes(q) ||
        s.submarket.toLowerCase().includes(q)
      );
    });
    return SYMBOL_GROUPS.map((group) => ({
      ...group,
      items: filtered.filter((s) => group.match(s.submarket, s.symbol)),
    })).filter((g) => g.items.length > 0);
  }, [search]);

  const RegimeIcon = regimeMeta.Icon;
  const hasVolatility = typeof volatility === 'number' && Number.isFinite(volatility) && volatility > 0;

  return (
    <>
      <section
        aria-label="Active Market Summary"
        className="w-full flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3 surface-card border border-theme rounded-2xl shadow-sm"
      >
        {/* Left: Searchable Symbol Trigger & Markets Jump */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setIsPickerOpen(true)}
            className="min-h-[44px] flex items-center gap-2.5 px-3 py-1.5 rounded-xl surface-muted border border-theme hover:border-cyan-500/60 transition-colors text-left cursor-pointer"
            aria-label={`Change trading symbol, currently ${activeSymbolObj.displayName}`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-mono font-bold text-xs sm:text-sm text-theme-primary">
                  {activeSymbolObj.symbol}
                </span>
                <span className="hidden sm:inline text-xs text-theme-secondary truncate max-w-[180px]">
                  · {activeSymbolObj.displayName}
                </span>
              </div>
              <div className="text-[10px] text-theme-muted sm:hidden truncate max-w-[130px]">
                {activeSymbolObj.displayName}
              </div>
            </div>
            <ChevronDown className="w-4 h-4 text-theme-muted shrink-0" />
          </button>

          {onOpenMarketMatrix && (
            <button
              type="button"
              onClick={onOpenMarketMatrix}
              className="hidden md:flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold surface-muted border border-theme hover:border-cyan-500/50 text-cyan-400 transition-colors cursor-pointer"
              title="Open ASIRE Multi-Symbol Scanner & Performance Matrix"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Markets</span>
              {typeof asireEnabled === 'boolean' && (
                <span className="font-mono text-[10px] text-theme-muted">
                  · {asireEnabled ? 'ASIRE' : 'Manual'}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right: Spot Price, Delta, Freshness, Regime & Volatility */}
        <div className="flex items-center gap-4 sm:gap-6 ml-auto">
          <div className="text-right">
            <div className="flex items-center justify-end gap-2">
              <DataFreshnessBadge status={freshness} ageMs={ageMs} compact />
            </div>
            <div className="flex items-baseline justify-end gap-2">
              <span
                className={`font-mono text-lg sm:text-2xl font-extrabold tracking-tight tabular-nums transition-colors ${
                  priceFlash === 'up'
                    ? 'text-emerald-400'
                    : priceFlash === 'down'
                      ? 'text-rose-400'
                      : 'text-theme-primary'
                }`}
              >
                {currentPrice > 0 ? currentPrice.toFixed(decimals) : '--'}
              </span>
              {hasValidPrices && priceDiff !== 0 && (
                <span
                  className={`hidden sm:inline font-mono text-[11px] font-semibold tabular-nums ${
                    isUp ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {isUp ? '+' : ''}
                  {priceDiff.toFixed(decimals)} ({isUp ? '+' : ''}
                  {pricePct.toFixed(3)}%)
                </span>
              )}
            </div>
          </div>

          {/* Inline Regime (no pill box) */}
          <div className="hidden md:flex flex-col items-start">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-theme-muted">
              Regime
            </span>
            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${regimeMeta.color}`}>
              <RegimeIcon className="w-3.5 h-3.5" />
              <span>{regimeMeta.label}</span>
            </span>
          </div>

          {/* Realized Volatility */}
          <div className="hidden lg:flex flex-col items-start">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-theme-muted">
              Volatility
            </span>
            <span className="font-mono text-xs font-semibold text-theme-primary tabular-nums">
              {hasVolatility ? `${(volatility! * 100).toFixed(3)}%` : '--'}
            </span>
          </div>
        </div>
      </section>

      {/* Responsive Searchable Symbol Picker Sheet / Modal */}
      {isPickerOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center sm:p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Select trading symbol"
          onClick={() => setIsPickerOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[82dvh] flex flex-col rounded-t-2xl sm:rounded-2xl surface-card border border-theme shadow-2xl overflow-hidden animate-slide-up pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-theme">
              <h3 className="text-sm font-bold text-theme-primary">Select Market Symbol</h3>
              <button
                type="button"
                onClick={() => setIsPickerOpen(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-theme-secondary hover:surface-elevated cursor-pointer"
                aria-label="Close symbol picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-theme surface-muted">
              <div className="relative">
                <Search className="w-4 h-4 text-theme-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search index or pair (e.g. 1HZ10V, R_25, EUR/USD)..."
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl surface-card border border-theme text-xs text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-cyan-500/60"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {groupedSymbols.length === 0 ? (
                <div className="py-8 text-center text-xs text-theme-secondary">
                  No matching instruments found.
                </div>
              ) : (
                groupedSymbols.map((group) => (
                  <div key={group.key} className="space-y-1.5">
                    <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-theme-muted">
                      {group.label}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {group.items.map((sym) => {
                        const active = sym.symbol === selectedSymbol;
                        return (
                          <button
                            key={sym.symbol}
                            type="button"
                            onClick={() => {
                              onSymbolChange(sym.symbol);
                              setIsPickerOpen(false);
                              setSearch('');
                            }}
                            className={`min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              active
                                ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-400'
                                : 'surface-muted border-theme hover:surface-elevated text-theme-primary'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-bold">{sym.symbol}</div>
                              <div className="text-[11px] text-theme-secondary truncate">
                                {sym.displayName}
                              </div>
                            </div>
                            {active && <Check className="w-4 h-4 text-cyan-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
