import React, { useState, useEffect } from 'react';
import {
  X,
  Bell,
  BellRing,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  CheckCircle2,
  Sparkles,
  History,
  Radio,
} from 'lucide-react';
import { AlertRule, TriggeredAlert, AlertType } from '../types/alerts';
import { DEFAULT_ALERT_PRESETS } from '../lib/alertsEngine';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { EmptyState } from './ui/EmptyState';

interface AdvancedAlertsModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: AlertRule[];
  onUpdateRules: (newRules: AlertRule[]) => void;
  triggeredHistory: TriggeredAlert[];
  onClearHistory: () => void;
  currentSymbol: string;
  currentPrice: number;
}

export const AdvancedAlertsModal: React.FC<AdvancedAlertsModalProps> = ({
  isOpen,
  onClose,
  rules,
  onUpdateRules,
  triggeredHistory,
  onClearHistory,
  currentSymbol,
  currentPrice,
}) => {
  const [activeTab, setActiveTab] = useState<'rules' | 'create' | 'history'>('rules');
  const [nameInput, setNameInput] = useState('');
  const [typeInput, setTypeInput] = useState<AlertType>('PRICE_ABOVE');
  const [thresholdInput, setThresholdInput] = useState(String(Math.round(currentPrice * 1.01)));
  const [symbolInput, setSymbolInput] = useState(currentSymbol);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cooldownSec, setCooldownSec] = useState(120);
  const [oneShot, setOneShot] = useState(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleToggleRule = (id: string) => {
    const updated = rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r));
    onUpdateRules(updated);
    triggerHaptic('selection');
    sound.play('toggle');
  };

  const handleToggleSound = (id: string) => {
    const updated = rules.map((r) => (r.id === id ? { ...r, sound: !r.sound } : r));
    onUpdateRules(updated);
    triggerHaptic('selection');
  };

  const handleDeleteRule = (id: string) => {
    const updated = rules.filter((r) => r.id !== id);
    onUpdateRules(updated);
    triggerHaptic('light');
    sound.play('click');
  };

  const handleAddPreset = (preset: AlertRule) => {
    if (rules.some((r) => r.id === preset.id || r.name === preset.name)) {
      setSuccessNotice(`Rule "${preset.name}" is already configured.`);
      setTimeout(() => setSuccessNotice(null), 2000);
      return;
    }
    const newRule: AlertRule = {
      ...preset,
      id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    onUpdateRules([...rules, newRule]);
    triggerHaptic('success');
    sound.play('trade');
    setSuccessNotice(`Added preset alert: ${preset.name}`);
    setTimeout(() => setSuccessNotice(null), 2000);
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;

    const newRule: AlertRule = {
      id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: nameInput.trim(),
      type: typeInput,
      symbol: symbolInput,
      threshold: isNaN(Number(thresholdInput)) ? thresholdInput : Number(thresholdInput),
      enabled: true,
      sound: soundEnabled,
      cooldownSec,
      oneShot,
      createdAt: Date.now(),
    };

    onUpdateRules([...rules, newRule]);
    triggerHaptic('success');
    sound.play('trade');
    setNameInput('');
    setSuccessNotice('Alert rule created.');
    setTimeout(() => {
      setSuccessNotice(null);
      setActiveTab('rules');
    }, 900);
  };

  const enabledCount = rules.filter((r) => r.enabled).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Advanced Algorithmic Alerts"
    >
      <div
        className="w-full max-w-2xl surface-card border border-theme rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 surface-elevated border-b border-theme">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-base text-theme-primary font-sans truncate">
                  Advanced Algorithmic Alerts
                </h3>
                <span className="text-[11px] font-mono font-bold text-amber-400 tabular-nums">
                  · {enabledCount} ACTIVE
                </span>
              </div>
              <p className="text-xs text-theme-muted font-mono truncate">
                Price thresholds, RSI extremes, AI conviction &amp; drawdown guards
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            aria-label="Close Alerts"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary rounded-xl surface-muted border border-theme transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2.5 surface-muted border-b border-theme text-xs font-mono">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setActiveTab('rules');
                triggerHaptic('selection');
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'rules'
                  ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40'
                  : 'text-theme-muted hover:text-theme-primary'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Active Rules ({rules.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('create');
                triggerHaptic('selection');
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'create'
                  ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40'
                  : 'text-theme-muted hover:text-theme-primary'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Alert</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('history');
                triggerHaptic('selection');
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === 'history'
                  ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40'
                  : 'text-theme-muted hover:text-theme-primary'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Trigger Log ({triggeredHistory.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              sound.play('alert');
            }}
            className="min-h-[38px] px-2.5 text-[11px] text-theme-secondary hover:text-amber-300 flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Test Sound</span>
          </button>
        </div>

        {successNotice && (
          <div className="px-4 sm:px-6 py-2 bg-emerald-500/15 border-b border-emerald-500/40 text-emerald-300 text-xs font-mono flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successNotice}</span>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 font-sans text-xs">
          {activeTab === 'rules' && (
            <div className="flex flex-col gap-4">
              <div className="p-4 surface-muted border border-theme rounded-xl flex flex-col gap-2.5">
                <span className="text-[11px] font-mono font-bold text-theme-secondary uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Quick Add Presets</span>
                </span>
                <div className="flex flex-wrap gap-2">
                  {DEFAULT_ALERT_PRESETS.map((p) => {
                    const exists = rules.some((r) => r.name === p.name);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddPreset(p)}
                        disabled={exists}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-1.5 transition-all ${
                          exists
                            ? 'surface-card text-theme-muted border-theme cursor-not-allowed opacity-60'
                            : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/35 cursor-pointer'
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-mono font-bold text-theme-muted uppercase tracking-wider">
                  Configured Alert Rules
                </span>

                {rules.length === 0 ? (
                  <EmptyState
                    icon={Bell}
                    title="No alert rules configured"
                    description="Add a preset above or switch to New Alert to monitor price, RSI, or drawdown limits."
                    actionLabel="Create Alert Rule"
                    onAction={() => setActiveTab('create')}
                  />
                ) : (
                  rules.map((rule) => (
                    <div
                      key={rule.id}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all ${
                        rule.enabled
                          ? 'surface-muted border-theme'
                          : 'surface-card border-theme opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rule.enabled}
                          aria-label={`Toggle ${rule.name}`}
                          onClick={() => handleToggleRule(rule.id)}
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors relative flex items-center shrink-0 cursor-pointer ${
                            rule.enabled ? 'bg-amber-500' : 'bg-slate-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                              rule.enabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-theme-primary font-sans text-xs">
                              {rule.name}
                            </span>
                            <span className="text-[10px] font-mono font-semibold text-theme-muted">
                              {rule.symbol} · {rule.type.replace(/_/g, ' ')}
                            </span>
                          </div>

                          <div className="text-[11px] text-theme-muted font-mono flex flex-wrap items-center gap-2 tabular-nums">
                            <span>
                              Threshold: <strong className="text-theme-primary">{String(rule.threshold)}</strong>
                            </span>
                            <span>·</span>
                            <span>Cooldown: {rule.cooldownSec}s</span>
                            {rule.lastTriggered && (
                              <>
                                <span>·</span>
                                <span className="text-amber-400">
                                  Fired: {new Date(rule.lastTriggered).toLocaleTimeString()}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleSound(rule.id)}
                          aria-label={rule.sound ? 'Mute alert sound' : 'Enable alert sound'}
                          className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                            rule.sound
                              ? 'bg-amber-500/15 text-amber-400 border-amber-500/35'
                              : 'surface-card text-theme-muted border-theme'
                          }`}
                        >
                          {rule.sound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          aria-label={`Delete ${rule.name}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg surface-card hover:bg-rose-500/15 text-theme-muted hover:text-rose-400 border border-theme transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'create' && (
            <form onSubmit={handleCreateRule} className="flex flex-col gap-4 font-mono">
              <div className="flex flex-col gap-1.5">
                <label className="text-theme-secondary font-medium">Alert Name</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="e.g. Volatility 25 Spike Alert"
                  className="min-h-[44px] surface-muted border border-theme focus:border-amber-500 text-theme-primary rounded-xl px-4 py-2.5 text-xs outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-theme-secondary font-medium">Condition Type</label>
                  <select
                    value={typeInput}
                    onChange={(e) => {
                      const newType = e.target.value as AlertType;
                      setTypeInput(newType);
                      if (newType === 'RSI_OVERBOUGHT') setThresholdInput('70');
                      else if (newType === 'RSI_OVERSOLD') setThresholdInput('30');
                      else if (newType === 'AI_CONFIDENCE') setThresholdInput('80');
                      else if (newType === 'DAILY_LOSS_LIMIT') setThresholdInput('100');
                      else if (newType === 'DAILY_PROFIT_TARGET') setThresholdInput('200');
                      else if (newType === 'REGIME_CHANGE') setThresholdInput('Extreme Volatility');
                      else setThresholdInput(String(Math.round(currentPrice * 1.01)));
                    }}
                    className="min-h-[44px] surface-muted border border-theme text-theme-primary rounded-xl px-4 py-2.5 text-xs outline-none"
                  >
                    <option value="PRICE_ABOVE">Price Crosses Above</option>
                    <option value="PRICE_BELOW">Price Drops Below</option>
                    <option value="RSI_OVERBOUGHT">RSI Overbought (&gt;=)</option>
                    <option value="RSI_OVERSOLD">RSI Oversold (&lt;=)</option>
                    <option value="AI_CONFIDENCE">AI Conviction Score (&gt;=%)</option>
                    <option value="DAILY_LOSS_LIMIT">Daily Drawdown Limit (-)</option>
                    <option value="DAILY_PROFIT_TARGET">Daily Profit Target (+)</option>
                    <option value="REGIME_CHANGE">Market Regime Change</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-theme-secondary font-medium">Target Symbol</label>
                  <select
                    value={symbolInput}
                    onChange={(e) => setSymbolInput(e.target.value)}
                    className="min-h-[44px] surface-muted border border-theme text-theme-primary rounded-xl px-4 py-2.5 text-xs outline-none"
                  >
                    <option value="ALL">All Active Symbols</option>
                    <option value={currentSymbol}>Current Symbol ({currentSymbol})</option>
                    <option value="R_10">Volatility 10 Index</option>
                    <option value="R_25">Volatility 25 Index</option>
                    <option value="R_50">Volatility 50 Index</option>
                    <option value="R_100">Volatility 100 Index</option>
                    <option value="frxEURUSD">EUR/USD</option>
                    <option value="frxGBPUSD">GBP/USD</option>
                    <option value="frxUSDJPY">USD/JPY</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-theme-secondary font-medium">
                    {typeInput === 'REGIME_CHANGE'
                      ? 'Target Regime Name'
                      : typeInput.includes('RSI')
                      ? 'RSI Value (0-100)'
                      : typeInput.includes('CONFIDENCE')
                      ? 'Confidence %'
                      : 'Threshold Value'}
                  </label>
                  {typeInput === 'REGIME_CHANGE' ? (
                    <select
                      value={thresholdInput}
                      onChange={(e) => setThresholdInput(e.target.value)}
                      className="min-h-[44px] surface-muted border border-theme text-theme-primary rounded-xl px-4 py-2.5 text-xs outline-none"
                    >
                      <option value="Extreme Volatility">Extreme Volatility</option>
                      <option value="Trending Bullish">Trending Bullish</option>
                      <option value="Trending Bearish">Trending Bearish</option>
                      <option value="Mean Reverting">Mean Reverting</option>
                      <option value="High Volatility Breakout">High Volatility Breakout</option>
                    </select>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={thresholdInput}
                      onChange={(e) => setThresholdInput(e.target.value)}
                      className="min-h-[44px] surface-muted border border-theme focus:border-amber-500 text-theme-primary rounded-xl px-4 py-2.5 text-xs outline-none tabular-nums"
                      required
                    />
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-theme-secondary font-medium">Cooldown Period</label>
                  <select
                    value={cooldownSec}
                    onChange={(e) => setCooldownSec(Number(e.target.value))}
                    className="min-h-[44px] surface-muted border border-theme text-theme-primary rounded-xl px-4 py-2.5 text-xs outline-none"
                  >
                    <option value={60}>1 Minute</option>
                    <option value={120}>2 Minutes</option>
                    <option value={300}>5 Minutes</option>
                    <option value={600}>10 Minutes</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2">
                <label className="min-h-[40px] flex items-center gap-2 cursor-pointer text-theme-secondary">
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => setSoundEnabled(e.target.checked)}
                    className="rounded surface-card border-theme text-amber-500 focus:ring-0"
                  />
                  <span>Play audio alert chime</span>
                </label>

                <label className="min-h-[40px] flex items-center gap-2 cursor-pointer text-theme-secondary">
                  <input
                    type="checkbox"
                    checked={oneShot}
                    onChange={(e) => setOneShot(e.target.checked)}
                    className="rounded surface-card border-theme text-amber-500 focus:ring-0"
                  />
                  <span>One-shot (auto-disable after firing)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-theme mt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('rules')}
                  className="min-h-[44px] px-4 py-2 text-theme-muted hover:text-theme-primary cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl transition-all cursor-pointer"
                >
                  Save Alert Rule
                </button>
              </div>
            </form>
          )}

          {activeTab === 'history' && (
            <div className="flex flex-col gap-3 font-mono">
              <div className="flex items-center justify-between pb-2 border-b border-theme">
                <span className="text-xs text-theme-muted font-bold tabular-nums">
                  Triggered Notifications ({triggeredHistory.length})
                </span>
                {triggeredHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('medium');
                      onClearHistory();
                    }}
                    className="min-h-[38px] px-2.5 text-[11px] text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear History</span>
                  </button>
                )}
              </div>

              {triggeredHistory.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="No alerts triggered yet"
                  description="Triggered notifications appear here when active rules cross their thresholds."
                />
              ) : (
                <div className="flex flex-col gap-2">
                  {triggeredHistory.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 surface-muted border border-theme rounded-xl flex items-start gap-3"
                    >
                      <div
                        className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                          item.severity === 'critical'
                            ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                            : item.severity === 'warning'
                            ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                            : 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40'
                        }`}
                      >
                        <Bell className="w-3.5 h-3.5" />
                      </div>

                      <div className="flex-1 flex flex-col gap-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-theme-primary text-xs truncate">{item.title}</span>
                          <span className="text-[10px] text-theme-muted tabular-nums shrink-0">
                            {new Date(item.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-xs text-theme-secondary font-sans">{item.message}</p>
                        {item.currentValue && (
                          <span className="text-[10px] text-amber-400 tabular-nums">
                            Recorded value: {String(item.currentValue)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
