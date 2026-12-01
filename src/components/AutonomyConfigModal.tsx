import React, { useState, useEffect } from 'react';
import { X, Sliders, ShieldCheck, Layers, Sparkles } from 'lucide-react';
import { AutonomyPreset } from '../types/autonomy';
import { DERIV_SYMBOLS } from '../lib/derivSymbols';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { formatMoney } from '../lib/currency';

interface AutonomyConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  preset: AutonomyPreset;
  onSavePreset: (updated: AutonomyPreset) => void;
  currency?: string;
}

export const AutonomyConfigModal: React.FC<AutonomyConfigModalProps> = ({
  isOpen,
  onClose,
  preset,
  onSavePreset,
  currency = 'USD',
}) => {
  const [maxStake, setMaxStake] = useState<number>(preset.risk.maxStake);
  const [sessionDrawdownCap, setSessionDrawdownCap] = useState<number>(preset.risk.sessionDrawdownCap);
  const [maxExposure, setMaxExposure] = useState<number>(preset.risk.maxExposure);
  const [maxConsecutiveLosses, setMaxConsecutiveLosses] = useState<number>(
    preset.risk.maxConsecutiveLosses
  );
  const [sizingMode, setSizingMode] = useState<AutonomyPreset['risk']['sizingMode']>(
    preset.risk.sizingMode
  );
  const [allowedSymbols, setAllowedSymbols] = useState<string[]>([...preset.allowedSymbols]);
  const [rotationCooldownSeconds, setRotationCooldownSeconds] = useState<number>(
    preset.rotationCooldownSeconds ?? 60
  );
  const [minScoreImprovement, setMinScoreImprovement] = useState<number>(
    preset.minScoreImprovement ?? 10
  );
  const [maxRotationsPerSession, setMaxRotationsPerSession] = useState<number>(
    preset.maxRotationsPerSession ?? 8
  );
  const [strategyProfile, setStrategyProfile] = useState<string>(preset.strategyProfile);

  useEffect(() => {
    if (!isOpen) return;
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

  const toggleSymbol = (sym: string) => {
    triggerHaptic('selection');
    sound.play('click');
    setAllowedSymbols((prev) => {
      if (prev.includes(sym)) {
        if (prev.length <= 1) return prev;
        return prev.filter((s) => s !== sym);
      }
      return [...prev, sym];
    });
  };

  const handleSave = () => {
    triggerHaptic('success');
    sound.play('click');
    const updatedPreset: AutonomyPreset = {
      ...preset,
      risk: {
        maxStake: Math.max(0.35, maxStake),
        sessionDrawdownCap: Math.max(1, Math.min(25, sessionDrawdownCap)),
        maxExposure: Math.max(1, maxExposure),
        maxConsecutiveLosses: Math.max(1, maxConsecutiveLosses),
        sizingMode,
      },
      allowedSymbols,
      rotationCooldownSeconds: Math.max(10, Math.min(600, rotationCooldownSeconds)),
      minScoreImprovement: Math.max(2, Math.min(40, minScoreImprovement)),
      maxRotationsPerSession: Math.max(1, Math.min(50, maxRotationsPerSession)),
      strategyProfile,
    };
    onSavePreset(updatedPreset);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Autonomous Operating Bounds"
    >
      <div
        className="relative w-full max-w-2xl surface-card border border-theme shadow-2xl rounded-2xl flex flex-col text-theme-primary overflow-hidden max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-theme flex items-center justify-between surface-elevated gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-cyan-500/15 border border-cyan-500/30 rounded-xl text-cyan-400 shrink-0">
              <Sliders className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-theme-primary font-sans truncate">
                Autonomous Operating Bounds
              </h2>
              <p className="text-xs text-theme-muted font-mono truncate">
                Set non-negotiable risk ceilings &amp; rotation universe
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              sound.play('click');
              onClose();
            }}
            aria-label="Close Autonomous Configuration"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary surface-muted border border-theme rounded-xl transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-5 text-xs font-mono">
          {/* Section 1 */}
          <div className="space-y-3 p-4 surface-muted border border-theme rounded-xl">
            <div className="flex items-center gap-2 text-theme-primary font-bold uppercase text-[11px] tracking-wider">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>1. Capital &amp; Risk Ceilings</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
              <div>
                <label className="text-theme-muted text-[10px] block mb-1">
                  MAX STAKE CEILING ({currency})
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0.35"
                    max="100"
                    step="0.05"
                    value={maxStake}
                    onChange={(e) => setMaxStake(parseFloat(e.target.value) || 0.35)}
                    className="w-full min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-theme-primary font-bold tabular-nums focus:border-cyan-500 focus:outline-none"
                  />
                  <span className="absolute right-3 top-3 text-[10px] text-theme-muted">MAX</span>
                </div>
                <span className="text-[10px] text-theme-muted block mt-1">
                  Half-Kelly stake will never exceed this cap.
                </span>
              </div>

              <div>
                <label className="text-theme-muted text-[10px] block mb-1">
                  SESSION DRAWDOWN CAP (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="1"
                    max="20"
                    step="0.5"
                    value={sessionDrawdownCap}
                    onChange={(e) => setSessionDrawdownCap(parseFloat(e.target.value) || 1)}
                    className="w-full min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-rose-400 font-bold tabular-nums focus:border-cyan-500 focus:outline-none"
                  />
                  <span className="absolute right-3 top-3 text-[10px] text-rose-400/80">% DD</span>
                </div>
                <span className="text-[10px] text-theme-muted block mt-1">
                  Autonomous loop halts immediately if drawdown hits this level.
                </span>
              </div>

              <div>
                <label className="text-theme-muted text-[10px] block mb-1">
                  MAX OPEN EXPOSURE ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  max="500"
                  step="1"
                  value={maxExposure}
                  onChange={(e) => setMaxExposure(parseFloat(e.target.value) || 1)}
                  className="w-full min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-theme-primary font-bold tabular-nums focus:border-cyan-500 focus:outline-none"
                />
                <span className="text-[10px] text-theme-muted block mt-1">
                  Combined active contract cap across open positions.
                </span>
              </div>

              <div>
                <label className="text-theme-muted text-[10px] block mb-1">
                  CONSECUTIVE LOSS COOLDOWN
                </label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  step="1"
                  value={maxConsecutiveLosses}
                  onChange={(e) => setMaxConsecutiveLosses(parseInt(e.target.value, 10) || 1)}
                  className="w-full min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-theme-primary font-bold tabular-nums focus:border-cyan-500 focus:outline-none"
                />
                <span className="text-[10px] text-theme-muted block mt-1">
                  Enforces HOLD cooldown upon consecutive losses.
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-theme">
              <label className="text-theme-muted text-[10px] block mb-1.5">
                POSITION SIZING ALGORITHM
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: 'HALF_KELLY', label: 'Half-Kelly (Optimal)', sub: 'Default' },
                  { id: 'CONSERVATIVE_KELLY', label: 'Conservative (0.25x)', sub: 'Low Vol' },
                  { id: 'BASE_FLAT', label: `Flat (${formatMoney(1, currency)})`, sub: 'Fixed' },
                ].map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setSizingMode(mode.id as AutonomyPreset['risk']['sizingMode']);
                      triggerHaptic('selection');
                    }}
                    className={`min-h-[48px] p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                      sizingMode === mode.id
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/60 font-bold'
                        : 'surface-card text-theme-muted border-theme hover:text-theme-primary'
                    }`}
                  >
                    <div className="text-[11px] truncate">{mode.label}</div>
                    <div className="text-[9px] text-theme-muted">{mode.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Section 2 */}
          <div className="space-y-3 p-4 surface-muted border border-theme rounded-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-theme-primary font-bold uppercase text-[11px] tracking-wider">
                <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>2. Permitted Market Universe ({allowedSymbols.length})</span>
              </div>
              <span className="text-[10px] text-theme-muted">SBAgent rotates within this list</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-1">
              {DERIV_SYMBOLS.map((sym) => {
                const isSelected = allowedSymbols.includes(sym.symbol);
                return (
                  <button
                    key={sym.symbol}
                    type="button"
                    onClick={() => toggleSymbol(sym.symbol)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300 font-bold'
                        : 'surface-card border-theme text-theme-muted hover:text-theme-primary'
                    }`}
                  >
                    <span className="text-[11px]">{sym.symbol}</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSelected ? 'bg-cyan-400' : 'bg-slate-600'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-theme">
              <div>
                <label className="text-theme-muted text-[10px] block mb-1">
                  ROTATION COOLDOWN (SEC)
                </label>
                <input
                  type="number"
                  min="10"
                  max="600"
                  step="5"
                  value={rotationCooldownSeconds}
                  onChange={(e) => setRotationCooldownSeconds(parseInt(e.target.value, 10) || 60)}
                  className="w-full min-h-[42px] surface-card border border-theme rounded-lg px-2.5 py-1.5 text-cyan-400 font-bold tabular-nums focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-theme-muted text-[10px] block mb-1">MIN SCORE DELTA (PTS)</label>
                <input
                  type="number"
                  min="2"
                  max="40"
                  step="1"
                  value={minScoreImprovement}
                  onChange={(e) => setMinScoreImprovement(parseFloat(e.target.value) || 10)}
                  className="w-full min-h-[42px] surface-card border border-theme rounded-lg px-2.5 py-1.5 text-cyan-400 font-bold tabular-nums focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-theme-muted text-[10px] block mb-1">MAX ROTATIONS / SESSION</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  step="1"
                  value={maxRotationsPerSession}
                  onChange={(e) => setMaxRotationsPerSession(parseInt(e.target.value, 10) || 8)}
                  className="w-full min-h-[42px] surface-card border border-theme rounded-lg px-2.5 py-1.5 text-cyan-400 font-bold tabular-nums focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 3 */}
          <div className="space-y-2 p-4 surface-muted border border-theme rounded-xl">
            <div className="flex items-center gap-2 text-theme-primary font-bold uppercase text-[11px] tracking-wider">
              <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
              <span>3. Strategy Document Governance</span>
            </div>
            <select
              value={strategyProfile}
              onChange={(e) => setStrategyProfile(e.target.value)}
              className="w-full min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-theme-primary text-xs font-mono focus:border-cyan-500 focus:outline-none"
            >
              <option value="sbagent.md-v4.1">sbagent.md (Active Core 4.1 Production)</option>
              <option value="sbagent.md-experimental">sbagent.md (Experimental Adaptive Squeeze)</option>
            </select>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 surface-elevated border-t border-theme flex flex-wrap items-center justify-between gap-2 font-mono pb-safe">
          <span className="text-[11px] text-theme-muted">
            Saving arms the preset. Autonomy starts only on explicit trigger.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-theme surface-muted text-theme-secondary hover:text-theme-primary text-xs transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs shadow-md transition-all cursor-pointer"
            >
              Save &amp; Arm
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
