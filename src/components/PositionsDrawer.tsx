import React, { useState, useEffect, useRef, useMemo } from 'react';
import { TradeRecord } from '../types/trading';
import {
  TrendingUp,
  TrendingDown,
  Clock,
  CheckCircle2,
  XCircle,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Search,
  Download,
  History,
  Activity,
} from 'lucide-react';
import { sound } from '../lib/soundEngine';
import { formatDurationLabel } from '../lib/adaptiveDurationEngine';
import { calculateTargetProfitAmount, calculateMinimumSaleValue } from '../lib/earlySellingEngine';
import { formatMoney, formatSignedMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';
import {
  getCanonicalTradeKey,
  isEarlySoldTrade,
  isSettledClosedResult,
  isWinningTrade,
} from '../lib/contractLifecycle';
import {
  calculateDerivRealtimePnL,
  aggregateOpenTradesPnL,
  formatPnL,
  formatPnLPercentage,
} from '../lib/derivPnL';
import { EmptyState } from './ui/EmptyState';

interface PositionsDrawerProps {
  openTrades: TradeRecord[];
  closedTrades: TradeRecord[];
  currentPrice: number;
  onEarlyExit: (tradeId: string) => void;
  onUpdateOpenContractTakeProfit?: (tradeId: string, takeProfitPercent: number) => void;
  onOpenCritiqueModal: (trade: TradeRecord) => void;
  decimals?: number;
  currency?: string;
  balance?: number;
}

type HistoryOutcomeFilter = 'ALL' | 'WIN' | 'LOSS' | 'EARLY_SOLD';
type HistoryDateFilter = 'ALL' | 'TODAY' | '7D';
type HistorySortMode = 'NEWEST' | 'BEST_PNL' | 'WORST_PNL';

const HISTORY_PAGE_SIZE = 20;

function formatRemainingCountdown(expiryMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.round((expiryMs - nowMs) / 1000));
  if (diffSec === 0) return 'Settling';
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins < 60) return `${mins}m ${secs.toString().padStart(2, '0')}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function getTradeTimestampMs(ts: string | number | undefined): number {
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

export const PositionsDrawer: React.FC<PositionsDrawerProps> = ({
  openTrades,
  closedTrades,
  currentPrice,
  onEarlyExit,
  onUpdateOpenContractTakeProfit,
  onOpenCritiqueModal,
  decimals = 3,
  currency = 'USD',
  balance,
}) => {
  const [activeTab, setActiveTab] = useState<'open' | 'history'>('open');
  const [expandedTradeId, setExpandedTradeId] = useState<string | null>(null);
  const [editingTpId, setEditingTpId] = useState<string | null>(null);
  const [editingTpValue, setEditingTpValue] = useState<string>('40');
  const [exitingTradeIds, setExitingTradeIds] = useState<Set<string>>(new Set());
  const [justSettledIds, setJustSettledIds] = useState<Set<string>>(new Set());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // History controls
  const [historyQuery, setHistoryQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<HistoryOutcomeFilter>('ALL');
  const [dateFilter, setDateFilter] = useState<HistoryDateFilter>('ALL');
  const [sortMode, setSortMode] = useState<HistorySortMode>('NEWEST');
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(HISTORY_PAGE_SIZE);

  const prevClosedCountRef = useRef(closedTrades.length);

  // Live 1s countdown ticker only while there are open positions with confirmed broker expiry
  const hasTimedOpenTrades = openTrades.some((t) => typeof t.brokerConfirmedExpiryMs === 'number');
  useEffect(() => {
    if (!hasTimedOpenTrades || activeTab !== 'open') return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasTimedOpenTrades, activeTab]);

  // Clear stale exiting flags once trade settles or leaves openTrades
  useEffect(() => {
    const openKeys = new Set(openTrades.map((t) => getCanonicalTradeKey(t) || t.id));
    setExitingTradeIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (openKeys.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [openTrades]);

  // Track newly closed trades to highlight recent settlements
  useEffect(() => {
    if (closedTrades.length > prevClosedCountRef.current) {
      const newlyAddedCount = closedTrades.length - prevClosedCountRef.current;
      const newlyAdded = closedTrades.slice(0, newlyAddedCount);
      const newIds = newlyAdded.map((t) => getCanonicalTradeKey(t) || t.id);

      setJustSettledIds((prev) => {
        const next = new Set(prev);
        newIds.forEach((id) => next.add(id));
        return next;
      });

      const timer = setTimeout(() => {
        setJustSettledIds((prev) => {
          const next = new Set(prev);
          newIds.forEach((id) => next.delete(id));
          return next;
        });
      }, 4500);

      prevClosedCountRef.current = closedTrades.length;
      return () => clearTimeout(timer);
    } else {
      prevClosedCountRef.current = closedTrades.length;
    }
  }, [closedTrades]);

  // Reset pagination when filters change
  useEffect(() => {
    setVisibleHistoryCount(HISTORY_PAGE_SIZE);
  }, [historyQuery, outcomeFilter, dateFilter, sortMode]);

  const handleEarlyExitClick = (tradeId: string) => {
    setExitingTradeIds((prev) => new Set(prev).add(tradeId));
    triggerHaptic('medium');
    sound.play('click');
    onEarlyExit(tradeId);
  };

  const toggleExpand = (id: string) => {
    setExpandedTradeId((prev) => (prev === id ? null : id));
    triggerHaptic('light');
    sound.play('click');
  };

  // Filtered & sorted history
  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const sevenDaysMs = now - 7 * 24 * 60 * 60 * 1000;

    const list = closedTrades.filter((trade) => {
      const tradeMs = getTradeTimestampMs(trade.timestamp);
      if (dateFilter === 'TODAY' && tradeMs < todayMs) return false;
      if (dateFilter === '7D' && tradeMs < sevenDaysMs) return false;

      if (outcomeFilter === 'WIN' && !isWinningTrade(trade)) return false;
      if (outcomeFilter === 'LOSS' && isWinningTrade(trade)) return false;
      if (outcomeFilter === 'EARLY_SOLD' && !isEarlySoldTrade(trade)) return false;

      if (q) {
        const haystack = [
          trade.symbol,
          trade.contract_id ? String(trade.contract_id) : '',
          trade.exitReason || '',
          trade.mode || '',
          trade.result || '',
          trade.decision || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortMode === 'NEWEST') {
      sorted.sort((a, b) => getTradeTimestampMs(b.timestamp) - getTradeTimestampMs(a.timestamp));
    } else if (sortMode === 'BEST_PNL') {
      sorted.sort((a, b) => (b.profit || 0) - (a.profit || 0));
    } else if (sortMode === 'WORST_PNL') {
      sorted.sort((a, b) => (a.profit || 0) - (b.profit || 0));
    }
    return sorted;
  }, [closedTrades, historyQuery, outcomeFilter, dateFilter, sortMode]);

  const visibleHistory = filteredHistory.slice(0, visibleHistoryCount);

  // Accurate ledger stats
  const overallSettled = closedTrades.filter((t) => isSettledClosedResult(t.result));
  const filteredSettled = filteredHistory.filter((t) => isSettledClosedResult(t.result));
  const ledgerSource =
    historyQuery || outcomeFilter !== 'ALL' || dateFilter !== 'ALL' ? filteredSettled : overallSettled;
  const wins = ledgerSource.filter((t) => isWinningTrade(t)).length;
  const total = ledgerSource.length;
  const winRate = total > 0 ? (wins / total) * 100 : 0;
  const netPnL = ledgerSource.reduce((sum, t) => sum + (t.profit || 0), 0);

  const handleExportCSV = () => {
    const header = [
      'Timestamp',
      'Symbol',
      'Direction',
      'ContractID',
      'Mode',
      'Stake',
      'EntryPrice',
      'ExitPrice',
      'Profit',
      'Result',
      'BrokerDuration',
      'SellReason',
      'SoldFor',
      'ExitReason',
    ];
    const escapeCell = (val: unknown) => {
      const str = String(val ?? '').replace(/"/g, '""');
      return `"${str}"`;
    };
    const rows = filteredHistory.map((t) => [
      new Date(t.timestamp).toISOString(),
      t.symbol,
      t.decision,
      t.contract_id ?? '',
      t.mode,
      t.amount,
      t.entryPrice,
      t.exitPrice ?? '',
      t.profit,
      t.result,
      formatDurationLabel(
        t.brokerConfirmedDuration ?? t.requestedDuration ?? t.duration,
        t.brokerConfirmedDurationUnit ?? t.requestedDurationUnit ?? t.durationUnit ?? 'minutes'
      ),
      t.sellReason ?? '',
      t.soldFor ?? '',
      t.exitReason ?? '',
    ]);
    const csv = [header.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sbatomic-history-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    triggerHaptic('light');
  };

  return (
    <div className="flex flex-col gap-3 p-3.5 sm:p-5 surface-card border border-theme rounded-2xl shadow-lg backdrop-blur-md">
      {/* Header with Active / History Segmented Tabs & Ledger Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-theme pb-3">
        <div className="flex items-center gap-1 surface-muted p-1 rounded-xl border border-theme" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'open'}
            onClick={() => {
              setActiveTab('open');
              triggerHaptic('light');
              sound.play('click');
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'open'
                ? 'bg-cyan-500 text-slate-950 shadow-sm'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Active</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                activeTab === 'open' ? 'bg-slate-950/20 text-slate-950' : 'surface-card text-theme-secondary'
              }`}
            >
              {openTrades.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => {
              setActiveTab('history');
              triggerHaptic('light');
              sound.play('click');
            }}
            className={`relative min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'history'
                ? 'bg-cyan-500 text-slate-950 shadow-sm'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                activeTab === 'history' ? 'bg-slate-950/20 text-slate-950' : 'surface-card text-theme-secondary'
              }`}
            >
              {closedTrades.length}
            </span>
            {justSettledIds.size > 0 && activeTab === 'open' && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" title="New contract settled" />
            )}
          </button>
        </div>

        {/* Summary Metrics */}
        {activeTab === 'open' ? (
          (() => {
            const openStats = aggregateOpenTradesPnL(openTrades, currentPrice);
            return (
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                <div className="flex items-center gap-1.5">
                  <span className="text-theme-muted">Unrealized:</span>
                  <span
                    className={`font-black ${
                      openStats.totalProfit > 0
                        ? 'text-emerald-400'
                        : openStats.totalProfit < 0
                        ? 'text-rose-400'
                        : 'text-theme-primary'
                    }`}
                  >
                    {formatPnL(openStats.totalProfit, currency)}{' '}
                    <span className="text-[10px] font-bold">
                      ({formatPnLPercentage(openStats.totalPercentage)})
                    </span>
                  </span>
                </div>
                {openTrades.length > 0 && (
                  <div className="hidden sm:flex items-center gap-1">
                    <span className="text-theme-muted">Resale:</span>
                    <span className="font-bold text-cyan-400">
                      {formatMoney(openStats.totalResaleValue, currency)}
                    </span>
                  </div>
                )}
                {typeof balance === 'number' && Number.isFinite(balance) && (
                  <div className="hidden md:flex items-center gap-1 pl-2 border-l border-theme">
                    <span className="text-theme-muted">Balance:</span>
                    <span className="font-bold text-theme-primary">{formatMoney(balance, currency)}</span>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            <div className="flex items-center gap-1">
              <span className="text-theme-muted">Settled:</span>
              <span className="font-bold text-theme-primary">{total}</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-theme-muted">Win Rate:</span>
              <span className={`font-bold ${winRate >= 50 ? 'text-emerald-400' : 'text-theme-primary'}`}>
                {winRate.toFixed(1)}%
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-theme-muted">Net P&L:</span>
              <span
                className={`font-black ${
                  netPnL > 0 ? 'text-emerald-400' : netPnL < 0 ? 'text-rose-400' : 'text-theme-primary'
                }`}
              >
                {formatSignedMoney(netPnL, currency)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Tab 1: Active Open Positions */}
      {activeTab === 'open' && (
        <div className="flex flex-col gap-2">
          {openTrades.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No active open positions"
              description="Execute a Rise or Fall contract from the deck or enable the Auto-Bot to monitor live positions."
            />
          ) : (
            openTrades.map((trade, i) => {
              const tradeId = getCanonicalTradeKey(trade) || `open_${i}`;
              const isCall = trade.decision.includes('BUY') || trade.decision.includes('CALL');
              const livePnL = calculateDerivRealtimePnL(trade, currentPrice);
              const isExpanded = expandedTradeId === tradeId;
              const isExiting = exitingTradeIds.has(tradeId) || exitingTradeIds.has(trade.id);
              const hasExpiry = typeof trade.brokerConfirmedExpiryMs === 'number';
              const expiryCountdown = hasExpiry
                ? formatRemainingCountdown(trade.brokerConfirmedExpiryMs!, nowMs)
                : null;
              const contractTpPercent = trade.takeProfitPercent ?? 40;
              const targetProfit =
                trade.targetProfitAmount ?? calculateTargetProfitAmount(trade.amount, contractTpPercent);
              const minSaleValue =
                trade.minimumSaleValue ?? calculateMinimumSaleValue(trade.amount, contractTpPercent);
              const liveBid =
                trade.isDerivRealTime && typeof trade.bidPrice === 'number' && trade.bidPrice > 0
                  ? trade.bidPrice
                  : null;
              const targetProgressPct =
                liveBid !== null && targetProfit > 0
                  ? Math.min(100, Math.max(0, ((liveBid - trade.amount) / targetProfit) * 100))
                  : 0;
              const peakProfitVal = trade.peakProfit ?? 0;
              const peakProfitPct =
                trade.peakProfitPercent ??
                (trade.amount > 0 ? Number(((peakProfitVal / trade.amount) * 100).toFixed(1)) : 0);
              const trailingArmed = Boolean(trade.trailingActivated && trade.profitTrailingEnabled !== false);
              const trailingFloorVal = trade.currentTrailingFloor;
              const trailingFloorPct = trade.currentTrailingFloorPercent;
              const confirmedDur =
                trade.brokerConfirmedDuration ?? trade.requestedDuration ?? trade.duration;
              const confirmedDurUnit =
                trade.brokerConfirmedDurationUnit ??
                trade.requestedDurationUnit ??
                trade.durationUnit ??
                'minutes';
              const targetStateLabel =
                trade.targetSellState === 'SELL_SUBMITTED'
                  ? 'Sell Submitted'
                  : trade.targetSellState === 'TARGET_REACHED'
                  ? 'Target Reached'
                  : trade.targetSellState === 'BROKER_CONFIRMED_SOLD'
                  ? 'Broker-Confirmed Sold'
                  : 'Monitoring';
              const targetStateBadgeClass =
                trade.targetSellState === 'SELL_SUBMITTED'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : trade.targetSellState === 'TARGET_REACHED' ||
                    trade.targetSellState === 'BROKER_CONFIRMED_SOLD'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30';

              return (
                <div
                  key={tradeId}
                  className={`border rounded-xl overflow-hidden transition-all duration-200 ${
                    isExiting
                      ? 'bg-amber-500/10 border-amber-500/60 opacity-85'
                      : 'surface-muted border-theme hover:border-cyan-500/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(tradeId)}
                    aria-expanded={isExpanded}
                    className="w-full text-left p-3 flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`p-1.5 rounded-lg border shrink-0 ${
                          isCall
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                        }`}
                      >
                        {isCall ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap text-xs font-mono">
                          <span className="font-bold text-theme-primary">{trade.symbol}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${
                              isCall
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                            }`}
                          >
                            {isCall ? 'RISE' : 'FALL'} · {formatMoney(trade.amount, currency)} ·{' '}
                            {formatDurationLabel(confirmedDur, confirmedDurUnit)}
                          </span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${targetStateBadgeClass}`}>
                            {targetStateLabel}
                          </span>
                          {expiryCountdown && (
                            <span className="text-[10px] font-semibold text-amber-300 flex items-center gap-1 tabular-nums">
                              · <Clock className="w-3 h-3" /> {expiryCountdown}
                            </span>
                          )}
                          {isExiting && (
                            <span className="text-[10px] font-bold text-amber-300">· Closing…</span>
                          )}
                        </div>

                        <div className="text-[10px] text-theme-secondary font-mono flex items-center gap-2 mt-1 tabular-nums flex-wrap">
                          <span>Entry {trade.entryPrice.toFixed(decimals)}</span>
                          <span>·</span>
                          <span>
                            Bid{' '}
                            <strong className="text-cyan-400">
                              {liveBid !== null ? formatMoney(liveBid, currency) : 'Syncing'}
                            </strong>
                          </span>
                          <span>·</span>
                          <span>
                            Min Auto-Sale{' '}
                            <strong className="text-emerald-400">
                              {formatMoney(minSaleValue, currency)}
                            </strong>
                          </span>
                          <span>·</span>
                          <span className="text-theme-muted">
                            {targetProgressPct.toFixed(0)}% to +{contractTpPercent}%
                          </span>
                          {trailingArmed && typeof trailingFloorPct === 'number' && (
                            <>
                              <span>·</span>
                              <span className="text-emerald-400 font-bold">
                                Trail Floor +{trailingFloorPct.toFixed(1)}%
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div
                          className={`text-xs font-black ${
                            livePnL.profit > 0
                              ? 'text-emerald-400'
                              : livePnL.profit < 0
                              ? 'text-rose-400'
                              : 'text-theme-primary'
                          }`}
                        >
                          {formatPnL(livePnL.profit, currency)}
                        </div>
                        <div className="text-[10px] font-semibold flex items-center justify-end gap-1">
                          <span className={livePnL.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {formatPnLPercentage(livePnL.profitPercentage)}
                          </span>
                          <span className="text-theme-muted">· {livePnL.isITM ? 'ITM' : 'OTM'}</span>
                        </div>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-theme-muted" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-theme-muted" />
                      )}
                    </div>
                  </button>

                  {/* Live progress bar toward take-profit target */}
                  <div className="w-full h-1.5 bg-slate-800/45" title={`${targetProgressPct.toFixed(1)}% toward +${contractTpPercent}% target`}>
                    <div
                      className={`h-full transition-all duration-300 ${
                        targetProgressPct >= 100 ? 'bg-emerald-400' : 'bg-cyan-500/80'
                      }`}
                      style={{ width: `${targetProgressPct}%` }}
                    />
                  </div>

                  {isExpanded && (
                    <div className="px-3.5 py-3 surface-card border-t border-theme flex flex-col gap-2.5 text-xs font-mono">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] surface-muted p-2.5 rounded-lg border border-theme tabular-nums">
                        <div>
                          <span className="text-theme-muted block">Stake / Duration</span>
                          <span className="text-theme-primary font-bold">
                            {formatMoney(trade.amount, currency)} · {formatDurationLabel(confirmedDur, confirmedDurUnit)}
                          </span>
                        </div>
                        <div>
                          <span className="text-theme-muted block">+{contractTpPercent}% Target Profit</span>
                          <span className="text-emerald-400 font-bold">
                            {formatSignedMoney(targetProfit, currency)}
                          </span>
                        </div>
                        <div>
                          <span className="text-theme-muted block">
                            Min Sale ({(1 + contractTpPercent / 100).toFixed(2)}x)
                          </span>
                          <span className="text-cyan-400 font-bold">
                            {formatMoney(minSaleValue, currency)}
                          </span>
                        </div>
                        <div>
                          <span className="text-theme-muted block">Peak / Trail Floor</span>
                          <span className="text-theme-primary font-bold">
                            {formatSignedMoney(peakProfitVal, currency)} (+{peakProfitPct.toFixed(1)}%)
                            {trailingArmed && typeof trailingFloorVal === 'number'
                              ? ` → ${formatMoney(trailingFloorVal, currency)}`
                              : ''}
                          </span>
                        </div>
                      </div>

                      {onUpdateOpenContractTakeProfit && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] surface-muted px-2.5 py-1.5 rounded-lg border border-theme">
                          <span className="text-theme-secondary">
                            Open Contract TP Snapshot: <strong className="text-emerald-400">+{contractTpPercent}%</strong>
                          </span>
                          {editingTpId === tradeId ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={5}
                                max={500}
                                value={editingTpValue}
                                onChange={(e) => setEditingTpValue(e.target.value)}
                                className="w-16 min-h-[28px] surface-card border border-theme rounded px-2 text-theme-primary font-bold tabular-nums"
                                aria-label="Edit open contract take profit percentage"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const num = Number(editingTpValue);
                                  if (Number.isFinite(num) && num >= 5 && num <= 500) {
                                    onUpdateOpenContractTakeProfit(tradeId, num);
                                    setEditingTpId(null);
                                  }
                                }}
                                className="px-2 py-1 rounded bg-emerald-500 text-slate-950 font-bold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTpId(null)}
                                className="px-2 py-1 rounded surface-card border border-theme text-theme-muted cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTpId(tradeId);
                                setEditingTpValue(String(contractTpPercent));
                              }}
                              className="px-2 py-1 rounded surface-card border border-theme text-cyan-300 hover:border-cyan-500/50 font-bold cursor-pointer"
                            >
                              Adjust TP %
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 text-theme-secondary text-[11px] tabular-nums">
                        <div className="flex flex-wrap items-center gap-3">
                          {trade.contract_id && (
                            <span>Contract #{trade.contract_id}</span>
                          )}
                          {hasExpiry && (
                            <span>
                              Broker Expiry:{' '}
                              <strong className="text-cyan-400">
                                {new Date(trade.brokerConfirmedExpiryMs!).toLocaleTimeString()}
                              </strong>
                            </span>
                          )}
                          {trade.chartTimeframeSeconds && (
                            <span>Chart: {trade.chartTimeframeSeconds}s</span>
                          )}
                          <span>Entry: {new Date(trade.timestamp).toLocaleTimeString()}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleEarlyExitClick(tradeId)}
                          disabled={isExiting || !trade.contract_id || trade.isValidToSell !== true}
                          title={
                            !trade.contract_id
                              ? 'Awaiting Deriv contract confirmation'
                              : trade.isValidToSell !== true
                              ? 'Resale unavailable for this contract or awaiting broker sellability'
                              : 'Manual exit at current Deriv bid price (independent of +40% auto-sell target)'
                          }
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors flex items-center gap-1.5 ${
                            isExiting
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 cursor-wait'
                              : !trade.contract_id || trade.isValidToSell !== true
                              ? 'surface-muted text-theme-muted border border-theme cursor-not-allowed opacity-70'
                              : 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40'
                          }`}
                        >
                          {isExiting ? (
                            <>
                              <span className="w-3 h-3 border-2 border-amber-300 border-t-transparent rounded-full animate-spin" />
                              <span>Closing…</span>
                            </>
                          ) : !trade.contract_id ? (
                            <span>Awaiting Contract…</span>
                          ) : trade.isValidToSell !== true ? (
                            <span>Resale Unavailable</span>
                          ) : (
                            <span>Manual Early Close ({formatMoney(livePnL.resaleValue, currency)})</span>
                          )}
                        </button>
                      </div>

                      {trade.earlyExitReason && (
                        <div className="text-[11px] text-cyan-300 surface-muted px-2.5 py-1.5 rounded-lg border border-theme">
                          Auto-Sell Status ({targetStateLabel}): {trade.earlyExitReason}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Full-Featured Contract History */}
      {activeTab === 'history' && (
        <div className="flex flex-col gap-3">
          {/* Search, Outcome Filters, Date Range, Sort & CSV Export */}
          <div className="flex flex-col gap-2 surface-muted p-2.5 rounded-xl border border-theme">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-theme-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search symbol, contract ID, mode, or reason..."
                  aria-label="Search contract history"
                  className="w-full min-h-[36px] pl-8 pr-3 py-1.5 rounded-lg surface-card border border-theme text-xs font-mono text-theme-primary placeholder:text-theme-muted focus:border-cyan-500 outline-none"
                />
              </div>

              <select
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as HistoryDateFilter)}
                aria-label="Filter history by date range"
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg surface-card border border-theme text-xs font-mono text-theme-primary outline-none"
              >
                <option value="ALL">All Time</option>
                <option value="TODAY">Today</option>
                <option value="7D">Last 7 Days</option>
              </select>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as HistorySortMode)}
                aria-label="Sort contract history"
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg surface-card border border-theme text-xs font-mono text-theme-primary outline-none"
              >
                <option value="NEWEST">Newest First</option>
                <option value="BEST_PNL">Highest P&L</option>
                <option value="WORST_PNL">Lowest P&L</option>
              </select>

              {filteredHistory.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-lg surface-card border border-theme hover:border-cyan-500/50 text-xs font-mono font-semibold text-theme-primary flex items-center gap-1.5"
                  title="Export filtered contract history to CSV"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span>CSV</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                {([
                  { id: 'ALL', label: 'All' },
                  { id: 'WIN', label: 'Wins' },
                  { id: 'LOSS', label: 'Losses' },
                  { id: 'EARLY_SOLD', label: 'Early Sold' },
                ] as const).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setOutcomeFilter(chip.id)}
                    className={`min-h-[30px] px-2.5 py-1 rounded-lg border font-semibold transition-all ${
                      outcomeFilter === chip.id
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                        : 'surface-card text-theme-secondary border-theme hover:text-theme-primary'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-mono text-theme-muted tabular-nums">
                Showing {visibleHistory.length} of {filteredHistory.length}
              </span>
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <EmptyState
              icon={History}
              title={closedTrades.length === 0 ? 'No settled trades yet' : 'No matching contracts'}
              description={
                closedTrades.length === 0
                  ? 'Settled Rise/Fall contracts and early-sold positions will appear here.'
                  : 'Try clearing your search query or adjusting the outcome and date filters.'
              }
              actionLabel={closedTrades.length > 0 ? 'Reset Filters' : undefined}
              onAction={
                closedTrades.length > 0
                  ? () => {
                      setHistoryQuery('');
                      setOutcomeFilter('ALL');
                      setDateFilter('ALL');
                    }
                  : undefined
              }
            />
          ) : (
            <div className="flex flex-col gap-2">
              {visibleHistory.map((trade, i) => {
                const tradeId = getCanonicalTradeKey(trade) || `closed_${i}`;
                const isWin = isWinningTrade(trade);
                const isSold = isEarlySoldTrade(trade);
                const isCall = trade.decision.includes('BUY') || trade.decision.includes('CALL');
                const isExpanded = expandedTradeId === tradeId;
                const isJustSettled = justSettledIds.has(tradeId) || justSettledIds.has(trade.id);

                return (
                  <div
                    key={tradeId}
                    className={`border rounded-xl overflow-hidden transition-all duration-200 text-xs font-mono ${
                      isJustSettled
                        ? isWin
                          ? 'animate-trade-in animate-settle-win bg-emerald-500/10 border-emerald-500/60'
                          : 'animate-trade-in animate-settle-loss bg-rose-500/10 border-rose-500/60'
                        : 'surface-muted border-theme hover:border-cyan-500/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpand(tradeId)}
                      aria-expanded={isExpanded}
                      className="w-full text-left p-3 flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`p-1.5 rounded-lg shrink-0 ${
                            isWin ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                          }`}
                        >
                          {isWin ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-theme-primary">{trade.symbol}</span>
                            {trade.contract_id && (
                              <span className="text-[10px] text-theme-muted tabular-nums">#{trade.contract_id}</span>
                            )}
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded border font-semibold ${
                                isCall
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                                  : 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                              }`}
                            >
                              {isCall ? 'RISE' : 'FALL'}
                            </span>
                            {trade.sellReason === 'TRAILING_PROFIT' ? (
                              <span className="text-[10px] text-emerald-300 font-bold">· Trailing Profit</span>
                            ) : trade.sellReason === 'TAKE_PROFIT_TARGET' ||
                              trade.sellReason === 'TARGET_40_PERCENT' ? (
                              <span className="text-[10px] text-emerald-400 font-bold">
                                · +{trade.takeProfitPercent ?? 40}% Target
                              </span>
                            ) : trade.sellReason === 'MANUAL' ? (
                              <span className="text-[10px] text-cyan-400 font-semibold">· Manual Exit</span>
                            ) : trade.sellReason === 'BROKER_EXPIRY' ? (
                              <span className="text-[10px] text-theme-muted font-semibold">· Broker Expiry</span>
                            ) : isSold ? (
                              <span className="text-[10px] text-cyan-400 font-semibold">· Early Exit</span>
                            ) : null}
                            <span className="text-[10px] text-theme-muted tabular-nums">
                              ·{' '}
                              {new Date(trade.timestamp).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div className="text-[10px] text-theme-secondary mt-0.5 tabular-nums truncate">
                            Entry {trade.entryPrice?.toFixed(decimals)} → Exit {trade.exitPrice?.toFixed(decimals) || '--'}
                            {typeof trade.soldFor === 'number' && trade.soldFor > 0 && (
                              <span className="text-emerald-400 ml-1.5">
                                · Sold {formatMoney(trade.soldFor, currency)}
                              </span>
                            )}
                            {trade.exitReason && (
                              <span className="text-theme-muted ml-1.5">· {trade.exitReason}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right tabular-nums">
                          <div
                            className={`font-black ${
                              trade.profit > 0
                                ? 'text-emerald-400'
                                : trade.profit < 0
                                ? 'text-rose-400'
                                : 'text-theme-primary'
                            }`}
                          >
                            {formatSignedMoney(trade.profit, currency)}
                          </div>
                          <div className="text-[10px] text-theme-muted font-bold">{trade.result}</div>
                        </div>

                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-theme-muted" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-theme-muted" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-3.5 py-3 surface-card border-t border-theme flex flex-wrap items-center justify-between gap-2.5">
                        <div className="text-[11px] text-theme-secondary space-y-1 tabular-nums">
                          <div>
                            Stake: <strong className="text-theme-primary">{formatMoney(trade.amount, currency)}</strong> · Duration:{' '}
                            <strong className="text-theme-primary">
                              {formatDurationLabel(
                                trade.brokerConfirmedDuration ?? trade.requestedDuration ?? trade.duration,
                                trade.brokerConfirmedDurationUnit ?? trade.requestedDurationUnit ?? trade.durationUnit ?? 'minutes'
                              )}
                            </strong>
                            {typeof trade.soldFor === 'number' && trade.soldFor > 0 && (
                              <span>
                                {' '}
                                · Sold For:{' '}
                                <strong className="text-emerald-400">{formatMoney(trade.soldFor, currency)}</strong>
                              </span>
                            )}
                            {typeof trade.actualHoldingMs === 'number' && (
                              <span>
                                {' '}
                                · Held:{' '}
                                <strong className="text-cyan-400">{(trade.actualHoldingMs / 1000).toFixed(1)}s</strong>
                              </span>
                            )}
                            {trade.chartTimeframeSeconds && (
                              <span> · Chart: {trade.chartTimeframeSeconds}s</span>
                            )}
                          </div>
                          <div>
                            Mode: <strong className="text-theme-primary">{trade.mode}</strong>
                            {trade.sellReason && (
                              <span>
                                {' '}
                                · Exit Type:{' '}
                                <strong className="text-cyan-400">{trade.sellReason}</strong>
                              </span>
                            )}
                            {trade.brokerConfirmedExpiryMs && (
                              <span>
                                {' '}
                                · Broker Expiry: {new Date(trade.brokerConfirmedExpiryMs).toLocaleTimeString()}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onOpenCritiqueModal(trade)}
                          className="min-h-[36px] flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/35 rounded-lg text-xs font-mono font-semibold transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                          <span>AI Critique</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {visibleHistoryCount < filteredHistory.length && (
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleHistoryCount((c) => c + HISTORY_PAGE_SIZE)}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl surface-muted hover:surface-elevated border border-theme text-xs font-mono font-bold text-theme-primary"
                  >
                    Load {Math.min(HISTORY_PAGE_SIZE, filteredHistory.length - visibleHistoryCount)} More
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleHistoryCount(filteredHistory.length)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl surface-card border border-theme text-xs font-mono text-theme-secondary hover:text-theme-primary"
                  >
                    Show All ({filteredHistory.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

