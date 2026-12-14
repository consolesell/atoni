import React, { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Clock,
  Wallet,
  Zap,
  Sparkles,
  ShieldCheck,
  Calculator,
  Crosshair,
  Sliders,
  AlertTriangle,
  Info,
  Lock,
} from 'lucide-react';
import {
  ACDEResult,
  AIPredictionResult,
  DecisionResult,
  DurationGovernanceMode,
  PositionSizingMode,
  CoreRiskMetrics,
  TrailingStopConfig,
} from '../types/trading';
import { TradeDurationUnit, SniperConfluenceResult } from '../types/sniper';
import { PRESET_DURATIONS } from '../lib/sniperEngine';
import {
  formatDurationLabel,
  STRICT_MIN_DURATION_MINUTES,
  STRICT_MAX_DURATION_MINUTES,
} from '../lib/adaptiveDurationEngine';
import { DEFAULT_TRAILING_STOP_CONFIG } from '../lib/trailingStopEngine';
import {
  calculateTargetProfitAmount,
  calculateMinimumSaleValue,
  sanitizeTakeProfitPercent,
} from '../lib/earlySellingEngine';
import {
  DEFAULT_TAKE_PROFIT_PERCENT,
  MAX_TAKE_PROFIT_PERCENT,
  MIN_TAKE_PROFIT_PERCENT,
} from '../lib/configurationManager';
import { sound } from '../lib/soundEngine';
import { formatMoney, formatSignedMoney, stepStake } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';
import { useTerminalSettings } from '../context/TerminalSettingsContext';
import { SniperControlsPanel } from './SniperControlsPanel';

interface TradeControlsProps {
  stake: number;
  onStakeChange: (stake: number) => void;
  duration: number;
  durationUnit?: TradeDurationUnit;
  onDurationChange: (duration: number, unit?: TradeDurationUnit) => void;
  direction: 'CALL' | 'PUT';
  onDirectionChange: (dir: 'CALL' | 'PUT') => void;
  onExecuteTrade: (customTSL?: TrailingStopConfig) => void;
  isExecuting: boolean;
  aiPrediction: AIPredictionResult | null;
  algorithmicDecision: DecisionResult | null;
  currency?: string;
  minStake?: number;
  maxStake?: number;
  decimals?: number;
  isLiveMode?: boolean;
  sizingMode?: PositionSizingMode;
  onSizingModeChange?: (mode: PositionSizingMode) => void;
  riskMetrics?: CoreRiskMetrics | null;
  recommendedKellyStake?: number;
  sniperSetup?: SniperConfluenceResult | null;
  currentPrice?: number;
  onExecuteSniperTrade?: (direction: 'CALL' | 'PUT', stake: number, duration: number, unit: TradeDurationUnit, trailingStop?: TrailingStopConfig) => void;
  isSniperTriggerArmed?: boolean;
  onToggleSniperTrigger?: () => void;
  trailingStopConfig?: TrailingStopConfig;
  onTrailingStopConfigChange?: (config: TrailingStopConfig) => void;
  onOpenQuickSettings?: () => void;
  acdeEvaluation?: ACDEResult | null;
  durationGovernanceMode?: DurationGovernanceMode;
}

export const TradeControls: React.FC<TradeControlsProps> = ({
  stake,
  onStakeChange,
  duration,
  durationUnit = 'minutes',
  onDurationChange,
  direction,
  onDirectionChange,
  onExecuteTrade,
  isExecuting,
  aiPrediction,
  algorithmicDecision,
  currency = 'USD',
  minStake: propMinStake,
  maxStake: propMaxStake,
  decimals = 3,
  isLiveMode = false,
  sizingMode = 'KELLY_HALF',
  onSizingModeChange,
  riskMetrics,
  recommendedKellyStake,
  sniperSetup,
  currentPrice = 1000,
  onExecuteSniperTrade,
  isSniperTriggerArmed = false,
  onToggleSniperTrigger,
  trailingStopConfig = DEFAULT_TRAILING_STOP_CONFIG,
  onTrailingStopConfigChange: _onTrailingStopConfigChange,
  onOpenQuickSettings,
  acdeEvaluation = null,
  durationGovernanceMode = 'ADAPTIVE_AUTO',
}) => {
  const { settings, updateEarlyExit } = useTerminalSettings();
  const minStake = propMinStake ?? settings.risk.minStake ?? 0.35;
  const maxStake = propMaxStake ?? 10000;
  const exitPolicy = settings.earlyExit;
  const activeTakeProfitPercent = exitPolicy?.takeProfitPercent ?? DEFAULT_TAKE_PROFIT_PERCENT;
  const minTpPercent = exitPolicy?.minTakeProfitPercent ?? MIN_TAKE_PROFIT_PERCENT;
  const maxTpPercent = exitPolicy?.maxTakeProfitPercent ?? MAX_TAKE_PROFIT_PERCENT;
  const profitTrailingEnabled = exitPolicy?.profitTrailingEnabled !== false;
  const trailingActivationPct = exitPolicy?.trailingActivationPercent ?? 15;
  const trailingDistancePct = exitPolicy?.trailingDistancePercent ?? 10;
  const minLockedPct = exitPolicy?.minimumLockedProfitPercent ?? 5;

  const [activeDeckTab, setActiveDeckTab] = useState<'standard' | 'sniper'>(
    sniperSetup?.isPrimed ? 'sniper' : 'standard'
  );
  const [stakeInput, setStakeInput] = useState<string>(String(stake));
  const [durationInput, setDurationInput] = useState<string>(String(duration));
  const [durationError, setDurationError] = useState<string | null>(null);
  const [tpInput, setTpInput] = useState<string>(String(activeTakeProfitPercent));
  const [tpError, setTpError] = useState<string | null>(null);
  const [tpSavedMsg, setTpSavedMsg] = useState<string | null>(null);
  const [showCustomTp, setShowCustomTp] = useState<boolean>(
    ![20, 30, 40, 50, 60].includes(activeTakeProfitPercent)
  );

  React.useEffect(() => {
    setDurationInput(String(duration));
  }, [duration]);

  React.useEffect(() => {
    setStakeInput(String(stake));
  }, [stake]);

  React.useEffect(() => {
    setTpInput(String(activeTakeProfitPercent));
    if (![20, 30, 40, 50, 60].includes(activeTakeProfitPercent)) {
      setShowCustomTp(true);
    }
  }, [activeTakeProfitPercent]);

  const applyTakeProfitTarget = (rawPercent: number, showNotice = true) => {
    if (!Number.isFinite(rawPercent) || rawPercent <= 0) {
      setTpError('Take profit must be a positive number.');
      return;
    }
    if (rawPercent < minTpPercent || rawPercent > maxTpPercent) {
      setTpError(`Allowed take-profit range: ${minTpPercent}% – ${maxTpPercent}%.`);
      return;
    }
    const clean = sanitizeTakeProfitPercent(rawPercent, minTpPercent, maxTpPercent);
    setTpError(null);
    setTpInput(String(clean));
    updateEarlyExit({
      takeProfitPercent: clean,
      profitTargetPercent: clean,
    });
    triggerHaptic('selection');
    sound.play('click');
    if (showNotice) {
      setTpSavedMsg(`Saved +${clean}% for new contracts`);
      window.setTimeout(() => setTpSavedMsg(null), 2200);
    }
  };

  const quickStakes = React.useMemo(() => {
    const base = minStake < 1 ? [Number(minStake.toFixed(2)), 1, 5, 10, 25, 50] : [1, 5, 10, 25, 50, 100];
    return Array.from(new Set(base.filter((v) => v >= minStake && v <= maxStake))).slice(0, 6);
  }, [minStake, maxStake]);

  const filteredPresets = PRESET_DURATIONS.filter((d) => d.unit === 'minutes');
  const targetProfitAmount = calculateTargetProfitAmount(stake, activeTakeProfitPercent);
  const minimumSaleValue = calculateMinimumSaleValue(stake, activeTakeProfitPercent);

  // Benchmark payout multiplier (~95% standard Rise/Fall benchmark on Deriv prior to live proposal)
  const benchmarkPayoutRate = 0.95;
  const estimatedNetProfit = stake * benchmarkPayoutRate;
  const estimatedTotalPayout = stake + estimatedNetProfit;

  const handleDirectionSelect = (dir: 'CALL' | 'PUT') => {
    onDirectionChange(dir);
    triggerHaptic('light');
    sound.play('click');
  };

  const handleExecute = () => {
    triggerHaptic('medium');
    sound.play('trade');
    onExecuteTrade(trailingStopConfig);
  };

  const handleModeSelect = (mode: PositionSizingMode) => {
    onSizingModeChange?.(mode);
    triggerHaptic('light');
    sound.play('kelly_calc');
  };

  const handleStrictDurationSelect = (mins: number) => {
    if (!Number.isInteger(mins) || mins < STRICT_MIN_DURATION_MINUTES || mins > STRICT_MAX_DURATION_MINUTES) {
      setDurationError(`Duration must be a whole integer between ${STRICT_MIN_DURATION_MINUTES} and ${STRICT_MAX_DURATION_MINUTES} minutes.`);
      return;
    }
    setDurationError(null);
    setDurationInput(String(mins));
    onDurationChange(mins, 'minutes');
    triggerHaptic('light');
    sound.play('click');
  };

  const handleStakeStep = (dir: 1 | -1) => {
    const next = stepStake(stake, dir, minStake, maxStake);
    setStakeInput(String(next));
    onStakeChange(next);
    triggerHaptic('light');
    sound.play('click');
  };

  const acdeRec = acdeEvaluation?.recommendation || null;
  const aiRecommendedDuration = acdeEvaluation
    ? acdeEvaluation.action === 'HOLD'
      ? 'HOLD'
      : `${formatDurationLabel(acdeEvaluation.duration, acdeEvaluation.unit)}${
          typeof acdeRec?.confidence === 'number' ? ` · ${acdeRec.confidence}%` : ''
        }`
    : sniperSetup?.recommendedDuration?.label ||
      (aiPrediction?.duration_recommendation
        ? formatDurationLabel(
            aiPrediction.duration_recommendation.value,
            aiPrediction.duration_recommendation.unit
          )
        : algorithmicDecision?.durationUnit
        ? formatDurationLabel(
            algorithmicDecision.duration,
            algorithmicDecision.durationUnit
          )
        : null);

  return (
    <div className="flex flex-col gap-3">
      {/* Top Deck Mode Switcher: Sniper HUD vs Standard Controls & Quick Settings */}
      <div className="flex items-center justify-between surface-card p-1.5 rounded-xl border border-theme gap-1.5">
        <div className="grid grid-cols-2 gap-1 flex-1 text-xs font-mono" role="tablist" aria-label="Execution deck mode">
          <button
            type="button"
            role="tab"
            aria-selected={activeDeckTab === 'sniper'}
            onClick={() => {
              setActiveDeckTab('sniper');
              triggerHaptic('light');
              sound.play('click');
            }}
            className={`min-h-[40px] py-2 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-all ${
              activeDeckTab === 'sniper'
                ? 'bg-gradient-to-r from-cyan-500 to-teal-500 text-slate-950 font-black shadow-md shadow-cyan-500/20'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <Crosshair className="w-4 h-4 shrink-0" />
            <span>Sniper Mode</span>
            {sniperSetup?.isPrimed && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="Sniper setup primed" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeDeckTab === 'standard'}
            onClick={() => {
              setActiveDeckTab('standard');
              triggerHaptic('light');
              sound.play('click');
            }}
            className={`min-h-[40px] py-2 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-all ${
              activeDeckTab === 'standard'
                ? 'surface-elevated text-theme-primary font-black shadow-sm border border-theme'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <Sliders className="w-4 h-4 shrink-0" />
            <span>Standard Deck</span>
          </button>
        </div>

        {onOpenQuickSettings && (
          <button
            type="button"
            onClick={() => {
              onOpenQuickSettings();
              triggerHaptic('light');
              sound.play('click');
            }}
            className="min-h-[40px] px-2.5 py-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/35 transition-all flex items-center gap-1 font-mono text-xs font-bold shrink-0 active:scale-95"
            title="Quick Settings (Stake, Duration, AI Gate & Sync)"
            aria-label="Quick Settings"
          >
            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Quick</span>
          </button>
        )}
      </div>

      {/* RENDER VIEW: SNIPER MODE */}
      {activeDeckTab === 'sniper' && (
        sniperSetup ? (
          <SniperControlsPanel
            sniperSetup={sniperSetup}
            currentPrice={currentPrice}
            decimals={decimals}
            duration={duration}
            durationUnit={durationUnit}
            onDurationChange={onDurationChange}
            stake={stake}
            currency={currency}
            onExecuteSniper={(dir, s, d, u) => {
              if (onExecuteSniperTrade) {
                onExecuteSniperTrade(dir, s, d, u, trailingStopConfig);
              } else {
                onDirectionChange(dir);
                onStakeChange(s);
                onDurationChange(d, u);
                onExecuteTrade(trailingStopConfig);
              }
            }}
            isExecuting={isExecuting}
            isSniperTriggerArmed={isSniperTriggerArmed}
            onToggleSniperTrigger={onToggleSniperTrigger || (() => {})}
          />
        ) : (
          <div className="flex flex-col items-center justify-center p-7 surface-card border border-theme rounded-xl text-center space-y-2.5 shadow-lg">
            <div className="p-3 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-cyan-400">
              <Crosshair className="w-6 h-6" />
            </div>
            <div className="font-bold text-sm text-theme-primary">Calibrating Confluence Vectors</div>
            <p className="text-xs text-theme-secondary max-w-xs leading-relaxed">
              Synthesizing live market ticks, volatility channels, and multi-indicator confluence for sniper readiness.
            </p>
          </div>
        )
      )}

      {/* RENDER VIEW: STANDARD DECK */}
      {activeDeckTab === 'standard' && (
        <div className="flex flex-col gap-3.5 p-4 sm:p-5 surface-card border border-theme rounded-xl shadow-lg backdrop-blur-md">
          {/* Header & Account Readiness Strip */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold font-sans tracking-wide text-theme-primary flex items-center gap-2">
              <Zap className="w-4 h-4 text-cyan-400" />
              <span>Execution Deck</span>
            </h2>
            <span
              className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border ${
                isLiveMode
                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
              }`}
            >
              {isLiveMode ? 'REAL ACCOUNT' : 'DEMO ACCOUNT'}
            </span>
          </div>

          {/* Rise / Fall Direction Switcher */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleDirectionSelect('CALL')}
              className={`relative min-h-[60px] flex flex-col items-center justify-center p-3 rounded-xl border font-mono transition-all ${
                direction === 'CALL'
                  ? 'bg-gradient-to-br from-emerald-500/20 to-teal-900/25 border-emerald-500/80 text-theme-primary shadow-md shadow-emerald-500/15'
                  : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
              }`}
            >
              <div className="flex items-center gap-1.5 font-black text-sm sm:text-base text-emerald-400">
                <TrendingUp className="w-4 h-4" />
                <span>RISE (CALL)</span>
              </div>
              <span className="text-[10px] text-theme-secondary mt-0.5">Higher than spot</span>
              {direction === 'CALL' && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleDirectionSelect('PUT')}
              className={`relative min-h-[60px] flex flex-col items-center justify-center p-3 rounded-xl border font-mono transition-all ${
                direction === 'PUT'
                  ? 'bg-gradient-to-br from-rose-500/20 to-pink-900/25 border-rose-500/80 text-theme-primary shadow-md shadow-rose-500/15'
                  : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
              }`}
            >
              <div className="flex items-center gap-1.5 font-black text-sm sm:text-base text-rose-400">
                <TrendingDown className="w-4 h-4" />
                <span>FALL (PUT)</span>
              </div>
              <span className="text-[10px] text-theme-secondary mt-0.5">Lower than spot</span>
              {direction === 'PUT' && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-400" />
              )}
            </button>
          </div>

          {/* Position Sizing Selector */}
          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-theme-primary font-bold flex items-center gap-1.5">
                <Calculator className="w-3.5 h-3.5 text-cyan-400" />
                <span>Position Sizing</span>
              </span>
              <span className="text-[10px] font-mono text-emerald-400">
                Kelly & Risk Governed
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-xs font-mono">
              <button
                type="button"
                onClick={() => handleModeSelect('KELLY_HALF')}
                className={`min-h-[36px] py-1.5 px-2 rounded-lg text-center transition-all border ${
                  sizingMode === 'KELLY_HALF'
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/50 font-bold'
                    : 'surface-card text-theme-secondary hover:text-theme-primary border-theme'
                }`}
              >
                Half-Kelly
              </button>
              <button
                type="button"
                onClick={() => handleModeSelect('KELLY_QUARTER')}
                className={`min-h-[36px] py-1.5 px-2 rounded-lg text-center transition-all border ${
                  sizingMode === 'KELLY_QUARTER'
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/50 font-bold'
                    : 'surface-card text-theme-secondary hover:text-theme-primary border-theme'
                }`}
              >
                Quarter-Kelly
              </button>
              <button
                type="button"
                onClick={() => handleModeSelect('FIXED')}
                className={`min-h-[36px] py-1.5 px-2 rounded-lg text-center transition-all border ${
                  sizingMode === 'FIXED'
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/50 font-bold'
                    : 'surface-card text-theme-secondary hover:text-theme-primary border-theme'
                }`}
              >
                Fixed
              </button>
            </div>

            {sizingMode !== 'FIXED' && typeof recommendedKellyStake === 'number' && Number.isFinite(recommendedKellyStake) && (
              <div className="flex items-center justify-between text-[11px] font-mono surface-card px-2.5 py-1.5 rounded-lg border border-theme tabular-nums">
                <span className="text-theme-secondary flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Dynamic Stake Bound</span>
                </span>
                <span className="text-emerald-400 font-bold">
                  {formatMoney(recommendedKellyStake, currency)} {currency}
                </span>
              </div>
            )}
          </div>

          {/* Stake Selector */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <label htmlFor="stake-amount-input" className="text-theme-secondary flex items-center gap-1.5 cursor-pointer">
                <Wallet className="w-3.5 h-3.5 text-cyan-400" />
                <span>Stake ({currency}) · Min {formatMoney(minStake, currency)}</span>
              </label>
              <span className="text-theme-primary font-bold">{formatMoney(stake, currency)}</span>
            </div>

            <div className="relative flex items-center">
              <input
                id="stake-amount-input"
                type="number"
                min={minStake}
                max={maxStake}
                step={stake < 1 ? '0.05' : '0.5'}
                value={stakeInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setStakeInput(val);
                  const num = parseFloat(val);
                  if (!isNaN(num) && num >= minStake) {
                    onStakeChange(Math.min(maxStake, num));
                  }
                }}
                onBlur={() => {
                  const num = parseFloat(stakeInput);
                  if (isNaN(num) || num < minStake) {
                    setStakeInput(String(minStake));
                    onStakeChange(minStake);
                  } else {
                    const clamped = Math.max(minStake, Math.min(maxStake, Number(num.toFixed(2))));
                    setStakeInput(String(clamped));
                    onStakeChange(clamped);
                  }
                }}
                className="w-full min-h-[44px] surface-muted border border-theme hover:border-cyan-500/60 focus:border-cyan-500 text-theme-primary font-mono font-bold text-base tabular-nums rounded-xl pl-3.5 pr-24 py-2 outline-none transition-all"
              />
              <div className="absolute right-1.5 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStakeStep(-1)}
                  className="min-h-[34px] px-2.5 py-1 surface-card hover:surface-elevated text-theme-secondary hover:text-theme-primary rounded-lg font-mono text-xs border border-theme active:scale-95"
                  aria-label="Decrease stake"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => handleStakeStep(1)}
                  className="min-h-[34px] px-2.5 py-1 surface-card hover:surface-elevated text-cyan-400 rounded-lg font-mono text-xs border border-theme active:scale-95"
                  aria-label="Increase stake"
                >
                  +
                </button>
              </div>
            </div>

            {/* Quick Stake Buttons */}
            <div className="grid grid-cols-6 gap-1.5">
              {quickStakes.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    onStakeChange(val);
                    triggerHaptic('light');
                    sound.play('click');
                  }}
                  className={`min-h-[34px] py-1 rounded-lg text-[11px] font-mono font-semibold tabular-nums transition-all border ${
                    Math.abs(stake - val) < 0.001
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 font-bold'
                      : 'surface-muted text-theme-secondary hover:text-theme-primary border-theme'
                  }`}
                >
                  {formatMoney(val, currency, { decimals: val % 1 === 0 ? 0 : 2 })}
                </button>
              ))}
            </div>
          </div>

          {/* Duration Selector (ACDE Governed) */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-mono flex-wrap gap-1.5">
              <span className="text-theme-secondary flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                <span>Expiry · {durationGovernanceMode === 'MANUAL_OVERRIDE' ? 'Manual' : 'ACDE Auto'}</span>
              </span>
              <div className="flex items-center gap-1.5">
                {acdeEvaluation?.calibration?.uncalibrated && (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded surface-muted text-theme-secondary border border-theme"
                    title={acdeEvaluation.calibration.reason}
                  >
                    Uncalibrated
                  </span>
                )}
                {aiRecommendedDuration && (
                  <button
                    type="button"
                    onClick={() => {
                      if (acdeEvaluation && acdeEvaluation.action === 'SELECT') {
                        onDurationChange(acdeEvaluation.duration, acdeEvaluation.unit as TradeDurationUnit);
                        triggerHaptic('light');
                        sound.play('click');
                      }
                    }}
                    title={acdeEvaluation?.holdReason || acdeRec?.rationale || 'Apply ACDE recommended duration'}
                    className={`text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg border font-semibold transition-all ${
                      acdeEvaluation?.action === 'HOLD'
                        ? 'text-amber-300 bg-amber-500/10 border-amber-500/40'
                        : 'text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border-cyan-500/40 cursor-pointer'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>ACDE: {aiRecommendedDuration}</span>
                  </button>
                )}
              </div>
            </div>

            {acdeEvaluation?.action === 'HOLD' && acdeEvaluation.holdReason && (
              <div className="text-[11px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 rounded-lg">
                ACDE HOLD: {acdeEvaluation.holdReason}
              </div>
            )}

            {/* Locked Unit Policy & Manual Whole-Minute Stepper (45–59m) */}
            <div className="flex items-center justify-between gap-2 surface-muted p-2 rounded-xl border border-theme text-[11px] font-mono">
              <div className="flex flex-col min-w-0">
                <span className="text-cyan-400 font-bold">Minutes (&quot;m&quot;) · Locked</span>
                <span className="text-[10px] text-theme-muted">Allowed range: 45–59 whole mins</span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleStrictDurationSelect(duration - 1)}
                  disabled={duration <= STRICT_MIN_DURATION_MINUTES}
                  className="min-h-[34px] min-w-[34px] surface-card hover:surface-elevated text-theme-secondary hover:text-theme-primary rounded-lg font-mono text-xs border border-theme disabled:opacity-40"
                  aria-label="Decrease duration by 1 minute"
                >
                  −
                </button>
                <input
                  type="number"
                  min={STRICT_MIN_DURATION_MINUTES}
                  max={STRICT_MAX_DURATION_MINUTES}
                  step={1}
                  value={durationInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDurationInput(val);
                    const num = Number(val);
                    if (
                      Number.isInteger(num) &&
                      num >= STRICT_MIN_DURATION_MINUTES &&
                      num <= STRICT_MAX_DURATION_MINUTES
                    ) {
                      setDurationError(null);
                      onDurationChange(num, 'minutes');
                    } else if (val.trim() !== '') {
                      setDurationError(`Rejected: ${val}m is outside strict 45–59 whole minutes.`);
                    }
                  }}
                  onBlur={() => {
                    const num = Number(durationInput);
                    if (
                      !Number.isInteger(num) ||
                      num < STRICT_MIN_DURATION_MINUTES ||
                      num > STRICT_MAX_DURATION_MINUTES
                    ) {
                      setDurationInput(String(duration));
                    }
                  }}
                  aria-label="Contract duration in whole minutes (45 to 59)"
                  className="w-14 min-h-[34px] text-center surface-card border border-theme rounded-lg text-theme-primary font-bold tabular-nums outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  onClick={() => handleStrictDurationSelect(duration + 1)}
                  disabled={duration >= STRICT_MAX_DURATION_MINUTES}
                  className="min-h-[34px] min-w-[34px] surface-card hover:surface-elevated text-cyan-400 rounded-lg font-mono text-xs border border-theme disabled:opacity-40"
                  aria-label="Increase duration by 1 minute"
                >
                  +
                </button>
              </div>
            </div>

            {durationError && (
              <div className="text-[10px] font-mono text-rose-300 bg-rose-500/10 border border-rose-500/30 px-2.5 py-1.5 rounded-lg">
                {durationError}
              </div>
            )}

            {/* Duration Presets (45m–59m Whole Minutes) */}
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {filteredPresets.map((preset) => {
                const isSelected = duration === preset.value && durationUnit === preset.unit;

                return (
                  <button
                    key={`${preset.unit}-${preset.value}`}
                    type="button"
                    onClick={() => handleStrictDurationSelect(preset.value)}
                    className={`min-h-[38px] py-1.5 rounded-xl text-xs font-mono font-bold transition-all border ${
                      isSelected
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-black shadow-sm shadow-cyan-500/25'
                        : 'surface-muted text-theme-secondary hover:text-theme-primary border-theme'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Configurable Take-Profit Target & Profit Trailing Policy Card */}
          <div className="p-3 rounded-xl border bg-emerald-500/10 border-emerald-500/35 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-1.5 rounded-lg border bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-mono font-bold text-theme-primary flex items-center gap-1.5 flex-wrap">
                    <span>Take-Profit +{activeTakeProfitPercent}%</span>
                    {tpSavedMsg && (
                      <span className="text-[10px] font-bold text-emerald-400">· {tpSavedMsg}</span>
                    )}
                  </div>
                  <p className="text-[10px] text-theme-secondary font-mono truncate">
                    Applies to new contracts · live quote required
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowCustomTp(false);
                  applyTakeProfitTarget(DEFAULT_TAKE_PROFIT_PERCENT);
                }}
                className="px-2 py-1 rounded-lg surface-card border border-theme text-[10px] font-mono text-theme-secondary hover:text-theme-primary shrink-0 cursor-pointer"
                title="Reset Take-Profit to default 40%"
              >
                Reset 40%
              </button>
            </div>

            {/* Take-Profit Presets + Custom Toggle */}
            <div className="grid grid-cols-6 gap-1 font-mono text-[11px]">
              {[20, 30, 40, 50, 60].map((pct) => {
                const active = !showCustomTp && Math.abs(activeTakeProfitPercent - pct) < 0.01;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      setShowCustomTp(false);
                      applyTakeProfitTarget(pct);
                    }}
                    className={`min-h-[34px] py-1 rounded-lg font-bold transition-all border cursor-pointer tabular-nums ${
                      active
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm'
                        : 'surface-card text-theme-secondary hover:text-theme-primary border-theme'
                    }`}
                  >
                    +{pct}%
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setShowCustomTp((v) => !v);
                  setTpInput(String(activeTakeProfitPercent));
                  setTpError(null);
                }}
                className={`min-h-[34px] py-1 rounded-lg font-bold transition-all border cursor-pointer ${
                  showCustomTp || ![20, 30, 40, 50, 60].includes(activeTakeProfitPercent)
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                    : 'surface-card text-theme-secondary hover:text-theme-primary border-theme'
                }`}
              >
                Custom
              </button>
            </div>

            {showCustomTp && (
              <div className="flex items-center gap-1.5 font-mono text-xs">
                <input
                  type="number"
                  min={minTpPercent}
                  max={maxTpPercent}
                  step="1"
                  value={tpInput}
                  onChange={(e) => {
                    setTpInput(e.target.value);
                    setTpError(null);
                  }}
                  aria-label="Custom take profit percentage"
                  className="flex-1 min-h-[36px] surface-card border border-theme focus:border-cyan-500 rounded-lg px-2.5 py-1 text-theme-primary font-bold tabular-nums outline-none"
                  placeholder={`${minTpPercent}-${maxTpPercent}%`}
                />
                <button
                  type="button"
                  onClick={() => applyTakeProfitTarget(Number(tpInput))}
                  className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400 transition-colors cursor-pointer"
                >
                  Apply
                </button>
              </div>
            )}

            {tpError && (
              <div className="text-[10px] font-mono text-rose-300 bg-rose-500/10 border border-rose-500/30 px-2 py-1 rounded-lg">
                {tpError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums pt-1 border-t border-emerald-500/20">
              <div className="surface-card px-2.5 py-1.5 rounded-lg border border-theme flex flex-col">
                <span className="text-[10px] text-theme-muted">+{activeTakeProfitPercent}% Target Profit</span>
                <span className="text-emerald-400 font-bold">
                  {formatSignedMoney(targetProfitAmount, currency)}
                </span>
              </div>
              <div className="surface-card px-2.5 py-1.5 rounded-lg border border-theme flex flex-col">
                <span className="text-[10px] text-theme-muted">
                  Min Auto-Sale ({(1 + activeTakeProfitPercent / 100).toFixed(2)}x)
                </span>
                <span className="text-cyan-400 font-bold">
                  {formatMoney(minimumSaleValue, currency)}
                </span>
              </div>
            </div>

            {/* Profit Trailing Quick Status & Toggle */}
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-emerald-500/20 text-[11px] font-mono">
              <div className="min-w-0">
                <div className="font-bold text-theme-primary flex items-center gap-1.5">
                  <span>Profit Trailing</span>
                  <span className={profitTrailingEnabled ? 'text-emerald-400' : 'text-theme-muted'}>
                    {profitTrailingEnabled ? '· ON' : '· OFF'}
                  </span>
                </div>
                <div className="text-[10px] text-theme-secondary truncate tabular-nums">
                  {profitTrailingEnabled
                    ? `Arms +${trailingActivationPct}% · Trail ${trailingDistancePct}% · Floor ≥+${minLockedPct}%`
                    : 'Disabled — only Take-Profit auto-sells'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !profitTrailingEnabled;
                  updateEarlyExit({ profitTrailingEnabled: next });
                  triggerHaptic('selection');
                  sound.play('toggle');
                }}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg border font-bold text-[10px] cursor-pointer shrink-0 transition-all ${
                  profitTrailingEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 hover:bg-emerald-500/30'
                    : 'surface-card text-theme-muted border-theme hover:text-theme-primary'
                }`}
              >
                {profitTrailingEnabled ? 'TRAILING ON' : 'TRAILING OFF'}
              </button>
            </div>
          </div>

          {/* Honest Estimated Payout Benchmark vs Broker Proposal */}
          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1.5 text-xs font-mono tabular-nums">
            <div className="flex items-center justify-between text-theme-secondary">
              <span>Benchmark Return (~95% est.)</span>
              <span className="text-theme-primary font-bold">+{(benchmarkPayoutRate * 100).toFixed(0)}%</span>
            </div>
            <div className="flex items-center justify-between text-theme-secondary">
              <span>Estimated Net Profit</span>
              <span className="text-emerald-400 font-bold">{formatSignedMoney(estimatedNetProfit, currency)}</span>
            </div>
            {riskMetrics && (
              <div className="flex items-center justify-between text-theme-secondary border-t border-theme pt-1">
                <span>Profit Factor / Max DD</span>
                <span className="text-theme-primary font-bold">
                  {riskMetrics.profitFactor.toFixed(2)} / {riskMetrics.maxDrawdownPercent.toFixed(1)}%
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-theme pt-1.5 font-bold text-theme-primary">
              <span>Estimated Total Payout</span>
              <span className="text-cyan-400 text-sm">{formatMoney(estimatedTotalPayout, currency)}</span>
            </div>
            <div className="flex items-start gap-1.5 text-[10px] text-theme-muted pt-0.5 leading-snug font-sans">
              <Info className="w-3 h-3 shrink-0 mt-0.5 text-theme-muted" />
              <span>Pre-trade benchmark estimate; final payout is confirmed by Deriv contract quote on execution.</span>
            </div>
          </div>

          {/* Algorithmic HOLD Safety Advisory */}
          {algorithmicDecision?.action === 'HOLD' && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="font-bold">HOLD GATE · </span>
                <span className="text-amber-200/90">
                  {algorithmicDecision?.reason || 'Market equilibrium — no directional edge'}
                </span>
              </div>
            </div>
          )}

          {/* Main Execution CTA Button */}
          <button
            type="button"
            disabled={isExecuting}
            onClick={handleExecute}
            className={`w-full min-h-[48px] py-3.5 px-4 rounded-xl font-mono font-black text-sm tracking-wide flex items-center justify-center gap-2 transition-all shadow-lg tabular-nums ${
              direction === 'CALL'
                ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 shadow-emerald-500/20 active:scale-[0.98]'
                : 'bg-gradient-to-r from-rose-500 via-pink-500 to-rose-600 hover:from-rose-400 hover:to-pink-500 text-white shadow-rose-500/20 active:scale-[0.98]'
            } ${isExecuting ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {isExecuting ? (
              <span>EXECUTING CONTRACT...</span>
            ) : (
              <>
                {direction === 'CALL' ? <TrendingUp className="w-5 h-5" /> : <TrendingDown className="w-5 h-5" />}
                <span>
                  OPEN {direction === 'CALL' ? 'RISE' : 'FALL'} ({formatMoney(stake, currency)} · {formatDurationLabel(duration, durationUnit)})
                </span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

