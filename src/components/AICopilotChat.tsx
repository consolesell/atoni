import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  Bot,
  User,
  Trash2,
  Mic,
  MicOff,
  Cpu,
  CheckCircle2,
  Maximize2,
  Volume2,
  VolumeX,
  Square,
  X,
} from 'lucide-react';
import { MarketRegime, TechnicalIndicators } from '../types/trading';
import { MarkdownRenderer } from './MarkdownRenderer';
import { voiceInput } from '../lib/voiceInputEngine';
import { sound } from '../lib/soundEngine';
import { voice } from '../lib/voiceEngine';
import { VoiceWaveform, VoiceTalkingRadar } from './VoiceWaveformIndicator';
import { getAIRequestHeaders } from '../lib/aiClientConfig';
import { consumeSSEStream } from '../lib/sseParser';
import { aiActionRegistry } from '../lib/aiActionRegistry';
import { memoryManager } from '../lib/memoryManager';
import { strategyEvolutionManager } from '../lib/strategyEvolutionManager';
import { autonomyManager } from '../lib/autonomyManager';
import { formatMoney, formatSignedMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface AICopilotChatProps {
  symbol: string;
  currentPrice: number;
  regime: MarketRegime;
  indicators: TechnicalIndicators | null;
  botEnabled: boolean;
  pnl: number;
  currency?: string;
  decimals?: number;
  onExpandFullscreen?: () => void;
  winRate?: number | null;
  maxDrawdown?: number | null;
  profitFactor?: number | null;
  currentStake?: number | null;
  balance?: number | null;
  onRotateSymbol?: (symbol: string) => void;
  onTightenStop?: (distanceValue: number) => void;
  onAdjustStake?: (stake: number, mode?: string) => void;
  onExecuteTrade?: (direction: 'CALL' | 'PUT') => void;
  onExportJournal?: () => void;
  onProposeSbagentUpdate?: (proposal: any) => void;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isStreaming?: boolean;
}

export interface OperationalActivity {
  step: string;
  tool: string;
  label: string;
  detail: string;
  status: 'running' | 'completed';
  timestamp: string;
}

export const AICopilotChat: React.FC<AICopilotChatProps> = ({
  symbol,
  currentPrice,
  regime,
  indicators,
  botEnabled,
  pnl,
  currency = 'USD',
  decimals = 2,
  onExpandFullscreen,
  winRate = null,
  maxDrawdown = null,
  profitFactor = null,
  currentStake = null,
  balance = null,
  onRotateSymbol,
  onTightenStop,
  onAdjustStake,
  onExecuteTrade,
  onExportJournal,
  onProposeSbagentUpdate,
}) => {
  const handleAbort = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
    setMessages((prev) => {
      const lastIdx = prev.length - 1;
      const updated = [...prev];
      if (updated[lastIdx]?.role === 'assistant') {
        updated[lastIdx].isStreaming = false;
        updated[lastIdx].content += '\n\n*(Generation stopped by user)*';
      }
      return updated;
    });
    sound.play('toggle');
    triggerHaptic('light');
  };

  const formattedSpot = currentPrice > 0 ? currentPrice.toFixed(decimals) : '--';
  const formattedRsi = indicators?.rsiNow != null ? indicators.rsiNow.toFixed(1) : '--';
  const formattedWinRate = winRate != null && Number.isFinite(winRate) ? `${winRate.toFixed(1)}%` : '--';

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      role: 'assistant',
      content: `### ⚡ Quantitative Trading Co-Pilot

Ready to analyze **${symbol}**, inspect live risk governance, and evaluate strategy performance.

| Metric | Live Terminal Value | Context |
| :--- | :--- | :--- |
| **Spot Price** | **${formattedSpot}** | Live Market Feed |
| **RSI (14)** | **${formattedRsi}** | Momentum Filter |
| **Market Regime** | **${regime?.type || 'UNAVAILABLE'}** | Structural Scan |
| **Session P&L** | **${formatSignedMoney(pnl, currency)}** | Win Rate: **${formattedWinRate}** |

Select a quick prompt below or type a question:`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [inputPrompt, setInputPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeActivities, setActiveActivities] = useState<OperationalActivity[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [interimVoiceText, setInterimVoiceText] = useState('');
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sbagent_chat_autospeak') === 'true';
    } catch {
      return false;
    }
  });
  const [speakingMessageIdx, setSpeakingMessageIdx] = useState<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const unsub = voice.subscribeSpeaking((speaking) => {
      if (!speaking) {
        setSpeakingMessageIdx(null);
      }
    });
    return () => unsub();
  }, []);

  const toggleAutoSpeak = () => {
    const next = !autoSpeak;
    setAutoSpeak(next);
    sound.play('toggle');
    triggerHaptic('light');
    try {
      localStorage.setItem('sbagent_chat_autospeak', String(next));
    } catch {}
  };

  const handleSpeakMessage = (index: number, content: string) => {
    sound.play('click');
    triggerHaptic('light');
    if (speakingMessageIdx === index && voice.getIsSpeaking()) {
      voice.stop();
      setSpeakingMessageIdx(null);
    } else {
      setSpeakingMessageIdx(index);
      voice.speak(content, {
        interrupt: true,
        onEnd: () => setSpeakingMessageIdx(null),
      });
    }
  };

  const actionChips = [
    { label: 'System Status', prompt: 'Provide a real-time status check of the autonomous runtime, market stability, and active pipelines.' },
    { label: 'Analyze Market', prompt: 'Analyze current market structure, volatility, and key dynamic levels for this symbol.' },
    { label: 'Explain Signal', prompt: 'Explain the current composite indicator consensus and latest signal confidence.' },
    { label: 'Risk Audit', prompt: 'Perform a risk audit of my session P&L, account balance, drawdown limits, and recovery sizing.' },
    { label: 'Analyze Trend', prompt: 'What is the dominant trend across MA14 and MA50, and are we near an exhaustion point?' },
    { label: 'Review Config', prompt: 'Review my auto-trading bot settings and recommend optimal risk adjustments.' },
  ];

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading, activeActivities]);

  useEffect(() => {
    setVoiceAvailable(voiceInput.isSupported());

    const unsubVoice = voiceInput.subscribe((listening, transcript, isFinal) => {
      setIsListening(listening);
      setInterimVoiceText(transcript);
      if (isFinal && transcript.trim()) {
        setInputPrompt(transcript.trim());
      }
    });

    const unsubCommand = voiceInput.subscribeCommand((match) => {
      handleSendMessage(match.mappedPrompt);
    });

    return () => {
      unsubVoice();
      unsubCommand();
    };
  }, []);

  const toggleVoice = () => {
    triggerHaptic('light');
    if (!voiceAvailable) {
      setVoiceNotice('Speech Recognition is not supported in this browser. Please try Chrome, Edge, or Safari.');
      setTimeout(() => setVoiceNotice(null), 4000);
      return;
    }
    voiceInput.toggle();
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputPrompt).trim();
    if (!text || isLoading) return;

    sound.play('click');
    triggerHaptic('light');
    if (isListening) {
      voiceInput.stop();
    }

    const userMsg: ChatMessage = {
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const newHistory = [...messages, userMsg];
    setMessages(newHistory);
    setInputPrompt('');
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

    const payloadContext = {
      symbol,
      currentPrice,
      price: currentPrice,
      currency,
      regime: regime?.type,
      botActive: botEnabled,
      autonomyLifecycle: autonomySnap.lifecycle,
      strategyVersion: activeStrategy.version,
      memorySummary,
      pnl: pnl.toFixed(2),
      balance,
      currentStake,
      winRate,
      profitFactor,
      maxDrawdown,
      signals: {
        rsi: indicators?.rsiNow,
        ma14: indicators?.ma14Now,
        ma50: indicators?.ma50Now,
        pattern: indicators?.pattern?.pattern,
        volatility: indicators?.volatility,
      },
    };

    try {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = new AbortController();

      const response = await fetch('/api/ai/chat-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAIRequestHeaders() },
        body: JSON.stringify({
          messages: newHistory.map((m) => ({ role: m.role, content: m.content })),
          context: payloadContext,
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error('Streaming connection unavailable, switching to standard request.');
      }

      const reader = response.body.getReader();
      let streamedAssistantText = '';
      let hasAddedAssistantPlaceholder = false;

      const dispatchToolCall = async (name: string, args: Record<string, any> = {}) => {
        const mappedName =
          name === 'execute_trade'
            ? 'execute_authorized_trade'
            : name === 'export_journal'
            ? 'export_trading_journal'
            : name === 'propose_sbagent_update'
            ? 'propose_strategy_updates'
            : name;

        let result = await aiActionRegistry.dispatch({
          action: mappedName,
          args,
          source: 'COPILOT',
        });

        if (result.status === 'UNAVAILABLE') {
          if (mappedName === 'rotate_symbol' && args?.symbol && onRotateSymbol) {
            onRotateSymbol(args.symbol);
            result = {
              status: 'SUCCESS',
              action: mappedName,
              message: `Rotated active symbol to ${args.symbol} (${args.reason || 'Operator-aligned rotation'}).`,
              timestamp: Date.now(),
            };
          } else if (mappedName === 'tighten_stop' && args?.distanceValue && onTightenStop) {
            onTightenStop(args.distanceValue);
            result = {
              status: 'SUCCESS',
              action: mappedName,
              message: `Tightened Trailing Stop-Loss to ${args.distanceValue} ATR.`,
              timestamp: Date.now(),
            };
          } else if (mappedName === 'adjust_stake_mode' && onAdjustStake) {
            onAdjustStake(args.stake, args.sizingMode);
            result = {
              status: 'SUCCESS',
              action: mappedName,
              message: `Adjusted stake to ${formatMoney(Number(args.stake), currency)} (${args.sizingMode || 'Adaptive'}).`,
              timestamp: Date.now(),
            };
          } else if (mappedName === 'execute_authorized_trade' && args?.direction && onExecuteTrade) {
            onExecuteTrade(args.direction);
            result = {
              status: 'REQUIRES_CONFIRMATION',
              action: mappedName,
              message: `Submitted ${args.direction} request through authorized terminal handler.`,
              timestamp: Date.now(),
            };
          } else if (mappedName === 'export_trading_journal' && onExportJournal) {
            onExportJournal();
            result = {
              status: 'SUCCESS',
              action: mappedName,
              message: 'Exported trading journal.',
              timestamp: Date.now(),
            };
          } else if (mappedName === 'propose_strategy_updates' && onProposeSbagentUpdate) {
            onProposeSbagentUpdate({
              id: `prop_${Date.now()}`,
              ruleCategory: args.ruleCategory,
              proposedRule: args.proposedRule,
              rationale: args.rationale,
              expectedEdge: args.expectedEdge || 'Pending forward-test validation',
              riskMitigation: args.riskMitigation || 'Session drawdown shield verified',
              timestamp: Date.now(),
            });
            result = {
              status: 'REQUIRES_CONFIRMATION',
              action: mappedName,
              message: `Proposed strategy update [${args.ruleCategory}] for human approval.`,
              timestamp: Date.now(),
            };
          }
        }

        const badgePrefix =
          result.status === 'SUCCESS'
            ? '✅ **Action Executed**'
            : result.status === 'REQUIRES_CONFIRMATION'
            ? '🛡️ **Confirmation Required**'
            : result.status === 'UNAUTHORIZED' || result.status === 'REJECTED'
            ? `⛔ **Action ${result.status}**`
            : `⚠️ **Action ${result.status}**`;

        const toolBadge = `\n\n> ${badgePrefix} (\`${result.action}\`): ${result.message}`;
        streamedAssistantText += toolBadge;
        if (!hasAddedAssistantPlaceholder) {
          hasAddedAssistantPlaceholder = true;
          setMessages((prev) => [
            ...prev,
            {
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
        if (result.status === 'SUCCESS') {
          sound.play('trade');
          triggerHaptic('success');
        }
      };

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
          await dispatchToolCall(data.name, data.args || {});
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
          if (autoSpeak && streamedAssistantText) {
            voice.speak(streamedAssistantText, { interrupt: true });
          }
        }
      });
    } catch (streamErr: any) {
      if (streamErr?.name === 'AbortError' || streamErr?.message?.includes('aborted')) {
        setIsLoading(false);
        return;
      }
      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAIRequestHeaders() },
          body: JSON.stringify({
            messages: newHistory.map((m) => ({ role: m.role, content: m.content })),
            context: payloadContext,
          }),
        });

        const data = await res.json();
        if (data.success && data.message) {
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              content: data.message,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          sound.play('toggle');
          if (autoSpeak && data.message) {
            voice.speak(data.message, { interrupt: true });
          }
        } else {
          throw new Error(data.error || 'No response returned');
        }
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: `**Connection Notice**: Co-Pilot request failed: ${
              err.message || 'Endpoint unavailable'
            }. Verify AI provider configuration or network connection.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      }
    } finally {
      setIsLoading(false);
      setActiveActivities([]);
    }
  };

  return (
    <div className="flex flex-col h-full surface-card border border-theme rounded-xl shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 surface-muted border-b border-theme shrink-0 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 shrink-0">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-mono">
              <h3 className="font-extrabold text-theme-primary tracking-wider truncate">
                QUANTITATIVE CO-PILOT
              </h3>
              <span className="hidden sm:inline text-theme-muted">·</span>
              <span className="hidden sm:inline text-[10px] font-mono text-emerald-400">
                SSE Stream
              </span>
            </div>
            <p className="text-[11px] text-theme-secondary font-sans truncate">
              Market structure synthesis, Kelly stake audit &amp; authorized tool actions
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleAutoSpeak}
            className={`min-h-[36px] flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors border ${
              autoSpeak
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                : 'surface-card text-theme-secondary hover:text-theme-primary border-theme'
            }`}
            title={autoSpeak ? 'Auto-Speak: Active' : 'Auto-Speak: Off'}
            aria-label={autoSpeak ? 'Disable auto-speak' : 'Enable auto-speak'}
          >
            {autoSpeak ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden md:inline text-[10px] font-semibold">AUTO-VOICE</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5" />
                <span className="hidden md:inline text-[10px]">VOICE OFF</span>
              </>
            )}
          </button>

          {onExpandFullscreen && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onExpandFullscreen();
              }}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 text-theme-secondary hover:text-cyan-400 hover:bg-slate-800/40 rounded-lg transition-colors"
              title="Expand to Fullscreen Workspace"
              aria-label="Expand to Fullscreen Workspace"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setMessages([]);
            }}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 text-theme-secondary hover:text-rose-400 hover:bg-slate-800/40 rounded-lg transition-colors"
            title="Clear Conversation History"
            aria-label="Clear Conversation History"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 flex flex-col gap-3.5 font-sans text-xs">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex items-start gap-2.5 sm:gap-3 ${
              msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'
            }`}
          >
            {msg.role === 'assistant' && speakingMessageIdx === i ? (
              <VoiceTalkingRadar isSpeaking={true} size="sm" className="shrink-0" />
            ) : (
              <div
                className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                  msg.role === 'user'
                    ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                    : 'surface-muted text-cyan-400 border border-theme'
                }`}
              >
                {msg.role === 'user' ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
              </div>
            )}

            <div
              className={`p-3.5 sm:p-4 rounded-2xl max-w-[90%] sm:max-w-[85%] leading-relaxed transition-colors ${
                msg.role === 'user'
                  ? 'bg-cyan-500/15 text-theme-primary border border-cyan-500/35 rounded-tr-none text-xs sm:text-sm'
                  : speakingMessageIdx === i
                  ? 'surface-muted text-theme-primary border border-cyan-500/50 rounded-tl-none ring-1 ring-cyan-500/30'
                  : 'surface-muted text-theme-primary border border-theme rounded-tl-none'
              }`}
            >
              {msg.role === 'user' ? (
                <div>{msg.content}</div>
              ) : (
                <MarkdownRenderer content={msg.content} />
              )}
              <div className="text-[10px] font-mono tabular-nums mt-1.5 text-right flex items-center justify-end gap-1.5 text-theme-muted">
                {msg.role === 'assistant' && !msg.isStreaming && (
                  <button
                    type="button"
                    onClick={() => handleSpeakMessage(i, msg.content)}
                    className={`px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 ${
                      speakingMessageIdx === i
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'text-theme-secondary hover:text-cyan-400'
                    }`}
                    title={speakingMessageIdx === i ? 'Stop Reading' : 'Read aloud'}
                    aria-label={speakingMessageIdx === i ? 'Stop Reading' : 'Read response aloud'}
                  >
                    {speakingMessageIdx === i ? (
                      <>
                        <Square className="w-2.5 h-2.5 fill-current text-cyan-300" />
                        <VoiceWaveform barCount={4} height="xs" color="cyan" active={true} />
                        <span className="text-cyan-300 font-bold text-[9px] tracking-wider">READING</span>
                      </>
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                  </button>
                )}
                {msg.isStreaming && (
                  <span className="inline-flex items-center gap-1 text-cyan-400">
                    streaming...
                  </span>
                )}
                <span>{msg.timestamp}</span>
              </div>
            </div>
          </div>
        ))}

        {/* Live Tool & Reasoning Stream */}
        {isLoading && (
          <div className="flex flex-col gap-2 my-1">
            <div className="flex items-center gap-2 text-[10px] font-mono text-cyan-400 uppercase tracking-wider pl-10">
              <span>Live Execution Stream</span>
            </div>

            <div className="ml-10 flex flex-col gap-1.5">
              {activeActivities.length === 0 ? (
                <div className="p-3 surface-muted border border-theme rounded-xl text-theme-secondary flex items-center gap-2 text-xs">
                  <Cpu className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                  <span>Querying market state and synthesizing response...</span>
                </div>
              ) : (
                activeActivities.map((act) => (
                  <div
                    key={act.step}
                    className="p-2.5 rounded-xl border border-theme surface-muted flex items-start gap-2.5 text-xs"
                  >
                    <div className="mt-0.5 shrink-0">
                      {act.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Cpu className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-theme-primary text-[11px]">
                          {act.label}
                        </span>
                        <span className="font-mono tabular-nums text-[9px] text-theme-muted">{act.timestamp}</span>
                      </div>
                      <p className="font-mono text-[10px] text-cyan-400 truncate mt-0.5">
                        {act.detail}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Quick Prompts */}
      <div className="px-3 sm:px-4 py-2 surface-muted border-t border-theme flex items-center gap-1.5 overflow-x-auto text-[11px] font-mono shrink-0">
        <span className="text-theme-muted shrink-0 text-[10px]">Prompts:</span>
        {actionChips.map((chip, idx) => (
          <button
            key={idx}
            type="button"
            disabled={isLoading}
            onClick={() => handleSendMessage(chip.prompt)}
            className="min-h-[34px] px-2.5 py-1 surface-card hover:border-cyan-500/40 text-theme-secondary hover:text-theme-primary border border-theme rounded-lg shrink-0 transition-colors disabled:opacity-50 text-[11px]"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Voice Interim Transcription Bar */}
      {isListening && (
        <div className="px-4 py-2 bg-cyan-950/40 border-t border-cyan-500/40 flex items-center justify-between gap-2 text-cyan-300 text-xs font-mono shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Mic className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">Listening: &quot;{interimVoiceText || 'Speak your prompt'}&quot;</span>
          </div>
          <button
            type="button"
            onClick={() => voiceInput.stop()}
            className="text-[11px] text-rose-400 underline hover:text-rose-300 font-sans shrink-0"
          >
            Stop Mic
          </button>
        </div>
      )}

      {/* Voice Notice Alert */}
      {voiceNotice && (
        <div className="px-4 py-2 bg-amber-950/60 border-t border-amber-500/40 text-amber-300 text-xs font-mono flex items-center justify-between shrink-0 gap-2">
          <span>{voiceNotice}</span>
          <button type="button" onClick={() => setVoiceNotice(null)} className="text-theme-secondary hover:text-theme-primary" aria-label="Dismiss notice">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Input Box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSendMessage();
        }}
        className="p-3 sm:p-4 surface-muted border-t border-theme flex items-center gap-2 shrink-0"
      >
        <button
          type="button"
          onClick={toggleVoice}
          title={isListening ? 'Stop Voice Input' : 'Voice Input'}
          aria-label={isListening ? 'Stop Voice Input' : 'Start Voice Input'}
          className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors ${
            isListening
              ? 'bg-rose-500/20 text-rose-400 border-rose-500/50'
              : 'surface-card text-theme-secondary border-theme hover:text-cyan-400 hover:border-cyan-500/40'
          }`}
        >
          {isListening ? <MicOff className="w-4 h-4 text-rose-400" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={inputPrompt}
          onChange={(e) => setInputPrompt(e.target.value)}
          placeholder={`Ask about ${symbol}, indicators, or risk state...`}
          className="flex-1 min-h-[44px] surface-card border border-theme focus:border-cyan-500 text-theme-primary placeholder:text-theme-muted text-xs sm:text-sm rounded-xl px-4 py-2.5 outline-none transition-colors font-sans"
        />

        {isLoading && (
          <button
            type="button"
            onClick={handleAbort}
            className="min-h-[44px] px-3.5 py-2.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/50 rounded-xl text-xs sm:text-sm font-mono font-bold flex items-center gap-1.5 transition-colors shrink-0"
            title="Stop Response Generation"
          >
            <Square className="w-3.5 h-3.5 fill-current text-rose-400" />
            <span className="hidden sm:inline">Stop</span>
          </button>
        )}

        <button
          type="submit"
          disabled={!inputPrompt.trim() || isLoading}
          className="min-h-[44px] px-4 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-40 text-slate-950 font-bold rounded-xl text-xs sm:text-sm font-mono flex items-center gap-1.5 transition-colors shrink-0"
        >
          <span>Send</span>
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};

