import React, { useState, useEffect } from 'react';
import { TradingAgent, AgentEvolutionLog } from '../types/trading';
import { GitBranch, Brain, Sparkles, TrendingUp, ShieldCheck, RefreshCw, Zap, Award, ArrowUpRight, History, X } from 'lucide-react';
import { motion } from 'motion/react';
import { triggerHaptic } from '../lib/haptics';
import { formatSignedMoney } from '../lib/currency';

interface AgentEvolutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  agents: TradingAgent[];
  evolutionLogs: AgentEvolutionLog[];
  onTriggerEvolution: () => Promise<void>;
  isEvolving: boolean;
}

// Compute deterministic session equity trajectory from verified agent wins/trades
function getAgentEquityPoints(agent: TradingAgent) {
  const points = [0];
  const trades = Math.max(1, agent.trades || 0);
  const wins = Math.min(trades, Math.max(0, agent.wins || 0));
  const losses = Math.max(0, trades - wins);
  if (agent.trades === 0) {
    return [0, 0];
  }
  let currentPnL = 0;
  let wRem = wins;
  let lRem = losses;
  for (let i = 1; i <= trades; i++) {
    const pickWin = wRem > 0 && (lRem === 0 || (i * wins) % trades < wins);
    if (pickWin) {
      wRem -= 1;
      currentPnL += 0.95;
    } else {
      lRem -= 1;
      currentPnL -= 1.0;
    }
    points.push(Number(currentPnL.toFixed(2)));
  }
  return points;
}

export const AgentEvolutionModal: React.FC<AgentEvolutionModalProps> = ({
  isOpen,
  onClose,
  agents,
  evolutionLogs,
  onTriggerEvolution,
  isEvolving,
}) => {
  const [activeTab, setActiveTab] = useState<'matrix' | 'equity' | 'logs'>('matrix');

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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-evolution-modal-title"
    >
      <div className="relative w-full max-w-4xl max-h-[90vh] surface-card border border-theme shadow-2xl rounded-2xl flex flex-col text-theme-primary overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-theme flex flex-wrap items-center justify-between gap-3 surface-muted">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-purple-500/10 border border-purple-500/30 rounded-xl text-purple-400">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="agent-evolution-modal-title" className="text-base font-bold text-theme-primary">
                  Agent Evolution &amp; Equity Dashboard
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-mono bg-purple-950/80 border border-purple-500/30 text-purple-300 rounded-md">
                  Bayesian Reinforcement Core
                </span>
              </div>
              <p className="text-xs text-theme-secondary">
                Track per-agent equity curves, win-rate trends, and autonomous indicator weight mutations
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                onTriggerEvolution();
              }}
              disabled={isEvolving}
              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 bg-purple-600 hover:bg-purple-500 active:bg-purple-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-purple-950/40 transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isEvolving ? 'animate-spin' : ''}`} />
              {isEvolving ? 'Evolving Agents...' : 'Run Evolution Cycle'}
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              aria-label="Close agent evolution modal"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary hover:bg-slate-800/60 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Controls */}
        <div className="px-4 py-2 surface-muted border-b border-theme flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('matrix');
            }}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'matrix'
                ? 'surface-elevated text-purple-400 border border-theme'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <Zap className="w-3.5 h-3.5" /> Evolved Weights &amp; Curves
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('equity');
            }}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'equity'
                ? 'surface-elevated text-purple-400 border border-theme'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" /> Multi-Agent Equity Curves
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('logs');
            }}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'logs'
                ? 'surface-elevated text-purple-400 border border-theme'
                : 'text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <History className="w-3.5 h-3.5" /> Evolution History Log
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 p-4 overflow-y-auto space-y-4">
          {activeTab === 'matrix' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {agents.map((agent) => {
                const tradeCount = agent.trades || 0;
                const estTrajectory = tradeCount > 0 ? (agent.winRate * 2.5 - 0.7) * tradeCount : 0;
                return (
                <div
                  key={agent.name}
                  className="p-3.5 surface-muted border border-theme rounded-xl space-y-2.5 hover:opacity-95 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-theme-primary">{agent.displayName}</div>
                      <div className="text-[10px] text-theme-secondary">{agent.description}</div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-xs font-mono font-bold text-purple-400">
                        {tradeCount > 0 ? `${(agent.winRate * 100).toFixed(1)}% Win Rate` : 'Awaiting Trades'}
                      </div>
                      <div className="text-[10px] text-theme-muted font-mono">
                        {agent.wins}W / {Math.max(0, tradeCount - agent.wins)}L
                      </div>
                    </div>
                  </div>

                  {/* Per-Agent Mini Equity Curve */}
                  <div className="p-2 surface-card border border-theme rounded-lg space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono text-theme-secondary tabular-nums">
                      <span>Equity Growth Curve</span>
                      <span className={`font-bold ${tradeCount === 0 ? 'text-theme-muted' : estTrajectory >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {tradeCount > 0 ? formatSignedMoney(estTrajectory, 'USD') : 'No Trades'}
                      </span>
                    </div>
                    {(() => {
                      const pts = getAgentEquityPoints(agent);
                      const minVal = Math.min(...pts);
                      const maxVal = Math.max(...pts, minVal + 1);
                      const range = maxVal - minVal;
                      const w = 240;
                      const h = 32;
                      const coords = pts.map((v, i) => {
                        const x = (i / (pts.length - 1)) * w;
                        const y = h - ((v - minVal) / range) * (h - 8) - 4;
                        return `${x},${y}`;
                      }).join(' ');
                      return (
                        <svg className="w-full h-8 overflow-visible" viewBox={`0 0 ${w} ${h}`}>
                          <polyline
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={coords}
                          />
                        </svg>
                      );
                    })()}
                  </div>

                  {/* Weights progress */}
                  <div className="space-y-1.5 text-[11px] font-mono">
                    <div className="flex items-center justify-between text-slate-400">
                      <span>MA Weight:</span>
                      <span className="text-slate-200">{(agent.weights.ma * 100).toFixed(0)}%</span>
                    </div>
                    <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-purple-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(100, agent.weights.ma * 100)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-slate-400">
                      <span>Momentum:</span>
                      <span className="text-slate-200">{(agent.weights.momentum * 100).toFixed(0)}%</span>
                    </div>
                    <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(100, agent.weights.momentum * 100)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-slate-400">
                      <span>RSI Oscillator:</span>
                      <span className="text-slate-200">{(agent.weights.rsi * 100).toFixed(0)}%</span>
                    </div>
                    <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-cyan-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(100, agent.weights.rsi * 100)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-slate-400">
                      <span>Bollinger Bands:</span>
                      <span className="text-slate-200">{(agent.weights.bb * 100).toFixed(0)}%</span>
                    </div>
                    <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-amber-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(100, agent.weights.bb * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          ) : activeTab === 'equity' ? (
            <div className="space-y-4">
              <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <span className="font-bold text-slate-100 text-sm">Aggregated Multi-Agent Equity Curves</span>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-400 font-bold bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-500/30">
                    Live Session Yield
                  </span>
                </div>

                {/* Multi-Line SVG Comparison Chart */}
                <div className="relative w-full h-48 bg-slate-900/90 rounded-lg p-2 border border-slate-800/80">
                  <svg className="w-full h-full overflow-visible" viewBox="0 0 400 120">
                    {/* Horizontal Zero line */}
                    <line x1="0" y1="60" x2="400" y2="60" stroke="#334155" strokeDasharray="3,3" strokeWidth="1" />
                    {agents.map((agent, idx) => {
                      const colors = ['#a855f7', '#06b6d4', '#10b981', '#f59e0b'];
                      const pts = getAgentEquityPoints(agent);
                      const minVal = -15;
                      const maxVal = 35;
                      const coords = pts.map((v, i) => {
                        const x = (i / (pts.length - 1)) * 400;
                        const y = 120 - ((v - minVal) / (maxVal - minVal)) * 100 - 10;
                        return `${x},${y}`;
                      }).join(' ');
                      return (
                        <polyline
                          key={agent.name}
                          fill="none"
                          stroke={colors[idx % colors.length]}
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={coords}
                        />
                      );
                    })}
                  </svg>
                  <div className="absolute top-2 left-3 text-[9px] font-mono text-slate-500">+$35 P&L Target</div>
                  <div className="absolute bottom-2 left-3 text-[9px] font-mono text-slate-500">-$15 Drawdown Bound</div>
                </div>

                {/* Agent Legend & Win-Rate Trends */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-xs">
                  {agents.map((agent, idx) => {
                    const colors = ['text-purple-400', 'text-cyan-400', 'text-emerald-400', 'text-amber-400'];
                    return (
                      <div key={agent.name} className="p-2 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1">
                        <div className="flex items-center gap-1.5 font-bold truncate">
                          <span className={`w-2 h-2 rounded-full ${idx === 0 ? 'bg-purple-400' : idx === 1 ? 'bg-cyan-400' : idx === 2 ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                          <span className={`${colors[idx % colors.length]} truncate text-[11px]`}>{agent.displayName}</span>
                        </div>
                        <div className="flex justify-between text-[10px] text-theme-secondary tabular-nums">
                          <span>Win Rate:</span>
                          <span className="font-bold text-theme-primary">{agent.trades > 0 ? `${(agent.winRate * 100).toFixed(0)}%` : '--'}</span>
                        </div>
                        <div className="flex justify-between text-[10px] text-theme-secondary tabular-nums">
                          <span>Trades:</span>
                          <span className="font-bold text-theme-primary">{agent.trades || 0}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {evolutionLogs.length === 0 ? (
                <div className="p-8 text-center text-theme-muted border border-dashed border-theme rounded-xl text-xs">
                  No self-evolution cycles recorded yet. Evolution triggers automatically as closed trades accumulate.
                </div>
              ) : (
                evolutionLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 surface-muted border border-theme rounded-xl space-y-1.5 text-xs font-mono"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-purple-300">{log.agentName}</span>
                      <span className="text-[10px] text-theme-muted tabular-nums">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <div className="text-[11px] text-theme-primary font-sans">{log.reason}</div>
                    <div className="text-[10px] text-emerald-400 flex items-center gap-1">
                      <ArrowUpRight className="w-3 h-3" /> Metric: {log.improvementMetric}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 surface-muted border-t border-theme text-[11px] text-theme-secondary flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            Reinforcement cycles save directly to Firebase Firestore for cross-session continuity.
          </span>
        </div>
      </div>
    </div>
  );
};
