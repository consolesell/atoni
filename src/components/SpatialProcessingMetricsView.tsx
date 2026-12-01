import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Shuffle,
  RefreshCw,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { TechnicalIndicators, MarketRegime, CoreRiskMetrics, ASIRESnapshot } from '../types/trading';
import { IndicatorWorkerStats } from '../types/worker';
import { sound } from '../lib/soundEngine';
import { Holographic3DVisualizer } from './Holographic3DVisualizer';
import { EmptyState } from './ui/EmptyState';
import { triggerHaptic } from '../lib/haptics';

interface SpatialProcessingMetricsProps {
  symbol: string;
  currentPrice: number;
  decimals?: number;
  indicators: TechnicalIndicators | null;
  regime?: MarketRegime;
  riskMetrics?: CoreRiskMetrics;
  workerStats?: IndicatorWorkerStats;
  asireSnapshot?: ASIRESnapshot | null;
  latencyMs?: number | null;
  onSelectSymbol?: (symbol: string) => void;
  autonomousSymbolChange?: boolean;
  onToggleAutonomousChange?: (enabled: boolean) => void;
}

interface CandidateRow {
  symbol: string;
  score: number;
  isCurrent: boolean;
  recommendation: string;
}

export const SpatialProcessingMetricsView: React.FC<SpatialProcessingMetricsProps> = ({
  symbol,
  currentPrice,
  indicators,
  regime,
  workerStats,
  asireSnapshot,
  latencyMs = null,
  onSelectSymbol,
  autonomousSymbolChange = true,
  onToggleAutonomousChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [scanning, setScanning] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedCandidates, setScannedCandidates] = useState<CandidateRow[] | null>(null);
  const [scanPhaseState, setScanPhaseState] = useState<string | null>(null);

  // Derive real entropy from indicator volatility/consistency when available
  const spatialEntropy = useMemo<number | null>(() => {
    if (!indicators) return null;
    const consistency = indicators.mtfAnalysis?.consistency ?? 0.5;
    const vol = Math.min(1, (indicators.volatility ?? 0.002) * 120);
    return Number(Math.min(1, Math.max(0.05, (1 - consistency) * 0.65 + vol * 0.35)).toFixed(3));
  }, [indicators]);

  const phaseState =
    scanPhaseState ||
    (regime?.type === 'STRONG_UPTREND' ||
    regime?.type === 'UPTREND' ||
    regime?.type === 'STRONG_DOWNTREND' ||
    regime?.type === 'DOWNTREND'
      ? 'DIRECTIONAL_ATTRACTOR'
      : regime?.type === 'HIGH_VOLATILITY'
      ? 'EXPANSION_TURBULENCE'
      : indicators
      ? 'EQUILIBRIUM_ATTRACTOR'
      : 'AWAITING_DATA');

  const candidateRows: CandidateRow[] = useMemo(() => {
    if (asireSnapshot?.candidates && asireSnapshot.candidates.length > 0) {
      return asireSnapshot.candidates.slice(0, 6).map((c) => ({
        symbol: c.symbol,
        score: Math.round(c.overallScore),
        isCurrent: c.symbol === symbol,
        recommendation: c.eligibilityStatus,
      }));
    }
    return scannedCandidates ?? [];
  }, [asireSnapshot, scannedCandidates, symbol]);

  // 2D phase-space canvas (respects reduced motion)
  useEffect(() => {
    if (viewMode !== '2d') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      document.documentElement.classList.contains('reduced-motion') ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let animId = 0;
    let t = 0;
    const points: { x: number; y: number }[] = [];

    const drawFrame = () => {
      t += 0.04;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;

      ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.stroke();

      [0.25, 0.5, 0.75, 0.95].forEach((r) => {
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.12)';
        ctx.beginPath();
        ctx.arc(cx, cy, (w / 2) * r, 0, Math.PI * 2);
        ctx.stroke();
      });

      const rsi = indicators?.rsiNow ?? 50;
      const rsiDev = (rsi - 50) / 50;
      const pDev =
        indicators?.ma14Now && currentPrice
          ? (currentPrice - indicators.ma14Now) / indicators.ma14Now
          : 0;

      const px = cx + Math.sin(t * 1.5) * (w * 0.32 * (0.4 + Math.abs(rsiDev) * 0.6)) + rsiDev * (w * 0.15);
      const py = cy + Math.cos(t * 1.8 + Math.PI / 4) * (h * 0.32 * (0.5 + Math.abs(pDev) * 80)) - pDev * 160;

      points.push({ x: px, y: py });
      if (points.length > 40) points.shift();

      if (points.length > 2) {
        for (let i = 1; i < points.length; i++) {
          const prev = points[i - 1];
          const curr = points[i];
          const grad = ctx.createLinearGradient(prev.x, prev.y, curr.x, curr.y);
          const a = (i / points.length) * 0.9;
          grad.addColorStop(0, `rgba(6, 182, 212, ${a * 0.3})`);
          grad.addColorStop(1, `rgba(168, 85, 247, ${a})`);

          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.5 + (i / points.length) * 2;
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
      }

      const head = points[points.length - 1];
      if (head) {
        ctx.fillStyle = '#06b6d4';
        ctx.beginPath();
        ctx.arc(head.x, head.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (prefersReduced) {
      for (let i = 0; i < 18; i++) drawFrame();
      return;
    }

    const render = () => {
      drawFrame();
      animId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [indicators, currentPrice, viewMode]);

  const handleScanSymbols = async () => {
    setScanning(true);
    setScanError(null);
    triggerHaptic('light');
    sound.play('click');
    try {
      const res = await fetch('/api/subagent/scan-symbols', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentSymbol: symbol,
          candidateSymbols: ['1HZ100V', '1HZ75V', '1HZ50V', '1HZ25V', '1HZ10V', 'R_100', 'R_75', 'R_50'],
        }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.candidates)) {
        setScannedCandidates(data.candidates.slice(0, 6));
        setScanPhaseState(data.shouldRotate ? 'OPPORTUNITY_DIVERGENCE' : 'EQUILIBRIUM_ATTRACTOR');
        triggerHaptic('success');
      } else {
        setScanError(data.error || 'No candidates returned.');
      }
    } catch (e: any) {
      setScanError(e?.message || 'Market scan failed.');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-4 font-sans text-xs">
      {/* Overview Banner */}
      <div className="surface-card p-3.5 rounded-xl border border-theme flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-theme-primary">Spatial Telemetry &amp; Processing</span>
              <span className="text-[11px] font-mono text-cyan-400">
                · {workerStats?.isWorkerActive ? 'Worker Active' : 'Main Thread'}
              </span>
            </div>
            <p className="text-[11px] text-theme-secondary">
              Phase-space vector manifold, indicator compute telemetry &amp; candidate scan
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleScanSymbols}
          disabled={scanning}
          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 flex items-center gap-1.5 font-mono font-bold text-[11px] transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
          <span>{scanning ? 'Scanning...' : 'Scan Markets'}</span>
        </button>
      </div>

      {/* Phase Space Dynamic Visualizer */}
      <div className="surface-card p-3.5 rounded-xl border border-theme space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-cyan-400" />
            <span className="font-bold text-theme-primary">Phase-Space Manifold</span>
            <span className="font-mono text-[10px] text-cyan-400 hidden sm:inline">
              · {phaseState}
            </span>
          </div>
          <div className="flex items-center surface-muted rounded-lg p-0.5 border border-theme text-[11px] font-mono">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setViewMode('3d');
              }}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                viewMode === '3d'
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              3D Manifold
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setViewMode('2d');
              }}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                viewMode === '2d'
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              2D Vector
            </button>
          </div>
        </div>

        {viewMode === '3d' ? (
          <Holographic3DVisualizer
            mode="spatial"
            symbol={symbol}
            currentPrice={currentPrice}
            indicators={indicators}
            regime={regime}
            height={220}
          />
        ) : (
          <div className="relative w-full h-40 surface-muted rounded-lg overflow-hidden border border-theme flex items-center justify-center">
            <canvas ref={canvasRef} width={380} height={160} className="w-full h-full" />
            <div className="absolute top-2 left-2 text-[10px] font-mono text-theme-muted pointer-events-none">
              +dP/dt (Momentum)
            </div>
            <div className="absolute bottom-2 right-2 text-[10px] font-mono text-theme-muted pointer-events-none">
              +ΔP (MA Deviation)
            </div>
          </div>
        )}
      </div>

      {/* Real Telemetry Breakdown Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 tabular-nums">
        <div className="surface-card p-3 rounded-xl border border-theme space-y-1">
          <div className="flex items-center justify-between text-theme-secondary text-[11px]">
            <span>WS Ping Latency</span>
            <span className={`font-mono font-bold ${latencyMs != null ? 'text-emerald-400' : 'text-theme-muted'}`}>
              {latencyMs != null && Number.isFinite(latencyMs) ? `${Math.round(latencyMs)} ms` : 'Unavailable'}
            </span>
          </div>
          <span className="text-[10px] text-theme-muted font-mono block">Deriv WebSocket RTT</span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme space-y-1">
          <div className="flex items-center justify-between text-theme-secondary text-[11px]">
            <span>Spatial Entropy</span>
            <span
              className={`font-mono font-bold ${
                spatialEntropy == null
                  ? 'text-theme-muted'
                  : spatialEntropy > 0.55
                  ? 'text-amber-400'
                  : 'text-cyan-400'
              }`}
            >
              {spatialEntropy != null ? `${(spatialEntropy * 100).toFixed(1)}%` : '--'}
            </span>
          </div>
          <div className="w-full surface-muted h-1.5 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${spatialEntropy != null && spatialEntropy > 0.55 ? 'bg-amber-400' : 'bg-cyan-400'}`}
              style={{ width: `${spatialEntropy != null ? spatialEntropy * 100 : 0}%` }}
            />
          </div>
          <span className="text-[10px] text-theme-muted font-mono block">Dispersion / Alignment</span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme space-y-1">
          <div className="flex items-center justify-between text-theme-secondary text-[11px]">
            <span>Worker Compute</span>
            <span className={`font-mono font-bold ${workerStats ? 'text-emerald-400' : 'text-theme-muted'}`}>
              {workerStats?.calculationTimeMs != null
                ? `${workerStats.calculationTimeMs.toFixed(1)} ms`
                : 'Unavailable'}
            </span>
          </div>
          <span className="text-[10px] text-theme-muted font-mono block">
            {workerStats?.isWorkerActive ? 'Offloaded Web Worker' : 'Awaiting compute cycle'}
          </span>
        </div>

        <div className="surface-card p-3 rounded-xl border border-theme space-y-1">
          <div className="flex items-center justify-between text-theme-secondary text-[11px]">
            <span>Active Regime</span>
            <span className="text-cyan-400 font-mono font-bold">
              {regime?.type || '--'}
            </span>
          </div>
          <span className="text-[10px] text-theme-muted font-mono block">
            Evaluated on {symbol}
          </span>
        </div>
      </div>

      {/* Autonomous Symbol Opportunity Matrix */}
      <div className="surface-card p-3.5 rounded-xl border border-theme space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shuffle className="w-4 h-4 text-purple-400" />
            <span className="font-bold text-theme-primary">Symbol Opportunity Rankings</span>
          </div>
          {onToggleAutonomousChange && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onToggleAutonomousChange(!autonomousSymbolChange);
                sound.play('toggle');
              }}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors ${
                autonomousSymbolChange
                  ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                  : 'surface-muted text-theme-secondary border-theme'
              }`}
            >
              Auto-Hunt: {autonomousSymbolChange ? 'ON' : 'OFF'}
            </button>
          )}
        </div>

        {scanError && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[11px] font-mono">
            {scanError}
          </div>
        )}

        {candidateRows.length === 0 ? (
          <EmptyState
            compact
            icon={Compass}
            title="No multi-symbol scan results yet"
            description="Click Scan Markets above or wait for the ASIRE universe scanner to score eligible symbols."
            actionLabel={scanning ? 'Scanning...' : 'Scan Markets'}
            onAction={scanning ? undefined : handleScanSymbols}
          />
        ) : (
          <div className="space-y-1.5 tabular-nums">
            {candidateRows.map((cand) => (
              <div
                key={cand.symbol}
                className={`flex items-center justify-between p-2.5 rounded-lg border transition-colors ${
                  cand.isCurrent
                    ? 'bg-cyan-500/10 border-cyan-500/40 text-theme-primary'
                    : 'surface-muted border-theme text-theme-primary'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono font-bold text-xs">{cand.symbol}</span>
                  {cand.isCurrent ? (
                    <span className="text-[10px] font-mono font-bold text-cyan-400">CURRENT</span>
                  ) : (
                    <span className="text-[10px] text-theme-secondary font-mono truncate">{cand.recommendation}</span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-mono font-bold text-xs ${
                      cand.score >= 80
                        ? 'text-emerald-400'
                        : cand.score >= 65
                        ? 'text-cyan-400'
                        : 'text-theme-secondary'
                    }`}
                  >
                    {cand.score}% Score
                  </span>
                  {onSelectSymbol && !cand.isCurrent && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onSelectSymbol(cand.symbol);
                        sound.play('click');
                      }}
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg surface-card border border-theme hover:border-cyan-500/40 text-theme-secondary hover:text-theme-primary"
                      title={`Switch active market to ${cand.symbol}`}
                      aria-label={`Switch active market to ${cand.symbol}`}
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

