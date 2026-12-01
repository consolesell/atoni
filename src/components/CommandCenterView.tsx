import React, { useState } from 'react';
import {
  LayoutDashboard,
  Cpu,
  BarChart3,
  TrendingUp,
  Activity,
  Download,
  Play,
  Zap,
  Crosshair,
} from 'lucide-react';
import {
  MarketRegime,
  TechnicalIndicators,
  TradingAgent,
  DecisionResult,
  TradeRecord,
  CoreRiskMetrics,
  ASIRESnapshot,
} from '../types/trading';
import { SniperConfluenceResult } from '../types/sniper';
import { IndicatorWorkerStats } from '../types/worker';
import { DailyCumulativePnLChart } from './DailyCumulativePnLChart';
import { SymbolPerformanceMatrix } from './SymbolPerformanceMatrix';
import { SpatialProcessingMetricsView } from './SpatialProcessingMetricsView';
import { downloadTradesCSV } from '../features/journal/journalUtils';
import { isSettledClosedResult, isWinningTrade } from '../lib/contractLifecycle';
import { sound } from '../lib/soundEngine';
import { formatMoney, formatSignedMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface CommandCenterViewProps {
  symbol: string;
  currentPrice: number;
  decimals?: number;
  regime: MarketRegime;
  indicators: TechnicalIndicators | null;
  agents: TradingAgent[];
  decision: DecisionResult | null;
  sniperSetup: SniperConfluenceResult | null;
  closedTrades: TradeRecord[];
  balance: number;
  currency: string;
  riskMetrics: CoreRiskMetrics;
  botEnabled: boolean;
  workerStats?: IndicatorWorkerStats;
  asireSnapshot?: ASIRESnapshot | null;
  onToggleBot: () => void;
  onSelectSymbol: (symbol: string) => void;
  onOpenBacktest: () => void;
  onOpenQuickSettings: () => void;
}

export const CommandCenterView: React.FC<CommandCenterViewProps> = ({
  symbol,
  currentPrice,
  decimals = 2,
  regime,
  indicators,
  decision,
  sniperSetup,
  closedTrades,
  balance,
  currency,
  riskMetrics,
  botEnabled,
  workerStats,
  asireSnapshot,
  onToggleBot,
  onSelectSymbol,
  onOpenBacktest,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'pnl' | 'symbols' | 'spatial'>('overview');

  const settledClosed = closedTrades.filter((t) => isSettledClosedResult(t.result));
  const wins = settledClosed.filter((t) => isWinningTrade(t)).length;
  const total = settledClosed.length;
  const winRateDisplay = total > 0 ? `${((wins / total) * 100).toFixed(1)}%` : '--';
  const netPnL = settledClosed.reduce((acc, t) => acc + t.profit, 0);

  return (
    <div className="space-y-4">
      {/* Top Banner / Hero Actions */}
      <div className="surface-card p-4 rounded-2xl border border-theme shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-3 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shrink-0">
            <LayoutDashboard className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold text-theme-primary font-mono tracking-tight">
                UNIFIED COMMAND CENTER
              </h1>
              <span className="text-[11px] font-mono text-cyan-400">
                · {botEnabled ? 'Autonomy Running' : 'Standby'}
              </span>
            </div>
            <p className="text-xs text-theme-secondary font-sans">
              Consolidated operational hub: Multi-Agent Consensus, Spatial Telemetry, Symbol Matrix &amp; Daily P&amp;L
            </p>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onOpenBacktest();
              sound.play('click');
            }}
            className="min-h-[40px] px-3.5 py-2 bg-purple-600/90 hover:bg-purple-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Replay Backtest</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              downloadTradesCSV(closedTrades, symbol);
              sound.play('win');
            }}
            className="min-h-[40px] px-3.5 py-2 surface-muted hover:border-cyan-500/40 text-theme-primary rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border border-theme"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              onToggleBot();
              sound.play('toggle');
            }}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold font-mono flex items-center gap-1.5 transition-colors shadow-sm ${
              botEnabled
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            <Play className={`w-3.5 h-3.5 ${botEnabled ? 'fill-white' : ''}`} />
            <span>{botEnabled ? 'Halt Bot' : 'Run Auto-Bot'}</span>
          </button>
        </div>
      </div>

      {/* KPI Tiles Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 tabular-nums">
        <div className="surface-card p-3 rounded-xl border border-theme">
          <span className="text-[10px] text-theme-muted uppercase font-semibold font-mono">Spot Asset</span>
          <div className="text-sm font-bold font-mono text-cyan-400 mt-0.5 truncate">{symbol}</div>
          <span className="text-[11px] text-theme-secondary font-mono">
            {currentPrice > 0 ? currentPrice.toFixed(decimals) : '--'}
          </span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme">
          <span className="text-[10px] text-theme-muted uppercase font-semibold font-mono">Balance</span>
          <div className="text-sm font-bold font-mono text-theme-primary mt-0.5">
            {formatMoney(balance, currency)}
          </div>
          <span className="text-[11px] text-theme-secondary font-mono">{currency}</span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme">
          <span className="text-[10px] text-theme-muted uppercase font-semibold font-mono">Net Realized P&amp;L</span>
          <div
            className={`text-sm font-bold font-mono mt-0.5 ${
              total === 0
                ? 'text-theme-muted'
                : netPnL >= 0
                ? 'text-emerald-400'
                : 'text-rose-400'
            }`}
          >
            {total > 0 ? formatSignedMoney(netPnL, currency) : formatMoney(0, currency)}
          </div>
          <span className="text-[11px] text-theme-secondary font-mono">{total} closed orders</span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme">
          <span className="text-[10px] text-theme-muted uppercase font-semibold font-mono">Win Rate</span>
          <div className={`text-sm font-bold font-mono mt-0.5 ${total > 0 ? 'text-emerald-400' : 'text-theme-muted'}`}>
            {winRateDisplay}
          </div>
          <span className="text-[11px] text-theme-secondary font-mono">
            {total > 0 ? `${wins} / ${total} settled` : 'No closed trades'}
          </span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme">
          <span className="text-[10px] text-theme-muted uppercase font-semibold font-mono">Max Drawdown</span>
          <div className="text-sm font-bold font-mono text-amber-400 mt-0.5">
            {riskMetrics.maxDrawdownPercent.toFixed(1)}%
          </div>
          <span className="text-[11px] text-theme-secondary font-mono">Session peak delta</span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme">
          <span className="text-[10px] text-theme-muted uppercase font-semibold font-mono">Sniper Confluence</span>
          <div className="text-sm font-bold font-mono text-purple-400 mt-0.5">
            {sniperSetup ? `${sniperSetup.score}%` : '--'}
          </div>
          <span className="text-[11px] text-theme-secondary font-mono">
            {sniperSetup?.isPrimed ? 'Primed' : sniperSetup ? 'Scanning' : 'Awaiting bars'}
          </span>
        </div>
      </div>

      {/* Sub-Tab Navigation (horizontally scrollable on narrow 320px phones) */}
      <div className="flex items-center gap-1 p-1 surface-card rounded-xl border border-theme text-xs font-semibold font-mono overflow-x-auto">
        {[
          { id: 'overview', label: 'Consensus & Sniper', icon: Cpu },
          { id: 'pnl', label: 'Cumulative P&L', icon: BarChart3 },
          { id: 'symbols', label: 'Symbol Matrix', icon: TrendingUp },
          { id: 'spatial', label: 'Spatial Telemetry', icon: Activity },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setActiveSubTab(tab.id as any);
              }}
              className={`min-h-[38px] flex-1 min-w-[130px] py-1.5 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-colors shrink-0 ${
                active
                  ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab Contents */}
      {activeSubTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Decision & Consensus Panel */}
          <div className="surface-card p-4 rounded-xl border border-theme space-y-3 font-mono">
            <div className="flex items-center justify-between border-b border-theme pb-2">
              <span className="text-xs font-bold text-theme-primary flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-cyan-400" />
                Multi-Agent Directive Synthesis
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  decision?.action.includes('BUY')
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : decision?.action.includes('SELL')
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : 'surface-muted text-theme-secondary border-theme'
                }`}
              >
                {decision?.action || 'HOLD'}
              </span>
            </div>

            <p className="text-xs text-theme-secondary font-sans leading-relaxed">
              {decision?.reason || 'Monitoring market equilibrium across active agents.'}
            </p>

            {decision?.consensus && (
              <div className="space-y-2 pt-1 tabular-nums">
                <div className="flex justify-between text-[11px] text-theme-secondary">
                  <span>Committee Consensus</span>
                  <span className={decision.consensus.hasConsensus ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
                    {decision.consensus.agreementRatio >= 0.75 ? '3/4 Consensus Secured' : 'Consensus Withheld'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2 bg-emerald-950/35 border border-emerald-500/30 rounded-lg text-emerald-400">
                    <span className="text-[10px] block">BUY</span>
                    <span className="font-bold">{decision.consensus.buyVotes}</span>
                  </div>
                  <div className="p-2 bg-rose-950/35 border border-rose-500/30 rounded-lg text-rose-400">
                    <span className="text-[10px] block">SELL</span>
                    <span className="font-bold">{decision.consensus.sellVotes}</span>
                  </div>
                  <div className="p-2 surface-muted border border-theme rounded-lg text-theme-secondary">
                    <span className="text-[10px] block">HOLD</span>
                    <span className="font-bold">{decision.consensus.holdVotes}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sniper HUD Card */}
          <div className="surface-card p-4 rounded-xl border border-theme space-y-3 font-mono tabular-nums">
            <div className="flex items-center justify-between border-b border-theme pb-2">
              <span className="text-xs font-bold text-theme-primary flex items-center gap-1.5">
                <Crosshair className="w-4 h-4 text-purple-400" />
                Sniper Micro-Confluence Reticle
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  sniperSetup?.isPrimed
                    ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                    : 'surface-muted text-theme-secondary border-theme'
                }`}
              >
                Score: {sniperSetup ? `${sniperSetup.score}%` : '--'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 surface-muted rounded-lg border border-theme">
                <span className="text-[10px] text-theme-muted block">Optimal Spot Entry</span>
                <span className="font-bold text-theme-primary">
                  {sniperSetup
                    ? sniperSetup.optimalEntryPrice.toFixed(decimals)
                    : currentPrice > 0
                    ? currentPrice.toFixed(decimals)
                    : '--'}
                </span>
              </div>
              <div className="p-2.5 surface-muted rounded-lg border border-theme">
                <span className="text-[10px] text-theme-muted block">Risk / Reward</span>
                <span className={`font-bold ${sniperSetup ? 'text-emerald-400' : 'text-theme-muted'}`}>
                  {sniperSetup ? `${sniperSetup.riskRewardRatio}:1` : '--'}
                </span>
              </div>
            </div>

            <p className="text-xs font-sans text-theme-secondary">
              {sniperSetup?.summaryReason || 'Awaiting sufficient candle history and pullback alignment.'}
            </p>
          </div>
        </div>
      )}

      {activeSubTab === 'pnl' && (
        <DailyCumulativePnLChart
          closedTrades={closedTrades}
          currency={currency}
          currentBalance={balance}
        />
      )}

      {activeSubTab === 'symbols' && (
        <SymbolPerformanceMatrix
          closedTrades={closedTrades}
          selectedSymbol={symbol}
          currency={currency}
          regime={regime}
          asireSnapshot={asireSnapshot}
          onSelectSymbol={onSelectSymbol}
        />
      )}

      {activeSubTab === 'spatial' && (
        <SpatialProcessingMetricsView
          symbol={symbol}
          currentPrice={currentPrice}
          decimals={decimals}
          regime={regime}
          indicators={indicators}
          workerStats={workerStats}
          asireSnapshot={asireSnapshot}
          onSelectSymbol={onSelectSymbol}
        />
      )}
    </div>
  );
};

