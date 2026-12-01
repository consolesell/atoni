import React from 'react';
import {
  Cpu,
  ShieldCheck,
  Crosshair,
  Lock,
  Layers,
  Flame,
  Radio,
  CheckCircle2,
  AlertTriangle,
  Play,
  Square,
} from 'lucide-react';
import {
  MarketRegime,
  TechnicalIndicators,
  TradingAgent,
  DecisionResult,
  AgenticMartingaleState,
  HighestWinGateResult,
  MarketStabilityMetrics,
  TrailingStopConfig,
  ASIRESnapshot,
} from '../types/trading';
import { SniperConfluenceResult } from '../types/sniper';
import { sound } from '../lib/soundEngine';
import { Holographic3DVisualizer } from './Holographic3DVisualizer';
import { formatMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface BlackboxHubViewProps {
  symbol: string;
  currentPrice: number;
  regime: MarketRegime;
  indicators: TechnicalIndicators | null;
  agents: TradingAgent[];
  decision: DecisionResult | null;
  sniperSetup: SniperConfluenceResult | null;
  highestWinGate: HighestWinGateResult | null;
  marketStability: MarketStabilityMetrics | null;
  asireSnapshot?: ASIRESnapshot | null;
  martingaleState: AgenticMartingaleState;
  onUpdateMartingaleState: (updates: Partial<AgenticMartingaleState>) => void;
  trailingStopConfig: TrailingStopConfig;
  onUpdateTrailingStopConfig: (config: TrailingStopConfig) => void;
  botEnabled: boolean;
  onToggleBot: () => void;
  balance: number;
  currency?: string;
  decimals?: number;
  latencyMs?: number | null;
  onSelectSymbol?: (symbol: string) => void;
}

export const BlackboxHubView: React.FC<BlackboxHubViewProps> = ({
  symbol,
  currentPrice,
  regime,
  indicators,
  agents,
  decision,
  sniperSetup,
  highestWinGate,
  marketStability,
  asireSnapshot,
  martingaleState,
  onUpdateMartingaleState,
  trailingStopConfig,
  onUpdateTrailingStopConfig,
  botEnabled,
  onToggleBot,
  balance,
  currency = 'USD',
  decimals = 2,
  latencyMs = null,
  onSelectSymbol,
}) => {
  const stability = marketStability?.stabilityIndex ?? null;
  const isStable = marketStability?.isStable ?? null;
  const winProb = highestWinGate?.winProbabilityScore ?? null;
  const confidencePct =
    decision?.confidence != null ? `${Math.round(decision.confidence * 100)}%` : '--';

  return (
    <div className="flex flex-col gap-5 p-4 sm:p-6 surface-card border border-theme rounded-2xl shadow-2xl">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5 surface-muted border border-cyan-500/30 rounded-2xl relative overflow-hidden">
        <div className="flex items-center gap-3.5 z-10 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-slate-950 shadow-lg shadow-cyan-500/20 shrink-0">
            <Cpu className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-xl font-extrabold text-theme-primary tracking-tight font-sans">
                AUTONOMOUS INTELLIGENCE HUB
              </h2>
              <span className="text-xs font-mono text-cyan-400">
                · {botEnabled ? 'AUTONOMOUS ACTIVE' : 'MONITORING'}
              </span>
            </div>
            <p className="text-xs text-theme-secondary font-sans mt-0.5">
              Live Data Streams · Strategy Reasoning · Gatekeeping · Execution Protection
            </p>
          </div>
        </div>

        {/* Master Bot & Live Equity Actions */}
        <div className="flex flex-wrap items-center gap-2.5 z-10">
          <div className="px-3 py-2 rounded-xl surface-card border border-theme font-mono tabular-nums text-xs text-theme-secondary">
            Balance: <strong className="text-emerald-400">{formatMoney(balance, currency)}</strong>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              onToggleBot();
            }}
            className={`min-h-[44px] flex items-center gap-2 px-5 py-2.5 rounded-xl font-mono font-black text-xs sm:text-sm tracking-wider transition-colors shadow-md ${
              botEnabled
                ? 'bg-rose-500 hover:bg-rose-600 text-white'
                : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950'
            }`}
          >
            {botEnabled ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span>HALT BLACKBOX</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>ENGAGE BLACKBOX</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 3D Holographic Spatial Core Visualizer */}
      <Holographic3DVisualizer
        mode="blackbox"
        symbol={symbol}
        currentPrice={currentPrice}
        indicators={indicators}
        regime={regime}
        agents={agents}
        height={240}
      />

      {/* 4 Unified Architecture Pipelines */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* PIPELINE 1: High-Speed Data Streams */}
        <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-cyan-400 font-bold flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5" />
              1. DATA STREAMS
            </span>
            <span className="text-[10px] text-emerald-400">
              {currentPrice > 0 ? 'LIVE FEED' : 'AWAITING TICK'}
            </span>
          </div>

          <div className="space-y-2 text-xs font-mono tabular-nums">
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Selected Asset</span>
              <span className="font-bold text-theme-primary">{symbol}</span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Spot Price</span>
              <span className="font-bold text-cyan-400">
                {currentPrice > 0 ? currentPrice.toFixed(decimals) : '--'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Ping Latency</span>
              <span className={`font-bold ${latencyMs != null ? 'text-emerald-400' : 'text-theme-muted'}`}>
                {latencyMs != null && Number.isFinite(latencyMs) ? `${Math.round(latencyMs)} ms` : 'Unavailable'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Micro Noise Ratio</span>
              <span className="font-bold text-theme-primary">
                {marketStability?.noiseRatio != null ? `${marketStability.noiseRatio.toFixed(2)}x` : '--'}
              </span>
            </div>
          </div>
        </div>

        {/* PIPELINE 2: Strategy Reasoning */}
        <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-purple-400 font-bold flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              2. STRATEGY REASONING
            </span>
            <span className="text-[10px] text-purple-300 tabular-nums">
              {agents.length} AGENTS
            </span>
          </div>

          <div className="space-y-2 text-xs font-mono tabular-nums">
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Consensus Action</span>
              <span
                className={`font-bold ${
                  decision?.action.includes('BUY')
                    ? 'text-emerald-400'
                    : decision?.action.includes('SELL')
                    ? 'text-rose-400'
                    : 'text-theme-primary'
                }`}
              >
                {decision?.action || 'EVALUATING'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">RSI / Volatility</span>
              <span className="font-bold text-theme-primary">
                {indicators?.rsiNow != null ? indicators.rsiNow.toFixed(1) : '--'} /{' '}
                {indicators?.volatility != null ? `${(indicators.volatility * 100).toFixed(2)}%` : '--'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Pattern Signal</span>
              <span className="font-bold text-amber-400 truncate max-w-[125px]">
                {indicators?.pattern?.pattern && indicators.pattern.pattern !== 'NONE'
                  ? indicators.pattern.pattern.replace(/_/g, ' ')
                  : '--'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Confidence</span>
              <span className="font-bold text-purple-300">{confidencePct}</span>
            </div>
          </div>
        </div>

        {/* PIPELINE 3: Agentic Decisions & Stability Gatekeeper */}
        <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-amber-400 font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              3. GATEKEEPING
            </span>
            <span className={`text-[10px] ${isStable === true ? 'text-emerald-400' : isStable === false ? 'text-amber-400' : 'text-theme-muted'}`}>
              MSI: {stability != null ? `${stability}%` : '--'}
            </span>
          </div>

          <div className="space-y-2 text-xs font-mono tabular-nums">
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Win Filter Gate</span>
              <span
                className={`font-bold ${
                  !highestWinGate
                    ? 'text-theme-muted'
                    : highestWinGate.passed
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }`}
              >
                {!highestWinGate ? 'CALCULATING' : highestWinGate.passed ? 'PASSED' : 'FILTERED'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Quality Grade</span>
              <span className="font-bold text-cyan-400">
                {highestWinGate
                  ? `${highestWinGate.qualityGrade} (${winProb != null ? `${winProb}%` : '--'})`
                  : '--'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Martingale State</span>
              <span className="font-bold text-amber-400">
                {formatMoney(martingaleState.currentStake, currency)} ({martingaleState.currentStep}/3)
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Recovery Mode</span>
              <span className="font-bold text-theme-primary">{martingaleState.recoveryMode}</span>
            </div>
          </div>
        </div>

        {/* PIPELINE 4: Execution Engine (Sniper & Profit Lock) */}
        <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-teal-400 font-bold flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5" />
              4. EXECUTION
            </span>
            <span className="text-[10px] text-teal-400">SNIPER &amp; TSL</span>
          </div>

          <div className="space-y-2 text-xs font-mono tabular-nums">
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Sniper Confluence</span>
              <span
                className={`font-bold ${
                  sniperSetup?.isPrimed
                    ? 'text-emerald-400'
                    : sniperSetup
                    ? 'text-theme-primary'
                    : 'text-theme-muted'
                }`}
              >
                {sniperSetup ? `${sniperSetup.score}%${sniperSetup.isPrimed ? ' (PRIMED)' : ''}` : '--'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Profit Lock Auto</span>
              <span className="font-bold text-amber-400">
                {trailingStopConfig.profitLockEnabled
                  ? `ON (${trailingStopConfig.profitLockThresholdPercent ?? 50}%)`
                  : 'OFF'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Trailing Stop</span>
              <span className="font-bold text-cyan-400">
                {trailingStopConfig.enabled
                  ? `${trailingStopConfig.distanceValue} ${trailingStopConfig.distanceType}`
                  : 'OFF'}
              </span>
            </div>
            <div className="flex justify-between items-center surface-card p-2 rounded-lg border border-theme">
              <span className="text-theme-secondary">Duration Bound</span>
              <span className="font-bold text-theme-primary">
                {sniperSetup?.recommendedDuration?.label || 'Adaptive ACDE'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Control Panels: Profit Lock Automation & Agentic Martingale */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Module 1: Trailing Stop-Loss & Profit Lock Engine Settings */}
        <div className="p-4 sm:p-5 surface-muted border border-theme rounded-xl flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-theme-primary font-mono">
                  PROFIT LOCK AUTOMATION
                </h3>
                <p className="text-xs text-theme-secondary font-sans">
                  Tightens trailing stop protection when target threshold is reached and executes early sell on trigger.
                </p>
              </div>
            </div>

            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={trailingStopConfig.profitLockEnabled ?? true}
                onChange={(e) => {
                  sound.play('toggle');
                  triggerHaptic('light');
                  onUpdateTrailingStopConfig({
                    ...trailingStopConfig,
                    profitLockEnabled: e.target.checked,
                  });
                }}
                className="sr-only peer"
                aria-label="Toggle Profit Lock Automation"
              />
              <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
            </label>
          </div>

          <div className="flex flex-col gap-2 surface-card p-3.5 rounded-xl border border-theme">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="text-theme-secondary">Target Profit Lock Threshold</span>
              <span className="font-bold text-amber-400">
                {trailingStopConfig.profitLockThresholdPercent ?? 50}% of Max Payout
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2 text-xs font-mono tabular-nums">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    sound.play('click');
                    triggerHaptic('light');
                    onUpdateTrailingStopConfig({
                      ...trailingStopConfig,
                      profitLockThresholdPercent: pct,
                    });
                  }}
                  className={`min-h-[40px] py-1.5 rounded-lg font-bold border transition-colors ${
                    (trailingStopConfig.profitLockThresholdPercent ?? 50) === pct
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                      : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
            <p className="text-[11px] text-theme-muted font-sans mt-1">
              Once an open contract reaches {trailingStopConfig.profitLockThresholdPercent ?? 50}% of peak threshold, trailing stop defense tightens to protect gains.
            </p>
          </div>
        </div>

        {/* Module 2: Agentic Martingale Reasoning */}
        <div className="p-4 sm:p-5 surface-muted border border-theme rounded-xl flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0">
                <Flame className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-theme-primary font-mono">
                  AGENTIC RECOVERY SIZING
                </h3>
                <p className="text-xs text-theme-secondary font-sans">
                  Controlled recovery scaling anchored at {formatMoney(martingaleState.baseStake, currency)} base stake.
                </p>
              </div>
            </div>

            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={martingaleState.enabled}
                onChange={(e) => {
                  sound.play('toggle');
                  triggerHaptic('light');
                  onUpdateMartingaleState({ enabled: e.target.checked });
                }}
                className="sr-only peer"
                aria-label="Toggle Agentic Recovery Sizing"
              />
              <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-cyan-500"></div>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
            <div className="surface-card p-2.5 rounded-xl border border-theme flex flex-col gap-1">
              <span className="text-theme-muted text-[10px]">Base Stake</span>
              <span className="font-bold text-theme-primary">{formatMoney(martingaleState.baseStake, currency)}</span>
            </div>
            <div className="surface-card p-2.5 rounded-xl border border-theme flex flex-col gap-1">
              <span className="text-theme-muted text-[10px]">Current Stake</span>
              <span className="font-bold text-cyan-400">{formatMoney(martingaleState.currentStake, currency)}</span>
            </div>
            <div className="surface-card p-2.5 rounded-xl border border-theme flex flex-col gap-1">
              <span className="text-theme-muted text-[10px]">Cycle Drawdown</span>
              <span className={`font-bold ${martingaleState.cumulativeLoss > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {formatMoney(martingaleState.cumulativeLoss, currency)}
              </span>
            </div>
          </div>

          <div className="surface-card p-3 rounded-xl border border-theme text-xs font-mono tabular-nums flex flex-wrap items-center justify-between gap-2">
            <span className="text-theme-primary font-semibold">
              {martingaleState.activeTacticalDeepening
                ? `Tactical Deepening: ≥${martingaleState.minRecoveryConfluence}% Confluence`
                : `Equilibrium: ${formatMoney(martingaleState.baseStake, currency)} Base Protected`}
            </span>
            <span className="text-[11px] text-theme-secondary">
              Recovered: {formatMoney(martingaleState.recoveredDrawdownAmount, currency)}
            </span>
          </div>
        </div>
      </div>

      {/* ASIRE Rotation & Stability Bar */}
      <div className="p-4 surface-muted border border-theme rounded-xl flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="font-bold text-theme-primary">ASIRE Rotation Governance:</span>
            <span className="text-emerald-400 ml-2 tabular-nums">
              {asireSnapshot
                ? `${asireSnapshot.transitionState} · ${asireSnapshot.lastDecision?.action || 'SCAN'} (${asireSnapshot.rotationsThisSession}/${asireSnapshot.policy.maxRotationsPerSession})`
                : 'Awaiting multi-symbol scan'}
            </span>
            {asireSnapshot?.lastDecision && (
              <div className="text-[11px] text-theme-secondary mt-0.5 truncate">
                {asireSnapshot.lastDecision.reason}
                {asireSnapshot.lastDecision.correlation && (
                  <span className="ml-2 text-cyan-400">
                    [Corr: {asireSnapshot.lastDecision.correlation.status}]
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {marketStability?.switchRecommended && marketStability.targetStableSymbol && onSelectSymbol && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-amber-400 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Noise elevated on {symbol}
            </span>
            <button
              type="button"
              onClick={() => {
                sound.play('click');
                triggerHaptic('light');
                onSelectSymbol(marketStability.targetStableSymbol!);
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 font-bold transition-colors"
            >
              Switch to {marketStability.targetStableSymbol}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

