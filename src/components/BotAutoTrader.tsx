import React from 'react';
import {
  Bot,
  ShieldCheck,
  Zap,
  Sliders,
  Sparkles,
  AlertTriangle,
  Play,
  Square,
  Activity,
  Cpu,
} from 'lucide-react';
import {
  BotState,
  AgenticMartingaleState,
  HighestWinGateResult,
  MarketStabilityMetrics,
  ASIRESnapshot,
} from '../types/trading';
import { sound } from '../lib/soundEngine';
import { formatMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface BotAutoTraderProps {
  botState: BotState;
  onUpdateBotState: (updates: Partial<BotState>) => void;
  logs: { time: string; message: string; type: 'info' | 'success' | 'warn' | 'error' }[];
  onClearLogs: () => void;
  martingaleState?: AgenticMartingaleState;
  onUpdateMartingaleState?: (updates: Partial<AgenticMartingaleState>) => void;
  highestWinGate?: HighestWinGateResult | null;
  marketStability?: MarketStabilityMetrics | null;
  asireSnapshot?: ASIRESnapshot | null;
  onClearQuarantine?: (symbol: string) => void;
  currency?: string;
}

export const BotAutoTrader: React.FC<BotAutoTraderProps> = ({
  botState,
  onUpdateBotState,
  logs,
  onClearLogs,
  martingaleState,
  highestWinGate,
  asireSnapshot,
  onClearQuarantine,
  currency = 'USD',
}) => {
  const toggleBot = () => {
    triggerHaptic('medium');
    sound.play('toggle');
    onUpdateBotState({ enabled: !botState.enabled });
  };

  const handlePresetSelect = (preset: BotState['preset']) => {
    triggerHaptic('light');
    sound.play('click');
    if (preset === 'ultra_safe') {
      onUpdateBotState({
        preset,
        minConfidence: 0.65,
        aiDirectionMatchRequired: true,
        maxConsecutiveLosses: 3,
        maxDailyLoss: 15,
      });
    } else if (preset === 'balanced') {
      onUpdateBotState({
        preset,
        minConfidence: 0.45,
        aiDirectionMatchRequired: true,
        maxConsecutiveLosses: 5,
        maxDailyLoss: 30,
      });
    } else {
      onUpdateBotState({
        preset,
        minConfidence: 0.35,
        aiDirectionMatchRequired: false,
        maxConsecutiveLosses: 7,
        maxDailyLoss: 60,
      });
    }
  };

  return (
    <div className="flex flex-col gap-5 p-4 sm:p-5 surface-card border border-theme rounded-2xl shadow-lg backdrop-blur-md">
      {/* Top Banner with Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 surface-muted border border-theme rounded-xl">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`p-3 rounded-xl flex items-center justify-center border shrink-0 ${
              botState.enabled
                ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-400'
                : 'surface-card text-theme-muted border-theme'
            }`}
          >
            <Bot className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-extrabold text-sm sm:text-base text-theme-primary font-sans tracking-wide">
                Automated Trading Engine
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                  botState.enabled
                    ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40'
                    : 'surface-card text-theme-secondary border-theme'
                }`}
              >
                {botState.enabled ? 'ACTIVE' : 'STOPPED'}
              </span>
            </div>
            <p className="text-xs text-theme-secondary font-mono mt-0.5">
              Multi-agent algorithmic consensus + SBAgent AI direction gate
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleBot}
          className={`min-h-[42px] flex items-center gap-2 px-5 py-2.5 rounded-xl font-mono font-black text-xs sm:text-sm tracking-wide transition-all shadow-md ${
            botState.enabled
              ? 'bg-rose-500 hover:bg-rose-600 text-white'
              : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950'
          }`}
        >
          {botState.enabled ? (
            <>
              <Square className="w-4 h-4 fill-current" />
              <span>Stop Bot</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span>Activate Auto-Bot</span>
            </>
          )}
        </button>
      </div>

      {/* Preset Profiles */}
      <div className="flex flex-col gap-2">
        <div className="text-xs font-mono text-theme-secondary flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-cyan-400" />
          <span>Strategy Risk Preset</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => handlePresetSelect('ultra_safe')}
            className={`p-3 rounded-xl border text-left font-mono transition-all ${
              botState.preset === 'ultra_safe'
                ? 'bg-emerald-500/10 border-emerald-500/55 text-theme-primary'
                : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <div className="font-bold text-xs text-emerald-400 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Ultra-Safe</span>
            </div>
            <div className="text-[11px] text-theme-secondary mt-1">Min Conf 65% · Strict AI Match</div>
          </button>

          <button
            type="button"
            onClick={() => handlePresetSelect('balanced')}
            className={`p-3 rounded-xl border text-left font-mono transition-all ${
              botState.preset === 'balanced'
                ? 'bg-cyan-500/10 border-cyan-500/55 text-theme-primary'
                : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <div className="font-bold text-xs text-cyan-400 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" />
              <span>Balanced Alpha</span>
            </div>
            <div className="text-[11px] text-theme-secondary mt-1">Min Conf 45% · AI Validation</div>
          </button>

          <button
            type="button"
            onClick={() => handlePresetSelect('aggressive_scalper')}
            className={`p-3 rounded-xl border text-left font-mono transition-all ${
              botState.preset === 'aggressive_scalper'
                ? 'bg-amber-500/10 border-amber-500/55 text-theme-primary'
                : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <div className="font-bold text-xs text-amber-400 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" />
              <span>High Frequency</span>
            </div>
            <div className="text-[11px] text-theme-secondary mt-1">Min Conf 35% · Scalp Momentum</div>
          </button>
        </div>
      </div>

      {/* Confidence Gate & AI Direction Match */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 surface-muted border border-theme rounded-xl">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-theme-primary">Minimum Execution Confidence</span>
            <span className="font-bold text-cyan-400">{Math.round(botState.minConfidence * 100)}%</span>
          </div>
          <input
            type="range"
            min="0.30"
            max="0.85"
            step="0.05"
            value={botState.minConfidence}
            onChange={(e) => onUpdateBotState({ minConfidence: parseFloat(e.target.value) })}
            className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-400"
          />
          <div className="flex items-center justify-between text-[10px] text-theme-muted font-mono">
            <span>30% Frequent</span>
            <span>50% Standard</span>
            <span>85% Selective</span>
          </div>
        </div>

        <div className="flex flex-col justify-center gap-2">
          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-mono text-theme-primary">
            <input
              type="checkbox"
              checked={botState.aiDirectionMatchRequired}
              onChange={(e) => onUpdateBotState({ aiDirectionMatchRequired: e.target.checked })}
              className="w-4 h-4 rounded border-theme text-cyan-500 focus:ring-cyan-500"
            />
            <span className="flex items-center gap-1.5 font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Require SBAgent AI Direction Agreement</span>
            </span>
          </label>
          <p className="text-[11px] text-theme-secondary leading-tight font-sans pl-6">
            Executes only when both the multi-agent algorithmic engine and SBAgent AI agree on Rise vs Fall.
          </p>
        </div>
      </div>

      {/* Safety Risk Guardrails */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-theme-secondary">Max Daily Loss ({currency})</span>
          <input
            type="number"
            min="5"
            max="500"
            value={botState.maxDailyLoss}
            onChange={(e) => {
              const num = parseFloat(e.target.value);
              if (!isNaN(num) && num > 0) {
                onUpdateBotState({ maxDailyLoss: num });
              }
            }}
            className="min-h-[36px] surface-card border border-theme rounded-lg px-2.5 py-1 text-theme-primary font-bold tabular-nums outline-none"
          />
        </div>

        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-theme-secondary">Loss Streak Pause</span>
          <input
            type="number"
            min="2"
            max="10"
            value={botState.maxConsecutiveLosses}
            onChange={(e) => {
              const num = parseInt(e.target.value, 10);
              if (!isNaN(num) && num >= 1) {
                onUpdateBotState({ maxConsecutiveLosses: num });
              }
            }}
            className="min-h-[36px] surface-card border border-theme rounded-lg px-2.5 py-1 text-theme-primary font-bold tabular-nums outline-none"
          />
        </div>

        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-theme-secondary">Max Daily Trades</span>
          <input
            type="number"
            min="10"
            max="500"
            value={botState.maxDailyTrades}
            onChange={(e) => {
              const num = parseInt(e.target.value, 10);
              if (!isNaN(num) && num >= 1) {
                onUpdateBotState({ maxDailyTrades: num });
              }
            }}
            className="min-h-[36px] surface-card border border-theme rounded-lg px-2.5 py-1 text-theme-primary font-bold tabular-nums outline-none"
          />
        </div>
      </div>

      {/* Agentic Martingale & Highest-Win Gate */}
      {martingaleState && (
        <div className="p-3.5 surface-muted border border-cyan-500/25 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-theme-primary font-bold">
              Recovery Stake ({formatMoney(1, currency)} Anchor):
            </span>
            <span className="text-cyan-400 font-black">
              {formatMoney(martingaleState.currentStake, currency)} · Step {martingaleState.currentStep}/{martingaleState.maxSteps}
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
              {martingaleState.recoveryMode}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-theme-secondary">Highest-Win Gate:</span>
            <span className={`font-bold ${highestWinGate?.passed ? 'text-emerald-400' : 'text-amber-400'}`}>
              {highestWinGate?.passed ? `PASSED (${highestWinGate.winProbabilityScore}%)` : 'SELECTIVE FILTER'}
            </span>
          </div>
        </div>
      )}

      {/* ASIRE Autonomous Symbol Intelligence Status */}
      {asireSnapshot && (
        <div className="p-3.5 surface-muted border border-theme rounded-xl flex flex-col gap-2 text-xs font-mono tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <span className="text-theme-primary font-bold">ASIRE Symbol Intelligence</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  asireSnapshot.transitionState === 'PENDING_VERIFICATION'
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                    : asireSnapshot.lastDecision?.action === 'SWITCH'
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                    : asireSnapshot.lastDecision?.action === 'BLOCKED'
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                    : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                }`}
              >
                {asireSnapshot.transitionState === 'PENDING_VERIFICATION'
                  ? `VERIFYING ${asireSnapshot.pendingTargetSymbol}`
                  : asireSnapshot.lastDecision?.action || 'READY'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-theme-secondary">
              <span>
                Active: <strong className="text-theme-primary">{asireSnapshot.activeSymbol}</strong>
              </span>
              <span>
                Rotations:{' '}
                <strong className="text-cyan-400">
                  {asireSnapshot.rotationsThisSession}/{asireSnapshot.policy.maxRotationsPerSession}
                </strong>
              </span>
              <span>
                Cooldown:{' '}
                <strong className={asireSnapshot.cooldownRemainingSeconds > 0 ? 'text-amber-400' : 'text-emerald-400'}>
                  {asireSnapshot.cooldownRemainingSeconds > 0 ? `${asireSnapshot.cooldownRemainingSeconds}s` : 'READY'}
                </strong>
              </span>
            </div>
          </div>

          {asireSnapshot.lastDecision && (
            <div className="text-[11px] text-theme-secondary flex flex-wrap items-center justify-between gap-2">
              <span className="truncate">{asireSnapshot.lastDecision.reason}</span>
              {asireSnapshot.lastDecision.targetSymbol && (
                <span className="text-[10px] text-cyan-400 shrink-0">
                  Top Alt: {asireSnapshot.lastDecision.targetSymbol} ({asireSnapshot.lastDecision.scoreDelta >= 0 ? '+' : ''}
                  {asireSnapshot.lastDecision.scoreDelta.toFixed(1)} pts)
                </span>
              )}
            </div>
          )}

          {(asireSnapshot.lastScanMetrics || asireSnapshot.telemetry) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-theme-secondary pt-1 border-t border-theme">
              {asireSnapshot.lastScanMetrics && (
                <>
                  <span>
                    Universe:{' '}
                    <strong className="text-theme-primary">
                      {asireSnapshot.lastScanMetrics.scannedCount}/{asireSnapshot.lastScanMetrics.totalUniverse}
                    </strong>{' '}
                    ({asireSnapshot.lastScanMetrics.eligibleCount} eligible
                    {asireSnapshot.lastScanMetrics.failedCount > 0
                      ? `, ${asireSnapshot.lastScanMetrics.failedCount} failed`
                      : ''}
                    )
                  </span>
                  <span>
                    Scan Time: <strong className="text-cyan-400">{asireSnapshot.lastScanMetrics.durationMs}ms</strong>
                  </span>
                </>
              )}
              {asireSnapshot.telemetry && (
                <span>
                  Rotations: <strong className="text-emerald-400">{asireSnapshot.telemetry.rotationCommits}</strong>/
                  {asireSnapshot.telemetry.rotationAttempts} commits
                  {asireSnapshot.telemetry.rotationRollbacks > 0 && (
                    <span className="text-amber-400"> ({asireSnapshot.telemetry.rotationRollbacks} rollback)</span>
                  )}
                </span>
              )}
            </div>
          )}

          {Object.values(asireSnapshot.quarantinedSymbols || {}).some((q) => q.quarantined) && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-theme">
              <span className="text-[10px] text-rose-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Quarantined:
              </span>
              {Object.values(asireSnapshot.quarantinedSymbols)
                .filter((q) => q.quarantined)
                .map((q) => (
                  <button
                    key={q.symbol}
                    type="button"
                    onClick={() => onClearQuarantine?.(q.symbol)}
                    className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-[10px]"
                    title="Click to release quarantine"
                  >
                    {q.symbol} ({q.failureCount} fails) ×
                  </button>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Live Execution Activity Logs */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-theme-primary font-bold flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>Execution Log</span>
          </span>
          <button
            type="button"
            onClick={onClearLogs}
            className="text-[10px] text-theme-muted hover:text-theme-primary underline"
          >
            Clear
          </button>
        </div>

        <div className="h-40 overflow-y-auto surface-muted border border-theme rounded-xl p-3 font-mono text-[11px] flex flex-col gap-1.5 tabular-nums">
          {logs.length === 0 ? (
            <div className="text-theme-muted italic text-center my-auto">
              Listening to market ticks and execution gates…
            </div>
          ) : (
            logs.map((log, idx) => (
              <div key={idx} className="flex items-start gap-2 leading-relaxed">
                <span className="text-theme-muted shrink-0">[{log.time}]</span>
                <span
                  className={
                    log.type === 'success'
                      ? 'text-emerald-400'
                      : log.type === 'error'
                      ? 'text-rose-400'
                      : log.type === 'warn'
                      ? 'text-amber-400'
                      : 'text-theme-secondary'
                  }
                >
                  {log.message}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

