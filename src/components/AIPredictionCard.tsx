import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  PauseCircle,
  ShieldAlert,
  Target,
  Clock,
  RefreshCw,
  Zap,
  Volume2,
  Square,
} from 'lucide-react';
import { AIPredictionResult } from '../types/trading';
import { acde, formatDurationLabel } from '../lib/adaptiveDurationEngine';
import { voice } from '../lib/voiceEngine';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { VoiceWaveform } from './VoiceWaveformIndicator';

interface AIPredictionCardProps {
  prediction: AIPredictionResult | null;
  isLoading: boolean;
  onRefresh: () => void;
  symbol: string;
}

export const AIPredictionCard: React.FC<AIPredictionCardProps> = ({
  prediction,
  isLoading,
  onRefresh,
  symbol,
}) => {
  const [isSpeaking, setIsSpeaking] = useState<boolean>(voice.getIsSpeaking());

  useEffect(() => {
    const unsub = voice.subscribeSpeaking((speaking) => {
      setIsSpeaking(speaking);
    });
    return () => unsub();
  }, []);

  const handleToggleVoiceBriefing = () => {
    if (!prediction) return;
    triggerHaptic('light');
    sound.play('click');
    if (isSpeaking) {
      voice.stop();
    } else {
      voice.speakMarketBriefing({
        symbol,
        regime: prediction.regime_verdict || 'Unavailable',
        winProb: prediction.ai_predicted_win_probability ?? 0,
        recommendation: prediction.recommendation,
        catalyst: prediction.primary_catalyst,
        reason: prediction.reason,
      });
    }
  };

  const isBuy = prediction?.recommendation === 'BUY';
  const isSell = prediction?.recommendation === 'SELL';
  const hasWinProb = typeof prediction?.ai_predicted_win_probability === 'number' && Number.isFinite(prediction.ai_predicted_win_probability);
  const winProbPercent = hasWinProb ? Math.round(prediction!.ai_predicted_win_probability * 100) : null;
  const hasSignalConf = typeof prediction?.confidence_score === 'number' && Number.isFinite(prediction.confidence_score);

  const recValidation = React.useMemo(() => {
    if (!prediction?.duration_recommendation) return null;
    return acde.validateStructuredRecommendation(
      prediction.duration_recommendation,
      { symbol },
      prediction.duration_recommendation.source || 'GEMINI_AI'
    );
  }, [prediction?.duration_recommendation, symbol]);

  const statusTone = !prediction
    ? {
        border: 'border-theme',
        text: 'text-theme-secondary',
        bar: 'from-slate-600 to-slate-500',
        icon: <PauseCircle className="w-5 h-5 text-theme-muted" />,
        label: isLoading ? 'SCANNING MARKET...' : 'NO FORECAST AVAILABLE',
      }
    : isBuy
    ? {
        border: 'border-emerald-500/40',
        text: 'text-emerald-400',
        bar: 'from-emerald-500 to-teal-400',
        icon: <TrendingUp className="w-5 h-5 text-emerald-400" />,
        label: 'RISE (BUY) FORECAST',
      }
    : isSell
    ? {
        border: 'border-rose-500/40',
        text: 'text-rose-400',
        bar: 'from-rose-500 to-pink-500',
        icon: <TrendingDown className="w-5 h-5 text-rose-400" />,
        label: 'FALL (SELL) FORECAST',
      }
    : {
        border: 'border-amber-500/35',
        text: 'text-amber-300',
        bar: 'from-amber-500 to-yellow-400',
        icon: <PauseCircle className="w-5 h-5 text-amber-400" />,
        label: 'HOLD / CONSOLIDATION',
      };

  return (
    <div className={`flex flex-col gap-3.5 p-4 sm:p-5 surface-card border ${statusTone.border} rounded-xl shadow-lg backdrop-blur-md transition-colors`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold font-mono tracking-wider text-theme-primary">
              SBAgent AI Market Intelligence
            </h3>
            <div className="text-[10px] text-theme-secondary font-mono flex items-center gap-1.5 flex-wrap">
              <span>Forecast · {symbol}</span>
              {prediction?.context && (() => {
                const now = Date.now();
                const isExpired = now > prediction.context.expiresAt || prediction.context.symbol !== symbol;
                const remSec = Math.max(0, Math.round((prediction.context.expiresAt - now) / 1000));
                return (
                  <span
                    className={`font-semibold tabular-nums ${
                      isExpired ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    · {isExpired
                      ? 'Stale / Invalidated'
                      : `Fresh ${remSec}s · ${prediction.context.granularity}s · ${prediction.context.strategyVersion}`}
                  </span>
                );
              })()}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleVoiceBriefing}
            disabled={!prediction}
            className={`min-h-[32px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono transition-all border disabled:opacity-40 disabled:cursor-not-allowed ${
              isSpeaking
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                : 'surface-muted text-theme-secondary hover:text-theme-primary border-theme'
            }`}
            title={!prediction ? 'Run a scan first to hear briefing' : isSpeaking ? 'Stop Voice Briefing' : 'Listen to AI Voice Briefing'}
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

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onRefresh();
            }}
            disabled={isLoading}
            className="min-h-[32px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg surface-muted hover:surface-elevated text-theme-primary border border-theme text-xs font-mono transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-cyan-400' : 'text-cyan-400'}`} />
            <span>{isLoading ? 'Scanning…' : 'Scan'}</span>
          </button>
        </div>
      </div>

      {/* Main Signal Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 surface-muted border border-theme rounded-xl">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-xl surface-card border border-theme shrink-0">{statusTone.icon}</div>
          <div className="min-w-0">
            <div className={`text-sm sm:text-base font-black font-mono tracking-tight ${statusTone.text}`}>
              {statusTone.label}
            </div>
            <div className="text-[11px] text-theme-secondary font-mono flex flex-wrap items-center gap-1.5 tabular-nums">
              {recValidation?.valid && recValidation.recommendation ? (
                <>
                  <span>
                    Horizon:{' '}
                    <strong className="text-cyan-400">
                      {formatDurationLabel(recValidation.recommendation.value, recValidation.recommendation.unit)}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    Horizon Conf: <strong className="text-theme-primary">{recValidation.recommendation.confidence}%</strong>
                  </span>
                </>
              ) : prediction?.duration_recommendation ? (
                <span className="text-amber-300">
                  Horizon Rejected ({recValidation?.reason || 'Invalid/Expired'})
                </span>
              ) : (
                <span className="text-theme-muted">Horizon: Unavailable</span>
              )}
              <span>·</span>
              <span>
                Signal Conf:{' '}
                <strong className="text-theme-primary">
                  {hasSignalConf ? `${prediction!.confidence_score}%` : '--'}
                </strong>
              </span>
            </div>
            {recValidation?.valid && recValidation.recommendation && (
              <div className="text-[10px] text-theme-muted font-mono mt-0.5 truncate max-w-xs" title={recValidation.recommendation.rationale}>
                {recValidation.recommendation.source} · {recValidation.recommendation.rationale}
              </div>
            )}
          </div>
        </div>

        {/* Win Probability Meter */}
        <div className="flex flex-col items-end gap-1 min-w-[130px] tabular-nums">
          <div className="text-[10px] uppercase font-mono tracking-wider text-theme-secondary flex items-center gap-1">
            <Target className="w-3 h-3 text-cyan-400" />
            <span>Est. Probability</span>
          </div>
          <div className="flex items-center gap-2 w-full justify-end">
            <span className="font-mono text-base font-black text-theme-primary">
              {winProbPercent !== null ? `${winProbPercent}%` : '--'}
            </span>
            <div className="w-20 h-2 surface-card border border-theme rounded-full overflow-hidden">
              <div
                className={`h-full bg-gradient-to-r ${statusTone.bar} rounded-full transition-all duration-500`}
                style={{ width: `${winProbPercent ?? 0}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Catalyst & Regime Verdict */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
        <div className="p-2.5 surface-muted border border-theme rounded-lg">
          <div className="text-[10px] uppercase text-theme-muted flex items-center gap-1 mb-0.5">
            <Zap className="w-3 h-3 text-amber-400" /> Primary Catalyst
          </div>
          <div className="text-theme-primary font-semibold truncate">
            {prediction?.primary_catalyst || 'Unavailable'}
          </div>
        </div>

        <div className="p-2.5 surface-muted border border-theme rounded-lg">
          <div className="text-[10px] uppercase text-theme-muted flex items-center gap-1 mb-0.5">
            <Clock className="w-3 h-3 text-cyan-400" /> Regime Verdict
          </div>
          <div className="text-theme-primary font-semibold truncate">
            {prediction?.regime_verdict || 'Unavailable'}
          </div>
        </div>
      </div>

      {/* Tactical Reason */}
      <div className="p-3 surface-muted border border-theme rounded-xl text-xs font-sans">
        <div className="text-[10px] uppercase font-mono tracking-wider text-cyan-400 font-bold mb-1">
          Suggestion Rationale
        </div>
        <p className="text-theme-secondary leading-relaxed">
          {prediction?.reason ||
            'No live AI forecast generated yet. Trigger a scan to analyze live market indicators and candle structure.'}
        </p>
      </div>

      {/* Risk Factors List */}
      {prediction?.risk_factors && prediction.risk_factors.length > 0 && (
        <div className="flex flex-col gap-1.5 text-xs">
          <div className="text-[10px] uppercase font-mono tracking-wider text-theme-muted flex items-center gap-1">
            <ShieldAlert className="w-3 h-3 text-rose-400" /> Risk Watchlist
          </div>
          <div className="flex flex-wrap gap-1.5">
            {prediction.risk_factors.map((risk, i) => (
              <span
                key={i}
                className="px-2 py-0.5 surface-muted text-theme-secondary border border-theme rounded-md text-[11px] font-mono"
              >
                {risk}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

