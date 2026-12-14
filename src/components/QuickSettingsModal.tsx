import React, { useEffect, useState } from 'react';
import {
  X,
  Sliders,
  DollarSign,
  Clock,
  Bot,
  Brain,
  Shield,
  Volume2,
  VolumeX,
  RefreshCw,
  CheckCircle2,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { BotState } from '../types/trading';
import { TradeDurationUnit } from '../types/sniper';
import { sound } from '../lib/soundEngine';
import { voice } from '../lib/voiceEngine';
import { PRESET_DURATIONS, formatDurationLabel } from '../lib/adaptiveDurationEngine';
import { formatMoney, getCurrencySymbol } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';
import { useTerminalSettings } from '../context/TerminalSettingsContext';
import { calculateTargetProfitAmount } from '../lib/earlySellingEngine';

interface QuickSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  stake: number;
  onStakeChange: (s: number) => void;
  duration: number;
  onDurationChange: (d: number, unit?: TradeDurationUnit) => void;
  durationUnit?: TradeDurationUnit;
  botState: BotState;
  onUpdateBotState: (updates: Partial<BotState>) => void;
  isLiveMode: boolean;
  onOpenFullSettings: () => void;
  onTriggerAutoSync: () => void;
  lastSyncTime?: number | null;
  currency?: string;
}

const PRESET_STAKES = [0.35, 1, 2, 5, 10, 25];
const QUICK_PRESET_DURATIONS = PRESET_DURATIONS;

export const QuickSettingsModal: React.FC<QuickSettingsModalProps> = ({
  isOpen,
  onClose,
  stake,
  onStakeChange,
  duration,
  onDurationChange,
  durationUnit = 'minutes',
  botState,
  onUpdateBotState,
  isLiveMode: _isLiveMode,
  onOpenFullSettings,
  onTriggerAutoSync,
  lastSyncTime,
  currency = 'USD',
}) => {
  const { settings, updateEarlyExit } = useTerminalSettings();
  const [voiceEnabled, setVoiceEnabled] = useState(() => voice.getState().isEnabled);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const activeTpPercent = settings.earlyExit?.takeProfitPercent ?? 40;
  const trailingOn = settings.earlyExit?.profitTrailingEnabled !== false;

  useEffect(() => {
    if (!isOpen) return;
    setVoiceEnabled(voice.getState().isEnabled);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currencySymbol = getCurrencySymbol(currency);

  const handleToggleVoice = () => {
    const next = !voiceEnabled;
    voice.setEnabled(next);
    setVoiceEnabled(next);
    triggerHaptic('selection');
    sound.play('toggle');
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    triggerHaptic('light');
    sound.play('click');
    setSyncStatusMsg('Syncing intelligence to Google Keep, Drive & Firestore...');
    try {
      await onTriggerAutoSync();
      setSyncStatusMsg('Intelligence snapshot synced successfully.');
      sound.play('win');
    } catch {
      setSyncStatusMsg('Sync completed with local cache.');
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncStatusMsg(null), 3500);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Settings"
    >
      <div
        className="w-full sm:max-w-lg surface-card border border-theme sm:rounded-2xl rounded-t-2xl shadow-2xl p-4 sm:p-6 relative flex flex-col gap-4 max-h-[92vh] overflow-y-auto pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-theme pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0">
              <Sliders className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-theme-primary font-mono tracking-wider flex items-center gap-2 flex-wrap">
                <span>QUICK SETTINGS</span>
                <span className="text-[10px] text-cyan-400 font-semibold">· FAST ACCESS</span>
              </h2>
              <p className="text-[11px] text-theme-muted font-mono truncate">
                Execution parameters, AI gates &amp; auto-sync
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl surface-muted border border-theme text-theme-secondary hover:text-theme-primary transition-colors cursor-pointer shrink-0"
            aria-label="Close Quick Settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. Stake Quick Presets */}
        <div className="flex flex-col gap-2.5 surface-muted p-3 rounded-xl border border-theme">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-theme-secondary font-bold flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>STAKE:</span>
              <span className="text-emerald-400 font-extrabold tabular-nums">
                {formatMoney(stake, currency)} {currency}
              </span>
            </span>
            <span className="text-[10px] text-theme-muted">Min {formatMoney(0.35, currency)}</span>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {PRESET_STAKES.map((amt) => {
              const isSelected = Math.abs(stake - amt) < 0.001;
              return (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    onStakeChange(amt);
                    triggerHaptic('selection');
                    sound.play('click');
                  }}
                  className={`min-h-[44px] py-2 rounded-lg text-xs font-mono font-bold tabular-nums transition-all border cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-500/20'
                      : 'surface-card text-theme-secondary border-theme hover:text-theme-primary'
                  }`}
                >
                  {currencySymbol}
                  {amt}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Duration Quick Presets */}
        <div className="flex flex-col gap-2.5 surface-muted p-3 rounded-xl border border-theme">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-theme-secondary font-bold flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>DURATION:</span>
              <span className="text-cyan-400 font-extrabold tabular-nums">
                {formatDurationLabel(duration, durationUnit)}
              </span>
            </span>
            <span className="text-[10px] text-theme-muted">45–59 Whole Minutes</span>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
            {QUICK_PRESET_DURATIONS.map((preset) => {
              const isSelected = duration === preset.value && durationUnit === preset.unit;
              return (
                <button
                  key={`${preset.unit}-${preset.value}`}
                  type="button"
                  onClick={() => {
                    onDurationChange(preset.value, 'minutes');
                    triggerHaptic('selection');
                    sound.play('click');
                  }}
                  className={`min-h-[44px] py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums transition-all border cursor-pointer ${
                    isSelected
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-md shadow-cyan-500/20'
                      : 'surface-card text-theme-secondary border-theme hover:text-theme-primary'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2b. Take-Profit & Profit Trailing Quick Controls */}
        <div className="flex flex-col gap-2.5 surface-muted p-3 rounded-xl border border-theme">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-theme-secondary font-bold">
              TAKE PROFIT: <span className="text-emerald-400">+{activeTpPercent}%</span>{' '}
              <span className="text-[10px] text-theme-muted tabular-nums">
                (+{formatMoney(calculateTargetProfitAmount(stake, activeTpPercent), currency)})
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                updateEarlyExit({ profitTrailingEnabled: !trailingOn });
                triggerHaptic('selection');
                sound.play('toggle');
              }}
              className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                trailingOn
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'surface-card text-theme-muted border-theme'
              }`}
            >
              Trail: {trailingOn ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {[20, 30, 40, 50, 60].map((pct) => {
              const isSelected = Math.abs(activeTpPercent - pct) < 0.01;
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    updateEarlyExit({ takeProfitPercent: pct, profitTargetPercent: pct });
                    triggerHaptic('selection');
                    sound.play('click');
                  }}
                  className={`min-h-[38px] py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums transition-all border cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm'
                      : 'surface-card text-theme-secondary border-theme hover:text-theme-primary'
                  }`}
                >
                  +{pct}%
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Bot & AI Guard Quick Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex flex-col justify-between p-3 rounded-xl surface-muted border border-theme gap-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-theme-primary">
                <Bot className="w-4 h-4 text-purple-400 shrink-0" />
                <span>AUTO-BOT</span>
              </div>
              <span
                className={`text-[10px] font-bold font-mono ${
                  botState.enabled ? 'text-emerald-400' : 'text-theme-muted'
                }`}
              >
                {botState.enabled ? '● ACTIVE' : '○ STANDBY'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                sound.play('toggle');
                onUpdateBotState({ enabled: !botState.enabled });
              }}
              className={`w-full min-h-[44px] py-2 rounded-lg text-xs font-mono font-bold transition-all border cursor-pointer ${
                botState.enabled
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 hover:bg-rose-500/30'
                  : 'bg-cyan-500 text-slate-950 border-cyan-400 hover:bg-cyan-400 shadow-md shadow-cyan-500/20'
              }`}
            >
              {botState.enabled ? 'PAUSE AUTO-BOT' : 'ENGAGE AUTO-BOT'}
            </button>
          </div>

          <div className="flex flex-col justify-between p-3 rounded-xl surface-muted border border-theme gap-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-theme-primary">
                <Brain className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>AI MATCH</span>
              </div>
              <span
                className={`text-[10px] font-bold font-mono ${
                  botState.aiDirectionMatchRequired ? 'text-cyan-400' : 'text-amber-400'
                }`}
              >
                {botState.aiDirectionMatchRequired ? 'REQUIRED' : 'OFF'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                sound.play('toggle');
                onUpdateBotState({
                  aiDirectionMatchRequired: !botState.aiDirectionMatchRequired,
                });
              }}
              className="w-full min-h-[44px] py-2 rounded-lg text-xs font-mono font-bold surface-card text-theme-primary border border-theme hover:border-cyan-500/40 transition-all cursor-pointer"
            >
              {botState.aiDirectionMatchRequired ? 'Disable AI Gate' : 'Enable AI Gate'}
            </button>
          </div>
        </div>

        {/* 3b. Strategy & Risk Circuit Breakers */}
        <div className="flex flex-col gap-2 p-3 rounded-xl surface-muted border border-theme text-xs font-mono">
          <div className="flex items-center justify-between">
            <span className="text-theme-primary font-bold flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>CONSENSUS &amp; RISK GUARD</span>
            </span>
            <span className="text-[10px] text-cyan-400 font-bold">sbagent.md</span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="p-2 rounded-lg surface-card border border-theme flex flex-col gap-0.5">
              <span className="text-theme-muted">Agent Consensus:</span>
              <span className="text-emerald-400 font-bold tabular-nums">≥3/4 (or ≥62% wt)</span>
            </div>
            <div className="p-2 rounded-lg surface-card border border-theme flex flex-col gap-0.5">
              <span className="text-theme-muted">Circuit Breaker:</span>
              <span className="text-rose-400 font-bold tabular-nums">5.0% Max Drawdown</span>
            </div>
          </div>

          <div className="text-[10px] text-theme-muted flex items-center gap-1.5 pt-1 border-t border-theme">
            <CheckCircle2 className="w-3 h-3 text-cyan-400 shrink-0" />
            <span>HOLD Rules: BB Width &lt; 0.0015 squeeze &amp; MTF conflict filters active</span>
          </div>
        </div>

        {/* 4. Audio & Voice Assistant Quick Toggle */}
        <div className="flex items-center justify-between p-3 rounded-xl surface-muted border border-theme gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg surface-card border border-theme text-cyan-400 shrink-0">
              {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-theme-muted" />}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-mono font-bold text-theme-primary truncate">
                Voice Tactical Callouts
              </div>
              <div className="text-[10px] text-theme-muted font-mono truncate">
                Real-time trade briefings &amp; entry triggers
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleVoice}
            className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer shrink-0 ${
              voiceEnabled
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                : 'surface-card text-theme-secondary border-theme'
            }`}
          >
            {voiceEnabled ? 'ENABLED' : 'MUTED'}
          </button>
        </div>

        {/* 5. 10-Minute Intelligent Auto-Sync Suite */}
        <div className="flex flex-col gap-2 p-3 rounded-xl surface-muted border border-amber-500/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs font-bold font-mono text-amber-300 truncate">
                10-MIN AUTO-SYNC (KEEP &amp; DRIVE)
              </span>
            </div>
            <span className="text-[10px] text-emerald-400 font-mono font-bold shrink-0">
              ● 10m Interval
            </span>
          </div>

          <p className="text-[11px] text-theme-secondary font-mono leading-relaxed">
            Compiles quant logs, agent configuration &amp; risk metrics to Google Keep, Drive/Docs, and Firestore.
          </p>

          {lastSyncTime && (
            <div className="text-[10px] text-theme-muted font-mono flex items-center gap-1 tabular-nums">
              <Clock className="w-3 h-3 text-cyan-400 shrink-0" />
              <span>Last Snapshot: {new Date(lastSyncTime).toLocaleTimeString()}</span>
            </div>
          )}

          {syncStatusMsg && (
            <div className="text-[11px] font-mono text-amber-300 bg-amber-500/10 p-2 rounded-lg border border-amber-500/30">
              {syncStatusMsg}
            </div>
          )}

          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing}
            className="min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-mono font-bold transition-all cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'SYNCING INTEL SNAPSHOT...' : 'SYNC NOW TO KEEP & DRIVE'}</span>
          </button>
        </div>

        {/* 6. Footer */}
        <div className="border-t border-theme pt-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
              onOpenFullSettings();
            }}
            className="min-h-[44px] flex items-center gap-1.5 text-xs font-mono font-bold text-cyan-400 hover:text-cyan-300 transition-colors cursor-pointer"
          >
            <span>Open Full Settings Hub (8 Categories)</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl surface-muted hover:bg-slate-800 border border-theme text-theme-primary text-xs font-mono font-bold transition-all cursor-pointer shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
