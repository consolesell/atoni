import React, { useState } from 'react';
import {
  Key,
  RefreshCw,
  Copy,
  Check,
  Lock,
  Server,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { derivWS } from '../lib/derivWS';
import { sound } from '../lib/soundEngine';
import { BalanceFreshness, ConnectionState, DerivAuthMethod } from '../types/trading';
import { formatMoney } from '../lib/currency';
import { DataFreshnessBadge, FreshnessStatus } from './ui/DataFreshnessBadge';

interface DetailedAuthVisualProps {
  isLiveMode: boolean;
  isAuthorized?: boolean;
  onToggleLiveMode: (isReal: boolean) => void;
  balance: number;
  currency: string;
  loginid: string | null;
  onRefreshBalance: () => void;
  isRefreshingBalance?: boolean;
  onOpenTokenModal: () => void;
  latencyMs?: number | null;
  connectionState?: ConnectionState;
  balanceFreshness?: BalanceFreshness;
  authMethod?: DerivAuthMethod | null;
}

export const DetailedAuthVisual: React.FC<DetailedAuthVisualProps> = ({
  isLiveMode,
  isAuthorized = false,
  onToggleLiveMode,
  balance,
  currency,
  loginid,
  onRefreshBalance,
  isRefreshingBalance = false,
  onOpenTokenModal,
  latencyMs = null,
  connectionState = 'OFFLINE',
  balanceFreshness = 'UNAVAILABLE',
  authMethod = null,
}) => {
  const credentials = derivWS.getCredentials();
  const [copiedAppId, setCopiedAppId] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const activeAppId = credentials.appId || '33zsnNh6YJ2HWm30oZZJR';

  const handleCopyAppId = () => {
    navigator.clipboard.writeText(String(activeAppId)).catch(() => {});
    setCopiedAppId(true);
    sound.play('click');
    setTimeout(() => setCopiedAppId(false), 2000);
  };

  const handleToggle = (targetReal: boolean) => {
    onToggleLiveMode(targetReal);
    sound.play('toggle');
  };

  const authLabel =
    authMethod === 'oauth2_pkce'
      ? 'OAuth 2.0 PKCE'
      : authMethod === 'pat'
        ? 'PAT Bearer Vault'
        : authMethod === 'legacy_token'
          ? 'WS v3 Volatile Session'
          : 'Not Connected';

  const freshness: FreshnessStatus =
    connectionState === 'ONLINE' && isAuthorized
      ? balanceFreshness === 'SYNCING'
        ? 'UPDATING'
        : balanceFreshness === 'STALE'
          ? 'STALE'
          : 'LIVE'
      : connectionState === 'CONNECTING' || connectionState === 'RECONNECTING'
        ? 'UPDATING'
        : 'OFFLINE';

  return (
    <div
      id="detailed-auth-visual-card"
      className="surface-card border border-theme rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-sm font-sans"
    >
      {/* Compact Primary Strip (keeps above-the-fold focused on Chart & Execution) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center justify-center w-8 h-8 rounded-xl surface-muted border border-theme text-emerald-400 shrink-0">
            <Server className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-theme-primary tracking-wide">
                Deriv Gateway
              </span>
              <span className="text-theme-muted">·</span>
              <DataFreshnessBadge status={freshness} latencyMs={latencyMs} />
              <span className="text-theme-muted hidden sm:inline">·</span>
              <span className="hidden sm:inline font-mono text-[11px] text-theme-secondary">
                {loginid || (isAuthorized ? (isLiveMode ? 'REAL' : 'DEMO') : 'Disconnected')}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-theme-secondary font-mono tabular-nums">
              <span className={`font-bold ${isLiveMode ? 'text-rose-400' : 'text-emerald-400'}`}>
                {formatMoney(balance, currency)}
              </span>
              <span className="text-theme-muted">({currency})</span>
              <span className="text-theme-muted">·</span>
              <span className={isLiveMode ? 'text-rose-400 font-semibold' : 'text-amber-400 font-semibold'}>
                {isAuthorized ? (isLiveMode ? 'REAL' : 'DEMO') : 'OFFLINE'}
              </span>
            </div>
          </div>
        </div>

        {/* Mode Switcher + Connect + Details Toggle */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center surface-muted p-0.5 rounded-xl border border-theme">
            <button
              type="button"
              onClick={() => handleToggle(false)}
              className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                !isLiveMode
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              DEMO
            </button>
            <button
              type="button"
              onClick={() => handleToggle(true)}
              className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                isLiveMode
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              REAL
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenTokenModal}
            className="min-h-[38px] flex items-center gap-1.5 px-3 py-1.5 surface-muted hover:surface-elevated text-theme-primary border border-theme rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            <Key className="w-3.5 h-3.5 text-cyan-400" />
            <span>{isAuthorized ? 'Switch Key' : 'Connect Deriv'}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl surface-muted border border-theme text-theme-secondary hover:text-theme-primary transition-colors cursor-pointer"
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide gateway details' : 'Show gateway details'}
            title="Gateway details"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Expandable Technical Details */}
      {expanded && (
        <div className="mt-3 pt-3 border-t border-theme grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
          <div className="p-2.5 surface-muted border border-theme rounded-xl flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] text-theme-muted uppercase font-bold">Balance Status</div>
              <div className="text-theme-primary font-semibold truncate">{balanceFreshness}</div>
            </div>
            <button
              type="button"
              onClick={onRefreshBalance}
              disabled={isRefreshingBalance}
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg surface-card border border-theme text-cyan-400 hover:surface-elevated cursor-pointer"
              title="Refresh balance"
              aria-label="Refresh balance"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingBalance ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="p-2.5 surface-muted border border-theme rounded-xl flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] text-theme-muted uppercase font-bold">Deriv App ID</div>
              <div className="text-theme-primary font-semibold truncate">{String(activeAppId)}</div>
            </div>
            <button
              type="button"
              onClick={handleCopyAppId}
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg surface-card border border-theme text-theme-secondary hover:text-cyan-400 cursor-pointer"
              title="Copy App ID"
              aria-label="Copy App ID"
            >
              {copiedAppId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="p-2.5 surface-muted border border-theme rounded-xl flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] text-theme-muted uppercase font-bold flex items-center gap-1">
                <Lock className="w-3 h-3 text-emerald-400" />
                <span>Session Auth</span>
              </div>
              <div className="text-theme-primary font-semibold truncate">{authLabel}</div>
            </div>
            <ShieldCheck className={`w-4 h-4 shrink-0 ${isAuthorized ? 'text-emerald-400' : 'text-theme-muted'}`} />
          </div>
        </div>
      )}
    </div>
  );
};
