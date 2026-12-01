import React from 'react';
import { TradingAgent, DecisionResult } from '../types/trading';
import { Bot, Trophy, Gauge, TrendingUp, TrendingDown, Minus } from 'lucide-react';

interface MultiAgentMatrixProps {
  agents: TradingAgent[];
  decision: DecisionResult | null;
}

export const MultiAgentMatrix: React.FC<MultiAgentMatrixProps> = ({ agents, decision }) => {
  const activeAgentName = decision?.agent;
  const compositeSignal = decision?.compositeSignal;

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5 surface-card border border-theme rounded-2xl shadow-lg backdrop-blur-md">
      {/* Title & Composite Score */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-theme pb-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold font-mono tracking-wider text-theme-primary">
              Multi-Agent Deliberation Matrix
            </h3>
            <span className="text-[11px] text-theme-secondary font-mono">
              {agents.length} specialized quantitative agents
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 surface-muted px-3 py-1.5 rounded-xl border border-theme font-mono text-xs tabular-nums">
          <Gauge className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-theme-secondary">Consensus:</span>
          <span
            className={`font-black ${
              typeof compositeSignal !== 'number'
                ? 'text-theme-muted'
                : compositeSignal > 1.5
                ? 'text-emerald-400'
                : compositeSignal < -1.5
                ? 'text-rose-400'
                : 'text-amber-400'
            }`}
          >
            {typeof compositeSignal === 'number'
              ? `${compositeSignal > 0 ? '+' : ''}${compositeSignal.toFixed(2)}`
              : '--'}
          </span>
        </div>
      </div>

      {/* Grid of Agents */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {agents.map((agent) => {
          const isLeading = agent.name === activeAgentName;
          const action = agent.recommendedAction ?? 'HOLD';

          return (
            <div
              key={agent.name}
              className={`p-4 rounded-xl border transition-colors flex flex-col gap-2.5 ${
                isLeading
                  ? 'bg-cyan-500/10 border-cyan-500/50'
                  : 'surface-muted border-theme'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                      isLeading ? 'bg-cyan-500 text-slate-950' : 'surface-card border border-theme text-theme-secondary'
                    }`}
                  >
                    {agent.displayName.slice(0, 1)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-theme-primary flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{agent.displayName}</span>
                      {isLeading && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-mono bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                          <Trophy className="w-2.5 h-2.5" /> Leading
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-theme-secondary font-mono tabular-nums">
                      {agent.trades > 0 ? (
                        <>
                          Win Rate: <strong className="text-theme-primary">{(agent.winRate * 100).toFixed(0)}%</strong> ({agent.trades} trades)
                        </>
                      ) : (
                        <span>0 recorded trades</span>
                      )}
                    </div>
                  </div>
                </div>

                <div
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold border shrink-0 ${
                    action === 'BUY'
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : action === 'SELL'
                      ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      : 'surface-card text-theme-secondary border-theme'
                  }`}
                >
                  {action === 'BUY' ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : action === 'SELL' ? (
                    <TrendingDown className="w-3.5 h-3.5" />
                  ) : (
                    <Minus className="w-3.5 h-3.5" />
                  )}
                  <span>{action}</span>
                </div>
              </div>

              <p className="text-[11px] text-theme-secondary leading-relaxed font-sans line-clamp-2">
                {agent.description}
              </p>

              <div className="grid grid-cols-4 gap-1 pt-2 border-t border-theme text-[10px] font-mono text-center tabular-nums">
                <div className="surface-card p-1.5 rounded border border-theme">
                  <span className="text-theme-muted block">MA</span>
                  <span className="text-theme-primary font-bold">{agent.weights.ma.toFixed(1)}x</span>
                </div>
                <div className="surface-card p-1.5 rounded border border-theme">
                  <span className="text-theme-muted block">MOM</span>
                  <span className="text-theme-primary font-bold">{agent.weights.momentum.toFixed(1)}x</span>
                </div>
                <div className="surface-card p-1.5 rounded border border-theme">
                  <span className="text-theme-muted block">RSI</span>
                  <span className="text-theme-primary font-bold">{agent.weights.rsi.toFixed(1)}x</span>
                </div>
                <div className="surface-card p-1.5 rounded border border-theme">
                  <span className="text-theme-muted block">BB</span>
                  <span className="text-theme-primary font-bold">{agent.weights.bb.toFixed(1)}x</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

