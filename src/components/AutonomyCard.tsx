import React, { useState } from 'react';
import {
  Cpu,
  Play,
  Square,
  Sliders,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { AutonomyMode, AutonomyPreset, AppliedAutonomySettings } from '../types/autonomy';
import { AutonomyLifecycleState, ExecutionModeSetting } from '../types/trading';
import { sound } from '../lib/soundEngine';
import { formatMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface AutonomyCardProps {
  autonomyMode: AutonomyMode;
  lifecycleState?: AutonomyLifecycleState;
  executionMode?: ExecutionModeSetting;
  strategyVersion?: string;
  sbagentAutonomyGrant: boolean;
  autonomyPreset: AutonomyPreset;
  appliedSettings?: AppliedAutonomySettings | null;
  lastError: string[] | string | null;
  onRunAutonomously: () => void;
  onStopAutonomy: (reason?: string) => void;
  onConfigure: () => void;
  currentSymbol: string;
  balance: number;
  currency?: string;
}

export const AutonomyCard: React.FC<AutonomyCardProps> = ({
  autonomyMode,
  lifecycleState,
  executionMode = 'SUPERVISED_AUTO',
  strategyVersion = 'v4.1.0-baseline',
  sbagentAutonomyGrant,
  autonomyPreset,
  appliedSettings,
  lastError,
  onRunAutonomously,
  onStopAutonomy,
  onConfigure,
  currentSymbol,
  currency = 'USD',
}) => {
  const effectiveLifecycle: AutonomyLifecycleState =
    lifecycleState || (autonomyMode === 'RUNNING' ? 'ACTIVE' : autonomyMode === 'ARMED' ? 'PAUSED' : 'OFF');
  const isRunning = effectiveLifecycle === 'ACTIVE' || effectiveLifecycle === 'STARTING' || autonomyMode === 'RUNNING';

  const [configuringPhase, setConfiguringPhase] = useState<'idle' | 'validating' | 'configuring' | 'starting'>('idle');
  const [showErrors, setShowErrors] = useState(true);

  const handlePrimaryClick = () => {
    triggerHaptic('medium');
    sound.play('click');
    if (isRunning) {
      onStopAutonomy('user_button');
    } else {
      setConfiguringPhase('validating');
      setTimeout(() => {
        setConfiguringPhase('configuring');
        setTimeout(() => {
          setConfiguringPhase('starting');
          onRunAutonomously();
          setTimeout(() => setConfiguringPhase('idle'), 450);
        }, 220);
      }, 180);
    }
  };

  const errorList = Array.isArray(lastError)
    ? lastError
    : typeof lastError === 'string'
    ? [lastError]
    : [];

  const statusTone =
    isRunning
      ? 'text-cyan-400'
      : effectiveLifecycle === 'ERROR'
      ? 'text-rose-400'
      : effectiveLifecycle === 'PAUSED'
      ? 'text-amber-300'
      : 'text-theme-secondary';

  return (
    <div
      className={`p-3.5 sm:p-4 rounded-xl border transition-colors backdrop-blur-md shadow-lg ${
        isRunning
          ? 'surface-card border-cyan-500/50'
          : autonomyMode === 'ARMED'
          ? 'surface-card border-amber-500/40'
          : 'surface-card border-theme'
      }`}
    >
      {/* Configuration Phase Feedback */}
      {configuringPhase !== 'idle' && (
        <div className="mb-3 p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/35 text-xs font-mono">
          <div className="flex items-center justify-between text-[11px] text-cyan-300 font-bold mb-1.5">
            <span className="truncate">
              {configuringPhase === 'validating' && '1/3 Validating session & risk ceilings…'}
              {configuringPhase === 'configuring' && '2/3 Calibrating SBAgent & sizing…'}
              {configuringPhase === 'starting' && '3/3 Starting autonomous engine…'}
            </span>
            <span className="text-cyan-400 shrink-0 ml-2 tabular-nums">
              {configuringPhase === 'validating' ? '33%' : configuringPhase === 'configuring' ? '66%' : '100%'}
            </span>
          </div>
          <div className="w-full h-1.5 surface-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 rounded-full transition-all duration-300 ease-out"
              style={{
                width: configuringPhase === 'validating' ? '33%' : configuringPhase === 'configuring' ? '66%' : '100%',
              }}
            />
          </div>
        </div>
      )}

      {/* Top Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
              isRunning
                ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                : 'surface-muted text-theme-secondary border-theme'
            }`}
          >
            <Cpu className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-bold text-sm text-theme-primary font-sans tracking-tight">
                Autonomy Control
              </h3>
              <span className="text-[10px] text-theme-muted font-mono">· {strategyVersion}</span>
            </div>
            <div className={`text-[10px] font-mono font-bold uppercase tracking-wide truncate ${statusTone}`}>
              {effectiveLifecycle} · {executionMode.replace(/_/g, ' ')} ·{' '}
              {sbagentAutonomyGrant ? 'SBAgent Granted' : 'SBAgent Idle'}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              sound.play('click');
              onConfigure();
            }}
            disabled={isRunning}
            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-theme surface-muted hover:surface-elevated text-theme-secondary hover:text-theme-primary text-xs font-mono font-semibold transition-all disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-1.5"
            title="Configure risk bounds and rotation universe"
          >
            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
            <span>Configure</span>
          </button>

          <button
            type="button"
            onClick={handlePrimaryClick}
            className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-1.5 rounded-xl font-mono font-black text-xs tracking-wide transition-all shadow-md flex items-center justify-center gap-2 ${
              isRunning
                ? 'bg-rose-500 hover:bg-rose-600 text-white'
                : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950'
            }`}
          >
            {isRunning ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Autonomy</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Autonomously</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Safeguards & Active Governance Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 surface-muted border border-theme rounded-xl text-[10px] font-mono tabular-nums">
        <div>
          <span className="text-theme-muted block">Target</span>
          <span className="font-bold text-theme-primary truncate block">{currentSymbol}</span>
        </div>
        <div>
          <span className="text-theme-muted block">Stake Cap</span>
          <span className="font-bold text-cyan-400">
            {formatMoney(autonomyPreset.risk.maxStake, currency)} · {autonomyPreset.risk.sizingMode.replace('_', ' ')}
          </span>
        </div>
        <div>
          <span className="text-theme-muted block">Drawdown Cap</span>
          <span className="font-bold text-rose-400 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span>{autonomyPreset.risk.sessionDrawdownCap.toFixed(1)}% Max</span>
          </span>
        </div>
        <div>
          <span className="text-theme-muted block">Universe</span>
          <span className="font-bold text-theme-primary">
            {autonomyPreset.allowedSymbols.length} Symbols
          </span>
        </div>
      </div>

      {/* Prerequisites / Blockers Container */}
      {errorList.length > 0 && showErrors && (
        <div className="mt-3 p-3 bg-rose-500/10 border border-rose-500/35 rounded-xl text-xs font-mono space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-rose-400 font-bold text-[11px]">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Autonomy Prerequisites Unmet ({errorList.length})</span>
            </span>
            <button
              type="button"
              onClick={() => setShowErrors(false)}
              className="text-[10px] text-rose-300 hover:underline"
            >
              Hide
            </button>
          </div>
          <ul className="space-y-1 pl-4 list-disc text-rose-300/90 text-[10px]">
            {errorList.map((err, idx) => (
              <li key={idx} className="leading-snug">{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Live Calibrated Plan Summary */}
      {isRunning && appliedSettings && (
        <div className="mt-2.5 pt-2 border-t border-theme flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-theme-secondary tabular-nums">
          <div className="flex items-center gap-1.5 text-emerald-400 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Calibrated: {formatMoney(appliedSettings.calibratedStake, currency)} stake · {appliedSettings.calibratedDuration}
              {appliedSettings.calibratedDurationUnit.charAt(0)}
            </span>
          </div>
          <span className="text-theme-muted">
            Consensus ≥ {Math.round(appliedSettings.consensusThreshold * 100)}%
          </span>
        </div>
      )}
    </div>
  );
};

