import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileCode2,
  FlaskConical,
  GitCompare,
  History,
  Lock,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  Candle,
  StrategyDiffHunk,
  StrategySimulationMetrics,
  StrategyTypeCategory,
  StrategyVersionHistoryEntry,
  StrategyWorkspaceStatus,
  StrategyWorkspaceValidationReport,
  TradeRecord,
} from '../types/trading';
import {
  buildSbagentPatchPreview,
  DEFAULT_STRATEGIES_MD,
  loadLocalStrategiesDraft,
  loadLocalStrategyHistory,
  runStrategyShadowTest,
  saveLocalStrategiesDraft,
  saveLocalStrategyHistory,
  STRATEGY_CATEGORIES,
  STRATEGY_TYPE_TEMPLATES,
  syncStrategyVersionToFirebase,
  validateStrategyProposal,
  verifyApprovedPatchSafety,
} from '../lib/strategyWorkspaceEngine';
import { sound } from '../lib/soundEngine';
import { triggerHaptic } from '../lib/haptics';
import { telegramNotificationService } from '../lib/telegram/telegramNotificationService';

interface StrategyLaboratoryPanelProps {
  selectedSymbol?: string;
  candles?: Candle[];
  baselineTrades?: TradeRecord[];
  firebaseUid?: string | null;
  onSbagentUpdated?: (nextSbagentMd: string) => void;
}

const STATUS_BADGE_MAP: Record<
  StrategyWorkspaceStatus,
  { label: string; badgeClass: string }
> = {
  PENDING: {
    label: 'PENDING',
    badgeClass: 'bg-slate-700/60 text-slate-300 border-slate-500/40',
  },
  ANALYZING: {
    label: 'ANALYZING',
    badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
  },
  VALIDATED: {
    label: 'VALIDATED',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  REJECTED: {
    label: 'REJECTED',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  },
  NEEDS_REVISION: {
    label: 'NEEDS REVISION',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  SHADOW_TEST: {
    label: 'SHADOW TESTED',
    badgeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
  },
  APPROVED: {
    label: 'APPROVED & APPLIED',
    badgeClass: 'bg-emerald-600/25 text-emerald-200 border-emerald-400/50',
  },
};

export const StrategyLaboratoryPanel: React.FC<StrategyLaboratoryPanelProps> = ({
  selectedSymbol = '1HZ10V',
  candles,
  baselineTrades = [],
  firebaseUid,
  onSbagentUpdated,
}) => {
  const [strategiesMd, setStrategiesMd] = useState<string>(DEFAULT_STRATEGIES_MD);
  const [sbagentMd, setSbagentMd] = useState<string>('');
  const [selectedTemplate, setSelectedTemplate] = useState<StrategyTypeCategory>('trend_following');
  const [status, setStatus] = useState<StrategyWorkspaceStatus>('PENDING');
  const [validationReport, setValidationReport] =
    useState<StrategyWorkspaceValidationReport | null>(null);
  const [simulationMetrics, setSimulationMetrics] =
    useState<StrategySimulationMetrics | null>(null);
  const [history, setHistory] = useState<StrategyVersionHistoryEntry[]>([]);
  const [operatorConfirmed, setOperatorConfirmed] = useState<boolean>(false);
  const [showDiffPreview, setShowDiffPreview] = useState<boolean>(false);
  const [inspectedHistoryId, setInspectedHistoryId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const loadWorkspaceState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/strategy-workspace/state');
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          const loadedDraft =
            typeof data.strategiesMd === 'string' && data.strategiesMd.trim().length > 0
              ? data.strategiesMd
              : loadLocalStrategiesDraft() || DEFAULT_STRATEGIES_MD;
          setStrategiesMd(loadedDraft);
          setSbagentMd(typeof data.sbagentMd === 'string' ? data.sbagentMd : '');
          const serverHistory: StrategyVersionHistoryEntry[] = Array.isArray(data.history)
            ? data.history
            : [];
          const localHistory = loadLocalStrategyHistory();
          const merged = [...serverHistory];
          for (const item of localHistory) {
            if (!merged.some((m) => m.versionId === item.versionId)) {
              merged.push(item);
            }
          }
          setHistory(merged.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
          setLoading(false);
          return;
        }
      }
    } catch {
      // Fallback to localStorage below
    }
    const localDraft = loadLocalStrategiesDraft();
    if (localDraft) setStrategiesMd(localDraft);
    setHistory(loadLocalStrategyHistory());
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadWorkspaceState();
  }, [loadWorkspaceState]);

  const patchPreview = useMemo(() => {
    if (!validationReport || validationReport.status === 'REJECTED' || validationReport.status === 'NEEDS_REVISION') {
      return null;
    }
    return buildSbagentPatchPreview({
      spec: validationReport.parsedSpec,
      currentSbagentMd: sbagentMd,
      simulation: simulationMetrics,
    });
  }, [validationReport, sbagentMd, simulationMetrics]);

  const inspectedHistoryEntry = useMemo(
    () => history.find((h) => h.versionId === inspectedHistoryId) || null,
    [history, inspectedHistoryId]
  );

  const persistHistoryEntry = async (entry: StrategyVersionHistoryEntry) => {
    const next = [entry, ...history.filter((h) => h.versionId !== entry.versionId)].slice(0, 40);
    setHistory(next);
    saveLocalStrategyHistory(next);
    saveLocalStrategiesDraft(strategiesMd);
    try {
      await fetch('/api/strategy-workspace/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategiesMd, historyEntry: entry }),
      });
    } catch {
      // Local backup already saved
    }
    try {
      await syncStrategyVersionToFirebase({ uid: firebaseUid, entry });
    } catch {
      // Non-fatal offline tolerance
    }
  };

  const handleSaveDraft = async () => {
    setBusyAction('save');
    setFeedbackBanner(null);
    triggerHaptic('light');
    sound.play('click');
    saveLocalStrategiesDraft(strategiesMd);
    try {
      const res = await fetch('/api/strategy-workspace/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategiesMd }),
      });
      if (res.ok) {
        setFeedbackBanner({ tone: 'success', text: 'strategies.md draft saved atomically.' });
        sound.play('win');
      } else {
        setFeedbackBanner({ tone: 'info', text: 'Draft saved locally in browser workspace.' });
      }
    } catch {
      setFeedbackBanner({ tone: 'info', text: 'Draft saved locally in browser workspace.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleValidate = async () => {
    setBusyAction('validate');
    setFeedbackBanner(null);
    setOperatorConfirmed(false);
    setStatus('ANALYZING');
    triggerHaptic('light');
    sound.play('click');

    const report = validateStrategyProposal(strategiesMd, sbagentMd);
    setValidationReport(report);
    setStatus(report.status);
    setSimulationMetrics(null);
    setShowDiffPreview(report.status === 'VALIDATED');

    const entry: StrategyVersionHistoryEntry = {
      versionId: `ver_${Date.now()}_${report.parsedSpec.id.slice(0, 20)}`,
      strategyName: report.parsedSpec.name,
      strategyVersion: report.parsedSpec.version,
      category: report.parsedSpec.category,
      status: report.status,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      markdownInput: strategiesMd,
      validationReport: report,
      simulationMetrics: null,
      notes: report.summary,
    };
    await persistHistoryEntry(entry);

    if (report.status === 'REJECTED') {
      sound.play('alert');
      setFeedbackBanner({ tone: 'error', text: report.summary });
      telegramNotificationService.notify({
        eventType: 'STRATEGY_REJECTED',
        category: 'strategyEvolution',
        severity: 'WARNING',
        strategyName: report.parsedSpec.name,
        strategyVersion: report.parsedSpec.version,
        reason: report.summary,
      });
    } else if (report.status === 'NEEDS_REVISION') {
      sound.play('alert');
      setFeedbackBanner({ tone: 'info', text: report.summary });
      telegramNotificationService.notify({
        eventType: 'STRATEGY_REJECTED',
        category: 'strategyEvolution',
        severity: 'INFO',
        strategyName: report.parsedSpec.name,
        strategyVersion: report.parsedSpec.version,
        reason: report.summary,
      });
    } else {
      sound.play('strategy_update');
      setFeedbackBanner({ tone: 'success', text: report.summary });
      telegramNotificationService.notify({
        eventType: 'STRATEGY_ACCEPTED',
        category: 'strategyEvolution',
        severity: 'SUCCESS',
        strategyName: report.parsedSpec.name,
        strategyVersion: report.parsedSpec.version,
        reason: report.summary,
      });
    }
    setBusyAction(null);
  };

  const handleShadowTest = async () => {
    let report = validationReport;
    if (!report) {
      report = validateStrategyProposal(strategiesMd, sbagentMd);
      setValidationReport(report);
    }
    if (report.status === 'REJECTED' || report.status === 'NEEDS_REVISION') {
      setStatus(report.status);
      setFeedbackBanner({
        tone: 'error',
        text: `Fix validation issues first (${report.status}) before running shadow test.`,
      });
      return;
    }

    setBusyAction('shadow');
    triggerHaptic('light');
    sound.play('click');

    const metrics = runStrategyShadowTest({
      spec: report.parsedSpec,
      report,
      candles,
      baselineTrades,
      symbol: selectedSymbol,
    });
    setSimulationMetrics(metrics);
    setStatus('SHADOW_TEST');
    setShowDiffPreview(true);

    const preview = buildSbagentPatchPreview({
      spec: report.parsedSpec,
      currentSbagentMd: sbagentMd,
      simulation: metrics,
    });

    const entry: StrategyVersionHistoryEntry = {
      versionId: `shadow_${Date.now()}_${report.parsedSpec.id.slice(0, 20)}`,
      strategyName: report.parsedSpec.name,
      strategyVersion: report.parsedSpec.version,
      category: report.parsedSpec.category,
      status: 'SHADOW_TEST',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      markdownInput: strategiesMd,
      sbagentBefore: preview.sbagentBefore,
      sbagentAfter: preview.sbagentAfter,
      diffPreview: preview.changedHunksOnly,
      validationReport: report,
      simulationMetrics: metrics,
      notes: `Shadow tested (n=${metrics.sampleSize}, WR ${metrics.winRate}%, PF ${metrics.profitFactor})`,
    };
    await persistHistoryEntry(entry);

    sound.play('strategy_update');
    setFeedbackBanner({
      tone: 'success',
      text: `Shadow test finished (n=${metrics.sampleSize}). Review diff preview and confirm before applying to sbagent.md.`,
    });
    setBusyAction(null);
  };

  const handleApplyToSbagent = async () => {
    if (!validationReport || !patchPreview) return;
    const safety = verifyApprovedPatchSafety({
      report: validationReport,
      sbagentBefore: patchPreview.sbagentBefore,
      sbagentAfter: patchPreview.sbagentAfter,
      operatorConfirmed,
    });
    if (!safety.ok) {
      setFeedbackBanner({ tone: 'error', text: safety.reason || 'Apply verification failed.' });
      sound.play('alert');
      return;
    }

    setBusyAction('apply');
    triggerHaptic('medium');

    const entry: StrategyVersionHistoryEntry = {
      versionId: `applied_${Date.now()}_${validationReport.parsedSpec.id.slice(0, 20)}`,
      strategyName: validationReport.parsedSpec.name,
      strategyVersion: validationReport.parsedSpec.version,
      category: validationReport.parsedSpec.category,
      status: 'APPROVED',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      appliedAt: Date.now(),
      markdownInput: strategiesMd,
      sbagentBefore: patchPreview.sbagentBefore,
      sbagentAfter: patchPreview.sbagentAfter,
      diffPreview: patchPreview.changedHunksOnly,
      validationReport,
      simulationMetrics,
      notes: 'Operator-confirmed integration into sbagent.md',
    };

    try {
      const res = await fetch('/api/strategy-workspace/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategiesMd,
          expectedBefore: patchPreview.sbagentBefore,
          sbagentAfter: patchPreview.sbagentAfter,
          operatorConfirmed: true,
          historyEntry: entry,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedbackBanner({ tone: 'error', text: data.error || 'Failed to apply strategy to sbagent.md.' });
        sound.play('alert');
        setBusyAction(null);
        return;
      }

      setSbagentMd(data.sbagentMd || patchPreview.sbagentAfter);
      if (Array.isArray(data.history)) {
        setHistory(data.history);
        saveLocalStrategyHistory(data.history);
      } else {
        await persistHistoryEntry(entry);
      }
      setStatus('APPROVED');
      setOperatorConfirmed(false);
      onSbagentUpdated?.(data.sbagentMd || patchPreview.sbagentAfter);
      await syncStrategyVersionToFirebase({ uid: firebaseUid, entry });
      sound.play('win');
      triggerHaptic('success');
      setFeedbackBanner({
        tone: 'success',
        text: `"${validationReport.parsedSpec.name}" applied safely to sbagent.md with backup snapshot.`,
      });
      telegramNotificationService.notify({
        eventType: 'STRATEGY_SWITCHED',
        category: 'strategyEvolution',
        severity: 'SUCCESS',
        strategyName: validationReport.parsedSpec.name,
        strategyVersion: validationReport.parsedSpec.version,
        reason: 'Operator confirmed safe patch to sbagent.md.',
        metricsSummary: simulationMetrics
          ? `Shadow n=${simulationMetrics.sampleSize} · WR ${simulationMetrics.winRate}% · PF ${simulationMetrics.profitFactor}`
          : undefined,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error applying strategy.';
      setFeedbackBanner({ tone: 'error', text: msg });
      sound.play('alert');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRollback = async (versionId?: string) => {
    setBusyAction('rollback');
    triggerHaptic('medium');
    try {
      const res = await fetch('/api/strategy-workspace/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedbackBanner({ tone: 'error', text: data.error || 'Rollback failed.' });
        sound.play('alert');
        setBusyAction(null);
        return;
      }
      setSbagentMd(data.sbagentMd);
      if (Array.isArray(data.history)) {
        setHistory(data.history);
        saveLocalStrategyHistory(data.history);
      }
      onSbagentUpdated?.(data.sbagentMd);
      sound.play('strategy_update');
      setFeedbackBanner({ tone: 'success', text: data.message || 'Rolled back sbagent.md safely.' });
      telegramNotificationService.notify({
        eventType: 'STRATEGY_DISABLED_OR_ROLLED_BACK',
        category: 'strategyEvolution',
        severity: 'WARNING',
        strategyVersion: versionId || 'previous_backup',
        reason: data.message || 'Rolled back sbagent.md to previous snapshot.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Rollback error.';
      setFeedbackBanner({ tone: 'error', text: msg });
      sound.play('alert');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReopenDraft = (entry: StrategyVersionHistoryEntry) => {
    setStrategiesMd(entry.markdownInput);
    saveLocalStrategiesDraft(entry.markdownInput);
    setStatus('PENDING');
    setValidationReport(null);
    setSimulationMetrics(null);
    setOperatorConfirmed(false);
    setFeedbackBanner({
      tone: 'info',
      text: `Reopened "${entry.strategyName}" into strategies.md editor for revision.`,
    });
    sound.play('click');
  };

  const handleLoadTemplate = (cat: StrategyTypeCategory) => {
    setSelectedTemplate(cat);
    const tpl = STRATEGY_TYPE_TEMPLATES[cat];
    const next = `# SBAtomic 4.1 — Strategy Input Workspace (\`strategies.md\`)\n\n${tpl}\n`;
    setStrategiesMd(next);
    saveLocalStrategiesDraft(next);
    setStatus('PENDING');
    setValidationReport(null);
    setSimulationMetrics(null);
    setOperatorConfirmed(false);
    setShowDiffPreview(false);
    triggerHaptic('selection');
    sound.play('click');
  };

  const badge = STATUS_BADGE_MAP[status];

  return (
    <div className="space-y-3 text-xs font-sans">
      {/* Header Banner */}
      <div className="surface-muted p-3.5 rounded-xl border border-indigo-500/30 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 shrink-0">
            <FlaskConical className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm text-theme-primary">
                Strategy Laboratory (strategies.md)
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border font-mono font-bold text-[10px] ${badge.badgeClass}`}
              >
                {badge.label}
              </span>
            </div>
            <p className="text-[11px] text-theme-muted">
              Author in strategies.md → SBAgent validates Authority Hierarchy → Shadow Test → Diff Preview → Confirm apply to sbagent.md
            </p>
          </div>
        </div>
      </div>

      {/* Category Template Picker */}
      <div className="surface-muted p-3 rounded-xl border border-theme space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-bold text-[11px] text-theme-primary uppercase tracking-wider">
            Load Strategy Category Template (10 Types)
          </span>
          <span className="text-[10px] font-mono text-theme-muted">/strategies.md</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {STRATEGY_CATEGORIES.map((item) => (
            <button
              key={item.category}
              type="button"
              onClick={() => handleLoadTemplate(item.category)}
              title={item.description}
              className={`min-h-[34px] px-2 py-1 rounded-lg border font-mono text-[10px] text-left truncate transition-all cursor-pointer ${
                selectedTemplate === item.category
                  ? 'bg-indigo-500/20 border-indigo-400 text-indigo-200 font-bold'
                  : 'surface-card border-theme text-theme-muted hover:text-theme-primary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* strategies.md Editor */}
      <div className="surface-muted p-3.5 rounded-xl border border-theme space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <FileCode2 className="w-4 h-4 text-indigo-400" />
            <span className="font-bold text-theme-primary">strategies.md Input Workspace</span>
          </div>
          <span className="text-[10px] font-mono text-theme-muted tabular-nums">
            {strategiesMd.split('\n').length} lines · {strategiesMd.length} chars
          </span>
        </div>

        <textarea
          value={strategiesMd}
          onChange={(e) => {
            setStrategiesMd(e.target.value);
            if (status !== 'PENDING') {
              setStatus('PENDING');
              setOperatorConfirmed(false);
            }
          }}
          disabled={loading}
          rows={11}
          spellCheck={false}
          aria-label="strategies.md input editor"
          className="w-full surface-card border border-theme rounded-xl p-3 font-mono text-[11px] leading-relaxed text-theme-primary focus:outline-none focus:border-indigo-400 resize-y"
          placeholder="# Strategy: ..."
        />

        {/* Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={busyAction !== null}
            className="min-h-[40px] px-3 py-2 rounded-xl surface-card border border-theme hover:border-cyan-500/40 text-theme-primary font-mono font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-cyan-400" />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            onClick={handleValidate}
            disabled={busyAction !== null}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 font-mono font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Validate Strategy</span>
          </button>

          <button
            type="button"
            onClick={handleShadowTest}
            disabled={busyAction !== null || status === 'REJECTED'}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-200 font-mono font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Shadow Test</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDiffPreview((prev) => !prev)}
            disabled={!patchPreview}
            className="min-h-[40px] px-3 py-2 rounded-xl surface-card border border-emerald-500/40 text-emerald-300 font-mono font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>{showDiffPreview ? 'Hide Diff' : 'Preview Diff'}</span>
          </button>
        </div>

        {feedbackBanner && (
          <div
            className={`p-2.5 rounded-lg border font-mono text-[11px] flex items-start gap-2 ${
              feedbackBanner.tone === 'error'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : feedbackBanner.tone === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
            }`}
          >
            {feedbackBanner.tone === 'error' ? (
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : feedbackBanner.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
        )}
      </div>

      {/* Validation & Authority Hierarchy Report */}
      {validationReport && (
        <div className="surface-muted p-3.5 rounded-xl border border-theme space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-bold text-theme-primary flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-cyan-400" />
              SBAgent Validation &amp; Authority Hierarchy Report
            </span>
            <span className="text-[10px] font-mono text-theme-muted">
              Parsed: {validationReport.parsedSpec.name} ({validationReport.parsedSpec.category})
            </span>
          </div>

          {validationReport.authorityViolations.length > 0 && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 space-y-1.5">
              <div className="font-bold text-rose-300 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" />
                Authority Hierarchy Rejections ({validationReport.authorityViolations.length})
              </div>
              {validationReport.authorityViolations.map((v, idx) => (
                <div key={idx} className="text-[11px] text-rose-200 font-mono">
                  • [{v.authorityLayer}] <strong>{v.directive}</strong>: {v.reason}
                </div>
              ))}
            </div>
          )}

          {validationReport.revisionsNeeded.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 space-y-1">
              <div className="font-bold text-amber-300">Revisions Required</div>
              {validationReport.revisionsNeeded.map((r, idx) => (
                <div key={idx} className="text-[11px] text-amber-200">
                  • {r}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {validationReport.checks.map((chk) => (
              <div
                key={chk.code}
                className="p-2 rounded-lg surface-card border border-theme flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-theme-primary text-[11px]">{chk.label}</div>
                  <div className="text-[10px] text-theme-muted truncate" title={chk.detail}>
                    {chk.detail}
                  </div>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded font-mono font-bold text-[9px] shrink-0 ${
                    chk.status === 'PASS'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : chk.status === 'WARN'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {chk.status}
                </span>
              </div>
            ))}
          </div>

          {validationReport.conflicts.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 space-y-1">
              <div className="font-bold text-amber-300">
                Conflict Detection ({validationReport.conflicts.length})
              </div>
              {validationReport.conflicts.map((c) => (
                <div key={c.id} className="text-[11px] text-theme-secondary">
                  • <strong>{c.type}</strong> ({c.existingSection}): {c.summary}{' '}
                  <span className="text-cyan-300">Resolution: {c.resolutionSuggestion}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Shadow Simulation Metrics */}
      {simulationMetrics && (
        <div className="surface-muted p-3.5 rounded-xl border border-indigo-500/35 space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="font-bold text-indigo-300">
              Shadow Simulation vs Baseline ({selectedSymbol})
            </span>
            <span className="text-[10px] font-mono text-theme-muted tabular-nums">
              n={simulationMetrics.sampleSize} candidate · n={simulationMetrics.baselineSampleSize} baseline
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
            <div className="surface-card p-2 rounded-lg border border-theme">
              <div className="text-[10px] text-theme-muted">Win Rate</div>
              <div className="text-sm font-bold text-theme-primary">{simulationMetrics.winRate}%</div>
              <div
                className={`text-[10px] ${
                  simulationMetrics.winRateDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {simulationMetrics.winRateDelta >= 0 ? '+' : ''}
                {simulationMetrics.winRateDelta}% vs {simulationMetrics.baselineWinRate}%
              </div>
            </div>
            <div className="surface-card p-2 rounded-lg border border-theme">
              <div className="text-[10px] text-theme-muted">Expectancy</div>
              <div className="text-sm font-bold text-theme-primary">
                ${simulationMetrics.expectancy.toFixed(2)}
              </div>
              <div className="text-[10px] text-theme-muted">
                base ${simulationMetrics.baselineExpectancy.toFixed(2)}
              </div>
            </div>
            <div className="surface-card p-2 rounded-lg border border-theme">
              <div className="text-[10px] text-theme-muted">Profit Factor</div>
              <div className="text-sm font-bold text-theme-primary">{simulationMetrics.profitFactor}</div>
              <div className="text-[10px] text-theme-muted">
                base {simulationMetrics.baselineProfitFactor}
              </div>
            </div>
            <div className="surface-card p-2 rounded-lg border border-theme">
              <div className="text-[10px] text-theme-muted">Max Drawdown</div>
              <div className="text-sm font-bold text-theme-primary">
                {simulationMetrics.maxDrawdownPercent}%
              </div>
              <div className="text-[10px] text-theme-muted">
                base {simulationMetrics.baselineMaxDrawdownPercent}%
              </div>
            </div>
          </div>

          <div className="p-2 rounded-lg bg-slate-900/70 border border-theme text-[10px] text-amber-200 font-mono">
            {simulationMetrics.uncertaintyNotice}
          </div>
        </div>
      )}

      {/* Diff Preview + Explicit Confirmation Gate */}
      {showDiffPreview && patchPreview && (
        <div className="surface-muted p-3.5 rounded-xl border border-emerald-500/40 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-bold text-emerald-300 flex items-center gap-1.5">
              <GitCompare className="w-4 h-4" />
              Proposed sbagent.md Diff Preview
            </span>
            <span className="text-[10px] font-mono text-theme-muted">
              Atomic write + .sbagent.md.backup preserved
            </span>
          </div>

          <div className="max-h-52 overflow-y-auto surface-card border border-theme rounded-lg p-2 font-mono text-[10px] space-y-0.5">
            {patchPreview.changedHunksOnly.map((hunk: StrategyDiffHunk, idx: number) => (
              <div
                key={idx}
                className={`px-1.5 py-0.5 rounded whitespace-pre-wrap break-all ${
                  hunk.type === 'ADDED'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : hunk.type === 'REMOVED'
                    ? 'bg-rose-500/15 text-rose-300'
                    : 'text-theme-muted'
                }`}
              >
                <span className="inline-block w-8 opacity-60 select-none">
                  {hunk.type === 'ADDED' ? '+' : hunk.type === 'REMOVED' ? '-' : ' '}
                  {hunk.lineNumberAfter ?? hunk.lineNumberBefore ?? ''}
                </span>
                {hunk.text || ' '}
              </div>
            ))}
          </div>

          <label className="flex items-start gap-2 cursor-pointer p-2 rounded-lg surface-card border border-theme">
            <input
              type="checkbox"
              checked={operatorConfirmed}
              onChange={(e) => setOperatorConfirmed(e.target.checked)}
              className="mt-0.5 accent-emerald-500"
            />
            <span className="text-[11px] text-theme-primary">
              I have reviewed the SBAgent validation checks, conflicts, and{' '}
              <code className="font-mono text-cyan-300">sbagent.md</code> diff preview, and confirm incorporating this strategy.
            </span>
          </label>

          <button
            type="button"
            onClick={handleApplyToSbagent}
            disabled={!operatorConfirmed || busyAction !== null}
            className="w-full min-h-[42px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-mono font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{busyAction === 'apply' ? 'Applying Safely...' : 'Confirm & Apply Strategy to sbagent.md'}</span>
          </button>
        </div>
      )}

      {/* Version History & Rollback */}
      <div className="surface-muted p-3.5 rounded-xl border border-theme space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <History className="w-4 h-4 text-cyan-400" />
            <span className="font-bold text-theme-primary">
              Strategy Versions &amp; Rollback ({history.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleRollback()}
            disabled={busyAction !== null}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-mono font-bold text-[10px] flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Rollback Last sbagent.md Backup</span>
          </button>
        </div>

        {history.length === 0 ? (
          <div className="text-[11px] text-theme-muted py-2">
            No validated or applied strategy versions yet. Validate a draft above to record history.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {history.map((item) => {
              const badgeStyle = STATUS_BADGE_MAP[item.status] || STATUS_BADGE_MAP.PENDING;
              return (
                <div
                  key={item.versionId}
                  className="p-2.5 rounded-lg surface-card border border-theme flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-bold text-theme-primary truncate">
                        {item.strategyName} (v{item.strategyVersion})
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border font-mono text-[9px] font-bold ${badgeStyle.badgeClass}`}
                      >
                        {badgeStyle.label}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-theme-muted">
                      {new Date(item.updatedAt).toLocaleString()}
                    </span>
                  </div>

                  {item.notes && (
                    <div className="text-[10px] text-theme-muted">{item.notes}</div>
                  )}

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(item.status === 'REJECTED' || item.status === 'NEEDS_REVISION') && (
                      <button
                        type="button"
                        onClick={() => handleReopenDraft(item)}
                        className="min-h-[30px] px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-mono text-[10px] font-bold cursor-pointer"
                      >
                        Reopen &amp; Edit
                      </button>
                    )}

                    {item.diffPreview && item.diffPreview.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setInspectedHistoryId((prev) =>
                            prev === item.versionId ? null : item.versionId
                          )
                        }
                        className="min-h-[30px] px-2 py-0.5 rounded-md surface-muted border border-theme text-theme-secondary font-mono text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{inspectedHistoryId === item.versionId ? 'Hide Diff' : 'Inspect Diff'}</span>
                      </button>
                    )}

                    {item.status === 'APPROVED' && item.sbagentBefore && (
                      <button
                        type="button"
                        onClick={() => handleRollback(item.versionId)}
                        disabled={busyAction !== null}
                        className="min-h-[30px] px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-300 font-mono text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore Pre-Apply Snapshot</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {inspectedHistoryEntry?.diffPreview && (
          <div className="surface-card border border-theme rounded-lg p-2 font-mono text-[10px] max-h-40 overflow-y-auto space-y-0.5">
            <div className="text-[10px] text-cyan-300 font-bold mb-1">
              Diff Snapshot — {inspectedHistoryEntry.strategyName}
            </div>
            {inspectedHistoryEntry.diffPreview.map((hunk, i) => (
              <div
                key={i}
                className={
                  hunk.type === 'ADDED'
                    ? 'text-emerald-300 bg-emerald-500/10 px-1'
                    : hunk.type === 'REMOVED'
                    ? 'text-rose-300 bg-rose-500/10 px-1'
                    : 'text-theme-muted px-1'
                }
              >
                {hunk.type === 'ADDED' ? '+ ' : hunk.type === 'REMOVED' ? '- ' : '  '}
                {hunk.text}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
