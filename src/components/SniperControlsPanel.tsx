import React, { useState, useEffect } from 'react';
import {
  Crosshair,
  Zap,
  Target,
  Clock,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Sparkles,
  TrendingUp,
  TrendingDown,
  Flame,
  Radio,
  CheckCircle2,
  AlertCircle,
  Volume2,
  Square,
} from 'lucide-react';
import { SniperConfluenceResult, TradeDurationUnit } from '../types/sniper';
import { PRESET_DURATIONS } from '../lib/sniperEngine';
import { sound } from '../lib/soundEngine';
import { voice } from '../lib/voiceEngine';
import { formatMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';
import { VoiceWaveform } from './VoiceWaveformIndicator';

interface SniperControlsPanelProps {
  sniperSetup: SniperConfluenceResult;
  currentPrice: number;
  decimals?: number;
  duration: number;
  durationUnit: TradeDurationUnit;
  onDurationChange: (value: number, unit: TradeDurationUnit) => void;
  stake: number;
  currency?: string;
  onExecuteSniper: (direction: 'CALL' | 'PUT', stake: number, duration: number, unit: TradeDurationUnit) => void;
  isExecuting: boolean;
  isSniperTriggerArmed: boolean;
  onToggleSniperTrigger: () => void;
}

export const SniperControlsPanel: React.FC<SniperControlsPanelProps> = ({
  sniperSetup,
  decimals = 2,
  duration,
  durationUnit,
  onDurationChange,
  stake,
  currency = 'USD',
  onExecuteSniper,
  isExecuting,
  isSniperTriggerArmed,
  onToggleSniperTrigger,
}) => {
  const [showFactors, setShowFactors] = useState(false);
  const [selectedUnit, setSelectedUnit] = useState<TradeDurationUnit>(durationUnit);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(voice.getIsSpeaking());

  useEffect(() => {
    setSelectedUnit(durationUnit);
  }, [durationUnit]);

  useEffect(() => {
    const unsub = voice.subscribeSpeaking((speaking) => {
      setIsSpeaking(speaking);
    });
    return () => unsub();
  }, []);

  const filteredPresets = PRESET_DURATIONS.filter((d) => d.unit === selectedUnit);

  const handleSniperAudioBrief = () => {
    triggerHaptic('light');
    sound.play('click');
    if (isSpeaking) {
      voice.stop();
    } else {
      voice.speakSniperCall({
        symbol: 'Selected Asset',
        direction: sniperSetup.direction,
        score: sniperSetup.score,
        optimalEntry: sniperSetup.optimalEntryPrice,
        takeProfit: sniperSetup.takeProfitPrice,
        stopLoss: sniperSetup.stopLossPrice,
        durationLabel: `${sniperSetup.recommendedDuration.value} ${sniperSetup.recommendedDuration.unit}`,
      });
    }
  };

  const handleUnitTab = (unit: TradeDurationUnit) => {
    setSelectedUnit(unit);
    const firstInUnit = PRESET_DURATIONS.find((d) => d.unit === unit);
    if (firstInUnit) {
      onDurationChange(firstInUnit.value, firstInUnit.unit);
    }
    triggerHaptic('light');
    sound.play('click');
  };

  const handleApplyAdaptiveDuration = () => {
    const rec = sniperSetup.recommendedDuration;
    setSelectedUnit(rec.unit);
    onDurationChange(rec.value, rec.unit);
    triggerHaptic('light');
    sound.play('toggle');
  };

  const handleFireSniper = () => {
    if (sniperSetup.direction === 'NEUTRAL') return;
    triggerHaptic('medium');
    sound.play('trade');
    onExecuteSniper(sniperSetup.direction, stake, duration, durationUnit);
  };

  const scoreBadgeBg =
    sniperSetup.score >= 80
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
      : sniperSetup.score >= 65
      ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40'
      : 'bg-amber-500/15 text-amber-400 border-amber-500/40';

  return (
    <div className="flex flex-col gap-3.5 p-4 sm:p-5 surface-card border border-cyan-500/30 rounded-xl shadow-lg backdrop-blur-md relative overflow-hidden">
      {/* Header: Title & Confluence Readiness */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-400 shrink-0">
            <Crosshair className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold font-mono tracking-wide text-theme-primary flex items-center gap-1.5">
              <span>Sniper Engine</span>
              <span className="text-[10px] text-cyan-400 font-semibold">· Multi-Vector</span>
            </h3>
            <p className="text-[10px] text-theme-secondary font-mono truncate">
              Confluence radar, targets & ACDE timing
            </p>
          </div>
        </div>

        {/* Audio Brief & Readiness */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleSniperAudioBrief}
            className={`min-h-[32px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono transition-all ${
              isSpeaking
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                : 'surface-muted text-theme-secondary hover:text-theme-primary border-theme'
            }`}
            title={isSpeaking ? 'Stop Sniper Briefing' : 'Listen to Sniper Briefing'}
          >
            {isSpeaking ? (
              <>
                <Square className="w-3 h-3 fill-current text-cyan-300 shrink-0" />
                <VoiceWaveform barCount={4} height="xs" color="cyan" active={true} />
                <span className="text-cyan-300 font-semibold text-[11px]">Stop</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden sm:inline">Brief</span>
              </>
            )}
          </button>

          <div className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-mono font-bold tabular-nums ${scoreBadgeBg}`}>
            <Target className="w-3.5 h-3.5" />
            <span>{sniperSetup.score}% · {sniperSetup.readinessLevel.replace(/_/g, ' ')}</span>
          </div>
        </div>
      </div>

      {/* Main Confluence Radar Bar */}
      <div className="flex flex-col gap-1.5 surface-muted p-3 rounded-xl border border-theme">
        <div className="flex items-center justify-between text-xs font-mono gap-2">
          <span className="text-theme-secondary flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            <span>Confluence Bias</span>
          </span>
          <span className="font-bold">
            {sniperSetup.direction === 'CALL' ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" /> RISE / CALL
              </span>
            ) : sniperSetup.direction === 'PUT' ? (
              <span className="text-rose-400 flex items-center gap-1">
                <TrendingDown className="w-3.5 h-3.5" /> FALL / PUT
              </span>
            ) : (
              <span className="text-theme-secondary">NEUTRAL</span>
            )}
          </span>
        </div>

        <div className="w-full surface-card h-2.5 rounded-full overflow-hidden p-0.5 border border-theme">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              sniperSetup.score >= 75
                ? 'bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400'
                : sniperSetup.score >= 60
                ? 'bg-gradient-to-r from-cyan-500 to-sky-400'
                : 'bg-gradient-to-r from-slate-600 to-amber-500'
            }`}
            style={{ width: `${Math.min(100, Math.max(5, sniperSetup.score))}%` }}
          />
        </div>

        <p className="text-[11px] font-mono text-theme-secondary mt-0.5 leading-relaxed">
          {sniperSetup.summaryReason}
        </p>
      </div>

      {/* Target Spot Price Levels (Index Quotes — no currency prefix) */}
      <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
        <div className="p-2.5 rounded-xl surface-muted border border-theme flex flex-col gap-0.5">
          <span className="text-[10px] text-theme-secondary">OPTIMAL SPOT</span>
          <span className="text-sm font-bold text-cyan-400">
            {sniperSetup.optimalEntryPrice.toFixed(decimals)}
          </span>
          <span className="text-[10px] text-theme-muted truncate">
            Δ {sniperSetup.distanceToOptimal >= 0.01 ? `${sniperSetup.distanceToOptimal.toFixed(2)} pts` : 'At Spot'}
          </span>
        </div>

        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col gap-0.5">
          <span className="text-[10px] text-emerald-400 font-bold">TARGET (TP)</span>
          <span className="text-sm font-bold text-emerald-300">
            {sniperSetup.takeProfitPrice.toFixed(decimals)}
          </span>
          <span className="text-[10px] text-emerald-400/80">
            +{(sniperSetup.riskRewardRatio * 1.5).toFixed(1)}x ATR
          </span>
        </div>

        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] text-rose-400 font-bold">STOP (SL)</span>
            <span className="text-[9px] text-amber-300 font-bold">
              {sniperSetup.riskRewardRatio}:1
            </span>
          </div>
          <span className="text-sm font-bold text-rose-300">
            {sniperSetup.stopLossPrice.toFixed(decimals)}
          </span>
          <span className="text-[10px] text-rose-400/80 truncate">
            Invalidation
          </span>
        </div>
      </div>

      {/* ACDE Duration Selection */}
      <div className="flex flex-col gap-2 p-3 surface-muted border border-theme rounded-xl">
        <div className="flex items-center justify-between text-xs font-mono flex-wrap gap-1.5">
          <span className="text-theme-primary font-bold flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
            <span>ACDE Duration</span>
          </span>

          <div className="flex items-center gap-1.5">
            {sniperSetup.recommendedDuration.uncalibrated && (
              <span className="text-[9px] px-1.5 py-0.5 rounded surface-card text-theme-secondary border border-theme font-bold">
                Uncalibrated
              </span>
            )}
            <button
              type="button"
              onClick={handleApplyAdaptiveDuration}
              className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-lg border transition-all font-bold active:scale-95 ${
                sniperSetup.recommendedDuration.action === 'HOLD'
                  ? 'text-amber-300 bg-amber-500/10 border-amber-500/40'
                  : 'text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 border-cyan-500/35'
              }`}
              title={sniperSetup.recommendedDuration.holdReason || sniperSetup.recommendedDuration.rationale}
            >
              <Sparkles className="w-3 h-3 text-cyan-400" />
              <span>
                {sniperSetup.recommendedDuration.action === 'HOLD'
                  ? 'HOLD Advis.'
                  : `Opt: ${sniperSetup.recommendedDuration.label}${
                      typeof sniperSetup.recommendedDuration.confidence === 'number'
                        ? ` · ${sniperSetup.recommendedDuration.confidence}%`
                        : ''
                    }`}
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-1 surface-card p-1 rounded-lg border border-theme text-[11px] font-mono">
          {([
            { id: 'ticks', label: 'Ticks' },
            { id: 'seconds', label: 'Sec' },
            { id: 'minutes', label: 'Min' },
            { id: 'hours', label: 'Hours' },
            { id: 'days', label: 'Days' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleUnitTab(tab.id)}
              className={`min-h-[30px] py-1 rounded text-center font-bold transition-all ${
                selectedUnit === tab.id
                  ? 'bg-cyan-500 text-slate-950 shadow-sm'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
          {filteredPresets.map((preset) => {
            const isSelected = duration === preset.value && durationUnit === preset.unit;
            const isAdaptive =
              sniperSetup.recommendedDuration.value === preset.value &&
              sniperSetup.recommendedDuration.unit === preset.unit;

            return (
              <button
                key={`${preset.unit}-${preset.value}`}
                type="button"
                onClick={() => {
                  onDurationChange(preset.value, preset.unit);
                  triggerHaptic('light');
                  sound.play('click');
                }}
                className={`min-h-[36px] py-1.5 px-2 rounded-xl text-xs font-mono font-bold transition-all relative border ${
                  isSelected
                    ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                    : 'surface-card text-theme-secondary hover:text-theme-primary border-theme'
                }`}
                title={preset.rationale}
              >
                <span>{preset.label}</span>
                {isAdaptive && !isSelected && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-cyan-400" title="ACDE recommended" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Confluence Vector Checklist Toggle */}
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setShowFactors((v) => !v)}
          className="flex items-center justify-between text-xs font-mono text-theme-secondary hover:text-theme-primary py-1"
        >
          <span className="flex items-center gap-1.5 text-[11px]">
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              Confluence Breakdown ({sniperSetup.factors.filter((f) => f.isMet).length}/{sniperSetup.factors.length} Met)
            </span>
          </span>
          {showFactors ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showFactors && (
          <div className="flex flex-col gap-1.5 surface-muted p-2.5 rounded-xl border border-theme text-[11px] font-mono">
            {sniperSetup.factors.map((factor) => (
              <div key={factor.id} className="flex items-start justify-between gap-2 p-1.5 rounded-lg">
                <div className="flex items-start gap-1.5">
                  {factor.isMet ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-theme-muted shrink-0 mt-0.5" />
                  )}
                  <div>
                    <span className={`font-bold ${factor.isMet ? 'text-theme-primary' : 'text-theme-secondary'}`}>
                      {factor.name}
                    </span>
                    <p className="text-[10px] text-theme-secondary">{factor.detail}</p>
                  </div>
                </div>
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                    factor.isMet ? 'bg-emerald-500/15 text-emerald-400' : 'surface-card text-theme-muted'
                  }`}
                >
                  {factor.verdict}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Execution Actions */}
      <div className="flex flex-col sm:flex-row items-center gap-2 pt-0.5">
        <button
          type="button"
          disabled={isExecuting || sniperSetup.direction === 'NEUTRAL'}
          onClick={handleFireSniper}
          className={`flex-1 w-full min-h-[46px] py-3 px-4 rounded-xl font-mono font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-lg tabular-nums ${
            sniperSetup.direction === 'CALL'
              ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:to-teal-400 text-slate-950 active:scale-[0.98]'
              : sniperSetup.direction === 'PUT'
              ? 'bg-gradient-to-r from-rose-500 via-pink-500 to-rose-600 hover:from-rose-400 hover:to-pink-400 text-white active:scale-[0.98]'
              : 'surface-muted text-theme-muted border border-theme cursor-not-allowed'
          } ${isExecuting ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <Zap className="w-4 h-4 shrink-0" />
          <span>
            FIRE {sniperSetup.direction === 'CALL' ? 'RISE' : sniperSetup.direction === 'PUT' ? 'FALL' : 'ORDER'} (
            {formatMoney(stake, currency)} · {duration} {durationUnit.slice(0, 1)})
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onToggleSniperTrigger();
            triggerHaptic('light');
            sound.play('toggle');
          }}
          className={`w-full sm:w-auto min-h-[46px] py-3 px-3.5 rounded-xl font-mono text-xs font-bold flex items-center justify-center gap-1.5 border transition-all ${
            isSniperTriggerArmed
              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
              : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
          }`}
          title={sniperSetup.triggerCondition}
        >
          <Radio className={`w-3.5 h-3.5 ${isSniperTriggerArmed ? 'text-cyan-400' : 'text-theme-muted'}`} />
          <span>{isSniperTriggerArmed ? 'Armed' : 'Arm Trigger'}</span>
        </button>
      </div>
    </div>
  );
};

