import React, { useState } from 'react';
import {
  TechnicalIndicators,
  MarketRegime,
} from '../types/trading';
import {
  Activity,
  Gauge,
  Compass,
  Layers,
  Sparkles,
  FileText,
} from 'lucide-react';
import { getAIRequestHeaders } from '../lib/aiClientConfig';
import { triggerHaptic } from '../lib/haptics';

interface TechnicalAnalyticsViewProps {
  indicators: TechnicalIndicators | null;
  regime: MarketRegime;
  symbol: string;
  candlesCount: number;
  decimals?: number;
  onOpenGoogleDocsModal?: () => void;
}

export const TechnicalAnalyticsView: React.FC<TechnicalAnalyticsViewProps> = ({
  indicators,
  regime,
  symbol,
  candlesCount,
  decimals = 2,
  onOpenGoogleDocsModal,
}) => {
  const [playbookData, setPlaybookData] = useState<any | null>(null);
  const [playbookError, setPlaybookError] = useState<string | null>(null);
  const [isLoadingPlaybook, setIsLoadingPlaybook] = useState(false);

  const fetchAIPlaybook = async () => {
    if (!indicators) return;
    triggerHaptic('light');
    setIsLoadingPlaybook(true);
    setPlaybookError(null);
    try {
      const res = await fetch('/api/ai/analyze-chart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAIRequestHeaders() },
        body: JSON.stringify({
          symbol,
          indicators,
          regime: regime?.type,
          candlesCount,
          timeframe: '15m',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setPlaybookData(data);
        triggerHaptic('success');
      } else {
        setPlaybookError(data.error || 'Playbook unavailable.');
      }
    } catch (err: any) {
      setPlaybookError(err?.message || 'Unable to generate strategy playbook.');
    } finally {
      setIsLoadingPlaybook(false);
    }
  };

  const rsi = indicators?.rsiNow ?? null;
  const rsiStatus =
    rsi == null ? 'Awaiting data' : rsi > 70 ? 'Overbought' : rsi < 30 ? 'Oversold' : 'Neutral Zone';

  const moodRatioPct =
    indicators?.mood?.ratio != null ? `${(indicators.mood.ratio * 100).toFixed(1)}%` : '--';
  const moodStrengthPct =
    indicators?.mood?.strength != null ? `${(indicators.mood.strength * 100).toFixed(0)}%` : '--';
  const mtfConsistencyPct =
    indicators?.mtfAnalysis?.consistency != null
      ? `${(indicators.mtfAnalysis.consistency * 100).toFixed(0)}%`
      : '--';
  const mtfStrengthPct =
    indicators?.mtfAnalysis?.strength != null
      ? `${(indicators.mtfAnalysis.strength * 100).toFixed(0)}%`
      : '--';

  return (
    <div className="flex flex-col gap-5">
      {/* Top Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Market Mood & Sentiment */}
        <div className="p-4 surface-card border border-theme rounded-xl flex flex-col gap-3 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-theme-primary flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-cyan-400" />
              MARKET SENTIMENT MOOD
            </span>
            <span className="text-[10px] font-mono text-theme-secondary">
              {indicators?.mood?.mood || '--'}
            </span>
          </div>

          <div className="flex items-center justify-between tabular-nums">
            <div>
              <div className="font-mono text-xl font-black text-theme-primary">
                {moodRatioPct}
              </div>
              <div className="text-[11px] text-theme-secondary font-mono">Upward Volume Ratio</div>
            </div>
            <div className="text-right font-mono text-xs text-theme-secondary">
              Strength: <strong className="text-cyan-400">{moodStrengthPct}</strong>
            </div>
          </div>

          <div className="w-full h-2 surface-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500 rounded-full transition-all"
              style={{ width: `${indicators?.mood?.ratio != null ? Math.min(100, Math.max(0, indicators.mood.ratio * 100)) : 0}%` }}
            />
          </div>
        </div>

        {/* Multi-Timeframe Alignment */}
        <div className="p-4 surface-card border border-theme rounded-xl flex flex-col gap-3 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-theme-primary flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-cyan-400" />
              MULTI-TIMEFRAME ALIGNMENT
            </span>
            <span
              className={`text-[10px] font-mono font-bold ${
                indicators?.mtfAnalysis?.direction === 'BULLISH'
                  ? 'text-emerald-400'
                  : indicators?.mtfAnalysis?.direction === 'BEARISH'
                  ? 'text-rose-400'
                  : 'text-theme-muted'
              }`}
            >
              {indicators?.mtfAnalysis?.direction || '--'}
            </span>
          </div>

          <div className="flex items-center justify-between tabular-nums">
            <div>
              <div className="font-mono text-xl font-black text-theme-primary">
                {mtfConsistencyPct}
              </div>
              <div className="text-[11px] text-theme-secondary font-mono">Consensus Consistency</div>
            </div>
            <div className="text-right font-mono text-xs text-theme-secondary">
              Strength: <strong className="text-cyan-400">{mtfStrengthPct}</strong>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono text-center">
            {[
              { label: 'Short (5)', val: indicators?.mtfAnalysis?.shortTrend },
              { label: 'Med (10)', val: indicators?.mtfAnalysis?.medTrend },
              { label: 'Long (20)', val: indicators?.mtfAnalysis?.longTrend },
            ].map((tf) => (
              <div key={tf.label} className="surface-muted p-1.5 rounded-lg border border-theme">
                <span className="text-theme-muted block text-[10px]">{tf.label}</span>
                <span
                  className={
                    tf.val == null
                      ? 'text-theme-muted'
                      : tf.val > 0
                      ? 'text-emerald-400 font-bold'
                      : tf.val < 0
                      ? 'text-rose-400 font-bold'
                      : 'text-theme-secondary'
                  }
                >
                  {tf.val == null ? '--' : tf.val > 0 ? 'Bull' : tf.val < 0 ? 'Bear' : 'Flat'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Candlestick Pattern Detection */}
        <div className="p-4 surface-card border border-theme rounded-xl flex flex-col gap-3 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-theme-primary flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-cyan-400" />
              PATTERN DETECTOR
            </span>
            <span className="text-[10px] font-mono text-cyan-400 tabular-nums">
              Confidence: {indicators?.pattern ? `${(indicators.pattern.strength * 100).toFixed(0)}%` : '--'}
            </span>
          </div>

          <div>
            <div className="font-mono text-base font-black text-theme-primary">
              {!indicators
                ? 'Awaiting bars'
                : indicators.pattern?.pattern && indicators.pattern.pattern !== 'NONE'
                ? indicators.pattern.pattern.replace(/_/g, ' ')
                : 'Standard Formation'}
            </div>
            <div className="text-[11px] text-theme-secondary font-mono mt-0.5">
              Signal bias: <strong className="text-cyan-400">{indicators?.pattern?.signal || '--'}</strong>
            </div>
          </div>

          <div className="p-2.5 surface-muted border border-theme rounded-lg text-[11px] font-sans text-theme-secondary">
            {indicators?.pattern?.pattern === 'HAMMER' && 'Bullish rejection at support with long lower wick.'}
            {indicators?.pattern?.pattern === 'SHOOTING_STAR' && 'Bearish rejection at resistance with long upper wick.'}
            {indicators?.pattern?.pattern === 'BULLISH_ENGULFING' && 'Strong buyers overtook previous bearish candle body.'}
            {indicators?.pattern?.pattern === 'BEARISH_ENGULFING' && 'Strong sellers overwhelmed previous bullish candle body.'}
            {indicators?.pattern?.pattern === 'DOJI' && 'Equilibrium indecision candle forming.'}
            {(!indicators?.pattern?.pattern || indicators?.pattern?.pattern === 'NONE') &&
              'No dominant reversal formation on the latest bar.'}
          </div>
        </div>
      </div>

      {/* Grid of Key Technical Metrics */}
      <div className="p-4 sm:p-5 surface-card border border-theme rounded-xl shadow-xl flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold font-mono tracking-wider text-theme-primary flex items-center gap-2">
            <Gauge className="w-4 h-4 text-cyan-400" />
            TECHNICAL METRICS MATRIX
          </h3>
          <span className="text-[11px] font-mono text-theme-muted tabular-nums">
            {candlesCount} bars loaded
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
            <span className="text-theme-muted">RSI (14)</span>
            <span className="text-base font-black text-theme-primary">
              {rsi != null ? rsi.toFixed(1) : '--'}
            </span>
            <span
              className={`text-[10px] ${
                rsi == null
                  ? 'text-theme-muted'
                  : rsi > 70
                  ? 'text-rose-400'
                  : rsi < 30
                  ? 'text-emerald-400'
                  : 'text-theme-secondary'
              }`}
            >
              {rsiStatus}
            </span>
          </div>

          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
            <span className="text-theme-muted">MA14 vs MA50</span>
            <span className="text-base font-black text-theme-primary">
              {indicators?.ma14Now != null && indicators?.ma50Now != null
                ? indicators.ma14Now > indicators.ma50Now
                  ? 'BULL CROSS'
                  : 'BEAR CROSS'
                : '--'}
            </span>
            <span className="text-[10px] text-theme-secondary">
              MA14: {indicators?.ma14Now != null ? indicators.ma14Now.toFixed(decimals) : '--'}
            </span>
          </div>

          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
            <span className="text-theme-muted">Bollinger Upper</span>
            <span className="text-base font-black text-sky-400">
              {indicators?.bbNow?.upper != null ? indicators.bbNow.upper.toFixed(decimals) : '--'}
            </span>
            <span className="text-[10px] text-theme-secondary">
              Middle: {indicators?.bbNow?.middle != null ? indicators.bbNow.middle.toFixed(decimals) : '--'}
            </span>
          </div>

          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
            <span className="text-theme-muted">Bollinger Lower</span>
            <span className="text-base font-black text-sky-400">
              {indicators?.bbNow?.lower != null ? indicators.bbNow.lower.toFixed(decimals) : '--'}
            </span>
            <span className="text-[10px] text-theme-secondary">
              Width:{' '}
              {indicators?.bbNow?.upper != null && indicators?.bbNow?.lower != null
                ? (indicators.bbNow.upper - indicators.bbNow.lower).toFixed(decimals)
                : '--'}
            </span>
          </div>

          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
            <span className="text-theme-muted">ATR (14)</span>
            <span className="text-base font-black text-amber-400">
              {indicators?.atrNow != null ? indicators.atrNow.toFixed(Math.max(2, decimals)) : '--'}
            </span>
            <span className="text-[10px] text-theme-secondary">Average True Range</span>
          </div>

          <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
            <span className="text-theme-muted">VWAP Deviation</span>
            <span className="text-base font-black text-theme-primary">
              {indicators?.vwapAnalysis?.deviation != null
                ? `${(indicators.vwapAnalysis.deviation * 100).toFixed(3)}%`
                : '--'}
            </span>
            <span className="text-[10px] text-cyan-400">
              {indicators?.vwapAnalysis?.signal || '--'}
            </span>
          </div>
        </div>
      </div>

      {/* AI Chart Playbook Section */}
      <div className="p-4 sm:p-5 surface-card border border-cyan-500/30 rounded-xl shadow-xl flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-theme-primary font-sans">
                MULTI-TIMEFRAME STRATEGY PLAYBOOK
              </h3>
              <p className="text-xs text-theme-secondary font-sans">
                Structured technical blueprint with entry criteria and directional scenario planning
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenGoogleDocsModal && (
              <button
                id="export-analytics-to-google-docs-btn"
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenGoogleDocsModal();
                }}
                className="min-h-[40px] flex items-center gap-2 px-3.5 py-2 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 font-bold text-xs font-mono rounded-xl transition-colors"
                title="Export this technical analysis to a Google Document"
              >
                <FileText className="w-3.5 h-3.5 text-blue-400" />
                <span>EXPORT TO GOOGLE DOCS</span>
              </button>
            )}

            <button
              type="button"
              onClick={fetchAIPlaybook}
              disabled={isLoadingPlaybook || !indicators}
              className="min-h-[40px] flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-45 text-slate-950 font-black text-xs font-mono rounded-xl transition-colors shadow-md shadow-cyan-500/20"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isLoadingPlaybook ? 'animate-spin' : ''}`} />
              <span>{isLoadingPlaybook ? 'GENERATING...' : 'GENERATE PLAYBOOK'}</span>
            </button>
          </div>
        </div>

        {playbookError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 font-mono">
            {playbookError}
          </div>
        )}

        {playbookData && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-sans mt-1">
            <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
              <div className="text-cyan-400 font-mono font-bold uppercase tracking-wider text-[11px]">
                Trend &amp; Volatility Assessment
              </div>
              <p className="text-theme-primary leading-relaxed">{playbookData.trend_summary}</p>
              <div className="mt-1 text-theme-secondary font-mono text-[11px]">
                Volatility: <strong className="text-theme-primary">{playbookData.volatility_assessment}</strong>
              </div>
            </div>

            <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
              <div className="text-emerald-400 font-mono font-bold uppercase tracking-wider text-[11px]">
                Bullish Rise Scenario
              </div>
              <p className="text-theme-primary leading-relaxed">{playbookData.bullish_scenario}</p>
            </div>

            <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
              <div className="text-rose-400 font-mono font-bold uppercase tracking-wider text-[11px]">
                Bearish Fall Scenario
              </div>
              <p className="text-theme-primary leading-relaxed">{playbookData.bearish_scenario}</p>
            </div>

            <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2">
              <div className="text-amber-400 font-mono font-bold uppercase tracking-wider text-[11px]">
                Actionable Playbook &amp; Optimal Entry
              </div>
              <p className="text-theme-primary font-medium leading-relaxed">{playbookData.recommended_playbook}</p>
              {playbookData.optimal_entry_zone && (
                <div className="mt-1 text-[11px] font-mono text-cyan-400 tabular-nums">
                  Optimal Entry Zone: {playbookData.optimal_entry_zone}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

