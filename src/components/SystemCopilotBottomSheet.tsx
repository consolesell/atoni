import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  X,
  Send,
  Bot,
  User,
  Mic,
  MicOff,
  Cpu,
  CheckCircle2,
} from 'lucide-react';
import {
  Candle,
  TechnicalIndicators,
  TradeRecord,
  AIPredictionResult,
  MarketRegime,
  BotState,
} from '../types/trading';
import { sound } from '../lib/soundEngine';
import { MarkdownRenderer } from './MarkdownRenderer';
import { voiceInput } from '../lib/voiceInputEngine';
import { getAIRequestHeaders } from '../lib/aiClientConfig';
import { consumeSSEStream } from '../lib/sseParser';
import { aiActionRegistry } from '../lib/aiActionRegistry';
import { isSettledClosedResult, isWinningTrade } from '../lib/contractLifecycle';
import { memoryManager } from '../lib/memoryManager';
import { strategyEvolutionManager } from '../lib/strategyEvolutionManager';
import { autonomyManager } from '../lib/autonomyManager';
import { formatMoney, formatSignedMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface SystemCopilotBottomSheetProps {
  symbol: string;
  currentPrice: number;
  timeframe?: string;
  candles: Candle[];
  indicators: TechnicalIndicators | null;
  regime: MarketRegime | null;
  aiPrediction: AIPredictionResult | null;
  openTrades: TradeRecord[];
  closedTrades: TradeRecord[];
  balance: number;
  stake: number;
  botState: BotState;
  isLiveMode: boolean;
  currency?: string;
  latencyMs?: number | null;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isStreaming?: boolean;
}

interface OperationalActivity {
  step: string;
  tool: string;
  label: string;
  detail: string;
  status: 'running' | 'completed';
  timestamp: string;
}

export const SystemCopilotBottomSheet: React.FC<SystemCopilotBottomSheetProps> = ({
  symbol,
  currentPrice,
  timeframe = '1m',
  candles,
  indicators,
  regime,
  aiPrediction,
  openTrades,
  closedTrades,
  balance,
  stake,
  botState,
  isLiveMode,
  currency = 'USD',
  latencyMs = null,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeActivities, setActiveActivities] = useState<OperationalActivity[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [interimVoiceText, setInterimVoiceText] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const settledClosed = closedTrades.filter((t) => isSettledClosedResult(t.result));
  const totalPnL = settledClosed.reduce((acc, t) => acc + (t.profit || 0), 0);
  const winCount = settledClosed.filter((t) => isWinningTrade(t)).length;
  const winRate = settledClosed.length > 0 ? (winCount / settledClosed.length) * 100 : null;

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'init',
      role: 'assistant',
      content: `### SBAgent Quant Copilot

Terminal synchronized on **${symbol}**${currentPrice > 0 ? ` (Spot: **${currentPrice}**)` : ''}.
- **RSI (14)**: **${indicators?.rsiNow != null ? indicators.rsiNow.toFixed(1) : 'Pending'}**
- **Regime**: **${regime?.type || regime?.state || 'NORMAL'}**
- **Stake**: **${formatMoney(stake, currency)}** · **Session P&L**: **${settledClosed.length > 0 ? formatSignedMoney(totalPnL, currency) : 'No closed trades'}**

How can I assist your execution or risk audit?`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const quickActions = [
    { label: 'Analyze Market', prompt: 'Analyze current market structure, volatility, and key dynamic levels for this symbol.' },
    { label: 'Explain Signal', prompt: 'Explain the current composite indicator consensus and latest AI confidence score.' },
    { label: 'Risk Check', prompt: 'Perform a comprehensive risk audit of my current session P&L, stake sizing, and stop loss rules.' },
    { label: 'Stress Test', prompt: 'Execute a portfolio stress test simulating a 3-trade losing streak under current volatility and evaluate Kelly Criterion defense.' },
  ];

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [isOpen, messages, isLoading, activeActivities]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  // Voice Input Setup
  useEffect(() => {
    const unsubVoice = voiceInput.subscribe((listening, transcript, isFinal) => {
      setIsListening(listening);
      setInterimVoiceText(transcript);
      if (isFinal && transcript.trim()) {
        setInput(transcript.trim());
      }
    });

    const unsubCommand = voiceInput.subscribeCommand((match) => {
      void handleSendMessage(match.mappedPrompt);
    });

    return () => {
      unsubVoice();
      unsubCommand();
    };
  }, []);

  const handleSendMessage = async (customPrompt?: string) => {
    const textToSend = (customPrompt || input).trim();
    if (!textToSend || isLoading) return;

    triggerHaptic('light');
    sound.play('click');
    if (isListening) {
      voiceInput.stop();
    }

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      content: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput('');
    setInterimVoiceText('');
    setIsLoading(true);
    setActiveActivities([]);

    const activeStrategy = strategyEvolutionManager.getActiveVersion();
    const autonomySnap = autonomyManager.getSnapshot();
    const memorySummary = memoryManager.selectCompactContext({
      symbol,
      strategyVersion: activeStrategy.version,
      regime: regime?.type,
      maxItems: 5,
    });

    const fullContext = {
      symbol,
      currentPrice,
      price: currentPrice,
      timeframe,
      candlesCount: candles.length,
      strategyVersion: activeStrategy.version,
      autonomyLifecycle: autonomySnap.lifecycle,
      memorySummary,
      signals: {
        rsi: indicators?.rsiNow,
        ma14: indicators?.ma14Now,
        ma50: indicators?.ma50Now,
        macd: indicators?.macdNow,
        atr: indicators?.atrNow,
        pattern: indicators?.pattern?.pattern,
        volatility: indicators?.volatility,
      },
      activePositionsCount: openTrades.length,
      winRate,
      pnl: totalPnL.toFixed(2),
      balance,
      currency,
      currentStake: stake,
      riskSettings: {
        maxDailyLoss: botState.maxDailyLoss,
        maxConsecutiveLosses: botState.maxConsecutiveLosses,
      },
      executionMode: isLiveMode ? 'REAL' : 'DEMO',
      botActive: botState.enabled,
      connectionStatus: typeof navigator !== 'undefined' && navigator.onLine ? 'ONLINE' : 'OFFLINE',
      latencyMs: typeof latencyMs === 'number' && latencyMs > 0 ? latencyMs : null,
      regime: regime?.type || regime?.state || 'NORMAL_VOLATILITY',
      aiPrediction,
    };

    try {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = new AbortController();

      const res = await fetch('/api/ai/chat-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAIRequestHeaders() },
        body: JSON.stringify({
          messages: newMessages.map((m) => ({ role: m.role, content: m.content })),
          context: fullContext,
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error('Streaming unavailable');
      }

      const reader = res.body.getReader();
      let streamedAssistantText = '';
      let hasAddedAssistantPlaceholder = false;

      await consumeSSEStream(reader, async (evt) => {
        if (!evt.json) return;
        const data = evt.json;
        if (data.type === 'activity') {
          setActiveActivities((prev) => {
            const filtered = prev.filter((a) => a.step !== data.step);
            return [
              ...filtered,
              {
                step: data.step,
                tool: data.tool,
                label: data.label,
                detail: data.detail,
                status: data.status,
                timestamp: data.timestamp,
              },
            ];
          });
        } else if (data.type === 'chunk') {
          streamedAssistantText += data.text || '';
          if (!hasAddedAssistantPlaceholder) {
            hasAddedAssistantPlaceholder = true;
            setMessages((prev) => [
              ...prev,
              {
                id: `ast_${Date.now()}`,
                role: 'assistant',
                content: streamedAssistantText,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                isStreaming: true,
              },
            ]);
          } else {
            setMessages((prev) => {
              const lastIdx = prev.length - 1;
              const updated = [...prev];
              updated[lastIdx] = {
                ...updated[lastIdx],
                content: streamedAssistantText,
              };
              return updated;
            });
          }
        } else if (data.type === 'tool_call') {
          const mappedName =
            data.name === 'execute_trade'
              ? 'execute_authorized_trade'
              : data.name === 'export_journal'
              ? 'export_trading_journal'
              : data.name === 'propose_sbagent_update'
              ? 'propose_strategy_updates'
              : data.name;
          const result = await aiActionRegistry.dispatch({
            action: mappedName,
            args: data.args || {},
            source: 'COPILOT',
          });
          const badge = `\n\n> **${result.status}** (\`${result.action}\`): ${result.message}`;
          streamedAssistantText += badge;
          if (!hasAddedAssistantPlaceholder) {
            hasAddedAssistantPlaceholder = true;
            setMessages((prev) => [
              ...prev,
              {
                id: `ast_${Date.now()}`,
                role: 'assistant',
                content: streamedAssistantText,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                isStreaming: true,
              },
            ]);
          } else {
            setMessages((prev) => {
              const lastIdx = prev.length - 1;
              const updated = [...prev];
              if (updated[lastIdx]?.role === 'assistant') {
                updated[lastIdx] = {
                  ...updated[lastIdx],
                  content: streamedAssistantText,
                };
              }
              return updated;
            });
          }
        } else if (data.type === 'done') {
          setMessages((prev) => {
            const lastIdx = prev.length - 1;
            const updated = [...prev];
            if (updated[lastIdx]?.role === 'assistant') {
              updated[lastIdx].isStreaming = false;
            }
            return updated;
          });
          sound.play('toggle');
        }
      });
    } catch (streamErr: unknown) {
      if (streamErr instanceof Error && streamErr.name === 'AbortError') return;
      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAIRequestHeaders() },
          body: JSON.stringify({
            messages: newMessages.map((m) => ({ role: m.role, content: m.content })),
            context: fullContext,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data?.message) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        const assistantMsg: ChatMessage = {
          id: `ast_${Date.now()}`,
          role: 'assistant',
          content: data.message,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        setMessages((prev) => [...prev, assistantMsg]);
        sound.play('toggle');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'stream interrupted';
        const errorMsg: ChatMessage = {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `**Connection Error**: Unable to reach SBAgent backend (${msg}). No response was fabricated; check network/server connectivity and retry.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setMessages((prev) => [...prev, errorMsg]);
      }
    } finally {
      setIsLoading(false);
      setActiveActivities([]);
    }
  };

  return (
    <>
      {/* Persistent Mobile/Desktop Floating Action Button — positioned cleanly above MobileExecutionBar on <lg */}
      {!isOpen && (
        <div className="fixed bottom-[calc(var(--mobile-exec-bar-height,68px)+12px)] lg:bottom-5 right-3 lg:right-5 z-40">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              sound.play('click');
              setIsOpen(true);
            }}
            aria-label="Open SBAgent AI Copilot"
            className="group relative min-h-[44px] flex items-center gap-2 px-3.5 py-2 bg-gradient-to-r from-cyan-500 via-indigo-600 to-purple-600 text-white font-semibold text-xs rounded-full shadow-lg shadow-cyan-500/20 border border-cyan-400/40 active:scale-95 transition-all cursor-pointer"
          >
            <div className="relative shrink-0">
              <Sparkles className="w-4 h-4 text-cyan-100" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-emerald-400 rounded-full border border-slate-900" />
            </div>
            <span className="tracking-wide pr-0.5 whitespace-nowrap">SBAgent AI</span>
          </button>
        </div>
      )}

      {/* Slide-Up Bottom Sheet Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-sm animate-fadeIn"
          onClick={() => setIsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="SBAgent Quant Copilot"
        >
          <div className="flex-1" />

          <div
            className="w-full max-w-xl mx-auto surface-card border-t sm:border border-theme rounded-t-3xl sm:rounded-t-2xl shadow-2xl flex flex-col max-h-[88vh] h-[640px] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 pt-3 pb-2.5 surface-elevated border-b border-theme flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-theme-primary font-mono tracking-wider truncate">
                    SBAGENT COPILOT
                  </h3>
                  <p className="text-[10px] text-theme-muted font-mono truncate">
                    Operational Activity &amp; Quant Audit · {symbol}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setIsOpen(false);
                }}
                aria-label="Close SBAgent Copilot"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary rounded-xl surface-muted border border-theme transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Action Chips Row */}
            <div className="px-3 py-2 surface-muted border-b border-theme overflow-x-auto no-scrollbar flex items-center gap-1.5 shrink-0">
              {quickActions.map((action, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(action.prompt)}
                  disabled={isLoading}
                  className="min-h-[36px] px-3 py-1 rounded-lg surface-card hover:border-cyan-500/40 text-theme-secondary hover:text-theme-primary border border-theme text-[11px] font-sans font-medium whitespace-nowrap transition-all disabled:opacity-50 cursor-pointer"
                >
                  {action.label}
                </button>
              ))}
            </div>

            {/* Message Stream */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3.5 font-sans text-xs">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 ${
                    msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                      msg.role === 'user'
                        ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40'
                        : 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/40'
                    }`}
                  >
                    {msg.role === 'user' ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                  </div>

                  <div
                    className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-cyan-600 text-white rounded-tr-sm shadow-md'
                        : 'surface-muted text-theme-primary border border-theme rounded-tl-sm'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <div>{msg.content}</div>
                    ) : (
                      <MarkdownRenderer content={msg.content} />
                    )}
                    <span className="block text-[9px] text-theme-muted mt-1 text-right font-mono tabular-nums">
                      {msg.timestamp}
                    </span>
                  </div>
                </div>
              ))}

              {/* Real Operational Activity Stream */}
              {isLoading && (
                <div className="flex flex-col gap-1.5 my-1 ml-9">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-cyan-400 uppercase tracking-wider">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                    <span>Tool Execution Stream</span>
                  </div>

                  {activeActivities.length === 0 ? (
                    <div className="p-2.5 surface-muted border border-theme rounded-xl text-theme-secondary flex items-center gap-2 text-xs">
                      <Cpu className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                      <span>Ingesting live market telemetry &amp; computing response...</span>
                    </div>
                  ) : (
                    activeActivities.map((act) => (
                      <div
                        key={act.step}
                        className="p-2 rounded-lg border border-theme surface-muted flex items-start gap-2 text-xs"
                      >
                        {act.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                        ) : (
                          <Cpu className="w-3.5 h-3.5 text-cyan-400 mt-0.5 animate-spin shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between text-[10px] gap-2">
                            <span className="font-semibold text-theme-primary truncate">{act.label}</span>
                            <span className="font-mono text-theme-muted shrink-0 tabular-nums">{act.timestamp}</span>
                          </div>
                          <p className="font-mono text-[10px] text-cyan-400 truncate">{act.detail}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Voice Preview Bar */}
            {isListening && (
              <div className="px-3 py-2 bg-cyan-500/10 border-t border-cyan-500/30 flex items-center justify-between text-cyan-300 text-xs font-mono shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Mic className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="truncate">
                    Listening: &ldquo;{interimVoiceText || 'Speak command...'}&rdquo;
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => voiceInput.stop()}
                  className="min-h-[36px] px-2 text-[11px] text-rose-400 font-bold cursor-pointer shrink-0"
                >
                  Stop
                </button>
              </div>
            )}

            {/* Input Form */}
            <div className="p-3 surface-elevated border-t border-theme shrink-0 pb-safe">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendMessage();
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    voiceInput.toggle();
                  }}
                  aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                  className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
                    isListening
                      ? 'bg-rose-500/20 text-rose-400 border-rose-500/50'
                      : 'surface-card text-theme-secondary border-theme hover:text-cyan-400'
                  }`}
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={`Ask SBAgent about ${symbol}, risks, or signals...`}
                  className="flex-1 min-h-[44px] surface-card border border-theme rounded-xl px-3.5 py-2.5 text-xs text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-cyan-500 font-sans"
                />

                <button
                  type="submit"
                  disabled={isLoading || !input.trim()}
                  aria-label="Send message"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-40 text-white rounded-xl transition-all shadow-md cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
