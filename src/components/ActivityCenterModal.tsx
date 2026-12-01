import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  Download,
  Trash2,
  ShieldAlert,
  Activity,
  Bell,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { auditLogger, AuditLogEntry } from '../lib/auditLogger';
import { TriggeredAlert } from '../types/alerts';
import { EmptyState } from './ui/EmptyState';

export interface ActivityCenterBotLog {
  time: string;
  message: string;
  type: 'info' | 'success' | 'warn' | 'error';
}

interface ActivityCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  botLogs: ActivityCenterBotLog[];
  onClearBotLogs: () => void;
  triggeredAlerts: TriggeredAlert[];
  onClearAlerts: () => void;
  onOpenAlertRules: () => void;
}

type ActivityTab = 'all' | 'executions' | 'autonomy' | 'risk' | 'alerts';

interface UnifiedActivityItem {
  id: string;
  timestamp: number;
  timeText: string;
  category: Exclude<ActivityTab, 'all'>;
  severity: 'info' | 'success' | 'warning' | 'critical';
  symbol?: string;
  title: string;
  detail: string;
  source: 'Audit' | 'Bot' | 'Alert';
}

export const ActivityCenterModal: React.FC<ActivityCenterModalProps> = ({
  isOpen,
  onClose,
  botLogs,
  onClearBotLogs,
  triggeredAlerts,
  onClearAlerts,
  onOpenAlertRules,
}) => {
  const [activeTab, setActiveTab] = useState<ActivityTab>('all');
  const [search, setSearch] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() => auditLogger.getLogs());

  useEffect(() => {
    const unsub = auditLogger.subscribe(setAuditLogs);
    return unsub;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const items = useMemo<UnifiedActivityItem[]>(() => {
    const fromAudit: UnifiedActivityItem[] = auditLogs.map((entry) => {
      let category: UnifiedActivityItem['category'] = 'autonomy';
      let severity: UnifiedActivityItem['severity'] = 'info';

      if (entry.type === 'AUTONOMOUS_TRADE') {
        category = 'executions';
        severity = 'success';
      } else if (entry.type === 'CIRCUIT_BREAKER' || entry.type === 'RISK_SHIELD') {
        category = 'risk';
        severity = entry.type === 'CIRCUIT_BREAKER' ? 'critical' : 'warning';
      } else if (entry.type === 'HOLD_DECISION') {
        category = 'autonomy';
        severity = 'warning';
      }

      return {
        id: entry.id,
        timestamp: entry.timestamp,
        timeText: entry.timeString,
        category,
        severity,
        symbol: entry.symbol,
        title: entry.action.replace(/_/g, ' '),
        detail: entry.reason,
        source: 'Audit',
      };
    });

    const fromAlerts: UnifiedActivityItem[] = triggeredAlerts.map((alert) => ({
      id: `alert_${alert.id}`,
      timestamp: alert.timestamp,
      timeText: new Date(alert.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      category: 'alerts',
      severity:
        alert.severity === 'critical'
          ? 'critical'
          : alert.severity === 'warning'
            ? 'warning'
            : alert.severity === 'success'
              ? 'success'
              : 'info',
      symbol: alert.symbol,
      title: alert.title,
      detail: alert.message,
      source: 'Alert',
    }));

    const now = Date.now();
    const fromBot: UnifiedActivityItem[] = botLogs.map((log, idx) => ({
      id: `bot_${idx}_${log.time}`,
      timestamp: now - idx * 500, // Preserves recent chronological ordering when bot logs lack epoch
      timeText: log.time,
      category:
        log.message.toLowerCase().includes('risk') || log.type === 'error'
          ? 'risk'
          : log.message.toLowerCase().includes('order') || log.message.toLowerCase().includes('buy')
            ? 'executions'
            : 'autonomy',
      severity:
        log.type === 'error'
          ? 'critical'
          : log.type === 'warn'
            ? 'warning'
            : log.type === 'success'
              ? 'success'
              : 'info',
      title: log.type === 'error' ? 'Engine Warning' : 'Auto-Trader Event',
      detail: log.message,
      source: 'Bot',
    }));

    return [...fromAudit, ...fromAlerts, ...fromBot].sort((a, b) => b.timestamp - a.timestamp);
  }, [auditLogs, triggeredAlerts, botLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (activeTab !== 'all' && item.category !== activeTab) return false;
      if (!q) return true;
      return `${item.title} ${item.detail} ${item.symbol || ''} ${item.source}`
        .toLowerCase()
        .includes(q);
    });
  }, [items, activeTab, search]);

  const handleExportCSV = () => {
    const headers = ['Time', 'Source', 'Category', 'Severity', 'Symbol', 'Title', 'Detail'];
    const rows = filtered.map((r) => [
      r.timeText,
      r.source,
      r.category,
      r.severity,
      r.symbol || '--',
      `"${r.title.replace(/"/g, '""')}"`,
      `"${r.detail.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sbatomic-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const tabs: { id: ActivityTab; label: string; count: number; Icon: React.ElementType }[] = [
    { id: 'all', label: 'All Activity', count: items.length, Icon: Activity },
    {
      id: 'executions',
      label: 'Executions',
      count: items.filter((i) => i.category === 'executions').length,
      Icon: CheckCircle2,
    },
    {
      id: 'autonomy',
      label: 'Autonomy & ASIRE',
      count: items.filter((i) => i.category === 'autonomy').length,
      Icon: Cpu,
    },
    {
      id: 'risk',
      label: 'Risk & Safeguards',
      count: items.filter((i) => i.category === 'risk').length,
      Icon: ShieldAlert,
    },
    {
      id: 'alerts',
      label: 'Market Alerts',
      count: items.filter((i) => i.category === 'alerts').length,
      Icon: Bell,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[125] flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Activity and Alerts Center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88dvh] flex flex-col rounded-2xl surface-card border border-theme shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-theme">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-theme-primary">
              Activity &amp; Alerts Center
            </h2>
            <p className="text-xs text-theme-secondary">
              Unified timeline of executions, autonomy decisions, safeguards, and market alerts
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAlertRules();
              }}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-theme surface-elevated text-xs font-semibold text-theme-primary hover:opacity-90 transition-opacity cursor-pointer"
            >
              Alert Rules
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-theme surface-muted text-xs font-semibold text-theme-secondary hover:text-theme-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-theme surface-muted text-theme-secondary hover:text-theme-primary cursor-pointer"
              aria-label="Close Activity Center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs & Search */}
        <div className="px-4 sm:px-5 py-3 border-b border-theme surface-muted space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {tabs.map(({ id, label, count, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer border ${
                    active
                      ? 'surface-card border-cyan-500/50 text-cyan-400'
                      : 'border-transparent text-theme-secondary hover:surface-card'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                  <span className="font-mono text-[10px] text-theme-muted tabular-nums">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-theme-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter events by symbol, rule, reason, or action..."
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-lg surface-card border border-theme text-xs text-theme-primary placeholder:text-theme-muted focus:outline-none focus:border-cyan-500/60"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                onClearBotLogs();
                onClearAlerts();
                auditLogger.clearLogs();
              }}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-theme surface-card text-xs font-medium text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        </div>

        {/* Event Stream */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
          {filtered.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No matching activity"
              description="Autonomous trade evaluations, safeguard triggers, and market alert events will appear here in chronological order."
            />
          ) : (
            filtered.slice(0, 150).map((item) => {
              const badgeColor =
                item.severity === 'critical'
                  ? 'text-rose-400 border-rose-500/30 bg-rose-500/5'
                  : item.severity === 'warning'
                    ? 'text-amber-400 border-amber-500/30 bg-amber-500/5'
                    : item.severity === 'success'
                      ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/5'
                      : 'text-cyan-400 border-theme surface-muted';

              const SeverityIcon =
                item.severity === 'critical' || item.severity === 'warning'
                  ? AlertTriangle
                  : item.severity === 'success'
                    ? CheckCircle2
                    : Info;

              return (
                <div
                  key={item.id}
                  className="p-3 rounded-xl border border-theme surface-card flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`mt-0.5 w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${badgeColor}`}
                    >
                      <SeverityIcon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-semibold text-theme-primary">{item.title}</span>
                        {item.symbol && (
                          <span className="font-mono text-[11px] text-cyan-400 font-semibold">
                            {item.symbol}
                          </span>
                        )}
                        <span className="text-[11px] text-theme-muted">· {item.source}</span>
                      </div>
                      <p className="text-xs text-theme-secondary mt-0.5 break-words leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-theme-muted tabular-nums shrink-0">
                    {item.timeText}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
