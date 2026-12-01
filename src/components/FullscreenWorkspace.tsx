import React, { useState, useEffect } from 'react';
import {
  Minimize2,
  Maximize2,
  Mic,
  MicOff,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import {
  Candle,
  TechnicalIndicators,
  TradeRecord,
  MarketRegime,
  CoreRiskMetrics,
  AIPredictionResult,
} from '../types/trading';
import { InteractiveChart } from './InteractiveChart';
import { AICopilotChat } from './AICopilotChat';
import { voiceInput } from '../lib/voiceInputEngine';
import { sound } from '../lib/soundEngine';
import { formatMoney, formatSignedMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';
import { getSymbolDetails } from '../lib/derivSymbols';

interface FullscreenWorkspaceProps {
  isOpen: boolean;
  onClose: () => void;
  symbol: string;
  candles: Candle[];
  indicators: TechnicalIndicators | null;
  currentPrice: number;
  openTrades: TradeRecord[];
  closedTrades: TradeRecord[];
  granularity: number;
  onGranularityChange: (g: number) => void;
  onRefresh: () => void;
  regime: MarketRegime;
  botEnabled: boolean;
  totalPnL: number;
  winRate: number;
  coreRiskMetrics: CoreRiskMetrics | null;
  aiPrediction?: AIPredictionResult | null;
  stake: number;
  onStakeChange: (s: number) => void;
  onExecuteTrade?: (direction: 'CALL' | 'PUT') => void;
  onRotateSymbol?: (symbol: string) => void;
  onAdjustStake?: (stake: number, mode?: string) => void;
  isExecuting?: boolean;
  currency?: string;
  balance?: number;
}

export const FullscreenWorkspace: React.FC<FullscreenWorkspaceProps> = ({
  isOpen,
  onClose,
  symbol,
  candles,
  indicators,
  currentPrice,
  openTrades,
  closedTrades,
  granularity,
  onGranularityChange,
  onRefresh,
  regime,
  botEnabled,
  totalPnL,
  winRate,
  coreRiskMetrics,
  aiPrediction,
  stake,
  onStakeChange,
  onExecuteTrade,
  onRotateSymbol,
  onAdjustStake,
  isExecuting = false,
  currency = 'USD',
  balance = 0,
}) => {
  const [isListening, setIsListening] = useState(false);

  useEffect(() => {
    const unsubVoice = voiceInput.subscribe((listening) => {
      setIsListening(listening);
    });
    return () => unsubVoice();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const toggleBrowserFullscreen = () => {
    triggerHaptic('light');
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  };

  if (!isOpen) return null;

  const symbolDecimals = getSymbolDetails(symbol).decimals ?? 2;
  const hasClosed = closedTrades.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SBAtomic Fullscreen Workspace"
      className="fixed inset-0 z-50 surface-app text-theme-primary flex flex-col overflow-hidden select-none animate-fadeIn"
    >
      {/* Top Control Bar */}
      <header className="min-h-[56px] surface-card border-b border-theme px-3 sm:px-4 flex items-center justify-between shrink-0 gap-3 pt-safe">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-cyan-600 to-blue-500 flex items-center justify-center font-black text-slate-950 text-sm shrink-0">
            SB
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm tracking-wider font-mono text-theme-primary truncate">
                SBAGENT WORKSPACE
              </span>
            </div>
            <div className="text-[11px] text-theme-muted font-mono flex items-center gap-1.5 tabular-nums">
              <span>{symbol}</span>
              <span>·</span>
              <span className="text-theme-primary font-bold">
                {currentPrice > 0 ? currentPrice.toFixed(symbolDecimals) : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Center: High-Density Telemetry Strip */}
        <div className="hidden lg:flex items-center gap-4 px-3.5 py-1.5 rounded-xl surface-muted border border-theme text-[11px] font-mono tabular-nums">
          <div className="flex items-center gap-1.5">
            <span className="text-theme-muted">RSI(14):</span>
            <span
              className={`font-bold ${
                indicators?.rsiNow != null && indicators.rsiNow > 70
                  ? 'text-rose-400'
                  : indicators?.rsiNow != null && indicators.rsiNow < 30
                  ? 'text-emerald-400'
                  : 'text-cyan-400'
              }`}
            >
              {indicators?.rsiNow != null ? indicators.rsiNow.toFixed(1) : '—'}
            </span>
          </div>

          <div className="h-3 w-px bg-slate-700" />

          <div className="flex items-center gap-1.5">
            <span className="text-theme-muted">REGIME:</span>
            <span className="font-bold text-amber-400">{regime?.type || 'EQUILIBRIUM'}</span>
          </div>

          <div className="h-3 w-px bg-slate-700" />

          <div className="flex items-center gap-1.5">
            <span className="text-theme-muted">KELLY STAKE:</span>
            <span className="font-bold text-cyan-400">
              {formatMoney(coreRiskMetrics?.recommendedKellyStake ?? stake, currency)}
            </span>
          </div>

          <div className="h-3 w-px bg-slate-700" />

          <div className="flex items-center gap-1.5">
            <span className="text-theme-muted">P&amp;L:</span>
            <span className={`font-bold ${totalPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {hasClosed ? formatSignedMoney(totalPnL, currency) : '—'}
            </span>
          </div>

          <div className="h-3 w-px bg-slate-700" />

          <div className="flex items-center gap-1.5">
            <span className="text-theme-muted">WIN RATE:</span>
            <span className="font-bold text-theme-primary">
              {hasClosed ? `${winRate.toFixed(1)}%` : '—'}
            </span>
          </div>

          <div className="h-3 w-px bg-slate-700" />

          <div className="flex items-center gap-1.5">
            <span className="text-theme-muted">MAX DD:</span>
            <span className="font-bold text-rose-400">
              {hasClosed && coreRiskMetrics ? `${coreRiskMetrics.maxDrawdownPercent.toFixed(1)}%` : '—'}
            </span>
          </div>
        </div>

        {/* Right: Quick Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              sound.play('click');
              voiceInput.toggle();
            }}
            title={isListening ? 'Stop Voice Listening' : 'Voice Input'}
            className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-mono flex items-center gap-1.5 transition-colors cursor-pointer ${
              isListening
                ? 'bg-rose-500/20 text-rose-400 border-rose-500/50'
                : 'surface-muted text-theme-secondary border-theme hover:text-cyan-400'
            }`}
          >
            {isListening ? <MicOff className="w-3.5 h-3.5 text-rose-400" /> : <Mic className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isListening ? 'Listening...' : 'Voice'}</span>
          </button>

          <button
            type="button"
            onClick={toggleBrowserFullscreen}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center surface-muted text-theme-secondary hover:text-theme-primary border border-theme rounded-xl transition-colors cursor-pointer"
            title="Toggle Native Browser Fullscreen"
            aria-label="Toggle Native Fullscreen"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              sound.play('click');
              onClose();
            }}
            className="min-h-[40px] px-3 py-1.5 bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/35 rounded-xl text-xs font-mono flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Exit Fullscreen Workspace (Esc)"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span className="font-bold">Exit</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Split View */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 flex flex-col border-b lg:border-b-0 lg:border-r border-theme overflow-hidden relative">
          <div className="flex-1 relative overflow-hidden surface-app">
            <InteractiveChart
              candles={candles}
              indicators={indicators}
              currentPrice={currentPrice}
              openTrades={openTrades}
              closedTrades={closedTrades}
              granularity={granularity}
              onGranularityChange={onGranularityChange}
              onRefresh={onRefresh}
              symbol={symbol}
              decimals={symbolDecimals}
              aiPrediction={aiPrediction}
              onExecuteTrade={onExecuteTrade}
              stake={stake}
              onStakeChange={onStakeChange}
              isExecuting={isExecuting}
              currency={currency}
            />
          </div>

          {onExecuteTrade && (
            <div className="min-h-[60px] surface-card border-t border-theme px-4 py-2 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono text-theme-muted">STAKE:</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.35"
                  value={stake}
                  onChange={(e) => onStakeChange(Math.max(0.35, Number(e.target.value) || 0.35))}
                  className="w-24 min-h-[40px] px-2.5 py-1 surface-muted border border-theme rounded-lg text-xs font-mono text-theme-primary text-center tabular-nums"
                />
                <span className="text-xs font-mono text-theme-muted">{currency}</span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={isExecuting}
                  onClick={() => {
                    triggerHaptic('medium');
                    onExecuteTrade('CALL');
                  }}
                  className="min-h-[44px] px-5 py-2 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-slate-950 font-extrabold text-xs font-mono rounded-xl flex items-center gap-1.5 disabled:opacity-50 transition-all cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>RISE / CALL</span>
                </button>

                <button
                  type="button"
                  disabled={isExecuting}
                  onClick={() => {
                    triggerHaptic('medium');
                    onExecuteTrade('PUT');
                  }}
                  className="min-h-[44px] px-5 py-2 bg-gradient-to-r from-rose-600 to-red-500 hover:from-rose-500 hover:to-red-400 text-white font-extrabold text-xs font-mono rounded-xl flex items-center gap-1.5 disabled:opacity-50 transition-all cursor-pointer"
                >
                  <ArrowDownRight className="w-4 h-4" />
                  <span>FALL / PUT</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Section: Integrated SBAgent Copilot */}
        <div className="w-full lg:w-[460px] xl:w-[500px] flex flex-col surface-app shrink-0 overflow-hidden">
          <AICopilotChat
            symbol={symbol}
            currentPrice={currentPrice}
            regime={regime}
            indicators={indicators}
            botEnabled={botEnabled}
            pnl={totalPnL}
            currency={currency}
            decimals={symbolDecimals}
            winRate={hasClosed ? winRate : null}
            maxDrawdown={hasClosed ? coreRiskMetrics?.maxDrawdownPercent ?? null : null}
            profitFactor={hasClosed ? coreRiskMetrics?.profitFactor ?? null : null}
            currentStake={coreRiskMetrics?.recommendedKellyStake ?? stake}
            balance={balance}
            onExecuteTrade={onExecuteTrade}
            onRotateSymbol={onRotateSymbol}
            onAdjustStake={onAdjustStake}
          />
        </div>
      </div>
    </div>
  );
};
