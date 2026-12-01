import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  TrendingUp,
  TrendingDown,
  Clock,
  DollarSign,
  Bot,
  Crosshair,
  CheckCircle2,
  X,
  Sparkles,
  ChevronUp,
  ChevronDown,
  HelpCircle,
} from 'lucide-react';
import { voiceInput, VoiceTradeCommand } from '../lib/voiceInputEngine';
import { sound } from '../lib/soundEngine';
import { AutonomyMode } from '../types/autonomy';
import { TradeDurationUnit } from '../types/sniper';
import { formatMoney, getCurrencySymbol } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

interface VoiceCommandHUDProps {
  onExecuteTrade: (direction: 'CALL' | 'PUT') => void;
  onDurationChange: (duration: number, unit?: TradeDurationUnit) => void;
  onStakeChange: (stake: number) => void;
  onToggleBot: () => void;
  onRunAutonomously?: () => void;
  onStopAutonomy?: (reason?: string) => void;
  autonomyMode?: AutonomyMode;
  sbagentAutonomyGrant?: boolean;
  onToggleSniper: () => void;
  onSelectSymbol?: (symbol: string) => void;
  onTightenStop?: (distance: number) => void;
  onShowAgentVotes?: () => void;
  onExportJournal?: () => void;
  currentStake: number;
  currentDuration: number;
  currentDurationUnit: TradeDurationUnit;
  botEnabled: boolean;
  isSniperArmed: boolean;
  currency?: string;
}

export const VoiceCommandHUD: React.FC<VoiceCommandHUDProps> = (props) => {
  const { botEnabled, currency = 'USD' } = props;

  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  });

  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [lastExecutedCommand, setLastExecutedCommand] = useState<{
    text: string;
    action: string;
    timestamp: number;
  } | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showCheatSheet, setShowCheatSheet] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [textCommand, setTextCommand] = useState('');

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textCommand.trim()) return;
    triggerHaptic('light');
    voiceInput.processSpokenText(textCommand.trim());
    setTextCommand('');
  };

  const isSupported = voiceInput.isSupported();
  const currencySymbol = getCurrencySymbol(currency);

  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  useEffect(() => {
    const unsubVoice = voiceInput.subscribe((listening, transcript) => {
      setIsListening(listening);
      setInterimText(transcript);
    });

    const unsubTradeCmd = voiceInput.subscribeTradeCommand((cmd: VoiceTradeCommand) => {
      const p = propsRef.current;
      const curr = p.currency || 'USD';
      switch (cmd.type) {
        case 'EXECUTE_RISE':
          p.onExecuteTrade('CALL');
          setLastExecutedCommand({
            text: cmd.rawText,
            action: `Executed RISE (${formatMoney(p.currentStake, curr)} · ${p.currentDuration} ${p.currentDurationUnit})`,
            timestamp: Date.now(),
          });
          break;

        case 'EXECUTE_FALL':
          p.onExecuteTrade('PUT');
          setLastExecutedCommand({
            text: cmd.rawText,
            action: `Executed FALL (${formatMoney(p.currentStake, curr)} · ${p.currentDuration} ${p.currentDurationUnit})`,
            timestamp: Date.now(),
          });
          break;

        case 'SET_DURATION':
          if (cmd.payload?.duration) {
            p.onDurationChange(cmd.payload.duration, cmd.payload.unit);
            setLastExecutedCommand({
              text: cmd.rawText,
              action: `Target set to ${cmd.payload.duration} ${cmd.payload.unit || 'minutes'}`,
              timestamp: Date.now(),
            });
          }
          break;

        case 'SET_STAKE':
          if (cmd.payload?.stake) {
            p.onStakeChange(cmd.payload.stake);
            setLastExecutedCommand({
              text: cmd.rawText,
              action: `Base stake set to ${formatMoney(cmd.payload.stake, curr)} ${curr}`,
              timestamp: Date.now(),
            });
          }
          break;

        case 'TOGGLE_BOT':
          if (p.onRunAutonomously && p.onStopAutonomy) {
            if (p.botEnabled) {
              p.onStopAutonomy('user_voice');
            } else {
              p.onRunAutonomously();
            }
          } else {
            p.onToggleBot();
          }
          setLastExecutedCommand({
            text: cmd.rawText,
            action: p.botEnabled ? 'Autonomous Trading stopped' : 'Autonomous Trading activated',
            timestamp: Date.now(),
          });
          break;

        case 'RUN_AUTONOMOUSLY':
          if (p.onRunAutonomously) {
            p.onRunAutonomously();
          } else {
            p.onToggleBot();
          }
          setLastExecutedCommand({
            text: cmd.rawText,
            action: 'Autonomy granted — SBAgent configuring and trading',
            timestamp: Date.now(),
          });
          break;

        case 'STOP_AUTONOMY':
          if (p.onStopAutonomy) {
            p.onStopAutonomy('user_voice');
          } else {
            p.onToggleBot();
          }
          setLastExecutedCommand({
            text: cmd.rawText,
            action: 'Autonomy stopped',
            timestamp: Date.now(),
          });
          break;

        case 'ARM_SNIPER':
          p.onToggleSniper();
          setLastExecutedCommand({
            text: cmd.rawText,
            action: p.isSniperArmed ? 'Sniper trigger disarmed' : 'Sniper trigger armed',
            timestamp: Date.now(),
          });
          break;

        case 'SWITCH_SYMBOL':
          if (cmd.payload?.symbol && p.onSelectSymbol) {
            p.onSelectSymbol(cmd.payload.symbol);
            setLastExecutedCommand({
              text: cmd.rawText,
              action: `Rotated symbol to ${cmd.payload.symbol}`,
              timestamp: Date.now(),
            });
          }
          break;

        case 'TIGHTEN_STOP':
          if (p.onTightenStop) {
            p.onTightenStop(cmd.payload?.distance || 0.8);
            setLastExecutedCommand({
              text: cmd.rawText,
              action: `Tightened Trailing Stop-Loss by ${cmd.payload?.distance || 0.8} ATR`,
              timestamp: Date.now(),
            });
          }
          break;

        case 'SHOW_AGENT_VOTES':
          if (p.onShowAgentVotes) {
            p.onShowAgentVotes();
            setLastExecutedCommand({
              text: cmd.rawText,
              action: 'Enabled Agent-Vote annotations on chart candles',
              timestamp: Date.now(),
            });
          }
          break;

        case 'EXPORT_JOURNAL':
          if (p.onExportJournal) {
            p.onExportJournal();
            setLastExecutedCommand({
              text: cmd.rawText,
              action: 'Exported trade journal history to CSV',
              timestamp: Date.now(),
            });
          }
          break;
      }
    });

    const unsubError = voiceInput.subscribeError((err) => {
      setErrorNotice(err);
      setTimeout(() => setErrorNotice(null), 5000);
    });

    return () => {
      unsubVoice();
      unsubTradeCmd();
      unsubError();
    };
  }, []);

  useEffect(() => {
    if (!lastExecutedCommand) return;
    const timer = setTimeout(() => {
      setLastExecutedCommand(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [lastExecutedCommand]);

  const toggleMic = () => {
    triggerHaptic('selection');
    sound.play('click');
    if (!isSupported) {
      setErrorNotice(
        'Speech recognition is not supported in this browser. Use text commands below or Chrome/Edge/Safari.'
      );
      setIsExpanded(true);
      setTimeout(() => setErrorNotice(null), 5000);
      return;
    }
    voiceInput.toggle();
  };

  const handleSimulateCommand = (text: string) => {
    triggerHaptic('light');
    sound.play('click');
    voiceInput.processSpokenText(text);
  };

  return (
    <div className="fixed bottom-[calc(var(--mobile-exec-bar-height,68px)+12px)] lg:bottom-5 left-3 lg:left-5 z-40 flex flex-col items-start gap-2 max-w-[calc(100vw-24px)] sm:max-w-sm pointer-events-none">
      {/* Toast Notification for Executed Voice Action */}
      {lastExecutedCommand && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 surface-card border border-cyan-500/40 rounded-xl shadow-2xl text-xs font-mono text-theme-primary"
        >
          <div className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-cyan-400 flex items-center gap-1">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>Voice Command Executed</span>
            </span>
            <span className="text-theme-secondary text-[11px] truncate">
              {lastExecutedCommand.action}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLastExecutedCommand(null)}
            aria-label="Dismiss voice notification"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-theme-muted hover:text-theme-primary ml-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Error Notice */}
      {errorNotice && (
        <div className="pointer-events-auto flex items-center gap-2 px-3 py-2 bg-rose-500/15 border border-rose-500/40 rounded-xl shadow-xl text-xs text-rose-300 font-mono backdrop-blur-md">
          <span>{errorNotice}</span>
          <button
            type="button"
            onClick={() => setErrorNotice(null)}
            aria-label="Dismiss voice error"
            className="min-h-[32px] min-w-[32px] flex items-center justify-center text-rose-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Expanded Voice Command Panel */}
      {isExpanded && (
        <div
          role="dialog"
          aria-label="Voice Execution HUD"
          className="pointer-events-auto w-[calc(100vw-24px)] sm:w-80 surface-card border border-theme rounded-2xl p-4 shadow-2xl space-y-3 font-mono text-xs"
        >
          <div className="flex items-center justify-between border-b border-theme pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-400 shrink-0">
                <Mic className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="font-bold text-theme-primary block truncate">Voice Execution HUD</span>
                <span className="text-[10px] text-theme-muted block truncate">
                  Hands-Free Trading Control
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowCheatSheet(!showCheatSheet)}
                aria-label="Toggle voice command cheat sheet"
                className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-theme-muted hover:text-cyan-400 transition-colors cursor-pointer ${
                  showCheatSheet ? 'text-cyan-400 bg-cyan-500/15' : ''
                }`}
              >
                <HelpCircle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                aria-label="Collapse Voice HUD"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-theme-muted hover:text-theme-primary rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Mic Stream & Text Command Fallback */}
          <div className="surface-muted p-3 rounded-xl border border-theme space-y-2.5">
            <div className="flex items-center justify-between text-[11px] gap-2">
              <span className="flex items-center gap-1.5 text-theme-secondary min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isListening ? 'bg-cyan-400' : 'bg-slate-500'
                  }`}
                />
                {isListening ? (
                  <span className="text-cyan-400 font-bold truncate">LISTENING...</span>
                ) : (
                  <span className="text-theme-muted truncate">Microphone Inactive</span>
                )}
              </span>
              <button
                type="button"
                onClick={toggleMic}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer shrink-0 ${
                  isListening
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                    : 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40'
                }`}
              >
                {isListening ? 'Stop' : 'Start Mic'}
              </button>
            </div>

            <div className="text-[11px] min-h-[32px] text-theme-primary surface-card p-2 rounded-lg border border-theme flex items-center">
              {interimText ? (
                <span className="text-cyan-400 italic">&ldquo;{interimText}&rdquo;</span>
              ) : isListening ? (
                <span className="text-theme-muted italic">
                  Say &ldquo;Open Rise&rdquo;, &ldquo;Open Fall&rdquo;, or &ldquo;Target 10 mins&rdquo;
                </span>
              ) : (
                <span className="text-theme-muted">
                  Tap mic or type a command below
                </span>
              )}
            </div>

            <form onSubmit={handleTextSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={textCommand}
                onChange={(e) => setTextCommand(e.target.value)}
                placeholder='Type: "Start bot", "Stake 5", "Open Rise"...'
                className="flex-1 min-h-[40px] surface-card border border-theme rounded-xl px-2.5 py-1.5 text-[11px] text-theme-primary placeholder:text-theme-muted font-mono outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={!textCommand.trim()}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[11px] font-mono font-bold transition-all disabled:opacity-40 cursor-pointer shrink-0"
              >
                Run
              </button>
            </form>
          </div>

          {/* Quick Command Triggers */}
          <div className="space-y-1.5">
            <span className="text-[10px] text-theme-muted font-semibold tracking-wider uppercase block">
              Quick Commands
            </span>
            <div className="grid grid-cols-2 gap-1.5 text-[10px]">
              <button
                type="button"
                onClick={() => handleSimulateCommand('Open Rise')}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 transition-colors text-left cursor-pointer"
              >
                <TrendingUp className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="truncate">&ldquo;Open Rise&rdquo;</span>
              </button>
              <button
                type="button"
                onClick={() => handleSimulateCommand('Open Fall')}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 transition-colors text-left cursor-pointer"
              >
                <TrendingDown className="w-3 h-3 text-rose-400 shrink-0" />
                <span className="truncate">&ldquo;Open Fall&rdquo;</span>
              </button>
              <button
                type="button"
                onClick={() => handleSimulateCommand('Set target to 10 minutes')}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg surface-muted border border-theme text-theme-secondary hover:text-cyan-400 transition-colors text-left cursor-pointer"
              >
                <Clock className="w-3 h-3 text-cyan-400 shrink-0" />
                <span className="truncate">&ldquo;Target 10 mins&rdquo;</span>
              </button>
              <button
                type="button"
                onClick={() => handleSimulateCommand('Set stake to 5')}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg surface-muted border border-theme text-theme-secondary hover:text-cyan-400 transition-colors text-left cursor-pointer"
              >
                <DollarSign className="w-3 h-3 text-cyan-400 shrink-0" />
                <span className="truncate">&ldquo;Stake {currencySymbol}5&rdquo;</span>
              </button>
              <button
                type="button"
                onClick={() => handleSimulateCommand(botEnabled ? 'Stop Bot' : 'Start Bot')}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg surface-muted border border-theme text-theme-secondary hover:text-cyan-400 transition-colors text-left cursor-pointer"
              >
                <Bot className="w-3 h-3 text-cyan-400 shrink-0" />
                <span className="truncate">&ldquo;{botEnabled ? 'Stop Bot' : 'Start Bot'}&rdquo;</span>
              </button>
              <button
                type="button"
                onClick={() => handleSimulateCommand('Arm Sniper')}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg surface-muted border border-theme text-theme-secondary hover:text-cyan-400 transition-colors text-left cursor-pointer"
              >
                <Crosshair className="w-3 h-3 text-cyan-400 shrink-0" />
                <span className="truncate">&ldquo;Arm Sniper&rdquo;</span>
              </button>
            </div>
          </div>

          {showCheatSheet && (
            <div className="surface-muted p-2.5 rounded-xl border border-theme space-y-1.5 text-[10px] text-theme-secondary">
              <span className="font-bold text-theme-primary block border-b border-theme pb-1">
                Supported Voice Grammars
              </span>
              <ul className="space-y-1 list-disc pl-3 text-theme-muted">
                <li>
                  <strong className="text-emerald-400">&ldquo;Open Rise&rdquo;</strong> /{' '}
                  <strong className="text-rose-400">&ldquo;Open Fall&rdquo;</strong> — Place order
                </li>
                <li>
                  <strong className="text-cyan-400">&ldquo;Set target to 10 minutes&rdquo;</strong> /{' '}
                  <strong className="text-cyan-400">&ldquo;5 ticks&rdquo;</strong> — Expiry
                </li>
                <li>
                  <strong className="text-amber-400">&ldquo;Set stake to 5&rdquo;</strong> — Stake size
                </li>
                <li>
                  <strong className="text-indigo-400">&ldquo;Start bot&rdquo;</strong> /{' '}
                  <strong className="text-indigo-400">&ldquo;Arm sniper&rdquo;</strong> — Automation
                </li>
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Main Floating Pill — compact on narrow <640px viewports so it never collides with SBAgent AI FAB */}
      <div className="pointer-events-auto flex items-center gap-1 surface-card border border-theme rounded-full p-1 shadow-xl">
        <button
          type="button"
          onClick={toggleMic}
          className={`min-h-[36px] flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono font-bold transition-all cursor-pointer ${
            isListening
              ? 'bg-gradient-to-r from-rose-600 to-red-600 text-white'
              : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white'
          }`}
          title={isListening ? 'Stop voice listening' : 'Voice Trading Commands'}
          aria-label={isListening ? 'Stop voice listening' : 'Activate voice trading commands'}
        >
          <Mic className="w-3.5 h-3.5 shrink-0" />
          <span className="sm:hidden">{isListening ? 'LIVE' : 'VOICE'}</span>
          <span className="hidden sm:inline">{isListening ? 'LISTENING...' : 'VOICE TRADING'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            setIsExpanded(!isExpanded);
          }}
          aria-label={isExpanded ? 'Collapse voice command panel' : 'Expand voice command panel'}
          className="min-h-[36px] min-w-[36px] flex items-center justify-center text-theme-secondary hover:text-theme-primary rounded-full transition-colors cursor-pointer"
        >
          {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};
