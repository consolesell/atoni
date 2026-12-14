import React, { useState, useEffect } from 'react';
import {
  Bot,
  Save,
  RefreshCw,
  CheckCircle2,
  FileText,
  Shuffle,
  Clock,
  ExternalLink,
  FlaskConical,
} from 'lucide-react';
import { BotState, Candle, TradeRecord } from '../types/trading';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { StrategyLaboratoryPanel } from './StrategyLaboratoryPanel';

interface SubAgentSettingsViewProps {
  botState: BotState;
  onUpdateBotState: (updates: Partial<BotState>) => void;
  selectedSymbol: string;
  onSymbolChange: (symbol: string) => void;
  isAutonomousRunning?: boolean;
  onToggleAutonomous?: () => void;
  onOpenFullModal?: () => void;
  candles?: Candle[];
  baselineTrades?: TradeRecord[];
  firebaseUid?: string | null;
}

const DEFAULT_ROTATION_SYMBOLS = [
  '1HZ10V',
  '1HZ25V',
  '1HZ50V',
  '1HZ75V',
  '1HZ100V',
  'R_10',
  'R_25',
  'R_50',
  'R_75',
  'R_100',
];

export const SubAgentSettingsView: React.FC<SubAgentSettingsViewProps> = ({
  botState,
  onUpdateBotState,
  selectedSymbol,
  onSymbolChange,
  onOpenFullModal,
  candles,
  baselineTrades = [],
  firebaseUid,
}) => {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [scanning, setScanning] = useState<boolean>(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<'sbagent' | 'strategy_lab'>('sbagent');

  const allowedSymbols = botState.allowedRotationSymbols || DEFAULT_ROTATION_SYMBOLS;
  const isAutoRotationEnabled = botState.autonomousSymbolChange ?? true;

  const fetchScript = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/subagent/script');
      const data = await res.json();
      if (data.success) {
        setContent(data.content);
      }
    } catch (err) {
      console.error('Failed to load sbagent.md:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchScript();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      triggerHaptic('light');
      sound.play('click');
      const res = await fetch('/api/subagent/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      const data = await res.json();
      if (data.success) {
        triggerHaptic('success');
        sound.play('win');
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      }
    } catch (err) {
      console.error('Failed to save sbagent.md:', err);
      sound.play('alert');
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerAutoRotation = async () => {
    setScanning(true);
    setScanMessage(null);
    triggerHaptic('light');
    sound.play('click');
    try {
      const res = await fetch('/api/subagent/scan-symbols', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentSymbol: selectedSymbol,
          candidateSymbols: allowedSymbols,
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (data.shouldRotate && data.topCandidate !== selectedSymbol) {
          onSymbolChange(data.topCandidate);
          onUpdateBotState({
            lastSymbolRotationTime: Date.now(),
            lastRotationReason: data.rotationReason,
          });
          sound.play('win');
          setScanMessage(`Rotated to ${data.topCandidate}: ${data.rotationReason}`);
        } else {
          setScanMessage(`Current market (${selectedSymbol}) remains optimal. No rotation required.`);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setScanMessage(`Scan error: ${msg}`);
    } finally {
      setScanning(false);
    }
  };

  const toggleSymbol = (sym: string) => {
    let next: string[];
    if (allowedSymbols.includes(sym)) {
      if (allowedSymbols.length <= 1) return;
      next = allowedSymbols.filter((s) => s !== sym);
    } else {
      next = [...allowedSymbols, sym];
    }
    onUpdateBotState({ allowedRotationSymbols: next });
    triggerHaptic('selection');
    sound.play('click');
  };

  const insertRule = (snippet: string) => {
    setContent((prev) => prev + '\n\n' + snippet);
    triggerHaptic('light');
    sound.play('click');
  };

  return (
    <div className="space-y-4 font-sans text-xs">
      {/* Header Banner */}
      <div className="surface-muted p-3.5 rounded-xl border border-cyan-500/30 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm text-theme-primary truncate">
                sbagent.md Autonomous Engine
              </span>
              <span className="text-[10px] font-mono text-cyan-400 font-bold">v4.1</span>
            </div>
            <p className="text-[11px] text-theme-muted truncate">
              Live strategy definition &amp; candidate symbol universe
            </p>
          </div>
        </div>

        {onOpenFullModal && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onOpenFullModal();
            }}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-theme-muted hover:text-theme-primary rounded-lg surface-card border border-theme cursor-pointer shrink-0"
            title="Open Full SubAgent Studio"
            aria-label="Open Full SubAgent Studio"
          >
            <ExternalLink className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Mode Switcher: sbagent.md & ASIRE vs Strategy Laboratory (strategies.md) */}
      <div className="grid grid-cols-2 gap-1.5 p-1 surface-muted rounded-xl border border-theme">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            setWorkspaceMode('sbagent');
          }}
          className={`min-h-[38px] rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            workspaceMode === 'sbagent'
              ? 'bg-cyan-500 text-slate-950'
              : 'text-theme-muted hover:text-theme-primary'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          <span>sbagent.md &amp; ASIRE</span>
        </button>
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            setWorkspaceMode('strategy_lab');
          }}
          className={`min-h-[38px] rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            workspaceMode === 'strategy_lab'
              ? 'bg-indigo-500 text-white'
              : 'text-theme-muted hover:text-theme-primary'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
          <span>Strategy Lab (strategies.md)</span>
        </button>
      </div>

      {workspaceMode === 'strategy_lab' ? (
        <StrategyLaboratoryPanel
          selectedSymbol={selectedSymbol}
          candles={candles}
          baselineTrades={baselineTrades}
          firebaseUid={firebaseUid}
          onSbagentUpdated={(nextMd) => setContent(nextMd)}
        />
      ) : (
        <>

      {/* 1. Autonomous Symbol Rotation Controls */}
      <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Shuffle className="w-4 h-4 text-purple-400 shrink-0" />
            <div className="min-w-0">
              <span className="font-bold text-theme-primary block text-sm">
                Autonomous Symbol Change
              </span>
              <span className="text-[11px] text-theme-muted">
                Allows ASIRE to rotate symbols on verified regime/quality edge
              </span>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isAutoRotationEnabled}
            aria-label="Autonomous Symbol Change"
            onClick={() => {
              triggerHaptic('selection');
              onUpdateBotState({ autonomousSymbolChange: !isAutoRotationEnabled });
              sound.play('toggle');
            }}
            className={`w-12 h-7 rounded-full transition-colors relative shrink-0 cursor-pointer ${
              isAutoRotationEnabled ? 'bg-purple-500' : 'bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                isAutoRotationEnabled ? 'translate-x-5' : ''
              }`}
            />
          </button>
        </div>

        <button
          type="button"
          onClick={handleTriggerAutoRotation}
          disabled={scanning}
          className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 border border-purple-500/35 font-mono font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
          <span>{scanning ? 'Scanning Markets...' : 'Scan & Evaluate Rotation Now'}</span>
        </button>

        {scanMessage && (
          <div className="p-2.5 rounded-lg surface-card border border-theme text-[11px] font-mono text-cyan-400">
            {scanMessage}
          </div>
        )}

        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-[11px] text-theme-muted">
            <span>Allowed Rotation Indices ({allowedSymbols.length} active)</span>
            <span className="font-mono text-cyan-400">Current: {selectedSymbol}</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_ROTATION_SYMBOLS.map((sym) => {
              const active = allowedSymbols.includes(sym);
              const isCurrent = sym === selectedSymbol;
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => toggleSymbol(sym)}
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg font-mono font-bold text-[11px] transition-all flex items-center gap-1 border cursor-pointer ${
                    isCurrent
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                      : active
                      ? 'surface-card text-theme-primary border-theme hover:border-cyan-500/40'
                      : 'surface-muted text-theme-muted border-theme opacity-60'
                  }`}
                >
                  <span>{sym}</span>
                  {isCurrent && <span className="text-[10px]">★</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-theme text-theme-muted text-[11px] gap-2">
          <div className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>Min Cooldown:</span>
          </div>
          <div className="flex items-center gap-1">
            {[30, 60, 120, 300].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => {
                  onUpdateBotState({ rotationCooldownSeconds: sec });
                  triggerHaptic('selection');
                  sound.play('click');
                }}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg font-mono font-bold text-[10px] border cursor-pointer ${
                  (botState.rotationCooldownSeconds || 60) === sec
                    ? 'bg-purple-500 text-white border-purple-400'
                    : 'surface-card text-theme-muted border-theme'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Live sbagent.md Markdown Editor */}
      <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="font-bold text-theme-primary text-sm truncate">
              sbagent.md Specification
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={fetchScript}
              disabled={loading}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center text-theme-muted hover:text-theme-primary rounded-lg surface-card border border-theme cursor-pointer"
              title="Reload from disk"
              aria-label="Reload sbagent.md"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save'}</span>
            </button>
          </div>
        </div>

        {saveSuccess && (
          <div className="flex items-center gap-1.5 p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-mono text-[11px]">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>sbagent.md updated &amp; hot-reloaded.</span>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 items-center">
          <span className="text-[10px] text-theme-muted font-mono">Insert Directive:</span>
          <button
            type="button"
            onClick={() =>
              insertRule(
                `### Dynamic Symbol Rotation Clause\n- Autonomous Hunt: Active across ${allowedSymbols.join(', ')}\n- Rotate on BB Squeeze (< 0.0018) or RSI Chop (48-52).\n- Cooldown: 60s minimum.`
              )
            }
            className="min-h-[34px] px-2.5 py-1 rounded-lg surface-card hover:border-cyan-500/40 text-purple-300 font-mono text-[10px] border border-theme cursor-pointer"
          >
            + Auto-Rotation Rule
          </button>
          <button
            type="button"
            onClick={() =>
              insertRule(
                `### Half-Kelly Risk Directive\n- Stake Bounds: 1.0% to 2.5% max portfolio equity.\n- If consecutive losses >= 2, scale down immediately to Quarter-Kelly.`
              )
            }
            className="min-h-[34px] px-2.5 py-1 rounded-lg surface-card hover:border-cyan-500/40 text-cyan-300 font-mono text-[10px] border border-theme cursor-pointer"
          >
            + Half-Kelly Rule
          </button>
          <button
            type="button"
            onClick={() =>
              insertRule(
                `### Drawdown Circuit Breaker\n- Halt all autonomous execution if session peak drawdown exceeds 5.0%.`
              )
            }
            className="min-h-[34px] px-2.5 py-1 rounded-lg surface-card hover:border-cyan-500/40 text-rose-300 font-mono text-[10px] border border-theme cursor-pointer"
          >
            + Max Drawdown Stop
          </button>
        </div>

        <div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            disabled={loading}
            rows={12}
            className="w-full surface-card border border-theme rounded-xl p-3 font-mono text-[11px] leading-relaxed text-theme-primary focus:outline-none focus:border-cyan-500 resize-y"
            placeholder="Loading sbagent.md..."
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-theme-muted pt-1 px-1 tabular-nums">
            <span>
              Lines: {content.split('\n').length} · Characters: {content.length}
            </span>
            <span>/sbagent.md</span>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
};
