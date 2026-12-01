import React, { useState, useEffect } from 'react';
import { FileText, X, Download, Trash2, Search } from 'lucide-react';
import { auditLogger, AuditLogEntry, AuditEventType } from '../lib/auditLogger';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { EmptyState } from './ui/EmptyState';

interface AuditLogModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AuditLogModal: React.FC<AuditLogModalProps> = ({ isOpen, onClose }) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<'ALL' | AuditEventType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const unsub = auditLogger.subscribe((data) => setLogs(data));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsub();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filteredLogs = logs.filter((l) => {
    const matchesFilter = selectedFilter === 'ALL' || l.type === selectedFilter;
    const matchesSearch =
      !searchQuery ||
      l.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.action.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.reason.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const handleExportCSV = () => {
    triggerHaptic('light');
    sound.play('click');
    const csv = auditLogger.exportToCSV();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `sbagent_audit_log_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleClear = () => {
    triggerHaptic('medium');
    sound.play('toggle');
    auditLogger.clearLogs();
  };

  const getBadgeStyle = (type: AuditEventType) => {
    switch (type) {
      case 'AUTONOMOUS_TRADE':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
      case 'HOLD_DECISION':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
      case 'SYMBOL_ROTATION':
        return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
      case 'CIRCUIT_BREAKER':
        return 'bg-rose-500/20 text-rose-400 border-rose-500/30';
      case 'RISK_SHIELD':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      default:
        return 'surface-card text-theme-secondary border-theme';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Structured Autonomous Audit Logs"
    >
      <div
        className="relative w-full max-w-4xl max-h-[88vh] surface-card border border-theme shadow-2xl rounded-2xl flex flex-col text-theme-primary overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-theme flex items-center justify-between surface-elevated gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-cyan-500/15 border border-cyan-500/30 rounded-xl text-cyan-400 shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-theme-primary truncate">
                Structured Autonomous Audit Logs
              </h2>
              <p className="text-xs text-theme-muted truncate">
                Autonomous trades, HOLD reasons, symbol rotations &amp; circuit-breaker events
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCSV}
              className="min-h-[40px] px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-xl text-xs font-bold font-mono flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center surface-muted border border-theme text-theme-secondary hover:text-rose-400 rounded-xl text-xs font-mono transition-all cursor-pointer"
              title="Clear all stored audit logs"
              aria-label="Clear audit logs"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onClose();
              }}
              aria-label="Close Audit Logs"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-theme-secondary hover:text-theme-primary surface-muted border border-theme rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="px-4 py-2.5 surface-muted border-b border-theme flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {(
              [
                'ALL',
                'AUTONOMOUS_TRADE',
                'HOLD_DECISION',
                'SYMBOL_ROTATION',
                'CIRCUIT_BREAKER',
                'RISK_SHIELD',
              ] as const
            ).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setSelectedFilter(f);
                  triggerHaptic('selection');
                }}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-all border cursor-pointer whitespace-nowrap ${
                  selectedFilter === f
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                    : 'surface-card text-theme-muted border-theme hover:text-theme-primary'
                }`}
              >
                {f.replace('_', ' ')}
              </button>
            ))}
          </div>

          <div className="relative min-w-[180px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-theme-muted" />
            <input
              type="text"
              placeholder="Search audit trail..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[38px] surface-card border border-theme rounded-lg pl-8 pr-2.5 py-1 text-xs text-theme-primary placeholder:text-theme-muted focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Logs List */}
        <div className="flex-1 p-4 overflow-y-auto space-y-2">
          {filteredLogs.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No matching audit entries"
              description="Autonomous engine decisions, risk blocks, and rotations appear here during active market evaluation."
            />
          ) : (
            filteredLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 surface-muted border border-theme rounded-xl space-y-1.5 text-xs font-mono"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getBadgeStyle(log.type)}`}>
                      {log.type}
                    </span>
                    <span className="font-bold text-theme-primary">{log.symbol}</span>
                    <span className="text-theme-muted">·</span>
                    <span className="text-theme-secondary">{log.action}</span>
                  </div>
                  <span className="text-[10px] text-theme-muted tabular-nums">{log.timeString}</span>
                </div>

                <div className="text-[11px] text-theme-secondary font-sans leading-relaxed">
                  <span className="font-semibold text-theme-primary">Reason:</span> {log.reason}
                </div>

                {log.agentConsensus && (
                  <div className="flex items-center gap-2 text-[10px] text-purple-400 pt-0.5 tabular-nums">
                    <span>Consensus: {log.agentConsensus}</span>
                    {log.consensusScore !== undefined && (
                      <span>({log.consensusScore}% Agreement)</span>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-3 surface-elevated border-t border-theme text-[11px] text-theme-muted flex items-center justify-between font-mono pb-safe">
          <span className="tabular-nums">{filteredLogs.length} structured events logged</span>
          <span className="text-cyan-400 font-bold">Audit Trail Active</span>
        </div>
      </div>
    </div>
  );
};
