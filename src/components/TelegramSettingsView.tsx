import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  History,
  Lock,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Unlink,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { telegramApiClient } from '../lib/telegram/telegramApiClient';
import { telegramNotificationService } from '../lib/telegram/telegramNotificationService';
import {
  TelegramCategory,
  TelegramDeliveryTelemetry,
  TelegramNotificationPreferences,
  TelegramPublicServerConfig,
} from '../lib/telegram/telegramNotificationTypes';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';

interface TelegramSettingsViewProps {
  onSendSummaryNow?: () => void;
}

const CATEGORY_METADATA: {
  key: TelegramCategory;
  label: string;
  description: string;
}[] = [
  {
    key: 'purchases',
    label: 'Confirmed Purchases',
    description: 'Manual, Sniper, AI, and Bot executions with confirmed contract_id',
  },
  {
    key: 'monitoring',
    label: 'Open Contract Monitoring',
    description: 'Initial live tracking activation once a contract enters monitoring',
  },
  {
    key: 'milestones',
    label: 'Profit Milestones',
    description: 'Crossed positive return thresholds (+25%, +50%, +75%, +100%)',
  },
  {
    key: 'profitProtection',
    label: 'Trailing & Profit Protection',
    description: 'Trailing armed, stepped floor locks, approaching TP & exit alerts',
  },
  {
    key: 'earlyExits',
    label: 'Early Exit Executions',
    description: 'Broker-confirmed take-profit, trailing, or manual resale fills',
  },
  {
    key: 'settlements',
    label: 'Terminal Settlements',
    description: 'Final WIN, LOSS, SOLD, CANCELLED, or reconciled statement outcomes',
  },
  {
    key: 'autonomyLifecycle',
    label: 'Autonomy & Circuit Breakers',
    description: 'Start, stop, pause, HOLD decisions, recovery & circuit breaker halts',
  },
  {
    key: 'symbolRotation',
    label: 'ASIRE Symbol Rotation',
    description: 'Committed symbol switches, aborted targets & symbol quarantine alerts',
  },
  {
    key: 'strategyEvolution',
    label: 'Strategy Evolution & Workspace',
    description: 'strategies.md validations, sbagent.md switches, milestones & rollbacks',
  },
  {
    key: 'connectivityHealth',
    label: 'Connectivity & Sync Health',
    description: 'Deriv WebSocket drops/reconnects, auth expiry, stale feed & cloud sync errors',
  },
  {
    key: 'riskAlerts',
    label: 'Risk & Balance Alerts',
    description: 'Daily loss approach/breach, drawdown warnings, stake & balance rejections',
  },
  {
    key: 'sessionSummaries',
    label: 'Session Summaries & Digests',
    description: 'Start, periodic interval & session-end realized P/L digests',
  },
];

const MILESTONE_OPTIONS = [10, 25, 50, 75, 100, 150];
const DIGEST_INTERVALS: Array<{ value: 0 | 15 | 30 | 60 | 120; label: string }> = [
  { value: 0, label: 'Off' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 60, label: '60m' },
  { value: 120, label: '120m' },
];

function formatRelativeOrIso(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return 'Never';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return 'Unknown';
  }
}

export const TelegramSettingsView: React.FC<TelegramSettingsViewProps> = ({ onSendSummaryNow }) => {
  const [serverConfig, setServerConfig] = useState<TelegramPublicServerConfig | null>(() =>
    telegramNotificationService.getServerConfig()
  );
  const [prefs, setPrefs] = useState<TelegramNotificationPreferences>(() =>
    telegramNotificationService.getPreferences()
  );
  const [telemetry, setTelemetry] = useState<TelegramDeliveryTelemetry>(() =>
    telegramNotificationService.getTelemetry()
  );

  // Write-only token input (never pre-populated with raw token from server)
  const [botTokenInput, setBotTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [chatIdInput, setChatIdInput] = useState('');
  const [destinationInput, setDestinationInput] = useState(prefs.destinationLabel || 'Primary Trading Desk');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'DELIVERED' | 'QUEUED' | 'FAILED'>('ALL');
  const [banner, setBanner] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    const unsubPrefs = telegramNotificationService.subscribePreferences(setPrefs);
    const unsubServer = telegramNotificationService.subscribeServerConfig((cfg) => {
      setServerConfig(cfg);
      if (cfg) {
        if (cfg.chatId && !chatIdInput) {
          setChatIdInput(cfg.chatId);
        }
        if (cfg.destinationLabel) {
          setDestinationInput(cfg.destinationLabel);
        }
      }
    });
    const unsubTel = telegramNotificationService.subscribeTelemetry(setTelemetry);

    void telegramNotificationService.refreshServerConfig();

    return () => {
      unsubPrefs();
      unsubServer();
      unsubTel();
    };
  }, []);

  const handleToggleMaster = async () => {
    const nextEnabled = !prefs.enabled;
    triggerHaptic('selection');
    sound.play('toggle');
    telegramNotificationService.updatePreferences({ enabled: nextEnabled });
    const res = await telegramApiClient.saveConfig({ enabled: nextEnabled });
    if (res.success && res.config) {
      telegramNotificationService.setServerConfig(res.config);
      setBanner({
        tone: 'info',
        text: nextEnabled
          ? 'Telegram Remote Monitoring enabled.'
          : 'Telegram Remote Monitoring paused.',
      });
    } else if (res.error) {
      setBanner({ tone: 'error', text: res.error });
    }
  };

  const handleSaveConfig = async () => {
    setBusyAction('save');
    setBanner(null);
    triggerHaptic('light');
    const payload: {
      enabled: boolean;
      botToken?: string;
      chatId: string;
      destinationLabel: string;
    } = {
      enabled: prefs.enabled,
      chatId: chatIdInput.trim(),
      destinationLabel: destinationInput.trim() || 'Primary Trading Desk',
    };
    if (botTokenInput.trim()) {
      payload.botToken = botTokenInput.trim();
    }

    const res = await telegramApiClient.saveConfig(payload);
    if (res.success && res.config) {
      telegramNotificationService.setServerConfig(res.config);
      telegramNotificationService.updatePreferences({
        destinationLabel: res.config.destinationLabel || payload.destinationLabel,
      });
      setBotTokenInput('');
      setShowToken(false);
      sound.play('win');
      setBanner({
        tone: 'success',
        text: `Telegram configuration saved (${res.config.storageMode}). Bot token remains encrypted/server-only.`,
      });
    } else {
      sound.play('alert');
      setBanner({ tone: 'error', text: res.error || 'Failed to save Telegram configuration.' });
    }
    setBusyAction(null);
  };

  const handleTestConnection = async () => {
    setBusyAction('test_connection');
    setBanner(null);
    triggerHaptic('light');
    const res = await telegramApiClient.testConnection(botTokenInput.trim() || undefined);
    if (res.config) telegramNotificationService.setServerConfig(res.config);
    if (res.success) {
      sound.play('win');
      setBanner({
        tone: 'success',
        text: `Bot verified via Telegram getMe: @${res.botUsername || 'bot'} (${res.botFirstName || 'Ready'}).`,
      });
    } else {
      sound.play('alert');
      setBanner({ tone: 'error', text: res.error || 'Telegram connection test failed.' });
    }
    setBusyAction(null);
  };

  const handleVerifyChatId = async () => {
    setBusyAction('verify_chat');
    setBanner(null);
    triggerHaptic('light');
    const res = await telegramApiClient.verifyChat({
      botToken: botTokenInput.trim() || undefined,
      chatId: chatIdInput.trim() || undefined,
    });
    if (res.config) telegramNotificationService.setServerConfig(res.config);
    if (res.success) {
      sound.play('win');
      setBanner({
        tone: 'success',
        text: `Chat ID verified: ${res.title || res.chatId} (${res.type || 'chat'}).`,
      });
    } else {
      sound.play('alert');
      setBanner({ tone: 'error', text: res.error || 'Chat ID verification failed.' });
    }
    setBusyAction(null);
  };

  const handleSendTestNotification = async () => {
    setBusyAction('send_test');
    setBanner(null);
    triggerHaptic('medium');
    const res = await telegramApiClient.sendTestNotification({
      botToken: botTokenInput.trim() || undefined,
      chatId: chatIdInput.trim() || undefined,
    });
    if (res.config) telegramNotificationService.setServerConfig(res.config);
    if (res.ok) {
      sound.play('win');
      setBanner({
        tone: 'success',
        text: `Test notification delivered to Telegram (Message ID: ${res.messageIds.join(', ') || 'confirmed'}).`,
      });
    } else {
      sound.play('alert');
      setBanner({ tone: 'error', text: res.error || 'Failed to deliver test notification.' });
    }
    setBusyAction(null);
  };

  const handleDisconnect = async () => {
    setBusyAction('disconnect');
    setBanner(null);
    triggerHaptic('medium');
    const res = await telegramApiClient.disconnect();
    setConfirmDisconnect(false);
    if (res.success && res.config) {
      telegramNotificationService.setServerConfig(res.config);
      telegramNotificationService.updatePreferences({ enabled: false });
      setBotTokenInput('');
      setChatIdInput('');
      sound.play('toggle');
      setBanner({
        tone: 'info',
        text: 'Telegram credentials cleared and remote monitoring disconnected.',
      });
    } else {
      sound.play('alert');
      setBanner({ tone: 'error', text: res.error || 'Failed to disconnect Telegram integration.' });
    }
    setBusyAction(null);
  };

  const toggleCategory = (cat: TelegramCategory) => {
    triggerHaptic('selection');
    sound.play('toggle');
    telegramNotificationService.updatePreferences({
      categories: {
        ...prefs.categories,
        [cat]: !prefs.categories[cat],
      },
    });
  };

  const toggleMilestone = (pct: number) => {
    triggerHaptic('selection');
    sound.play('click');
    const exists = prefs.profitMilestones.includes(pct);
    const next = exists
      ? prefs.profitMilestones.filter((m) => m !== pct)
      : [...prefs.profitMilestones, pct].sort((a, b) => a - b);
    telegramNotificationService.updatePreferences({ profitMilestones: next });
  };

  const filteredHistory = useMemo(() => {
    return telemetry.history.filter((item) => {
      if (historyFilter === 'DELIVERED') return item.status === 'DELIVERED';
      if (historyFilter === 'QUEUED') return item.status === 'PENDING' || item.status === 'RETRYING';
      if (historyFilter === 'FAILED') return item.status === 'FAILED' || item.status === 'DEAD_LETTER';
      return true;
    });
  }, [telemetry.history, historyFilter]);

  const statusBadge = useMemo(() => {
    const st = serverConfig?.connectionStatus || 'DISCONNECTED';
    if (st === 'CONNECTED') {
      return { label: 'CONNECTED', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' };
    }
    if (st === 'CONFIGURED') {
      return { label: 'CONFIGURED', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40' };
    }
    if (st === 'ERROR') {
      return { label: 'ERROR', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40' };
    }
    return { label: 'DISCONNECTED', cls: 'surface-card text-theme-muted border-theme' };
  }, [serverConfig?.connectionStatus]);

  return (
    <div className="space-y-4 font-sans text-xs">
      {/* Header & Master Toggle */}
      <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/35 shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-theme-primary">
                  Telegram Remote Monitoring
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-bold ${statusBadge.cls}`}
                >
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-[11px] text-theme-muted mt-0.5">
                Independent non-blocking trading intelligence feed. Tokens are stored server-side only.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={prefs.enabled}
            aria-label="Enable Telegram notifications"
            onClick={() => void handleToggleMaster()}
            className={`w-12 h-7 rounded-full transition-colors relative shrink-0 cursor-pointer ${
              prefs.enabled ? 'bg-sky-500' : 'bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                prefs.enabled ? 'translate-x-5' : ''
              }`}
            />
          </button>
        </div>

        {/* Status Telemetry Grid */}
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-theme font-mono text-[11px] tabular-nums">
          <div className="surface-card p-2.5 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Bot Identity</div>
            <div className="font-bold text-theme-primary truncate">
              {serverConfig?.botUsername
                ? `@${serverConfig.botUsername}`
                : serverConfig?.maskedBotToken || 'Not configured'}
            </div>
          </div>
          <div className="surface-card p-2.5 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Destination Chat</div>
            <div className="font-bold text-theme-primary truncate">
              {serverConfig?.verifiedChatTitle || serverConfig?.chatIdMasked || 'Not set'}
            </div>
          </div>
          <div className="surface-card p-2.5 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Last Delivery</div>
            <div className="text-emerald-400 font-semibold truncate">
              {formatRelativeOrIso(
                telemetry.lastSuccessfulDeliveryAt ?? serverConfig?.lastSuccessfulDeliveryAt
              )}
            </div>
          </div>
          <div className="surface-card p-2.5 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Last Failure</div>
            <div className="text-rose-400 font-semibold truncate">
              {formatRelativeOrIso(
                telemetry.lastFailedDeliveryAt ?? serverConfig?.lastFailedDeliveryAt
              )}
            </div>
          </div>
        </div>

        {serverConfig?.persistenceNotice && (
          <div className="p-2.5 rounded-lg surface-card border border-theme flex items-start gap-2 text-[11px] text-theme-secondary">
            <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
            <span>{serverConfig.persistenceNotice}</span>
          </div>
        )}
      </div>

      {/* Credentials & Server Vault Actions */}
      <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-theme-primary">Bot Credentials &amp; Verification</span>
          <span className="text-[10px] font-mono text-theme-muted flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Write-only secret input
          </span>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="block text-[11px] font-mono text-theme-muted mb-1">
              Telegram Bot API Token
              {serverConfig?.maskedBotToken ? ` (Stored: ${serverConfig.maskedBotToken})` : ''}
            </label>
            <div className="relative flex items-center">
              <input
                type={showToken ? 'text' : 'password'}
                value={botTokenInput}
                onChange={(e) => setBotTokenInput(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  serverConfig?.hasBotToken
                    ? 'Enter new Bot Token to replace stored token...'
                    : 'Paste BotFather token (e.g. 123456:ABC-DEF...)'
                }
                className="w-full min-h-[44px] surface-card border border-theme rounded-xl pl-3 pr-11 py-2 text-xs font-mono text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? 'Hide token' : 'Reveal token input'}
                className="absolute right-1.5 min-h-[36px] min-w-[36px] flex items-center justify-center text-theme-muted hover:text-theme-primary cursor-pointer"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-mono text-theme-muted mb-1">
                Telegram Chat ID
              </label>
              <input
                type="text"
                value={chatIdInput}
                onChange={(e) => setChatIdInput(e.target.value)}
                placeholder="e.g. 123456789 or -1001234567890"
                className="w-full min-h-[44px] surface-card border border-theme rounded-xl px-3 py-2 text-xs font-mono text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-theme-muted mb-1">
                Destination Label
              </label>
              <input
                type="text"
                value={destinationInput}
                onChange={(e) => setDestinationInput(e.target.value)}
                placeholder="Primary Trading Desk"
                className="w-full min-h-[44px] surface-card border border-theme rounded-xl px-3 py-2 text-xs text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSaveConfig()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{busyAction === 'save' ? 'Saving...' : 'Save Config'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleTestConnection()}
            className="min-h-[44px] px-3 py-2 rounded-xl surface-card border border-cyan-500/40 text-cyan-300 font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'test_connection' ? 'animate-spin' : ''}`} />
            <span>Test Connection</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleVerifyChatId()}
            className="min-h-[44px] px-3 py-2 rounded-xl surface-card border border-theme text-theme-primary font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Verify Chat ID</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSendTestNotification()}
            className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Test Alert</span>
          </button>
        </div>

        {/* Disconnect Integration */}
        <div className="pt-2 border-t border-theme">
          {confirmDisconnect ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleDisconnect()}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-mono font-bold text-[11px] cursor-pointer"
              >
                Confirm Disconnect &amp; Wipe Credentials
              </button>
              <button
                type="button"
                onClick={() => setConfirmDisconnect(false)}
                className="min-h-[44px] px-3 py-2 rounded-xl surface-card border border-theme text-theme-secondary font-mono font-bold text-[11px] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busyAction !== null || !serverConfig?.configured}
              onClick={() => setConfirmDisconnect(true)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl surface-card border border-rose-500/30 text-rose-300 font-mono font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Unlink className="w-3.5 h-3.5" />
              <span>Disconnect Telegram Integration</span>
            </button>
          )}
        </div>

        {banner && (
          <div
            className={`p-2.5 rounded-lg border font-mono text-[11px] flex items-start gap-2 ${
              banner.tone === 'error'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : banner.tone === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-sky-500/15 border-sky-500/40 text-sky-200'
            }`}
          >
            {banner.tone === 'error' ? (
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : banner.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{banner.text}</span>
          </div>
        )}
      </div>

      {/* Profit Milestones & Periodic Session Summaries */}
      <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-theme-primary">
            Milestones &amp; Session Summaries
          </span>
          {onSendSummaryNow && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                sound.play('click');
                onSendSummaryNow();
                setBanner({ tone: 'info', text: 'Queued live session summary to Telegram.' });
              }}
              className="min-h-[34px] px-2.5 py-1 rounded-lg surface-card border border-sky-500/40 text-sky-300 font-mono text-[10px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span>Send Summary Now</span>
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-mono text-theme-muted">
            Positive Profit Milestones (once per contract)
          </div>
          <div className="grid grid-cols-6 gap-1.5 font-mono tabular-nums">
            {MILESTONE_OPTIONS.map((pct) => {
              const active = prefs.profitMilestones.includes(pct);
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() => toggleMilestone(pct)}
                  className={`min-h-[38px] rounded-lg border text-[11px] font-bold cursor-pointer ${
                    active
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                      : 'surface-card text-theme-muted border-theme'
                  }`}
                >
                  +{pct}%
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-theme">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono text-theme-muted flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              Periodic Session Digest Interval
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5 font-mono tabular-nums">
            {DIGEST_INTERVALS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  sound.play('click');
                  telegramNotificationService.updatePreferences({
                    periodicSummaryIntervalMinutes: opt.value,
                  });
                }}
                className={`min-h-[38px] rounded-lg border text-[11px] font-bold cursor-pointer ${
                  prefs.periodicSummaryIntervalMinutes === opt.value
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                    : 'surface-card text-theme-muted border-theme'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-theme">
          <div>
            <span className="font-semibold text-theme-primary block">
              Notify Minor Trailing Peak Advances
            </span>
            <span className="text-[10px] text-theme-muted">
              Optional +10% peak profit progress updates while trailing is armed
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.notifyMinorTrailingPeaks}
            aria-label="Notify minor trailing peak advances"
            onClick={() => {
              triggerHaptic('selection');
              sound.play('toggle');
              telegramNotificationService.updatePreferences({
                notifyMinorTrailingPeaks: !prefs.notifyMinorTrailingPeaks,
              });
            }}
            className={`w-12 h-7 rounded-full transition-colors relative shrink-0 cursor-pointer ${
              prefs.notifyMinorTrailingPeaks ? 'bg-cyan-500' : 'bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                prefs.notifyMinorTrailingPeaks ? 'translate-x-5' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {/* Category Toggles (12 Categories) */}
      <div className="surface-muted p-4 rounded-xl border border-theme space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-sm text-theme-primary">
            Notification Categories (12 Channels)
          </span>
          <span className="font-mono text-[10px] text-theme-muted tabular-nums">
            {Object.values(prefs.categories).filter(Boolean).length}/12 active
          </span>
        </div>

        <div className="space-y-1.5">
          {CATEGORY_METADATA.map((cat) => {
            const enabled = prefs.categories[cat.key] !== false;
            return (
              <div
                key={cat.key}
                className="surface-card p-2.5 rounded-xl border border-theme flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-theme-primary truncate">{cat.label}</div>
                  <div className="text-[10px] text-theme-muted leading-snug">{cat.description}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`Toggle ${cat.label}`}
                  onClick={() => toggleCategory(cat.key)}
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    enabled ? 'bg-emerald-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      enabled ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Queue Status & Delivery History */}
      <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <History className="w-4 h-4 text-sky-400" />
            <span className="font-bold text-sm text-theme-primary">
              Delivery Queue &amp; Audit History
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={telemetry.failedCount + telemetry.deadLetterCount === 0}
              onClick={() => {
                const count = telegramNotificationService.getQueue().retryAllFailed();
                sound.play('click');
                setBanner({ tone: 'info', text: `Requeued ${count} failed notification(s).` });
              }}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-[10px] font-bold cursor-pointer disabled:opacity-40"
            >
              Retry Failed
            </button>
            <button
              type="button"
              disabled={telemetry.history.length === 0}
              onClick={() => {
                telegramNotificationService.getQueue().clearHistory();
                sound.play('click');
              }}
              className="min-h-[34px] px-2.5 py-1 rounded-lg surface-card border border-theme text-theme-secondary font-mono text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Queue Counts */}
        <div className="grid grid-cols-4 gap-1.5 font-mono text-center tabular-nums">
          <div className="surface-card p-2 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Delivered</div>
            <div className="font-bold text-emerald-400 text-sm">{telemetry.deliveredCount}</div>
          </div>
          <div className="surface-card p-2 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Queued</div>
            <div className="font-bold text-sky-400 text-sm">
              {telemetry.pendingCount + telemetry.retryingCount}
            </div>
          </div>
          <div className="surface-card p-2 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Failed</div>
            <div className="font-bold text-rose-400 text-sm">
              {telemetry.failedCount + telemetry.deadLetterCount}
            </div>
          </div>
          <div className="surface-card p-2 rounded-lg border border-theme">
            <div className="text-[10px] text-theme-muted">Retries</div>
            <div className="font-bold text-amber-400 text-sm">{telemetry.totalRetryAttempts}</div>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-4 gap-1 p-1 surface-card rounded-xl border border-theme font-mono text-[10px]">
          {(['ALL', 'DELIVERED', 'QUEUED', 'FAILED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setHistoryFilter(tab)}
              className={`min-h-[34px] rounded-lg font-bold cursor-pointer ${
                historyFilter === tab
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-theme-muted hover:text-theme-primary'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* History Items */}
        {filteredHistory.length === 0 ? (
          <div className="p-4 text-center surface-card rounded-xl border border-theme text-[11px] font-mono text-theme-muted">
            No Telegram notifications recorded in this filter yet.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {filteredHistory.slice(0, 50).map((item) => {
              const badgeCls =
                item.status === 'DELIVERED'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : item.status === 'PENDING' || item.status === 'RETRYING'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/40';
              return (
                <div
                  key={item.id}
                  className="surface-card p-2.5 rounded-xl border border-theme space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded border font-mono text-[9px] font-bold ${badgeCls}`}
                      >
                        {item.status}
                      </span>
                      <span className="font-mono font-bold text-[11px] text-theme-primary truncate">
                        {item.eventType}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-theme-muted tabular-nums">
                      {new Date(item.updatedAt).toLocaleTimeString()} · try {item.attempts}/{item.maxAttempts}
                    </span>
                  </div>

                  <div className="text-[11px] text-theme-secondary line-clamp-2">
                    {item.summary}
                  </div>

                  {(item.contractId || item.lastError) && (
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                      <span className="text-[10px] font-mono text-theme-muted">
                        {item.contractId ? `#${item.contractId}` : ''}
                      </span>
                      {item.lastError && (
                        <span className="text-[10px] font-mono text-rose-400 truncate max-w-[260px]">
                          {item.lastError}
                        </span>
                      )}
                      {(item.status === 'FAILED' || item.status === 'DEAD_LETTER') && (
                        <button
                          type="button"
                          onClick={() => {
                            telegramNotificationService.getQueue().retryRecord(item.id);
                            sound.play('click');
                          }}
                          className="min-h-[28px] px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-[10px] font-bold cursor-pointer"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
