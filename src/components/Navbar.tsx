import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  Bot,
  Key,
  Volume2,
  VolumeX,
  Zap,
  TrendingUp,
  Sparkles,
  HelpCircle,
  LogIn,
  LogOut,
  Brain,
  FileCode,
  FileText,
  Bell,
  RefreshCw,
  Settings,
  Sliders,
  Maximize2,
  BarChart3,
  Palette,
  Headphones,
  Mic,
  ChevronDown,
  Wrench,
  Search,
  User,
} from 'lucide-react';
import { sound } from '../lib/soundEngine';
import { voice } from '../lib/voiceEngine';
import { voiceInput } from '../lib/voiceInputEngine';
import { autoSyncEngine } from '../lib/autoSyncEngine';
import { firebaseSyncManager, FirebaseSyncStatusSnapshot } from '../lib/firebaseSyncManager';
import { derivWS } from '../lib/derivWS';
import { useAuth } from '../context/AuthContext';
import { VoiceWaveform } from './VoiceWaveformIndicator';
import { formatMoney } from '../lib/currency';
import { triggerHaptic } from '../lib/haptics';
import { DataFreshnessBadge, FreshnessStatus } from './ui/DataFreshnessBadge';
import { BalanceFreshness, ConnectionState } from '../types/trading';

interface NavbarProps {
  balance: number;
  currency: string;
  isLiveMode: boolean;
  isAuthorized: boolean;
  loginid: string | null;
  botEnabled: boolean;
  onToggleBot: () => void;
  onOpenTokenModal: () => void;
  onOpenHelpModal: () => void;
  onOpenAuthModal: () => void;
  onOpenSubAgentModal: () => void;
  onOpenEvolutionModal: () => void;
  onOpenGoogleDocsModal: () => void;
  onOpenGoogleKeepModal?: () => void;
  onOpenBrainModal?: () => void;
  onOpenAlertsModal?: () => void;
  activeAlertsCount?: number;
  unreadAlertsCount?: number;
  onRefreshBalance?: () => void;
  isRefreshingBalance?: boolean;
  activeTab: string;
  onTabChange: (tab: string) => void;
  isAutonomousRunning: boolean;
  onOpenQuickSettings?: () => void;
  onTriggerAutoSync?: () => void;
  onOpenSettings?: () => void;
  onOpenTheme?: () => void;
  onOpenFullscreenWorkspace?: () => void;
  onOpenTourModal?: () => void;
  onOpenAuditLogModal?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenActivityCenter?: () => void;
  connectionState?: ConnectionState;
  balanceFreshness?: BalanceFreshness;
  latencyMs?: number | null;
}

const PRIMARY_TABS = [
  { id: 'terminal', label: 'Terminal', Icon: Activity },
  { id: 'analytics', label: 'Analytics', Icon: Zap },
  { id: 'markets', label: 'Markets', Icon: BarChart3 },
  { id: 'copilot', label: 'Copilot', Icon: Sparkles },
  { id: 'blackbox', label: 'Blackbox', Icon: Brain },
] as const;

export const Navbar: React.FC<NavbarProps> = ({
  balance,
  currency,
  isLiveMode,
  isAuthorized,
  loginid,
  botEnabled,
  onToggleBot,
  onOpenTokenModal,
  onOpenHelpModal,
  onOpenAuthModal,
  onOpenSubAgentModal,
  onOpenEvolutionModal,
  onOpenGoogleDocsModal,
  onOpenGoogleKeepModal,
  onOpenBrainModal,
  onOpenAlertsModal,
  activeAlertsCount = 0,
  unreadAlertsCount = 0,
  onRefreshBalance,
  isRefreshingBalance = false,
  activeTab,
  onTabChange,
  isAutonomousRunning,
  onOpenQuickSettings,
  onTriggerAutoSync,
  onOpenSettings,
  onOpenTheme,
  onOpenFullscreenWorkspace,
  onOpenTourModal,
  onOpenAuditLogModal,
  onOpenCommandPalette,
  onOpenActivityCenter,
  connectionState = 'OFFLINE',
  balanceFreshness = 'UNAVAILABLE',
  latencyMs = null,
}) => {
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [voiceState, setVoiceState] = useState(voice.getState());
  const [isVoiceListening, setIsVoiceListening] = useState(voiceInput.getIsListening());
  const [syncState, setSyncState] = useState<{
    nextSyncSeconds: number;
    isSyncing: boolean;
    lastSyncTime: number | null;
  }>({ nextSyncSeconds: 600, isSyncing: false, lastSyncTime: null });
  const { user, userProfile, updateAccountMode, logout } = useAuth();
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [linkedAccounts, setLinkedAccounts] = useState(() => derivWS.getLinkedAccounts());
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const [cloudSyncStatus, setCloudSyncStatus] = useState<FirebaseSyncStatusSnapshot>(() =>
    firebaseSyncManager.getStatus()
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsMenuOpen(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setIsAccountMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsToolsMenuOpen(false);
        setIsAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    const unsubWs = derivWS.subscribe((msg) => {
      if (msg.msg_type === 'linked_accounts_updated' || msg.msg_type === 'authorize_success') {
        setLinkedAccounts(derivWS.getLinkedAccounts());
      }
    });
    return () => unsubWs();
  }, []);

  useEffect(() => {
    const unsub = voice.subscribeState((st) => setVoiceState(st));
    const unsubVoiceInput = voiceInput.subscribe((listening) => setIsVoiceListening(listening));
    const unsubSync = autoSyncEngine.subscribe((st) => {
      setSyncState({
        nextSyncSeconds: st.nextSyncSeconds,
        isSyncing: st.isSyncing,
        lastSyncTime: st.lastSyncTime,
      });
    });
    const unsubFbSync = firebaseSyncManager.subscribe((fbSnap) => {
      setCloudSyncStatus(fbSnap);
    });
    return () => {
      unsub();
      unsubVoiceInput();
      unsubSync();
      unsubFbSync();
    };
  }, []);

  const toggleVoiceCommand = () => {
    sound.play('click');
    triggerHaptic('light');
    voiceInput.toggle();
  };

  const toggleVoice = () => {
    const next = !voiceState.isEnabled;
    voice.setEnabled(next);
    sound.play('toggle');
  };

  const toggleSound = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    sound.setEnabled(next);
    if (next) sound.play('click');
  };

  const isReal = userProfile?.accountMode === 'REAL' || isLiveMode;

  const freshnessStatus: FreshnessStatus =
    connectionState === 'ONLINE' && isAuthorized
      ? balanceFreshness === 'SYNCING'
        ? 'UPDATING'
        : balanceFreshness === 'STALE'
          ? 'STALE'
          : 'LIVE'
      : connectionState === 'CONNECTING' || connectionState === 'RECONNECTING'
        ? 'UPDATING'
        : isAuthorized
          ? 'DELAYED'
          : 'OFFLINE';

  const alertIndicatorCount = unreadAlertsCount > 0 ? unreadAlertsCount : activeAlertsCount;

  return (
    <header className="sticky top-0 z-40 w-full surface-app/95 border-b border-theme backdrop-blur-md px-3 sm:px-4 py-2 pt-safe">
      <div className="max-w-7xl mx-auto flex flex-col gap-2">
        {/* Top 3-Zone Bar */}
        <div className="flex items-center justify-between gap-2">
          {/* Zone 1: Brand + Connection/Freshness + Single Account/Balance Switcher */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-sm shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-sm tracking-tight text-theme-primary">
                    sbatomic<span className="text-cyan-400">4.1</span>
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px]">
                  <DataFreshnessBadge
                    status={freshnessStatus}
                    latencyMs={latencyMs}
                    compact
                  />
                  <span className="text-theme-muted">·</span>
                  <span
                    className={`font-mono font-bold ${
                      isReal ? 'text-rose-400' : 'text-amber-400'
                    }`}
                  >
                    {isReal ? 'REAL' : 'DEMO'}
                  </span>
                </div>
              </div>
            </div>

            {/* Unified Balance & Account Switcher */}
            <div className="relative flex items-center surface-card border border-theme rounded-xl p-0.5" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setIsAccountMenuOpen((v) => !v);
                  sound.play('click');
                }}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:surface-elevated transition-colors cursor-pointer text-left"
                title={isAuthorized ? `Account ${loginid || ''} (${isReal ? 'Real' : 'Demo'})` : 'Connect Deriv or Sign In'}
                aria-expanded={isAccountMenuOpen}
              >
                <div className="min-w-0">
                  <div className="font-mono font-bold text-xs sm:text-sm text-theme-primary tabular-nums leading-tight">
                    {formatMoney(balance, currency)}
                  </div>
                  <div className="hidden sm:block font-mono text-[10px] text-theme-muted truncate max-w-[115px] leading-tight">
                    {isAuthorized ? loginid || 'Connected' : 'Not connected'}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-theme-muted shrink-0" />
              </button>

              {onRefreshBalance && isAuthorized && (
                <button
                  type="button"
                  onClick={() => {
                    onRefreshBalance();
                    triggerHaptic('light');
                  }}
                  disabled={isRefreshingBalance}
                  className="min-w-[34px] min-h-[34px] flex items-center justify-center text-theme-secondary hover:text-cyan-400 rounded-lg hover:surface-elevated transition-colors cursor-pointer"
                  title="Refresh live balance"
                  aria-label="Refresh balance"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isRefreshingBalance ? 'animate-spin text-cyan-400' : ''}`}
                  />
                </button>
              )}

              {/* Account Dropdown */}
              {isAccountMenuOpen && (
                <div className="absolute top-full left-0 mt-1.5 w-64 surface-card border border-theme rounded-xl shadow-2xl p-2 z-50 text-xs space-y-2">
                  <div className="flex items-center justify-between px-2 py-1 border-b border-theme">
                    <span className="text-[11px] font-semibold text-theme-secondary">
                      {user?.displayName || userProfile?.displayName || user?.email || loginid || 'Guest Session'}
                    </span>
                    <span className={`font-mono text-[10px] font-bold ${isReal ? 'text-rose-400' : 'text-amber-400'}`}>
                      {isReal ? 'REAL' : 'DEMO'}
                    </span>
                  </div>

                  {/* Mode Switcher */}
                  <div className="grid grid-cols-2 gap-1 surface-muted p-1 rounded-lg border border-theme">
                    <button
                      type="button"
                      onClick={() => {
                        if (userProfile) void updateAccountMode('DEMO');
                        const demoAcc = linkedAccounts.find((a) => a.isVirtual);
                        if (demoAcc) void derivWS.switchAccount(demoAcc);
                        setIsAccountMenuOpen(false);
                        sound.play('toggle');
                      }}
                      className={`min-h-[36px] rounded-md font-mono font-bold text-[11px] cursor-pointer transition-colors ${
                        !isReal
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'text-theme-secondary hover:text-theme-primary'
                      }`}
                    >
                      DEMO
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (userProfile) void updateAccountMode('REAL');
                        const realAcc = linkedAccounts.find((a) => !a.isVirtual);
                        if (realAcc) void derivWS.switchAccount(realAcc);
                        setIsAccountMenuOpen(false);
                        sound.play('toggle');
                      }}
                      className={`min-h-[36px] rounded-md font-mono font-bold text-[11px] cursor-pointer transition-colors ${
                        isReal
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : 'text-theme-secondary hover:text-theme-primary'
                      }`}
                    >
                      REAL
                    </button>
                  </div>

                  {/* Linked Deriv Accounts */}
                  {linkedAccounts.length > 0 && (
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-theme-muted">
                        Deriv Accounts
                      </div>
                      {linkedAccounts.map((acc) => {
                        const isActive = acc.account === loginid;
                        return (
                          <button
                            key={acc.account}
                            type="button"
                            onClick={() => {
                              void derivWS.switchAccount(acc);
                              setIsAccountMenuOpen(false);
                              sound.play('trade');
                            }}
                            className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg flex items-center justify-between font-mono text-xs cursor-pointer transition-colors ${
                              isActive
                                ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/40 font-bold'
                                : 'text-theme-secondary hover:surface-elevated'
                            }`}
                          >
                            <span className="truncate">{acc.account}</span>
                            <span className={acc.isVirtual ? 'text-amber-400 text-[10px]' : 'text-rose-400 text-[10px]'}>
                              {acc.isVirtual ? 'DEMO' : 'REAL'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Connection & Auth Actions */}
                  <div className="pt-1 border-t border-theme space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAccountMenuOpen(false);
                        onOpenTokenModal();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-theme-primary hover:surface-elevated transition-colors cursor-pointer"
                    >
                      <Key className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{isAuthorized ? 'Manage Deriv Connection' : 'Connect Deriv Account'}</span>
                    </button>

                    {!(user || userProfile) && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAccountMenuOpen(false);
                          onOpenAuthModal();
                        }}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-emerald-400 hover:surface-elevated transition-colors cursor-pointer"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>Sign In for Cloud Sync</span>
                      </button>
                    )}

                    {(user || userProfile || isAuthorized) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (user || userProfile) logout();
                          derivWS.logout();
                          setIsAccountMenuOpen(false);
                          sound.play('click');
                        }}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Disconnect / Sign Out</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Zone 2: Desktop 5 Primary Destinations */}
          <nav
            className="hidden md:flex items-center p-1 surface-card rounded-xl border border-theme text-xs font-medium"
            aria-label="Primary views"
          >
            {PRIMARY_TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onTabChange(id);
                    triggerHaptic('light');
                  }}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/40 font-semibold'
                      : 'text-theme-secondary hover:text-theme-primary hover:surface-elevated border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Quick Operational Controls & Menus */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Autonomous Bot Toggle */}
            <button
              type="button"
              onClick={() => {
                onToggleBot();
                triggerHaptic('medium');
              }}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-mono font-bold transition-colors flex items-center gap-1.5 border cursor-pointer ${
                botEnabled || isAutonomousRunning
                  ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                  : 'surface-card text-theme-secondary border-theme hover:text-theme-primary'
              }`}
              title={botEnabled ? 'Pause autonomous trading' : 'Start autonomous trading'}
            >
              <Bot className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">BOT:</span>
              <span>{botEnabled || isAutonomousRunning ? 'ON' : 'OFF'}</span>
            </button>

            {/* Command Palette (Desktop + Tablet) */}
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={() => {
                  onOpenCommandPalette();
                  sound.play('click');
                }}
                className="hidden sm:flex min-h-[38px] px-2.5 py-1.5 rounded-xl surface-card border border-theme text-xs text-theme-secondary hover:text-theme-primary items-center gap-1.5 cursor-pointer"
                title="Command Palette (Ctrl/Cmd + K)"
                aria-label="Open Command Palette"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden xl:inline text-[11px] font-mono text-theme-muted">⌘K</span>
              </button>
            )}

            {/* Activity Center / Alerts */}
            <button
              type="button"
              onClick={() => {
                if (onOpenActivityCenter) onOpenActivityCenter();
                else if (onOpenAlertsModal) onOpenAlertsModal();
                sound.play('click');
              }}
              className="relative min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl surface-card border border-theme text-theme-secondary hover:text-theme-primary cursor-pointer"
              title="Activity Center & Market Alerts"
              aria-label="Activity Center & Alerts"
            >
              <Bell className="w-4 h-4" />
              {alertIndicatorCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-slate-950 font-mono font-bold text-[9px] flex items-center justify-center tabular-nums">
                  {alertIndicatorCount > 9 ? '9+' : alertIndicatorCount}
                </span>
              )}
            </button>

            {/* Quick Settings */}
            {onOpenQuickSettings && (
              <button
                type="button"
                onClick={() => {
                  onOpenQuickSettings();
                  sound.play('click');
                }}
                className="hidden sm:flex min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold surface-card border border-theme text-cyan-400 hover:surface-elevated items-center gap-1.5 cursor-pointer"
                title="Quick Trade & Safeguard Controls"
                aria-label="Quick Settings"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Quick</span>
              </button>
            )}

            {/* Unified Tools Dropdown */}
            <div className="relative" ref={toolsMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setIsToolsMenuOpen((v) => !v);
                  sound.play('click');
                }}
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl surface-card border border-theme text-xs font-semibold text-theme-secondary hover:text-theme-primary flex items-center gap-1 cursor-pointer"
                title="Workspace Tools, Audio & Reports"
                aria-expanded={isToolsMenuOpen}
                aria-label="Open Tools menu"
              >
                <Wrench className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden xl:inline">Tools</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              {isToolsMenuOpen && (
                <div className="absolute top-full right-0 mt-1.5 w-72 surface-card border border-theme rounded-2xl shadow-2xl p-2 z-50 text-xs space-y-1">
                  {/* Audio & Voice Quick Bar */}
                  <div className="flex items-center gap-1 p-1 surface-muted rounded-xl border border-theme mb-1.5">
                    <button
                      type="button"
                      onClick={toggleVoice}
                      className={`flex-1 min-h-[34px] px-2 rounded-lg flex items-center justify-center gap-1.5 font-mono text-[11px] cursor-pointer ${
                        voiceState.isEnabled ? 'text-cyan-400 surface-card' : 'text-theme-muted'
                      }`}
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      {voiceState.isSpeaking ? (
                        <VoiceWaveform barCount={4} height="xs" color="cyan" active speedMultiplier={voiceState.rateMultiplier} />
                      ) : (
                        <span>{voiceState.isEnabled ? 'Voice ON' : 'Muted'}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={toggleVoiceCommand}
                      className={`flex-1 min-h-[34px] px-2 rounded-lg flex items-center justify-center gap-1.5 font-mono text-[11px] cursor-pointer ${
                        isVoiceListening ? 'bg-rose-500/20 text-rose-400' : 'text-theme-secondary hover:surface-card'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>{isVoiceListening ? 'Listening' : 'Mic Cmd'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleSound}
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-theme-secondary hover:surface-card cursor-pointer"
                      aria-label="Toggle Sound Effects"
                    >
                      {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {onOpenCommandPalette && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenCommandPalette();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Search className="w-4 h-4 text-cyan-400" />
                        Command Palette
                      </span>
                      <span className="font-mono text-[10px] text-theme-muted">⌘K</span>
                    </button>
                  )}

                  {onOpenBrainModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenBrainModal();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Brain className="w-4 h-4 text-purple-400" />
                        Brain Anatomy
                      </span>
                      <span className="text-[10px] text-theme-muted">Cognitive</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenSubAgentModal();
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Bot className="w-4 h-4 text-cyan-400" />
                      Subagent Editor
                    </span>
                    <span className="text-[10px] text-theme-muted">Rules</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenEvolutionModal();
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      Strategy Evolution
                    </span>
                    <span className="text-[10px] text-theme-muted">Weights</span>
                  </button>

                  <div className="border-t border-theme my-1" />

                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenGoogleDocsModal();
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <FileCode className="w-4 h-4 text-blue-400" />
                      Google Docs Reports
                    </span>
                  </button>

                  {onOpenGoogleKeepModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenGoogleKeepModal();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-amber-400" />
                        Google Keep Notes
                      </span>
                    </button>
                  )}

                  {onOpenAuditLogModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenAuditLogModal();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-theme-secondary" />
                        Structured Audit Log
                      </span>
                    </button>
                  )}

                  {onOpenAlertsModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenAlertsModal();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Bell className="w-4 h-4 text-amber-400" />
                        Alert Rules
                      </span>
                      <span className="font-mono text-[10px] text-theme-muted tabular-nums">
                        {activeAlertsCount}
                      </span>
                    </button>
                  )}

                  <div className="border-t border-theme my-1" />

                  <button
                    type="button"
                    onClick={() => {
                      if (onTriggerAutoSync) onTriggerAutoSync();
                      else autoSyncEngine.triggerSync();
                      sound.play('click');
                    }}
                    disabled={syncState.isSyncing}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <RefreshCw className={`w-4 h-4 text-amber-400 ${syncState.isSyncing ? 'animate-spin' : ''}`} />
                      <span>Cloud Sync Now</span>
                    </span>
                    <span className="font-mono text-[10px] text-theme-muted">
                      {cloudSyncStatus.status === 'SYNCED'
                        ? 'Synced'
                        : cloudSyncStatus.status === 'PENDING_SYNC'
                          ? `${cloudSyncStatus.pendingCount} pending`
                          : cloudSyncStatus.status === 'SYNC_FAILED'
                            ? 'Retry'
                            : 'Local'}
                    </span>
                  </button>

                  {onOpenTheme && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenTheme();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Palette className="w-4 h-4 text-pink-400" />
                        Visual Themes
                      </span>
                      <span className="text-[10px] text-theme-muted">6 Themes</span>
                    </button>
                  )}

                  {onOpenFullscreenWorkspace && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenFullscreenWorkspace();
                      }}
                      className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Maximize2 className="w-4 h-4 text-cyan-400" />
                        Fullscreen Terminal
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      if (onOpenTourModal) onOpenTourModal();
                      else onOpenHelpModal();
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg flex items-center justify-between text-theme-primary hover:surface-elevated cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <HelpCircle className="w-4 h-4 text-cyan-400" />
                      Platform Tour &amp; Help
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Settings Trigger */}
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  onOpenSettings();
                  sound.play('click');
                }}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl surface-card border border-theme text-theme-secondary hover:text-cyan-400 transition-colors cursor-pointer"
                title="Open Terminal Settings"
                aria-label="Open Settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}

            {/* Single Connect CTA when disconnected */}
            {!isAuthorized && (
              <button
                type="button"
                onClick={() => {
                  onOpenTokenModal();
                  sound.play('click');
                }}
                className="hidden sm:flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/40 transition-colors cursor-pointer"
                title="Connect Deriv Demo or Real Account"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Connect</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Navigation Strip (<768px) with >=44px touch targets */}
        <nav
          className="flex md:hidden items-center gap-1 p-1 surface-card rounded-xl border border-theme"
          aria-label="Mobile navigation"
        >
          {PRIMARY_TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onTabChange(id);
                  triggerHaptic('light');
                }}
                className={`flex-1 min-h-[42px] px-1.5 py-1 rounded-lg text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'text-theme-secondary hover:text-theme-primary'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
