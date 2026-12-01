import React, { useState, useEffect } from 'react';
import {
  Brain,
  X,
  Zap,
  Activity,
  ShieldCheck,
  Cpu,
  TrendingUp,
  Clock,
  Sparkles,
  Gauge,
  CheckCircle2,
  RefreshCw,
  Sliders,
  Eye,
  ChevronRight,
  Database,
} from 'lucide-react';
import { TechnicalIndicators, MarketRegime, CoreRiskMetrics } from '../types/trading';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { formatMoney, formatSignedMoney } from '../lib/currency';

interface BrainAnatomyModalProps {
  isOpen: boolean;
  onClose: () => void;
  symbol: string;
  currentPrice: number;
  indicators: TechnicalIndicators | null;
  regime: MarketRegime;
  riskMetrics?: CoreRiskMetrics | null;
  confidence?: number;
  onTriggerCognitiveDeliberation?: () => void;
}

interface CognitiveNode {
  id: string;
  name: string;
  category: 'INGESTION' | 'PATTERN' | 'INDICATORS' | 'AI_COGNITION' | 'CONSENSUS' | 'RISK_SHIELD' | 'EXECUTION';
  x: number;
  y: number;
  status: 'ACTIVE' | 'COMPUTING' | 'OPTIMIZING' | 'IDLE';
  latencyMs: number;
  confidenceWeight: number; // 0 to 100%
  description: string;
  metrics: { label: string; value: string; status?: 'normal' | 'optimal' | 'alert' }[];
  connections: string[];
}

export const BrainAnatomyModal: React.FC<BrainAnatomyModalProps> = ({
  isOpen,
  onClose,
  symbol,
  currentPrice,
  indicators,
  regime,
  riskMetrics,
  confidence = 72,
  onTriggerCognitiveDeliberation,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string>('gemini_cognition');
  const [pulseActive, setPulseActive] = useState<boolean>(true);
  const [synapseTick, setSynapseTick] = useState<number>(0);

  // Escape key close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Neural animation interval (disabled when reduced-motion is enabled)
  useEffect(() => {
    if (!isOpen) return;
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('reduced-motion')) {
      return;
    }
    const interval = setInterval(() => {
      setSynapseTick((t) => (t + 1) % 100);
    }, 120);
    return () => clearInterval(interval);
  }, [isOpen]);

  if (!isOpen) return null;

  const rsiVal = typeof indicators?.rsiNow === 'number' && Number.isFinite(indicators.rsiNow)
    ? indicators.rsiNow.toFixed(1)
    : '--';
  const patternName = indicators?.pattern?.pattern || 'None Detected';
  const patternStrength = typeof indicators?.pattern?.strength === 'number'
    ? `${(indicators.pattern.strength * 100).toFixed(0)}%`
    : '--';
  const profitFactor = typeof riskMetrics?.profitFactor === 'number' && Number.isFinite(riskMetrics.profitFactor)
    ? riskMetrics.profitFactor.toFixed(2)
    : '--';
  const maxDrawdown = typeof riskMetrics?.maxDrawdownPercent === 'number' && Number.isFinite(riskMetrics.maxDrawdownPercent)
    ? `${riskMetrics.maxDrawdownPercent.toFixed(1)}%`
    : '--';
  const kellyStake = typeof riskMetrics?.recommendedKellyStake === 'number' && Number.isFinite(riskMetrics.recommendedKellyStake)
    ? formatMoney(riskMetrics.recommendedKellyStake, 'USD')
    : '--';
  const expectancyVal = typeof riskMetrics?.tradeExpectancy === 'number' && Number.isFinite(riskMetrics.tradeExpectancy)
    ? `${formatSignedMoney(riskMetrics.tradeExpectancy, 'USD')} / trade`
    : '--';
  const bbUpper = indicators?.bbNow?.upper;
  const bbLower = indicators?.bbNow?.lower;
  const bbWidthVal = typeof bbUpper === 'number' && typeof bbLower === 'number' && currentPrice > 0
    ? `${(((bbUpper - bbLower) / currentPrice) * 100).toFixed(2)}%`
    : '--';
  const atrVal = typeof indicators?.atrNow === 'number' && Number.isFinite(indicators.atrNow)
    ? indicators.atrNow.toFixed(3)
    : '--';
  const emaTrendVal =
    typeof indicators?.ma14Now === 'number' && typeof indicators?.ma50Now === 'number'
      ? indicators.ma14Now > indicators.ma50Now
        ? 'BULLISH (EMA14 > 50)'
        : indicators.ma14Now < indicators.ma50Now
        ? 'BEARISH (EMA14 < 50)'
        : 'NEUTRAL'
      : '--';

  // Cognitive Nodes Graph Definition
  const nodes: CognitiveNode[] = [
    {
      id: 'data_stream',
      name: 'Tick Ingestion & Microstructure',
      category: 'INGESTION',
      x: 100,
      y: 180,
      status: currentPrice > 0 ? 'ACTIVE' : 'IDLE',
      latencyMs: 0,
      confidenceWeight: 98,
      description: 'High-frequency WebSocket tick buffer and micro-momentum differential scanner.',
      metrics: [
        { label: 'Active Symbol', value: symbol || '--', status: 'normal' },
        { label: 'Feed State', value: currentPrice > 0 ? 'Streaming' : 'Standby', status: currentPrice > 0 ? 'optimal' : 'alert' },
        { label: 'Regime Context', value: regime?.type?.replace(/_/g, ' ') || '--', status: 'normal' },
        { label: 'Spot Price', value: currentPrice > 0 ? currentPrice.toFixed(3) : '--', status: 'normal' },
      ],
      connections: ['candlestick_memory', 'technical_indicators'],
    },
    {
      id: 'candlestick_memory',
      name: 'Candlestick Pattern & Adaptive Memory',
      category: 'PATTERN',
      x: 280,
      y: 90,
      status: indicators?.pattern ? 'ACTIVE' : 'IDLE',
      latencyMs: 0,
      confidenceWeight: 88,
      description: 'Geometric candlestick recognition engine with Bayesian adaptive win-probability memory.',
      metrics: [
        { label: 'Active Pattern', value: patternName.replace(/_/g, ' '), status: indicators?.pattern ? 'optimal' : 'normal' },
        { label: 'Pattern Conviction', value: patternStrength, status: indicators?.pattern ? 'optimal' : 'normal' },
        { label: 'Pattern Bias', value: indicators?.pattern?.signal?.replace(/_/g, ' ') || '--', status: 'normal' },
        { label: 'EMA Trend', value: emaTrendVal, status: 'normal' },
      ],
      connections: ['gemini_cognition', 'consensus_arbiter'],
    },
    {
      id: 'technical_indicators',
      name: 'Technical Indicators Core',
      category: 'INDICATORS',
      x: 280,
      y: 270,
      status: indicators ? 'ACTIVE' : 'IDLE',
      latencyMs: 0,
      confidenceWeight: 92,
      description: 'Real-time computation matrix: RSI 14, EMA 14/50 crosses, Bollinger Bands, and ATR volatility.',
      metrics: [
        { label: 'RSI (14-period)', value: rsiVal, status: Number(rsiVal) > 65 || Number(rsiVal) < 35 ? 'alert' : 'normal' },
        { label: 'Market Regime', value: regime?.type?.replace(/_/g, ' ') || '--', status: 'normal' },
        { label: 'Bollinger Width', value: bbWidthVal, status: 'normal' },
        { label: 'ATR Volatility', value: atrVal, status: 'normal' },
      ],
      connections: ['gemini_cognition', 'consensus_arbiter'],
    },
    {
      id: 'gemini_cognition',
      name: 'SBAgent Cognitive Synthesis Center',
      category: 'AI_COGNITION',
      x: 480,
      y: 180,
      status: 'COMPUTING',
      latencyMs: 0,
      confidenceWeight: confidence,
      description: 'High-level algorithmic synthesis, multimodal reasoning, and market catalyst evaluation.',
      metrics: [
        { label: 'Engine Pipeline', value: 'ACDE + ASIRE', status: 'optimal' },
        { label: 'Cognitive Confidence', value: `${confidence}%`, status: 'optimal' },
        { label: 'Operator Profile', value: 'Givan / Kingvan', status: 'normal' },
        { label: 'Strategy Config', value: 'sbagent.md', status: 'normal' },
      ],
      connections: ['consensus_arbiter', 'dynamic_risk'],
    },
    {
      id: 'consensus_arbiter',
      name: 'Multi-Agent Consensus Matrix',
      category: 'CONSENSUS',
      x: 680,
      y: 90,
      status: 'ACTIVE',
      latencyMs: 0,
      confidenceWeight: 84,
      description: 'Weighted consensus between Trend Follower, Mean Reversion, and Volatility Scalper agents.',
      metrics: [
        { label: 'Win Rate', value: typeof riskMetrics?.winRate === 'number' ? `${(riskMetrics.winRate * 100).toFixed(1)}%` : '--', status: 'normal' },
        { label: 'Total Settled', value: typeof riskMetrics?.totalTrades === 'number' ? String(riskMetrics.totalTrades) : '0', status: 'normal' },
        { label: 'Regime Score', value: typeof regime?.confidence === 'number' ? `${(regime.confidence * 100).toFixed(0)}%` : '--', status: 'normal' },
        { label: 'Signal Confluence', value: `${confidence}%`, status: 'optimal' },
      ],
      connections: ['dynamic_risk', 'execution_pipeline'],
    },
    {
      id: 'dynamic_risk',
      name: 'Dynamic Kelly & Drawdown Shield',
      category: 'RISK_SHIELD',
      x: 680,
      y: 270,
      status: 'ACTIVE',
      latencyMs: 0,
      confidenceWeight: 100,
      description: 'Dynamic position sizing using Half-Kelly Criterion and real-time session drawdown circuit breaker.',
      metrics: [
        { label: 'Kelly Stake Calc', value: kellyStake, status: 'optimal' },
        { label: 'Profit Factor', value: profitFactor, status: Number(profitFactor) >= 1.5 ? 'optimal' : 'normal' },
        { label: 'Max Drawdown', value: maxDrawdown, status: 'normal' },
        { label: 'Trade Expectancy', value: expectancyVal, status: 'normal' },
      ],
      connections: ['execution_pipeline'],
    },
    {
      id: 'execution_pipeline',
      name: 'Order Execution Pipeline',
      category: 'EXECUTION',
      x: 880,
      y: 180,
      status: 'ACTIVE',
      latencyMs: 0,
      confidenceWeight: 96,
      description: 'Authoritative Deriv WebSocket contract dispatcher with ACDE duration validation and risk verification.',
      metrics: [
        { label: 'WS Dispatch State', value: currentPrice > 0 ? 'READY' : 'WAITING', status: currentPrice > 0 ? 'optimal' : 'alert' },
        { label: 'Duration Engine', value: 'ACDE Governed', status: 'normal' },
        { label: 'Risk Shield', value: 'Active', status: 'optimal' },
        { label: 'Auto-Bot Bridge', value: 'Synchronized', status: 'optimal' },
      ],
      connections: [],
    },
  ];

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || nodes[3];

  const handlePulseTrigger = () => {
    sound.play('kelly_calc');
    setPulseActive(false);
    setTimeout(() => setPulseActive(true), 50);
    onTriggerCognitiveDeliberation?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="brain-anatomy-modal-title"
    >
      <div className="relative w-full max-w-5xl surface-card border border-theme shadow-2xl rounded-2xl flex flex-col text-theme-primary max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-4 surface-muted border-b border-theme">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shadow-lg shadow-cyan-500/20 shrink-0">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="brain-anatomy-modal-title" className="text-base sm:text-lg font-black tracking-tight text-theme-primary font-sans">
                  SBAGENT BRAIN ANATOMY &amp; COGNITIVE DASHBOARD
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  LIVE TELEMETRY
                </span>
              </div>
              <p className="text-xs text-theme-secondary font-mono">
                Interactive mapping of SBAgent cognitive nodes, dynamic risk engine, and active pipeline state
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                handlePulseTrigger();
              }}
              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 transition-all shadow-sm"
              title="Trigger real-time cognitive deliberation"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Pulse Deliberation</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              aria-label="Close brain anatomy dashboard"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary rounded-lg hover:bg-slate-800/60 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-4">
          {/* Main Visual Brain Anatomy Graph Canvas/SVG */}
          <div className="relative surface-muted border border-theme rounded-2xl p-4 overflow-x-auto scrollbar-thin">
            <div className="text-[11px] font-mono text-theme-secondary flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                <span>COGNITIVE NEURAL SYNAPSES (Select any node to inspect live metrics)</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1 text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Active Node
                </span>
                <span className="flex items-center gap-1 text-cyan-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" /> Computing
                </span>
              </div>
            </div>

            <svg
              viewBox="0 0 980 360"
              className="w-full min-w-[700px] h-[320px] select-none"
            >
              {/* Grid background effect */}
              <defs>
                <pattern id="brain-grid" width="30" height="30" patternUnits="userSpaceOnUse">
                  <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#1e293b" strokeWidth="0.5" strokeOpacity="0.4" />
                </pattern>
                <linearGradient id="synapseGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.8" />
                  <stop offset="50%" stopColor="#3b82f6" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.8" />
                </linearGradient>
                <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>

              <rect width="980" height="360" fill="url(#brain-grid)" />

              {/* Synapse Connection Lines */}
              {nodes.map((node) =>
                node.connections.map((targetId) => {
                  const target = nodes.find((n) => n.id === targetId);
                  if (!target) return null;
                  const isSelectedPath = selectedNodeId === node.id || selectedNodeId === target.id;
                  return (
                    <g key={`${node.id}-${target.id}`}>
                      {/* Background base line */}
                      <line
                        x1={node.x}
                        y1={node.y}
                        x2={target.x}
                        y2={target.y}
                        stroke={isSelectedPath ? '#06b6d4' : '#334155'}
                        strokeWidth={isSelectedPath ? '2.5' : '1.5'}
                        strokeOpacity={isSelectedPath ? '0.9' : '0.4'}
                      />
                      {/* Animated traveling neural packet */}
                      <circle
                        r={isSelectedPath ? 3.5 : 2}
                        fill={isSelectedPath ? '#38bdf8' : '#06b6d4'}
                        filter="url(#glow)"
                      >
                        <animateMotion
                          path={`M ${node.x} ${node.y} L ${target.x} ${target.y}`}
                          dur={`${2.2 - (node.latencyMs % 50) * 0.02}s`}
                          repeatCount="indefinite"
                        />
                      </circle>
                    </g>
                  );
                })
              )}

              {/* Cognitive Node Circles */}
              {nodes.map((node) => {
                const isSelected = selectedNodeId === node.id;
                const isCenter = node.id === 'gemini_cognition';
                return (
                  <g
                    key={node.id}
                    onClick={() => {
                      setSelectedNodeId(node.id);
                      sound.play('click');
                    }}
                    className="cursor-pointer group"
                  >
                    {/* Pulsing Aura if selected */}
                    {isSelected && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={isCenter ? 38 : 30}
                        fill="none"
                        stroke="#06b6d4"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                        className="animate-spin origin-center"
                        style={{ transformOrigin: `${node.x}px ${node.y}px` }}
                      />
                    )}

                    {/* Node Body */}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={isCenter ? 30 : 22}
                      fill={isSelected ? '#0f172a' : '#1e293b'}
                      stroke={
                        isSelected
                          ? '#38bdf8'
                          : node.status === 'COMPUTING'
                          ? '#06b6d4'
                          : '#10b981'
                      }
                      strokeWidth={isSelected ? '3' : '2'}
                      filter={isSelected ? 'url(#glow)' : undefined}
                      className="transition-all duration-200 group-hover:scale-110"
                    />

                    {/* Inner Core Icon / Dot */}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={isCenter ? 9 : 6}
                      fill={
                        isCenter
                          ? '#38bdf8'
                          : node.category === 'RISK_SHIELD'
                          ? '#f59e0b'
                          : '#10b981'
                      }
                    />

                    {/* Node Text Label */}
                    <text
                      x={node.x}
                      y={node.y + (isCenter ? 44 : 36)}
                      textAnchor="middle"
                      className={`text-[11px] font-mono font-bold tracking-tight ${
                        isSelected ? 'fill-cyan-300 font-extrabold' : 'fill-slate-300'
                      }`}
                    >
                      {node.name.split(' ')[0]}
                    </text>
                    <text
                      x={node.x}
                      y={node.y + (isCenter ? 55 : 47)}
                      textAnchor="middle"
                      className="text-[9px] font-mono fill-slate-500"
                    >
                      {node.confidenceWeight}%
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Detailed Node Inspection Card */}
          <div className="surface-muted border border-theme rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-theme">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-theme-primary font-sans flex items-center gap-2 flex-wrap">
                    <span>{selectedNode.name}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                      {selectedNode.category}
                    </span>
                  </h3>
                </div>
                <p className="text-xs text-theme-secondary mt-1 font-sans leading-relaxed">
                  {selectedNode.description}
                </p>
              </div>

              {/* Status & Weight Chips */}
              <div className="flex items-center gap-2 font-mono text-xs shrink-0 tabular-nums">
                <div className="px-3 py-1.5 rounded-xl surface-card border border-theme flex items-center gap-2">
                  <span className="text-theme-secondary text-[11px]">STATUS:</span>
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {selectedNode.status}
                  </span>
                </div>
                <div className="px-3 py-1.5 rounded-xl surface-card border border-theme flex items-center gap-2">
                  <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="text-theme-primary font-bold">{selectedNode.confidenceWeight}%</span>
                </div>
              </div>
            </div>

            {/* Live Evaluation Metrics Grid */}
            <div>
              <div className="text-[11px] font-mono font-bold text-theme-secondary uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                <span>Live Evaluation Metrics &amp; Weights</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {selectedNode.metrics.map((metric, idx) => (
                  <div
                    key={idx}
                    className="p-3 surface-card border border-theme rounded-xl flex flex-col justify-between tabular-nums"
                  >
                    <span className="text-[10px] text-theme-secondary font-mono leading-tight">
                      {metric.label}
                    </span>
                    <span
                      className={`text-xs sm:text-sm font-bold font-mono mt-1 ${
                        metric.status === 'optimal'
                          ? 'text-emerald-400'
                          : metric.status === 'alert'
                          ? 'text-amber-400'
                          : 'text-theme-primary'
                      }`}
                    >
                      {metric.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Subsystem Health & Creator Verification */}
            <div className="p-3 surface-card border border-theme rounded-xl flex flex-col sm:flex-row sm:items-center justify-between text-xs font-mono text-theme-secondary gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Engineered &amp; calibrated for <strong>Givan (Kingvan)</strong> with real-time Kelly sizing.</span>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-cyan-400 tabular-nums">
                <Cpu className="w-3.5 h-3.5" />
                <span>Confidence Weight: {selectedNode.confidenceWeight}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
