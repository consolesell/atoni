import React, { useEffect } from 'react';
import { X, HelpCircle, Sparkles, Bot, Zap, ShieldCheck } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

interface PlatformHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PlatformHelpModal: React.FC<PlatformHelpModalProps> = ({ isOpen, onClose }) => {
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="SBAtomic 4.1 User Guide"
    >
      <div
        className="w-full max-w-2xl surface-card border border-theme rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 surface-elevated border-b border-theme">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base text-theme-primary font-sans truncate">
                SBAtomic 4.1 User Guide
              </h3>
              <p className="text-xs text-theme-muted font-mono truncate">
                Architecture, Multi-Agent Consensus &amp; SBAgent Integration
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            aria-label="Close User Guide"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary rounded-xl surface-muted border border-theme transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 overflow-y-auto flex flex-col gap-4 font-sans text-xs text-theme-secondary leading-relaxed">
          <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
            <h4 className="font-bold text-sm text-cyan-400 flex items-center gap-2 font-mono">
              <Zap className="w-4 h-4 shrink-0" />
              <span>1. How Rise/Fall Trading Works</span>
            </h4>
            <p>
              Deriv Rise/Fall options pay out if the market price at contract expiry is strictly higher (Rise/Call) or lower (Fall/Put) than your entry spot price.
            </p>
          </div>

          <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
            <h4 className="font-bold text-sm text-indigo-400 flex items-center gap-2 font-mono">
              <Bot className="w-4 h-4 shrink-0" />
              <span>2. 4-Agent Algorithmic Deliberation</span>
            </h4>
            <p>Four quantitative agents continuously evaluate market structure:</p>
            <ul className="list-disc pl-5 space-y-1 text-theme-secondary">
              <li>
                <strong className="text-theme-primary">Trend Follower:</strong> Evaluates MA crosses (14/50) and directional trends.
              </li>
              <li>
                <strong className="text-theme-primary">Mean Reversion:</strong> Targets RSI extremes and Bollinger Band edges.
              </li>
              <li>
                <strong className="text-theme-primary">Volatility Scalper:</strong> Tracks ATR expansion bursts and tick momentum.
              </li>
              <li>
                <strong className="text-theme-primary">Balanced Alpha:</strong> Computes weighted consensus from -10 to +10.
              </li>
            </ul>
          </div>

          <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
            <h4 className="font-bold text-sm text-cyan-400 flex items-center gap-2 font-mono">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>3. Server-Side SBAgent &amp; ACDE</span>
            </h4>
            <ul className="list-disc pl-5 space-y-1 text-theme-secondary">
              <li>
                <strong className="text-theme-primary">Directional Validation:</strong> Evaluates live candles, volatility regime, and multi-timeframe alignment.
              </li>
              <li>
                <strong className="text-theme-primary">AI Direction Match Gate:</strong> Optional safety check requiring AI and consensus alignment.
              </li>
              <li>
                <strong className="text-theme-primary">ACDE Duration Engine:</strong> Selects broker-verified whole-minute contracts strictly within 45–59 minutes paired with +40% net-profit target-only automatic resale.
              </li>
              <li>
                <strong className="text-theme-primary">Post-Trade Debrief:</strong> Generates structured performance critiques on settled contracts.
              </li>
            </ul>
          </div>

          <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
            <h4 className="font-bold text-sm text-emerald-400 flex items-center gap-2 font-mono">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>4. Safety Guardrails</span>
            </h4>
            <p>
              Risk shields halt autonomous execution when daily loss limits or consecutive loss caps are reached, and enforce ASIRE symbol rotation cooldowns and quarantine policies.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 surface-elevated border-t border-theme flex justify-end pb-safe">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[44px] px-5 py-2 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 text-slate-950 font-bold rounded-xl text-xs font-mono transition-all cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
