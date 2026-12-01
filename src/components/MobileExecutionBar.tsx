import React, { useState, useEffect, useRef } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Plus,
  Bot,
  Clock,
  Mic,
  AlertTriangle,
} from 'lucide-react';
import { sound } from '../lib/soundEngine';
import { voiceInput } from '../lib/voiceInputEngine';
import { AutonomyMode } from '../types/autonomy';
import { TradeDurationUnit } from '../types/sniper';
import { PRESET_DURATIONS, formatDurationLabel } from '../lib/adaptiveDurationEngine';
import { formatMoney, stepStake } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';
import { useTerminalSettings } from '../context/TerminalSettingsContext';

const MOBILE_CYCLE_PRESETS = PRESET_DURATIONS.filter((p) =>
  ['5 Ticks', '15s', '30s', '2m', '5m', '15m', '1h', '1d'].includes(p.label)
);

interface MobileExecutionBarProps {
  stake: number;
  onStakeChange: (s: number) => void;
  duration: number;
  durationUnit?: TradeDurationUnit;
  onDurationChange: (d: number, unit?: TradeDurationUnit) => void;
  onExecute: (direction: 'CALL' | 'PUT') => void;
  isExecuting: boolean;
  botActive?: boolean;
  isAutonomousRunning?: boolean;
  currency?: string;
  minStake?: number;
  maxStake?: number;
  isLiveMode: boolean;
  isHoldAdvised?: boolean;
  holdReason?: string;
  autonomyMode?: AutonomyMode;
  sbagentAutonomyGrant?: boolean;
  onRunAutonomously?: () => void;
  onStopAutonomy?: (reason?: string) => void;
}

export const MobileExecutionBar: React.FC<MobileExecutionBarProps> = ({
  stake,
  onStakeChange,
  duration,
  durationUnit = 'minutes',
  onDurationChange,
  onExecute,
  isExecuting,
  botActive = false,
  isAutonomousRunning = false,
  currency = 'USD',
  minStake: propMinStake,
  maxStake: propMaxStake,
  isHoldAdvised = false,
  holdReason,
}) => {
  const { settings } = useTerminalSettings();
  const minStake = propMinStake ?? settings.risk.minStake ?? 0.35;
  const maxStake = propMaxStake ?? 10000;

  const [isVoiceListening, setIsVoiceListening] = useState(voiceInput.getIsListening());
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = voiceInput.subscribe((listening) => setIsVoiceListening(listening));
    return () => unsub();
  }, []);

  // Dynamically sync real execution bar height to CSS variable for zero-overlap docking
  useEffect(() => {
    if (!barRef.current) return;
    const updateHeight = () => {
      if (barRef.current) {
        const height = barRef.current.offsetHeight;
        document.documentElement.style.setProperty('--mobile-exec-bar-height', `${Math.round(height)}px`);
      }
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(barRef.current);
    return () => ro.disconnect();
  }, []);

  const handleCycleDuration = () => {
    const currentIdx = MOBILE_CYCLE_PRESETS.findIndex(
      (p) => p.value === duration && p.unit === durationUnit
    );
    const nextPreset =
      MOBILE_CYCLE_PRESETS[(currentIdx + 1) % MOBILE_CYCLE_PRESETS.length] || MOBILE_CYCLE_PRESETS[0];
    if (nextPreset) {
      onDurationChange(nextPreset.value, nextPreset.unit);
    }
    triggerHaptic('light');
    sound.play('click');
  };

  const handleToggleVoice = () => {
    triggerHaptic('light');
    sound.play('click');
    voiceInput.toggle();
  };

  const compactStatusLine = isHoldAdvised || botActive || isAutonomousRunning;

  return (
    <div
      ref={barRef}
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 surface-card border-t border-theme backdrop-blur-xl px-2.5 py-2 pb-safe shadow-2xl"
    >
      <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
        {/* Left: Voice Mic, Stake Stepper & Duration Cycle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleVoice}
            className={`min-h-[44px] min-w-[40px] rounded-xl border flex items-center justify-center font-mono text-xs font-bold active:scale-95 transition-all ${
              isVoiceListening
                ? 'bg-rose-500/20 text-rose-400 border-rose-500/60'
                : 'surface-muted border-theme text-theme-secondary hover:text-theme-primary'
            }`}
            title="Hands-free Voice Trading Mic"
            aria-label={isVoiceListening ? 'Stop voice trading mic' : 'Start voice trading mic'}
          >
            <Mic className={`w-4 h-4 ${isVoiceListening ? 'text-rose-400' : 'text-cyan-400'}`} />
          </button>

          {/* Stake Stepper */}
          <div className="flex items-center surface-muted border border-theme rounded-xl p-0.5 font-mono tabular-nums">
            <button
              type="button"
              onClick={() => {
                onStakeChange(stepStake(stake, -1, minStake, maxStake));
                triggerHaptic('light');
                sound.play('click');
              }}
              disabled={isExecuting || stake <= minStake}
              className="min-w-[36px] min-h-[40px] rounded-lg surface-card hover:surface-elevated text-theme-secondary hover:text-theme-primary flex items-center justify-center active:scale-95 transition-all disabled:opacity-40"
              aria-label="Decrease stake"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <div className="px-1.5 text-xs font-bold text-theme-primary text-center min-w-[46px]">
              {formatMoney(stake, currency, { decimals: stake % 1 === 0 ? 0 : 2 })}
            </div>
            <button
              type="button"
              onClick={() => {
                onStakeChange(stepStake(stake, 1, minStake, maxStake));
                triggerHaptic('light');
                sound.play('click');
              }}
              disabled={isExecuting || stake >= maxStake}
              className="min-w-[36px] min-h-[40px] rounded-lg surface-card hover:surface-elevated text-theme-secondary hover:text-theme-primary flex items-center justify-center active:scale-95 transition-all disabled:opacity-40"
              aria-label="Increase stake"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Quick Duration Cycle Button */}
          <button
            type="button"
            onClick={handleCycleDuration}
            className="min-h-[44px] px-2 rounded-xl surface-muted border border-theme text-theme-primary flex items-center gap-1 font-mono text-xs font-bold tabular-nums active:scale-95 transition-all"
            title="Cycle contract duration"
            aria-label={`Duration ${formatDurationLabel(duration, durationUnit)}. Tap to cycle.`}
          >
            <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>{formatDurationLabel(duration, durationUnit)}</span>
          </button>
        </div>

        {/* Right: Primary Execution Buttons (Min Touch Target >= 44px) */}
        <div className="flex-1 grid grid-cols-2 gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              sound.play('trade');
              onExecute('CALL');
            }}
            disabled={isExecuting}
            className="min-h-[46px] px-2 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-mono font-bold text-xs flex items-center justify-center gap-1 shadow-md active:scale-95 transition-all disabled:opacity-50"
          >
            <TrendingUp className="w-4 h-4 shrink-0" />
            <span className="truncate">RISE</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              sound.play('trade');
              onExecute('PUT');
            }}
            disabled={isExecuting}
            className="min-h-[46px] px-2 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-mono font-bold text-xs flex items-center justify-center gap-1 shadow-md active:scale-95 transition-all disabled:opacity-50"
          >
            <TrendingDown className="w-4 h-4 shrink-0" />
            <span className="truncate">FALL</span>
          </button>
        </div>
      </div>

      {/* Single Compact Status Strip (keeps sticky bar <= 15% mobile viewport height) */}
      {compactStatusLine && (
        <div className="max-w-lg mx-auto flex items-center justify-center gap-3 pt-1 text-[10px] font-mono truncate">
          {isHoldAdvised && (
            <span className="flex items-center gap-1 text-amber-300 truncate">
              <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="font-bold">HOLD:</span>
              <span className="truncate text-amber-200/90">{holdReason || 'No clear edge'}</span>
            </span>
          )}
          {(botActive || isAutonomousRunning) && (
            <span className="flex items-center gap-1 text-cyan-400 shrink-0">
              <Bot className="w-3 h-3 shrink-0" />
              <span>{isAutonomousRunning ? 'SBAgent Active' : 'Auto-Bot Active'}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};

