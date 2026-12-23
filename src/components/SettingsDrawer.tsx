import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Search,
  ChevronRight,
  ArrowLeft,
  Sliders,
  BarChart3,
  Activity,
  Sparkles,
  Zap,
  ShieldAlert,
  Palette,
  Database,
  Wifi,
  RotateCcw,
  Volume2,
  Bot,
  Headphones,
  Play,
  Lock,
  Key,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Upload,
  Download,
  Smartphone,
  Bell,
} from 'lucide-react';
import {
  BotState,
  Candle,
  TechnicalIndicators,
  MarketRegime,
  CoreRiskMetrics,
  TradeRecord,
  TrailingStopConfig,
  ASIRESensitivity,
} from '../types/trading';
import { DEFAULT_ASIRE_POLICY } from '../types/settings';
import { TradeDurationUnit } from '../types/sniper';
import { formatDurationLabel, DEFAULT_DURATION_GOVERNANCE, PRESET_DURATIONS } from '../lib/adaptiveDurationEngine';
import { symbolIntelligenceEngine } from '../lib/symbolIntelligenceEngine';
import { sound } from '../lib/soundEngine';
import { voice, AGENT_PERSONAS } from '../lib/voiceEngine';
import { useTerminalSettings } from '../context/TerminalSettingsContext';
import { SubAgentSettingsView } from './SubAgentSettingsView';
import { SpatialProcessingMetricsView } from './SpatialProcessingMetricsView';
import { ThemeSelectorPanel } from './ThemeSelectorPanel';
import { SymbolPerformanceMatrix } from './SymbolPerformanceMatrix';
import { TelegramSettingsView } from './TelegramSettingsView';
import { derivWS } from '../lib/derivWS';
import { formatMoney, getCurrencySymbol } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';

export type SettingsCategory =
  | 'overview'
  | 'general'
  | 'trading'
  | 'risk'
  | 'trailingStop'
  | 'indicators'
  | 'performance'
  | 'autonomy'
  | 'sbagent'
  | 'spatial'
  | 'ai'
  | 'ai_providers'
  | 'appearance'
  | 'theme'
  | 'interface'
  | 'voice'
  | 'voice_feedback'
  | 'connectivity_data'
  | 'connection'
  | 'data'
  | 'integrations'
  | 'telegram';

type CanonicalCategory =
  | 'overview'
  | 'general'
  | 'trading'
  | 'risk'
  | 'autonomy'
  | 'ai_providers'
  | 'appearance'
  | 'voice_feedback'
  | 'connectivity_data'
  | 'integrations';

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  stake: number;
  onStakeChange: (s: number) => void;
  duration: number;
  durationUnit?: TradeDurationUnit;
  onDurationChange: (d: number, unit?: TradeDurationUnit) => void;
  isLiveMode: boolean;
  onToggleLiveMode: () => void;
  botState: BotState;
  onUpdateBotState: (updates: Partial<BotState>) => void;
  selectedSymbol: string;
  onSymbolChange: (sym: string) => void;
  granularity: number;
  onGranularityChange: (g: number) => void;
  onOpenTokenModal: () => void;
  latencyMs: number | null;
  onRefreshBalance: () => void;
  closedTradesCount: number;
  closedTrades?: TradeRecord[];
  currency?: string;
  onClearHistory?: () => void;
  indicators?: TechnicalIndicators | null;
  currentPrice?: number;
  regime?: MarketRegime;
  riskMetrics?: CoreRiskMetrics;
  isAutonomousRunning?: boolean;
  onToggleAutonomous?: () => void;
  onOpenSubAgentModal?: () => void;
  initialCategory?: SettingsCategory;
  trailingStopConfig?: TrailingStopConfig;
  onTrailingStopConfigChange?: (config: TrailingStopConfig) => void;
  candles?: Candle[];
  firebaseUid?: string | null;
  onSendTelegramSummaryNow?: () => void;
}

function resolveCategoryAndTab(cat: SettingsCategory): {
  canonical: CanonicalCategory;
  subTab?: string;
} {
  switch (cat) {
    case 'overview':
      return { canonical: 'overview' };
    case 'general':
      return { canonical: 'general' };
    case 'trading':
    case 'indicators':
      return { canonical: 'trading', subTab: 'indicators' };
    case 'performance':
      return { canonical: 'trading', subTab: 'performance' };
    case 'risk':
      return { canonical: 'risk', subTab: 'shield' };
    case 'trailingStop':
      return { canonical: 'risk', subTab: 'trailing' };
    case 'autonomy':
    case 'sbagent':
      return { canonical: 'autonomy', subTab: 'sbagent' };
    case 'spatial':
      return { canonical: 'autonomy', subTab: 'spatial' };
    case 'ai':
    case 'ai_providers':
      return { canonical: 'ai_providers' };
    case 'appearance':
    case 'theme':
      return { canonical: 'appearance', subTab: 'themes' };
    case 'interface':
      return { canonical: 'appearance', subTab: 'display' };
    case 'voice':
    case 'voice_feedback':
      return { canonical: 'voice_feedback' };
    case 'connectivity_data':
    case 'connection':
      return { canonical: 'connectivity_data', subTab: 'connection' };
    case 'data':
      return { canonical: 'connectivity_data', subTab: 'data' };
    case 'integrations':
    case 'telegram':
      return { canonical: 'integrations', subTab: 'telegram' };
    default:
      return { canonical: 'overview' };
  }
}

interface SettingShortcut {
  id: string;
  label: string;
  description: string;
  keywords: string;
  category: CanonicalCategory;
  subTab?: string;
}

const SETTING_SHORTCUTS: SettingShortcut[] = [
  {
    id: 'default-stake',
    label: 'Default Stake & ACDE Duration',
    description: 'Baseline stake, expiry unit & duration governance',
    keywords: 'stake duration acde expiry call put bias min 0.35',
    category: 'general',
  },
  {
    id: 'indicators-rsi-bb',
    label: 'RSI, Bollinger Bands, EMA/SMA & ATR',
    description: 'Configure technical oscillator & volatility periods',
    keywords: 'rsi bollinger bands ema sma atr overbought oversold indicators',
    category: 'trading',
    subTab: 'indicators',
  },
  {
    id: 'market-matrix',
    label: 'Market Win/Loss Matrix',
    description: 'Per-symbol performance telemetry & quarantine controls',
    keywords: 'market symbol matrix performance quarantine win loss',
    category: 'trading',
    subTab: 'performance',
  },
  {
    id: 'capital-shield',
    label: 'Max Daily Loss & Kelly Sizing',
    description: 'Session loss limit, max daily trades & Kelly criterion',
    keywords: 'risk loss limit kelly sizing daily trades drawdown',
    category: 'risk',
    subTab: 'shield',
  },
  {
    id: 'trailing-profit-lock',
    label: 'Take-Profit & Profit Trailing Policy',
    description: 'Configure take-profit %, trailing activation, distance & min locked floor',
    keywords: 'trailing profit lock exit take profit target auto sell',
    category: 'risk',
    subTab: 'trailing',
  },
  {
    id: 'sbagent-rules',
    label: 'sbagent.md Autonomy Rules',
    description: 'Sub-agent playbook, markdown config & hot-reload',
    keywords: 'sbagent autonomy markdown rules subagent',
    category: 'autonomy',
    subTab: 'sbagent',
  },
  {
    id: 'asire-rotation',
    label: 'ASIRE Autonomous Symbol Rotation',
    description: 'Rotation sensitivity, cooldown, hysteresis & data quality',
    keywords: 'asire rotation cooldown hysteresis score delta quarantine',
    category: 'autonomy',
    subTab: 'asire',
  },
  {
    id: 'spatial-metrics',
    label: 'Spatial Processing Telemetry',
    description: 'Phase-space vector entropy & latency diagnostics',
    keywords: 'spatial vector entropy phase metrics',
    category: 'autonomy',
    subTab: 'spatial',
  },
  {
    id: 'gemini-api-keys',
    label: 'Gemini API Keys, Model Strategy & Martingale',
    description: 'AI confidence gate, model router, API keys & recovery steps',
    keywords: 'ai gemini api key model martingale multiplier confidence match',
    category: 'ai_providers',
  },
  {
    id: 'themes-palette',
    label: '6-Theme Visual System',
    description: 'Dark Neon, Ocean, Forest, Sunset, Light & Royal Purple',
    keywords: 'theme dark light ocean forest sunset purple palette',
    category: 'appearance',
    subTab: 'themes',
  },
  {
    id: 'haptics-motion-density',
    label: 'Haptics, Reduced Motion & Density',
    description: 'Tactile feedback toggle, reduced-motion mode & compact density',
    keywords: 'haptic vibration reduced motion accessibility compact candles density',
    category: 'appearance',
    subTab: 'display',
  },
  {
    id: 'voice-sound',
    label: 'Voice Personas, Cadence & Sound Effects',
    description: 'Agent TTS persona, speech rate/pitch & execution audio chimes',
    keywords: 'voice persona pitch rate speech sound effects chime audio mute',
    category: 'voice_feedback',
  },
  {
    id: 'deriv-connection',
    label: 'Deriv WebSocket, App ID & Ping',
    description: 'Gateway health, App ID, OAuth redirect & Deriv token login',
    keywords: 'deriv websocket app id redirect oauth ping latency connection',
    category: 'connectivity_data',
    subTab: 'connection',
  },
  {
    id: 'backup-reset',
    label: 'Export / Import JSON & Factory Reset',
    description: 'Backup configuration, restore JSON or clear local history',
    keywords: 'export import json backup factory reset clear history data',
    category: 'connectivity_data',
    subTab: 'data',
  },
  {
    id: 'telegram-remote-monitoring',
    label: 'Telegram Remote Monitoring',
    description: 'Configure Bot API token, Chat ID, alerts, milestones & session digests',
    keywords: 'telegram bot token chat id remote monitoring notifications alerts summary queue',
    category: 'integrations',
    subTab: 'telegram',
  },
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  isOpen,
  onClose,
  stake,
  onStakeChange,
  duration,
  onDurationChange,
  isLiveMode: _isLiveMode,
  onToggleLiveMode: _onToggleLiveMode,
  botState,
  onUpdateBotState,
  selectedSymbol,
  onSymbolChange,
  granularity: _granularity,
  onGranularityChange: _onGranularityChange,
  onOpenTokenModal,
  latencyMs,
  onRefreshBalance: _onRefreshBalance,
  closedTradesCount,
  closedTrades = [],
  currency = 'USD',
  onClearHistory,
  indicators = null,
  currentPrice = 0,
  regime,
  riskMetrics,
  isAutonomousRunning,
  onToggleAutonomous,
  onOpenSubAgentModal,
  initialCategory = 'overview',
  trailingStopConfig: _trailingStopConfig,
  onTrailingStopConfigChange: _onTrailingStopConfigChange,
  candles,
  firebaseUid,
  onSendTelegramSummaryNow,
}) => {
  const {
    settings,
    updateGeneral,
    updateRisk,
    updateTrailingStop: _updateTrailingStop,
    updateEarlyExit,
    updateIndicators,
    updateAI,
    updateAudio,
    updateConnection,
    updateInterface,
    updateDurationGovernance,
    updateASIRE,
    resetToDefaults,
    exportSettingsJSON,
    importSettingsJSON,
  } = useTerminalSettings();

  const initialResolved = resolveCategoryAndTab(initialCategory);
  const [activeCategory, setActiveCategory] = useState<CanonicalCategory>(initialResolved.canonical);
  const [tradingTab, setTradingTab] = useState<'indicators' | 'performance'>(
    initialResolved.subTab === 'performance' ? 'performance' : 'indicators'
  );
  const [riskTab, setRiskTab] = useState<'shield' | 'trailing'>(
    initialResolved.subTab === 'trailing' ? 'trailing' : 'shield'
  );
  const [autonomyTab, setAutonomyTab] = useState<'sbagent' | 'asire' | 'spatial'>(
    initialResolved.subTab === 'spatial'
      ? 'spatial'
      : initialResolved.subTab === 'asire'
      ? 'asire'
      : 'sbagent'
  );
  const [appearanceTab, setAppearanceTab] = useState<'themes' | 'display'>(
    initialResolved.subTab === 'display' ? 'display' : 'themes'
  );
  const [connectivityTab, setConnectivityTab] = useState<'connection' | 'data'>(
    initialResolved.subTab === 'data' ? 'data' : 'connection'
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [importJsonText, setImportJsonText] = useState('');
  const [importNotice, setImportNotice] = useState<{ success: boolean; message: string } | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [pingTestLatency, setPingTestLatency] = useState<number | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [newApiKeyInput, setNewApiKeyInput] = useState('');

  useEffect(() => {
    if (isOpen && initialCategory) {
      const resolved = resolveCategoryAndTab(initialCategory);
      setActiveCategory(resolved.canonical);
      if (resolved.canonical === 'trading' && resolved.subTab) {
        setTradingTab(resolved.subTab as 'indicators' | 'performance');
      } else if (resolved.canonical === 'risk' && resolved.subTab) {
        setRiskTab(resolved.subTab as 'shield' | 'trailing');
      } else if (resolved.canonical === 'autonomy' && resolved.subTab) {
        setAutonomyTab(resolved.subTab as 'sbagent' | 'asire' | 'spatial');
      } else if (resolved.canonical === 'appearance' && resolved.subTab) {
        setAppearanceTab(resolved.subTab as 'themes' | 'display');
      } else if (resolved.canonical === 'connectivity_data' && resolved.subTab) {
        setConnectivityTab(resolved.subTab as 'connection' | 'data');
      }
    }
  }, [isOpen, initialCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const categories: {
    id: Exclude<CanonicalCategory, 'overview'>;
    title: string;
    description: string;
    icon: React.ElementType;
    color: string;
  }[] = useMemo(
    () => [
      {
        id: 'general',
        title: 'General Execution',
        description: 'Default stake, duration horizon, ACDE & trade bias',
        icon: Sliders,
        color: 'text-cyan-400 bg-cyan-500/10',
      },
      {
        id: 'trading',
        title: 'Trading & Indicators',
        description: 'RSI, Bollinger Bands, EMA/SMA, ATR & Market Matrix',
        icon: Activity,
        color: 'text-teal-400 bg-teal-500/10',
      },
      {
        id: 'risk',
        title: 'Risk & Capital Shield',
        description: 'Max daily loss, Kelly sizing & target-only +40% auto-sell',
        icon: ShieldAlert,
        color: 'text-rose-400 bg-rose-500/10',
      },
      {
        id: 'autonomy',
        title: 'Autonomy & SBAgent',
        description: 'sbagent.md playbook, ASIRE symbol rotation & spatial telemetry',
        icon: Bot,
        color: 'text-indigo-400 bg-indigo-500/10',
      },
      {
        id: 'ai_providers',
        title: 'AI & Providers',
        description: 'AI confidence gates, Martingale limits, Gemini models & API keys',
        icon: Sparkles,
        color: 'text-amber-400 bg-amber-500/10',
      },
      {
        id: 'appearance',
        title: 'Appearance & Accessibility',
        description: '6-theme studio, density, chart candles, haptics & reduced motion',
        icon: Palette,
        color: 'text-pink-400 bg-pink-500/10',
      },
      {
        id: 'voice_feedback',
        title: 'Voice & Feedback',
        description: 'Voice personas, speech rate/pitch & execution audio chimes',
        icon: Headphones,
        color: 'text-sky-400 bg-sky-500/10',
      },
      {
        id: 'connectivity_data',
        title: 'Connectivity & Data',
        description: 'Deriv App ID, live ping telemetry, JSON backup & factory reset',
        icon: Wifi,
        color: 'text-emerald-400 bg-emerald-500/10',
      },
      {
        id: 'integrations',
        title: 'Integrations & Alerts',
        description: 'Telegram Remote Monitoring, Bot API vault & real-time trade digests',
        icon: Bell,
        color: 'text-sky-400 bg-sky-500/10',
      },
    ],
    []
  );

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (cat) =>
        cat.title.toLowerCase().includes(q) ||
        cat.description.toLowerCase().includes(q) ||
        cat.id.toLowerCase().includes(q)
    );
  }, [searchQuery, categories]);

  const matchingShortcuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTING_SHORTCUTS.filter((s) =>
      `${s.label} ${s.description} ${s.keywords}`.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const navigateTo = (category: CanonicalCategory, subTab?: string) => {
    setActiveCategory(category);
    if (category === 'trading' && subTab) setTradingTab(subTab as 'indicators' | 'performance');
    if (category === 'risk' && subTab) setRiskTab(subTab as 'shield' | 'trailing');
    if (category === 'autonomy' && subTab) setAutonomyTab(subTab as 'sbagent' | 'asire' | 'spatial');
    if (category === 'appearance' && subTab) setAppearanceTab(subTab as 'themes' | 'display');
    if (category === 'connectivity_data' && subTab) setConnectivityTab(subTab as 'connection' | 'data');
    triggerHaptic('selection');
    sound.play('click');
  };

  const handleExportJSON = () => {
    try {
      const jsonStr = exportSettingsJSON();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sbatomic_terminal_settings_${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setExportNotice('Terminal settings exported successfully.');
      sound.play('win');
      setTimeout(() => setExportNotice(null), 3000);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unknown error';
      setExportNotice(`Export failed: ${msg}`);
    }
  };

  const handleImportJSON = () => {
    if (!importJsonText.trim()) return;
    const res = importSettingsJSON(importJsonText);
    if (res.success) {
      setImportNotice({ success: true, message: 'Settings imported successfully.' });
      setImportJsonText('');
      setTimeout(() => setImportNotice(null), 3000);
    } else {
      setImportNotice({ success: false, message: res.error || 'Failed parsing JSON.' });
    }
  };

  const handleRunPingTest = () => {
    setIsTestingPing(true);
    setPingTestLatency(null);
    triggerHaptic('light');
    derivWS.refreshBalance();
    setTimeout(() => {
      const next = derivWS.isConnected() ? derivWS.getLastLatency() : 0;
      setPingTestLatency(next > 0 ? next : null);
      setIsTestingPing(false);
      sound.play('click');
    }, 450);
  };

  const currencySymbol = getCurrencySymbol(currency);
  const isWsConnected = derivWS.isConnected();
  const effectiveLatency =
    pingTestLatency !== null
      ? pingTestLatency
      : isWsConnected && typeof latencyMs === 'number' && latencyMs > 0
      ? latencyMs
      : null;

  const renderToggle = (
    checked: boolean,
    onToggle: () => void,
    label: string,
    activeClass = 'bg-cyan-500'
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => {
        triggerHaptic('selection');
        onToggle();
      }}
      className={`w-12 h-7 rounded-full transition-colors relative shrink-0 cursor-pointer ${
        checked ? activeClass : 'bg-slate-700'
      }`}
    >
      <span
        className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : ''
        }`}
      />
    </button>
  );

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end transition-opacity duration-300 ${
        isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      aria-hidden={!isOpen}
    >
      {/* Backdrop */}
      <div
        className={`absolute inset-0 bg-black/75 backdrop-blur-sm transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
      />

      {/* Right-Hand Slide-In Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Terminal Configuration Hub"
        className={`relative w-full max-w-lg h-full surface-card border-l border-theme flex flex-col shadow-2xl z-10 text-theme-primary transform transition-transform duration-300 ease-out will-change-transform ${
          isOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-theme surface-elevated pt-safe shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {activeCategory !== 'overview' ? (
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('overview');
                  triggerHaptic('light');
                  sound.play('click');
                }}
                className="min-h-[44px] px-2.5 -ml-1 text-theme-secondary hover:text-theme-primary rounded-xl surface-muted border border-theme flex items-center gap-1.5 text-xs font-mono font-bold cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>All 9 Categories</span>
              </button>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 shrink-0">
                  <Sliders className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold tracking-tight text-theme-primary font-sans truncate">
                    Terminal Configuration Hub
                  </h2>
                  <span className="text-[11px] text-theme-muted font-mono block truncate">
                    9 organized categories · synced across workspace
                  </span>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-theme-secondary hover:text-theme-primary surface-muted border border-theme rounded-xl transition-colors cursor-pointer shrink-0"
            aria-label="Close Settings Drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Field */}
        <div className="p-3 border-b border-theme surface-muted shrink-0">
          <div className="relative flex items-center">
            <Search className="absolute left-3 w-4 h-4 text-theme-muted pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeCategory !== 'overview' && e.target.value.trim()) {
                  setActiveCategory('overview');
                }
              }}
              placeholder="Search settings (e.g. haptics, kelly, rsi, asire, api key, ping)..."
              className="w-full min-h-[44px] surface-card border border-theme rounded-xl pl-9 pr-10 py-2 text-xs text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-cyan-500 font-sans"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 min-h-[36px] min-w-[36px] flex items-center justify-center text-theme-muted hover:text-theme-primary cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-safe">
          {/* VIEW: OVERVIEW (8 Categories + Setting-Level Search Results) */}
          {activeCategory === 'overview' && (
            <div className="space-y-4">
              {matchingShortcuts.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-400 font-bold">
                    Matching Settings ({matchingShortcuts.length})
                  </div>
                  <div className="space-y-1.5">
                    {matchingShortcuts.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateTo(item.category, item.subTab)}
                        className="w-full min-h-[44px] flex items-center justify-between p-3 rounded-xl surface-muted hover:border-cyan-500/40 border border-theme transition-all text-left cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-semibold text-xs text-theme-primary">{item.label}</div>
                          <div className="text-[11px] text-theme-muted truncate">{item.description}</div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-cyan-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {searchQuery.trim() && (
                  <div className="text-[11px] font-mono uppercase tracking-wider text-theme-muted font-bold">
                    Categories ({filteredCategories.length})
                  </div>
                )}
                {filteredCategories.map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => navigateTo(cat.id)}
                      className="w-full min-h-[56px] flex items-center justify-between p-3 rounded-xl surface-muted hover:border-cyan-500/40 border border-theme transition-all text-left group cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`p-2.5 rounded-xl ${cat.color} shrink-0`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="font-semibold text-sm text-theme-primary group-hover:text-cyan-400 transition-colors truncate">
                            {cat.title}
                          </span>
                          <span className="text-xs text-theme-muted line-clamp-1">{cat.description}</span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-theme-muted group-hover:text-theme-primary transition-all shrink-0" />
                    </button>
                  );
                })}
                {filteredCategories.length === 0 && matchingShortcuts.length === 0 && (
                  <div className="p-6 text-center rounded-xl surface-muted border border-theme text-xs text-theme-muted font-mono">
                    No settings matched &ldquo;{searchQuery}&rdquo;.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 1. GENERAL EXECUTION */}
          {activeCategory === 'general' && (
            <div className="space-y-4 font-sans text-xs">
              <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-sm text-theme-primary block">
                      Default Stake ({currency})
                    </span>
                    <span className="text-[11px] text-theme-muted">Baseline stake loaded on startup</span>
                  </div>
                  <span className="font-mono text-cyan-400 font-bold text-sm tabular-nums">
                    {formatMoney(settings.general.defaultStake, currency)}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[0.35, 1, 2, 5, 10].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        updateGeneral({ defaultStake: val });
                        onStakeChange(val);
                        triggerHaptic('selection');
                        sound.play('click');
                      }}
                      className={`min-h-[44px] py-2 rounded-lg font-mono font-bold text-xs tabular-nums transition-all border cursor-pointer ${
                        Math.abs(settings.general.defaultStake - val) < 0.001
                          ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                          : 'surface-card text-theme-secondary border-theme hover:text-theme-primary'
                      }`}
                    >
                      {currencySymbol}
                      {val}
                    </button>
                  ))}
                </div>
              </div>

              <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-bold text-sm text-theme-primary block">
                      Default Duration (45–59 Minutes)
                    </span>
                    <span className="text-[11px] text-theme-muted">
                      Strict whole-minute contract expiry (&quot;m&quot; only)
                    </span>
                  </div>
                  <span className="font-mono text-cyan-400 font-bold text-sm tabular-nums">
                    {formatDurationLabel(
                      settings.general.defaultDuration,
                      'minutes'
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 font-mono">
                  {PRESET_DURATIONS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => {
                        updateGeneral({ defaultDuration: preset.value, defaultDurationUnit: 'minutes' });
                        onDurationChange(preset.value, 'minutes');
                        triggerHaptic('selection');
                        sound.play('click');
                      }}
                      className={`min-h-[40px] py-1.5 rounded-lg text-center text-[11px] font-bold transition-all border cursor-pointer ${
                        settings.general.defaultDuration === preset.value
                          ? 'bg-cyan-500 text-slate-950 border-cyan-400 shadow-sm'
                          : 'surface-card text-theme-muted border-theme hover:text-theme-primary'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* ACDE Duration Governance */}
              {(() => {
                const gov = settings.durationGovernance || DEFAULT_DURATION_GOVERNANCE;
                return (
                  <div className="surface-muted p-4 rounded-xl border border-cyan-500/30 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-sm text-theme-primary block">
                          ACDE Duration Governance
                        </span>
                        <span className="text-[11px] text-theme-muted">
                          Broker-verified market-aware duration engine
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-cyan-400 font-bold">
                        {gov.mode}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 font-mono">
                      {(['ADAPTIVE_AUTO', 'MANUAL_OVERRIDE'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            updateDurationGovernance({ mode: m });
                            triggerHaptic('selection');
                            sound.play('click');
                          }}
                          className={`min-h-[44px] py-2 px-2 rounded-xl border font-bold text-[11px] transition-all cursor-pointer ${
                            gov.mode === m
                              ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                              : 'surface-card text-theme-muted border-theme hover:text-theme-primary'
                          }`}
                        >
                          {m === 'ADAPTIVE_AUTO' ? 'Adaptive Auto' : 'Manual Override'}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-theme">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-theme-muted">Minimum Confidence Threshold:</span>
                        <span className="text-cyan-400 font-bold tabular-nums">
                          {gov.confidenceThreshold}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="35"
                        max="85"
                        step="5"
                        value={gov.confidenceThreshold}
                        onChange={(e) =>
                          updateDurationGovernance({ confidenceThreshold: Number(e.target.value) })
                        }
                        className="w-full accent-cyan-500 h-6"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-theme">
                      <div>
                        <span className="font-bold text-theme-primary block">Invalid / Unsupported Behavior</span>
                        <span className="text-[10px] text-theme-muted">
                          Always HOLD — zero silent rounding or fallback
                        </span>
                      </div>
                      <span className="px-2.5 py-1.5 rounded-lg border font-mono text-[10px] font-bold bg-amber-500/20 text-amber-300 border-amber-500/40 shrink-0">
                        HOLD (Strict)
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-theme">
                      <div>
                        <span className="font-bold text-theme-primary block">
                          Block Post-Loss Lengthening
                        </span>
                        <span className="text-[10px] text-theme-muted">
                          Prevents extending expiry after losing trades
                        </span>
                      </div>
                      {renderToggle(
                        gov.recalibrationPolicy.neverLengthenAfterLoss,
                        () => {
                          updateDurationGovernance({
                            recalibrationPolicy: {
                              ...gov.recalibrationPolicy,
                              neverLengthenAfterLoss: !gov.recalibrationPolicy.neverLengthenAfterLoss,
                            },
                          });
                          sound.play('toggle');
                        },
                        'Block post-loss lengthening',
                        'bg-emerald-500'
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                <span className="font-bold text-sm text-theme-primary block">Default Trade Bias</span>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <button
                    type="button"
                    onClick={() => {
                      updateGeneral({ defaultDirection: 'CALL' });
                      triggerHaptic('selection');
                      sound.play('click');
                    }}
                    className={`min-h-[44px] py-2 rounded-xl border font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      settings.general.defaultDirection === 'CALL'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                        : 'surface-card text-theme-muted border-theme'
                    }`}
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>RISE (CALL)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateGeneral({ defaultDirection: 'PUT' });
                      triggerHaptic('selection');
                      sound.play('click');
                    }}
                    className={`min-h-[44px] py-2 rounded-xl border font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      settings.general.defaultDirection === 'PUT'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                        : 'surface-card text-theme-muted border-theme'
                    }`}
                  >
                    <TrendingDown className="w-3.5 h-3.5" />
                    <span>FALL (PUT)</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 2. TRADING & INDICATORS */}
          {activeCategory === 'trading' && (
            <div className="space-y-4 font-sans text-xs">
              <div className="grid grid-cols-2 gap-1.5 p-1 surface-muted rounded-xl border border-theme font-mono">
                <button
                  type="button"
                  onClick={() => {
                    setTradingTab('indicators');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    tradingTab === 'indicators'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Indicators</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTradingTab('performance');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    tradingTab === 'performance'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Market Matrix</span>
                </button>
              </div>

              {tradingTab === 'indicators' ? (
                <div className="space-y-4">
                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">Relative Strength Index (RSI)</span>
                      <span className="font-mono text-cyan-400 font-bold tabular-nums">
                        Period: {settings.indicators.rsiPeriod}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="7"
                      max="28"
                      value={settings.indicators.rsiPeriod}
                      onChange={(e) => updateIndicators({ rsiPeriod: Number(e.target.value) })}
                      className="w-full accent-cyan-500 h-6"
                    />
                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-theme text-[11px] font-mono tabular-nums">
                      <div className="flex flex-col gap-1">
                        <span className="text-theme-muted">Overbought: {settings.indicators.rsiOverbought}</span>
                        <input
                          type="range"
                          min="65"
                          max="85"
                          value={settings.indicators.rsiOverbought}
                          onChange={(e) => updateIndicators({ rsiOverbought: Number(e.target.value) })}
                          className="accent-rose-500 h-6"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-theme-muted">Oversold: {settings.indicators.rsiOversold}</span>
                        <input
                          type="range"
                          min="15"
                          max="35"
                          value={settings.indicators.rsiOversold}
                          onChange={(e) => updateIndicators({ rsiOversold: Number(e.target.value) })}
                          className="accent-emerald-500 h-6"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">Bollinger Bands (BB)</span>
                      <span className="font-mono text-sky-400 font-bold tabular-nums">
                        {settings.indicators.bbPeriod} bars · {settings.indicators.bbStdDev.toFixed(1)}σ
                      </span>
                    </div>
                    <div className="flex flex-col gap-2 font-mono text-[11px]">
                      <div className="flex items-center justify-between text-theme-muted">
                        <span>Period:</span>
                        <span className="tabular-nums">{settings.indicators.bbPeriod}</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="40"
                        value={settings.indicators.bbPeriod}
                        onChange={(e) => updateIndicators({ bbPeriod: Number(e.target.value) })}
                        className="w-full accent-sky-500 h-6"
                      />
                      <div className="flex items-center justify-between text-theme-muted">
                        <span>Standard Deviation:</span>
                        <span className="tabular-nums">{settings.indicators.bbStdDev.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min="1.0"
                        max="3.0"
                        step="0.1"
                        value={settings.indicators.bbStdDev}
                        onChange={(e) => updateIndicators({ bbStdDev: parseFloat(e.target.value) })}
                        className="w-full accent-sky-500 h-6"
                      />
                    </div>
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">Dual Moving Averages</span>
                      <span className="font-mono text-amber-400 font-bold tabular-nums">
                        EMA {settings.indicators.fastMaPeriod} / SMA {settings.indicators.slowMaPeriod}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 font-mono text-[11px] tabular-nums">
                      <div className="flex flex-col gap-1">
                        <span className="text-theme-muted">Fast EMA: {settings.indicators.fastMaPeriod}</span>
                        <input
                          type="range"
                          min="5"
                          max="25"
                          value={settings.indicators.fastMaPeriod}
                          onChange={(e) => updateIndicators({ fastMaPeriod: Number(e.target.value) })}
                          className="accent-amber-400 h-6"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-theme-muted">Slow SMA: {settings.indicators.slowMaPeriod}</span>
                        <input
                          type="range"
                          min="30"
                          max="100"
                          value={settings.indicators.slowMaPeriod}
                          onChange={(e) => updateIndicators({ slowMaPeriod: Number(e.target.value) })}
                          className="accent-amber-400 h-6"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">Average True Range (ATR)</span>
                      <span className="font-mono text-purple-400 font-bold tabular-nums">
                        Period: {settings.indicators.atrPeriod}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="7"
                      max="25"
                      value={settings.indicators.atrPeriod}
                      onChange={(e) => updateIndicators({ atrPeriod: Number(e.target.value) })}
                      className="w-full accent-purple-500 h-6"
                    />
                  </div>
                </div>
              ) : (
                <SymbolPerformanceMatrix
                  allowedSymbols={botState.allowedRotationSymbols}
                  closedTrades={closedTrades}
                  selectedSymbol={selectedSymbol}
                  onSelectSymbol={onSymbolChange}
                  currency={currency}
                  regime={regime}
                  asireSnapshot={symbolIntelligenceEngine.getSnapshot()}
                  onClearQuarantine={(sym) => symbolIntelligenceEngine.clearQuarantine(sym)}
                  onOpenAutoRotationConfig={() => navigateTo('autonomy', 'asire')}
                />
              )}
            </div>
          )}

          {/* 3. RISK & CAPITAL SHIELD (+ Trailing Stop) */}
          {activeCategory === 'risk' && (
            <div className="space-y-4 font-sans text-xs">
              <div className="grid grid-cols-2 gap-1.5 p-1 surface-muted rounded-xl border border-theme font-mono">
                <button
                  type="button"
                  onClick={() => {
                    setRiskTab('shield');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    riskTab === 'shield'
                      ? 'bg-rose-500 text-white'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Capital Shield</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRiskTab('trailing');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    riskTab === 'trailing'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Take-Profit &amp; Trailing</span>
                </button>
              </div>

              {riskTab === 'shield' ? (
                <div className="space-y-4">
                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">
                        Max Daily Loss Limit ({currency})
                      </span>
                      <span className="font-mono font-bold text-rose-400 text-sm tabular-nums">
                        {formatMoney(settings.risk.maxDailyLoss, currency)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="10"
                      max="200"
                      step="5"
                      value={settings.risk.maxDailyLoss}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        updateRisk({ maxDailyLoss: val });
                        onUpdateBotState({ maxDailyLoss: val });
                      }}
                      className="w-full accent-rose-500 h-6"
                    />
                    <p className="text-[11px] text-theme-muted">
                      Autonomous trading halts automatically if session loss exceeds this ceiling.
                    </p>
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">Max Daily Trades Cap</span>
                      <span className="font-mono font-bold text-cyan-400 text-sm tabular-nums">
                        {settings.risk.maxDailyTrades} trades
                      </span>
                    </div>
                    <input
                      type="range"
                      min="10"
                      max="300"
                      step="10"
                      value={settings.risk.maxDailyTrades}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        updateRisk({ maxDailyTrades: val });
                        onUpdateBotState({ maxDailyTrades: val });
                      }}
                      className="w-full accent-cyan-500 h-6"
                    />
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <span className="font-bold text-theme-primary block">Position Sizing Algorithm</span>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-xs">
                      {(['KELLY_HALF', 'KELLY_QUARTER', 'FIXED'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            updateRisk({ sizingMode: mode });
                            triggerHaptic('selection');
                            sound.play('click');
                          }}
                          className={`min-h-[44px] py-2 rounded-lg border text-center font-bold transition-all cursor-pointer ${
                            settings.risk.sizingMode === mode
                              ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                              : 'surface-card text-theme-muted border-theme'
                          }`}
                        >
                          {mode === 'KELLY_HALF'
                            ? 'Half-Kelly'
                            : mode === 'KELLY_QUARTER'
                            ? 'Qtr-Kelly'
                            : 'Fixed'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (() => {
                const exitCfg = settings.earlyExit;
                const tpPct = exitCfg?.takeProfitPercent ?? 40;
                const minTp = exitCfg?.minTakeProfitPercent ?? 5;
                const maxTp = exitCfg?.maxTakeProfitPercent ?? 500;
                const trailingEnabled = exitCfg?.profitTrailingEnabled !== false;
                const activationPct = exitCfg?.trailingActivationPercent ?? 15;
                const distancePct = exitCfg?.trailingDistancePercent ?? 10;
                const minLockPct = exitCfg?.minimumLockedProfitPercent ?? 5;

                return (
                  <div className="space-y-4">
                    <div className="surface-muted p-4 rounded-xl border border-emerald-500/40 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
                          <div>
                            <span className="font-bold text-theme-primary block">
                              Take-Profit Target (+{tpPct}%)
                            </span>
                            <span className="text-[11px] text-theme-muted">
                              Automatic resale target relative to original stake for new contracts
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            updateEarlyExit({
                              takeProfitPercent: 40,
                              profitTargetPercent: 40,
                              profitTrailingEnabled: true,
                              trailingActivationPercent: 15,
                              trailingDistancePercent: 10,
                              minimumLockedProfitPercent: 5,
                            });
                            sound.play('toggle');
                          }}
                          className="px-2.5 py-1 rounded-lg surface-card border border-theme font-mono text-[10px] font-bold text-theme-secondary hover:text-theme-primary cursor-pointer shrink-0"
                        >
                          Reset Defaults
                        </button>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5 font-mono text-xs">
                        {[20, 30, 40, 50, 60].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              updateEarlyExit({ takeProfitPercent: pct, profitTargetPercent: pct });
                              sound.play('click');
                            }}
                            className={`min-h-[38px] rounded-lg border font-bold cursor-pointer tabular-nums ${
                              Math.abs(tpPct - pct) < 0.01
                                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                : 'surface-card text-theme-secondary border-theme hover:text-theme-primary'
                            }`}
                          >
                            +{pct}%
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="text-theme-muted font-mono text-[11px]">
                          Custom Target ({minTp}%–{maxTp}%):
                        </span>
                        <input
                          type="number"
                          min={minTp}
                          max={maxTp}
                          step="1"
                          value={tpPct}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val) && val >= minTp && val <= maxTp) {
                              updateEarlyExit({ takeProfitPercent: val, profitTargetPercent: val });
                            }
                          }}
                          className="w-24 min-h-[36px] surface-card border border-theme rounded-lg px-2.5 py-1 text-emerald-400 font-mono font-bold tabular-nums text-right"
                        />
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-theme text-xs font-mono tabular-nums">
                        <div className="flex items-center justify-between">
                          <span className="text-theme-muted">Target Profit Formula</span>
                          <span className="text-emerald-400 font-bold">
                            originalStake × {(tpPct / 100).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-theme-muted">Minimum Sale Quote</span>
                          <span className="text-cyan-400 font-bold">
                            {(1 + tpPct / 100).toFixed(2)} × originalStake
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Profit Trailing Configuration (ON by default) */}
                    <div className="surface-muted p-4 rounded-xl border border-cyan-500/35 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-theme-primary block">
                            Profit Trailing Protection
                          </span>
                          <span className="text-[11px] text-theme-muted">
                            Locks positive gains once armed; never triggers on losing contracts
                          </span>
                        </div>
                        {renderToggle(
                          trailingEnabled,
                          () => {
                            updateEarlyExit({ profitTrailingEnabled: !trailingEnabled });
                            sound.play('toggle');
                          },
                          'Toggle profit trailing protection',
                          'bg-emerald-500'
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-theme font-mono text-[11px]">
                        <div className="flex flex-col gap-1">
                          <span className="text-theme-muted">Activation (%)</span>
                          <input
                            type="number"
                            min={2}
                            max={Math.max(2, tpPct - 1)}
                            value={activationPct}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val) && val >= 2 && val < tpPct) {
                                updateEarlyExit({ trailingActivationPercent: val });
                              }
                            }}
                            className="min-h-[38px] surface-card border border-theme rounded-lg px-2 py-1 text-cyan-400 font-bold tabular-nums"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-theme-muted">Trail Drop (%)</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={distancePct}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val) && val >= 1 && val <= 100) {
                                updateEarlyExit({ trailingDistancePercent: val });
                              }
                            }}
                            className="min-h-[38px] surface-card border border-theme rounded-lg px-2 py-1 text-cyan-400 font-bold tabular-nums"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-theme-muted">Min Lock (%)</span>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, activationPct - 1)}
                            value={minLockPct}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val) && val >= 1 && val < activationPct) {
                                updateEarlyExit({ minimumLockedProfitPercent: val });
                              }
                            }}
                            className="min-h-[38px] surface-card border border-theme rounded-lg px-2 py-1 text-emerald-400 font-bold tabular-nums"
                          />
                        </div>
                      </div>

                      <p className="text-[11px] text-theme-muted leading-relaxed">
                        Monitors live Deriv quotes only. Legacy spot stop-losses and loss-cutting auto-exits remain permanently disabled.
                      </p>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* 4. AUTONOMY & SBAGENT */}
          {activeCategory === 'autonomy' && (
            <div className="space-y-4 font-sans text-xs">
              <div className="grid grid-cols-3 gap-1 p-1 surface-muted rounded-xl border border-theme font-mono">
                {[
                  { id: 'sbagent', label: 'sbagent.md' },
                  { id: 'asire', label: 'ASIRE Rotation' },
                  { id: 'spatial', label: 'Spatial Metrics' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setAutonomyTab(tab.id as 'sbagent' | 'asire' | 'spatial');
                      triggerHaptic('selection');
                    }}
                    className={`min-h-[40px] rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                      autonomyTab === tab.id
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-theme-muted hover:text-theme-primary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {autonomyTab === 'sbagent' && (
                <SubAgentSettingsView
                  botState={botState}
                  onUpdateBotState={onUpdateBotState}
                  selectedSymbol={selectedSymbol}
                  onSymbolChange={onSymbolChange}
                  isAutonomousRunning={isAutonomousRunning}
                  onToggleAutonomous={onToggleAutonomous}
                  onOpenFullModal={onOpenSubAgentModal}
                  candles={candles}
                  baselineTrades={closedTrades}
                  firebaseUid={firebaseUid}
                />
              )}

              {autonomyTab === 'asire' && (
                <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-theme-primary block">
                        ASIRE Autonomous Symbol Rotation
                      </span>
                      <span className="text-[11px] text-theme-muted">
                        Broker-verified multi-symbol ranking, correlation &amp; hysteresis
                      </span>
                    </div>
                    {renderToggle(
                      settings.ai.autonomousSymbolChange,
                      () => {
                        const next = !settings.ai.autonomousSymbolChange;
                        updateAI({ autonomousSymbolChange: next });
                        updateASIRE({ enabled: next });
                        onUpdateBotState({ autonomousSymbolChange: next });
                        sound.play('toggle');
                      },
                      'ASIRE autonomous symbol rotation'
                    )}
                  </div>

                  <div className="pt-2 border-t border-theme space-y-1.5 font-mono text-[11px]">
                    <span className="text-theme-muted block">ASIRE Sensitivity Profile:</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['CONSERVATIVE', 'BALANCED', 'RESPONSIVE'] as ASIRESensitivity[]).map((mode) => {
                        const active =
                          (settings.asire?.sensitivity ?? DEFAULT_ASIRE_POLICY.sensitivity) === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              sound.play('click');
                              updateASIRE({ sensitivity: mode });
                            }}
                            className={`min-h-[40px] py-1.5 rounded-lg border text-[10px] font-bold transition-all cursor-pointer ${
                              active
                                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                                : 'surface-card border-theme text-theme-muted hover:text-theme-primary'
                            }`}
                          >
                            {mode}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1 pt-2 border-t border-theme">
                    <div className="flex items-center justify-between font-mono text-[11px] text-theme-muted">
                      <span>Rotation Cooldown:</span>
                      <span className="text-cyan-400 font-bold tabular-nums">
                        {settings.asire?.cooldownSeconds ?? settings.ai.rotationCooldownSeconds}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min="15"
                      max="300"
                      step="5"
                      value={settings.asire?.cooldownSeconds ?? settings.ai.rotationCooldownSeconds}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        updateAI({ rotationCooldownSeconds: val });
                        updateASIRE({ cooldownSeconds: val });
                        onUpdateBotState({ rotationCooldownSeconds: val });
                      }}
                      className="w-full accent-cyan-400 h-6"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-theme font-mono text-[11px]">
                    <div className="flex flex-col gap-1">
                      <span className="text-theme-muted">Min Score Delta (pts)</span>
                      <input
                        type="number"
                        min="2"
                        max="40"
                        value={
                          settings.asire?.minScoreImprovement ?? DEFAULT_ASIRE_POLICY.minScoreImprovement
                        }
                        onChange={(e) =>
                          updateASIRE({
                            minScoreImprovement: Math.max(2, Math.min(40, Number(e.target.value) || 10)),
                          })
                        }
                        className="min-h-[40px] surface-card border border-theme rounded-lg px-2.5 py-1 text-cyan-400 font-bold tabular-nums"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-theme-muted">Confirmations Req.</span>
                      <input
                        type="number"
                        min="1"
                        max="6"
                        value={
                          settings.asire?.confirmationEvaluations ??
                          DEFAULT_ASIRE_POLICY.confirmationEvaluations
                        }
                        onChange={(e) =>
                          updateASIRE({
                            confirmationEvaluations: Math.max(
                              1,
                              Math.min(6, Number(e.target.value) || 2)
                            ),
                          })
                        }
                        className="min-h-[40px] surface-card border border-theme rounded-lg px-2.5 py-1 text-cyan-400 font-bold tabular-nums"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-theme-muted">Max Rotations/Session</span>
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={
                          settings.asire?.maxRotationsPerSession ??
                          DEFAULT_ASIRE_POLICY.maxRotationsPerSession
                        }
                        onChange={(e) =>
                          updateASIRE({
                            maxRotationsPerSession: Math.max(
                              1,
                              Math.min(50, Number(e.target.value) || 8)
                            ),
                          })
                        }
                        className="min-h-[40px] surface-card border border-theme rounded-lg px-2.5 py-1 text-cyan-400 font-bold tabular-nums"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-theme-muted">Min Data Quality (%)</span>
                      <input
                        type="number"
                        min="15"
                        max="95"
                        value={Math.round(
                          (settings.asire?.minDataQualityThreshold ??
                            DEFAULT_ASIRE_POLICY.minDataQualityThreshold) * 100
                        )}
                        onChange={(e) =>
                          updateASIRE({
                            minDataQualityThreshold: Math.max(
                              0.15,
                              Math.min(0.95, (Number(e.target.value) || 45) / 100)
                            ),
                          })
                        }
                        className="min-h-[40px] surface-card border border-theme rounded-lg px-2.5 py-1 text-cyan-400 font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              {autonomyTab === 'spatial' && (
                <SpatialProcessingMetricsView
                  symbol={selectedSymbol}
                  currentPrice={currentPrice}
                  indicators={indicators}
                  regime={regime}
                  riskMetrics={riskMetrics}
                  onSelectSymbol={onSymbolChange}
                  autonomousSymbolChange={botState.autonomousSymbolChange ?? true}
                  onToggleAutonomousChange={(enabled) =>
                    onUpdateBotState({ autonomousSymbolChange: enabled })
                  }
                />
              )}
            </div>
          )}

          {/* 5. AI & PROVIDERS */}
          {activeCategory === 'ai_providers' && (
            <div className="space-y-4 font-sans text-xs">
              <div className="surface-muted p-4 rounded-xl border border-theme flex items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-theme-primary block">Require AI Direction Match</span>
                  <span className="text-[11px] text-theme-muted">
                    Block trades unless AI agrees with multi-agent consensus
                  </span>
                </div>
                {renderToggle(
                  settings.ai.aiDirectionMatchRequired,
                  () => {
                    const next = !settings.ai.aiDirectionMatchRequired;
                    updateAI({ aiDirectionMatchRequired: next });
                    onUpdateBotState({ aiDirectionMatchRequired: next });
                    sound.play('toggle');
                  },
                  'Require AI direction match',
                  'bg-indigo-500'
                )}
              </div>

              <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-theme-primary">Minimum AI Confidence Score</span>
                  <span className="font-mono font-bold text-indigo-400 text-sm tabular-nums">
                    {Math.round(settings.ai.minConfidence * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="30"
                  max="90"
                  step="5"
                  value={Math.round(settings.ai.minConfidence * 100)}
                  onChange={(e) => {
                    const val = Number(e.target.value) / 100;
                    updateAI({ minConfidence: val });
                    onUpdateBotState({ minConfidence: val });
                  }}
                  className="w-full accent-indigo-500 h-6"
                />
              </div>

              <div className="surface-muted p-4 rounded-xl border border-theme space-y-3 font-mono">
                <span className="font-bold text-theme-primary text-xs flex items-center gap-1.5 font-sans">
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Agentic Martingale Recovery Limits</span>
                </span>
                <div className="grid grid-cols-2 gap-3 text-[11px] tabular-nums">
                  <div className="flex flex-col gap-1">
                    <span className="text-theme-muted">
                      Max Steps: {settings.ai.maxMartingaleRecoverySteps}
                    </span>
                    <input
                      type="range"
                      min="1"
                      max="5"
                      value={settings.ai.maxMartingaleRecoverySteps}
                      onChange={(e) => updateAI({ maxMartingaleRecoverySteps: Number(e.target.value) })}
                      className="accent-amber-400 h-6"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-theme-muted">
                      Multiplier: {settings.ai.martingaleMultiplier.toFixed(2)}x
                    </span>
                    <input
                      type="range"
                      min="1.2"
                      max="2.5"
                      step="0.05"
                      value={settings.ai.martingaleMultiplier}
                      onChange={(e) => updateAI({ martingaleMultiplier: parseFloat(e.target.value) })}
                      className="accent-amber-400 h-6"
                    />
                  </div>
                </div>
              </div>

              <div className="surface-muted p-4 rounded-xl border border-theme space-y-3 font-sans">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-theme-primary flex items-center gap-1.5">
                    <Key className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Gemini API Keys &amp; Model Strategy</span>
                  </span>
                  <span className="text-[10px] font-mono text-cyan-400">
                    {settings.ai.geminiApiKeys?.length || 0} Custom Keys
                  </span>
                </div>
                <p className="text-[11px] text-theme-muted">
                  Optional client-supplied Gemini keys stored locally for key rotation, or keep Auto to use server defaults.
                </p>

                <div className="space-y-1.5 pt-2 border-t border-theme font-mono text-xs">
                  <span className="text-theme-secondary font-bold block">Model Routing</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'auto', label: 'Auto (Smart Router)' },
                      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
                      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
                      { id: 'gemini-2.5-flash-lite', label: 'Flash Lite' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          updateAI({ selectedModel: m.id });
                          triggerHaptic('selection');
                          sound.play('click');
                        }}
                        className={`min-h-[44px] py-2 px-2.5 rounded-lg border text-left font-bold text-[11px] transition-all cursor-pointer ${
                          (settings.ai.selectedModel || 'auto') === m.id
                            ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                            : 'surface-card text-theme-muted border-theme hover:text-theme-primary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-theme">
                  <span className="text-theme-secondary font-bold text-xs block">
                    Configured API Keys ({settings.ai.geminiApiKeys?.length || 0})
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={newApiKeyInput}
                      onChange={(e) => setNewApiKeyInput(e.target.value)}
                      placeholder="Paste Gemini API Key (AIza...)"
                      className="flex-1 min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-xs font-mono text-theme-primary outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = newApiKeyInput.trim();
                        if (!trimmed) return;
                        const existing = settings.ai.geminiApiKeys || [];
                        const keys = existing.includes(trimmed) ? existing : [...existing, trimmed];
                        updateAI({ geminiApiKeys: keys });
                        setNewApiKeyInput('');
                        triggerHaptic('success');
                        sound.play('win');
                      }}
                      className="min-h-[44px] px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-bold rounded-lg text-xs cursor-pointer shrink-0"
                    >
                      Add Key
                    </button>
                  </div>
                  {settings.ai.geminiApiKeys && settings.ai.geminiApiKeys.length > 0 && (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pt-1">
                      {settings.ai.geminiApiKeys.map((k, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between surface-card border border-theme px-3 py-2 rounded-lg font-mono text-xs"
                        >
                          <span className="text-theme-secondary truncate max-w-[220px] tabular-nums">
                            {k.slice(0, 6)}...{k.slice(-4)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const keys = settings.ai.geminiApiKeys.filter((_, i) => i !== idx);
                              updateAI({ geminiApiKeys: keys });
                              triggerHaptic('light');
                              sound.play('click');
                            }}
                            className="min-h-[36px] px-2 text-rose-400 hover:text-rose-300 text-[11px] font-bold cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 6. APPEARANCE & ACCESSIBILITY */}
          {activeCategory === 'appearance' && (
            <div className="space-y-4 font-sans text-xs">
              <div className="grid grid-cols-2 gap-1.5 p-1 surface-muted rounded-xl border border-theme font-mono">
                <button
                  type="button"
                  onClick={() => {
                    setAppearanceTab('themes');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    appearanceTab === 'themes'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Themes</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAppearanceTab('display');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    appearanceTab === 'display'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Display &amp; Motion</span>
                </button>
              </div>

              {appearanceTab === 'themes' ? (
                <ThemeSelectorPanel />
              ) : (
                <div className="space-y-4">
                  <div className="surface-muted p-4 rounded-xl border border-theme flex items-center justify-between gap-3">
                    <div>
                      <span className="font-bold text-theme-primary block">Haptic Feedback</span>
                      <span className="text-[11px] text-theme-muted">
                        Subtle tactile vibration on order actions &amp; toggles
                      </span>
                    </div>
                    {renderToggle(
                      settings.interface.hapticsEnabled ?? true,
                      () => {
                        updateInterface({ hapticsEnabled: !(settings.interface.hapticsEnabled ?? true) });
                        sound.play('toggle');
                      },
                      'Haptic feedback'
                    )}
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme flex items-center justify-between gap-3">
                    <div>
                      <span className="font-bold text-theme-primary block">Reduced Motion</span>
                      <span className="text-[11px] text-theme-muted">
                        Minimizes UI transitions &amp; disables non-essential motion
                      </span>
                    </div>
                    {renderToggle(
                      settings.interface.reducedMotion ?? false,
                      () => {
                        updateInterface({ reducedMotion: !(settings.interface.reducedMotion ?? false) });
                        sound.play('toggle');
                      },
                      'Reduced motion'
                    )}
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme flex items-center justify-between gap-3">
                    <div>
                      <span className="font-bold text-theme-primary block">Compact Mobile Density</span>
                      <span className="text-[11px] text-theme-muted">
                        Optimizes card padding for compact viewports
                      </span>
                    </div>
                    {renderToggle(
                      settings.interface.compactMode,
                      () => {
                        updateInterface({ compactMode: !settings.interface.compactMode });
                        sound.play('toggle');
                      },
                      'Compact mobile density'
                    )}
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">Visible Candlesticks on Chart</span>
                      <span className="font-mono text-cyan-400 font-bold tabular-nums">
                        {settings.interface.visibleCandlesCount}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="200"
                      step="10"
                      value={settings.interface.visibleCandlesCount}
                      onChange={(e) =>
                        updateInterface({ visibleCandlesCount: Number(e.target.value) })
                      }
                      className="w-full accent-cyan-400 h-6"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 7. VOICE & FEEDBACK */}
          {activeCategory === 'voice_feedback' && (
            <div className="space-y-4 text-xs font-sans">
              <div className="surface-muted p-4 rounded-xl border border-theme flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Volume2 className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <span className="font-bold text-theme-primary block">Execution Sound Effects</span>
                    <span className="text-[11px] text-theme-muted">
                      Order chimes, win/loss alerts &amp; switch tones
                    </span>
                  </div>
                </div>
                {renderToggle(
                  settings.audio.soundEnabled,
                  () => {
                    updateAudio({ soundEnabled: !settings.audio.soundEnabled });
                    sound.play('toggle');
                  },
                  'Execution sound effects'
                )}
              </div>

              <div className="surface-muted p-4 rounded-xl border border-theme flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Headphones className="w-4 h-4 text-cyan-400 shrink-0" />
                  <div>
                    <span className="font-bold text-theme-primary block">Voice Feedback Engine</span>
                    <span className="text-[11px] text-theme-muted">
                      Spoken trade briefings &amp; alert callouts
                    </span>
                  </div>
                </div>
                {renderToggle(
                  settings.audio.voiceEnabled,
                  () => {
                    updateAudio({ voiceEnabled: !settings.audio.voiceEnabled });
                    sound.play('toggle');
                  },
                  'Voice feedback engine'
                )}
              </div>

              <div className="surface-muted p-4 rounded-xl border border-theme space-y-2.5">
                <span className="font-bold text-theme-primary block">Agent Voice Persona</span>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {Object.values(AGENT_PERSONAS).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        updateAudio({ voicePersona: p.id });
                        voice.setPersona(p.id);
                        triggerHaptic('selection');
                        sound.play('click');
                      }}
                      className={`min-h-[48px] p-2.5 rounded-lg border text-left flex flex-col gap-0.5 transition-all cursor-pointer ${
                        settings.audio.voicePersona === p.id
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                          : 'surface-card text-theme-muted border-theme hover:text-theme-primary'
                      }`}
                    >
                      <span className="font-bold text-xs">{p.name}</span>
                      <span className="text-[10px] opacity-80">{p.role}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="surface-muted p-4 rounded-xl border border-theme space-y-3 font-mono">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-theme-muted">Cadence Speed (Rate)</span>
                    <span className="text-cyan-400 font-bold tabular-nums">
                      {settings.audio.voiceRate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.70"
                    max="1.50"
                    step="0.05"
                    value={settings.audio.voiceRate}
                    onChange={(e) => updateAudio({ voiceRate: parseFloat(e.target.value) })}
                    className="w-full accent-cyan-400 h-6"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-theme-muted">Audio Pitch</span>
                    <span className="text-teal-400 font-bold tabular-nums">
                      {settings.audio.voicePitch.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.70"
                    max="1.30"
                    step="0.05"
                    value={settings.audio.voicePitch}
                    onChange={(e) => updateAudio({ voicePitch: parseFloat(e.target.value) })}
                    className="w-full accent-teal-400 h-6"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    voice.testCadence();
                  }}
                  className="w-full min-h-[44px] py-2 surface-card hover:border-cyan-500/50 text-cyan-400 border border-cyan-500/30 rounded-xl flex items-center justify-center gap-1.5 font-bold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Test Voice Briefing</span>
                </button>
              </div>
            </div>
          )}

          {/* 8. CONNECTIVITY & DATA */}
          {activeCategory === 'connectivity_data' && (
            <div className="space-y-4 font-sans text-xs">
              <div className="grid grid-cols-2 gap-1.5 p-1 surface-muted rounded-xl border border-theme font-mono">
                <button
                  type="button"
                  onClick={() => {
                    setConnectivityTab('connection');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    connectivityTab === 'connection'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <Wifi className="w-3.5 h-3.5" />
                  <span>Connection</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConnectivityTab('data');
                    triggerHaptic('selection');
                  }}
                  className={`min-h-[40px] rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    connectivityTab === 'data'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-theme-muted hover:text-theme-primary'
                  }`}
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Backup &amp; Reset</span>
                </button>
              </div>

              {connectivityTab === 'connection' ? (
                <div className="space-y-4">
                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3 font-mono">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary font-sans">
                        Deriv WebSocket Gateway
                      </span>
                      <span
                        className={`font-bold flex items-center gap-1.5 ${
                          isWsConnected ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isWsConnected ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                        />
                        {isWsConnected ? 'ONLINE' : 'OFFLINE'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-theme-muted text-[11px]">
                      <span>Measured Ping Latency:</span>
                      <span className="text-cyan-400 font-bold tabular-nums">
                        {effectiveLatency !== null ? `${Math.round(effectiveLatency)} ms` : 'Unavailable'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRunPingTest}
                      disabled={isTestingPing}
                      className="w-full min-h-[44px] py-2 surface-card text-cyan-400 border border-cyan-500/40 rounded-xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className={`w-3.5 h-3.5 ${isTestingPing ? 'animate-spin' : ''}`} />
                      <span>{isTestingPing ? 'Measuring Latency...' : 'Ping Deriv Gateway'}</span>
                    </button>
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3 font-mono">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary font-sans">Deriv App ID</span>
                      <button
                        type="button"
                        onClick={() => updateConnection({ derivAppId: '33zsnNh6YJ2HWm30oZZJR' })}
                        className="text-[11px] text-cyan-400 underline cursor-pointer"
                      >
                        Reset Default
                      </button>
                    </div>
                    <input
                      type="text"
                      value={settings.connection.derivAppId}
                      onChange={(e) => updateConnection({ derivAppId: e.target.value.trim() })}
                      className="w-full min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-theme-primary outline-none font-mono"
                    />

                    <div className="flex items-center justify-between pt-2 border-t border-theme">
                      <span className="font-bold text-theme-primary font-sans">OAuth Redirect URL</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateConnection({ derivRedirectUrl: 'https://deriv-ai-trader-pro.ai.studio/' })
                        }
                        className="text-[11px] text-cyan-400 underline cursor-pointer"
                      >
                        Reset Default
                      </button>
                    </div>
                    <input
                      type="text"
                      value={
                        settings.connection.derivRedirectUrl ||
                        'https://deriv-ai-trader-pro.ai.studio/'
                      }
                      onChange={(e) => updateConnection({ derivRedirectUrl: e.target.value.trim() })}
                      placeholder="https://deriv-ai-trader-pro.ai.studio/"
                      className="w-full min-h-[44px] surface-card border border-theme rounded-lg px-3 py-2 text-theme-primary outline-none font-mono text-xs"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onOpenTokenModal();
                    }}
                    className="w-full min-h-[44px] py-2.5 bg-rose-500/15 text-rose-300 border border-rose-500/40 rounded-xl font-mono font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Key className="w-4 h-4 text-rose-400" />
                    <span>Open Deriv Account / Token Manager</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-theme-primary">Export Terminal Settings</span>
                      <span className="text-[10px] text-theme-muted font-mono tabular-nums">
                        JSON v{settings.version}
                      </span>
                    </div>
                    <p className="text-[11px] text-theme-muted">
                      Download a backup of your indicators, risk shields, personas, and theme configuration.
                    </p>
                    <button
                      type="button"
                      onClick={handleExportJSON}
                      className="w-full min-h-[44px] py-2.5 surface-card text-cyan-400 border border-cyan-500/40 rounded-xl font-mono font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Settings JSON</span>
                    </button>
                    {exportNotice && (
                      <p className="text-[11px] text-emerald-400 font-mono">{exportNotice}</p>
                    )}
                  </div>

                  <div className="surface-muted p-4 rounded-xl border border-theme space-y-3">
                    <span className="font-bold text-theme-primary block">Import Settings JSON</span>
                    <textarea
                      rows={3}
                      value={importJsonText}
                      onChange={(e) => setImportJsonText(e.target.value)}
                      placeholder="Paste terminal settings JSON here..."
                      className="w-full surface-card border border-theme rounded-lg p-2.5 text-xs text-theme-primary font-mono outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleImportJSON}
                      disabled={!importJsonText.trim()}
                      className="w-full min-h-[44px] py-2 bg-indigo-500/25 hover:bg-indigo-500/40 text-indigo-200 border border-indigo-500/40 rounded-xl font-mono font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Apply Imported Settings</span>
                    </button>
                    {importNotice && (
                      <p
                        className={`text-[11px] font-mono ${
                          importNotice.success ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {importNotice.message}
                      </p>
                    )}
                  </div>

                  {onClearHistory && (
                    <div className="surface-muted p-4 rounded-xl border border-theme space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-theme-primary">Local Trade Cache</span>
                        <span className="font-mono text-[11px] text-theme-muted tabular-nums">
                          {closedTradesCount} closed trades
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('medium');
                          onClearHistory();
                        }}
                        disabled={closedTradesCount === 0}
                        className="w-full min-h-[44px] py-2 surface-card border border-theme text-theme-secondary hover:text-rose-400 rounded-xl font-mono font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Clear Local Closed History
                      </button>
                    </div>
                  )}

                  <div className="bg-rose-500/10 p-4 rounded-xl border border-rose-500/30 space-y-3">
                    <span className="font-bold text-rose-300 block">Factory Reset</span>
                    <p className="text-[11px] text-theme-muted">
                      Restores execution defaults, indicators, and risk shields to factory configuration.
                    </p>
                    {showResetConfirm ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            resetToDefaults();
                            setShowResetConfirm(false);
                            triggerHaptic('success');
                          }}
                          className="flex-1 min-h-[44px] py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-mono font-bold cursor-pointer"
                        >
                          Confirm Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowResetConfirm(false)}
                          className="min-h-[44px] px-4 py-2 surface-card border border-theme text-theme-secondary rounded-lg font-mono font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowResetConfirm(true)}
                        className="w-full min-h-[44px] py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/40 rounded-xl font-mono font-bold cursor-pointer"
                      >
                        Reset All Settings to Factory Defaults
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 9. INTEGRATIONS & ALERTS (Telegram Remote Monitoring) */}
          {activeCategory === 'integrations' && (
            <TelegramSettingsView onSendSummaryNow={onSendTelegramSummaryNow} />
          )}
        </div>

        {/* Footer */}
        <div className="p-3 surface-elevated border-t border-theme flex items-center justify-between text-xs font-mono shrink-0">
          <span className="text-[10px] text-theme-muted">
            SBAtomic 4.1 · Persistent Configuration
          </span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[44px] px-4 py-2 surface-muted border border-theme text-theme-primary rounded-lg font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
