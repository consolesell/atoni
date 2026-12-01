import React, { useState, useEffect } from 'react';
import { X, Sparkles, CheckCircle2, XCircle, Trophy, Star } from 'lucide-react';
import { AICritiqueResult, TradeRecord } from '../types/trading';
import { getAIRequestHeaders } from '../lib/aiClientConfig';
import { isWinningTrade } from '../lib/contractLifecycle';
import { formatSignedMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface TradeCritiqueModalProps {
  trade: TradeRecord | null;
  isOpen: boolean;
  onClose: () => void;
  currency?: string;
}

export const TradeCritiqueModal: React.FC<TradeCritiqueModalProps> = ({
  trade,
  isOpen,
  onClose,
  currency = 'USD',
}) => {
  const [critique, setCritique] = useState<AICritiqueResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);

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

  useEffect(() => {
    if (isOpen && trade) {
      if (trade.aiCritique) {
        setCritique(trade.aiCritique);
      } else {
        void fetchCritique(trade);
      }
    } else {
      setCritique(null);
    }
  }, [isOpen, trade]);

  const fetchCritique = async (targetTrade: TradeRecord) => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/ai/trade-critique', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAIRequestHeaders() },
        body: JSON.stringify({ trade: targetTrade }),
      });
      const data = await res.json();
      if (data.success) {
        setCritique(data);
      }
    } catch (err) {
      console.error('Failed to fetch AI critique:', err);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen || !trade) return null;

  const isWin = isWinningTrade(trade);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="SBAgent Post-Mortem Debrief"
    >
      <div
        className="w-full max-w-xl surface-card border border-theme rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 surface-elevated border-b border-theme">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base text-theme-primary font-sans truncate">
                SBAgent Post-Mortem Debrief
              </h3>
              <p className="text-xs text-theme-muted font-mono tabular-nums truncate">
                {trade.symbol} · {trade.decision} · {trade.result} ({formatSignedMoney(trade.profit, currency)})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            aria-label="Close Debrief"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary rounded-xl surface-muted border border-theme transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 overflow-y-auto flex flex-col gap-4 font-sans text-xs">
          {/* Summary Box */}
          <div className="p-4 surface-muted border border-theme rounded-xl flex items-center justify-between gap-4 font-mono">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`p-3 rounded-xl shrink-0 ${
                  isWin ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                }`}
              >
                {isWin ? <CheckCircle2 className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-theme-primary truncate">
                  {trade.symbol} ({trade.duration}
                  {trade.durationUnit === 'ticks' ? 't' : trade.durationUnit === 'seconds' ? 's' : 'm'})
                </div>
                <div className="text-theme-muted text-[11px] tabular-nums">
                  Entry: {trade.entryPrice?.toFixed(3) ?? '—'} → Exit:{' '}
                  {trade.exitPrice?.toFixed(3) ?? 'Expired'}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div
                className={`text-lg font-black tabular-nums ${
                  trade.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatSignedMoney(trade.profit, currency)}
              </div>
              <div className="text-[10px] text-theme-muted uppercase tracking-wider">{trade.result}</div>
            </div>
          </div>

          {isLoading && (
            <div className="p-10 flex flex-col items-center justify-center gap-3 text-center text-theme-muted font-mono">
              <Sparkles className="w-8 h-8 text-cyan-400 animate-spin" />
              <span>SBAgent is synthesizing post-trade execution metrics...</span>
            </div>
          )}

          {critique && !isLoading && (
            <div className="flex flex-col gap-3.5">
              <div className="p-3 surface-muted border border-theme rounded-xl flex items-center justify-between gap-2">
                <span className="font-mono text-theme-secondary font-bold flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-amber-400 fill-amber-400 shrink-0" />
                  <span>Execution Quality Rating:</span>
                </span>
                <span className="font-mono font-black text-sm px-3 py-1 rounded-lg bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 tabular-nums">
                  {critique.execution_rating} / 10
                </span>
              </div>

              <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-1.5">
                <span className="text-cyan-400 font-mono font-bold uppercase tracking-wider text-[10px]">
                  Execution Synthesis
                </span>
                <p className="text-theme-secondary leading-relaxed">{critique.trade_summary}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {critique.what_went_right && (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex flex-col gap-1">
                    <span className="text-emerald-400 font-mono font-bold text-[10px] uppercase">
                      Positive Drivers
                    </span>
                    <p className="text-theme-secondary leading-normal text-[11px]">
                      {critique.what_went_right}
                    </p>
                  </div>
                )}
                {critique.what_went_wrong && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex flex-col gap-1">
                    <span className="text-rose-400 font-mono font-bold text-[10px] uppercase">
                      Friction &amp; Risk Pitfalls
                    </span>
                    <p className="text-theme-secondary leading-normal text-[11px]">
                      {critique.what_went_wrong}
                    </p>
                  </div>
                )}
              </div>

              <div className="p-4 surface-muted border border-cyan-500/40 rounded-xl flex flex-col gap-1.5">
                <span className="text-cyan-400 font-mono font-bold uppercase tracking-wider text-[10px] flex items-center gap-1">
                  <Trophy className="w-3.5 h-3.5" />
                  <span>Key Strategic Takeaway</span>
                </span>
                <p className="text-theme-primary font-medium leading-relaxed">
                  {critique.strategic_takeaway}
                </p>
                <div className="mt-1 pt-2 border-t border-theme text-[11px] text-theme-muted">
                  <strong className="text-theme-secondary">Next Action:</strong>{' '}
                  {critique.next_setup_advice}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 surface-elevated border-t border-theme flex justify-end pb-safe">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[44px] px-5 py-2 surface-muted border border-theme hover:border-cyan-500/40 text-theme-primary rounded-xl text-xs font-mono font-bold transition-colors cursor-pointer"
          >
            Close Debrief
          </button>
        </div>
      </div>
    </div>
  );
};
