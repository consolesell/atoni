import React, { useState } from 'react';
import {
  Candle,
  TechnicalIndicators,
  MarketRegime,
  DecisionResult,
  AIPredictionResult,
  TradeRecord,
  TradingAgent,
  CoreRiskMetrics,
  PositionSizingMode,
  TrailingStopConfig,
  AutonomyLifecycleState,
  ExecutionModeSetting,
  ACDEResult,
  DurationGovernanceMode,
} from '../types/trading';
import { TradeDurationUnit, SniperConfluenceResult } from '../types/sniper';
import { AutonomyMode, AutonomyPreset, AppliedAutonomySettings } from '../types/autonomy';
import { ChartErrorBoundary } from './ChartErrorBoundary';
import { InteractiveChart } from './InteractiveChart';
import { PositionsDrawer } from './PositionsDrawer';
import { AutonomyCard } from './AutonomyCard';
import { TradeControls } from './TradeControls';
import { AIPredictionCard } from './AIPredictionCard';
import { sound } from '../lib/soundEngine';
import {
  useTerminalLayout,
  TERMINAL_PANEL_REGISTRY,
  TerminalPanelId,
} from '../lib/terminalLayout';
import {
  LayoutGrid,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';

export interface TerminalViewProps {
  // Chart & Feed
  candles: Candle[];
  currentPrice: number;
  indicators: TechnicalIndicators | null;
  granularity: number;
  onGranularityChange: (g: number) => void;
  onRefreshChart: () => void;
  symbol: string;
  decimals: number;
  currency: string;
  isLiveMode: boolean;

  // Predictions & Decisions
  aiPrediction: AIPredictionResult | null;
  isLoadingAI: boolean;
  onRefreshAI: () => void;
  algorithmicDecision: DecisionResult | null;
  regime: MarketRegime;
  agents: TradingAgent[];
  sniperSetup: SniperConfluenceResult | null;

  // Trade Execution & Management
  stake: number;
  onStakeChange: (s: number) => void;
  duration: number;
  durationUnit: TradeDurationUnit;
  onDurationChange: (dur: number, unit?: TradeDurationUnit) => void;
  direction: 'CALL' | 'PUT';
  onDirectionChange: (dir: 'CALL' | 'PUT') => void;
  isExecuting: boolean;
  onExecuteTrade: (
    direction: 'CALL' | 'PUT',
    stake: number,
    duration: number,
    source?: 'MANUAL' | 'AUTO_BOT' | 'SUBAGENT_MD',
    unit?: TradeDurationUnit,
    sniperData?: any,
    customTSL?: TrailingStopConfig
  ) => void;
  openTrades: TradeRecord[];
  closedTrades: TradeRecord[];
  onEarlyExit: (tradeId: string) => void;
  onUpdateOpenContractTakeProfit?: (tradeId: string, takeProfitPercent: number) => void;
  onOpenCritiqueModal: (trade: TradeRecord) => void;

  // Risk & Sizing
  sizingMode: PositionSizingMode;
  onSizingModeChange: (mode: PositionSizingMode) => void;
  coreRiskMetrics: CoreRiskMetrics;
  dynamicStake: number;
  trailingStopConfig: TrailingStopConfig;
  onTrailingStopConfigChange: (cfg: TrailingStopConfig) => void;

  // Sniper
  isSniperTriggerArmed: boolean;
  onToggleSniperTrigger: () => void;

  // Autonomy
  autonomyMode: AutonomyMode;
  lifecycleState?: AutonomyLifecycleState;
  executionMode?: ExecutionModeSetting;
  strategyVersion?: string;
  sbagentAutonomyGrant: boolean;
  autonomyPreset: AutonomyPreset;
  appliedSettings?: AppliedAutonomySettings | null;
  lastError: string[] | string | null;
  onRunAutonomously: () => void;
  onStopAutonomy: (source?: string) => void;
  onConfigureAutonomy: () => void;
  balance: number;
  hasDerivToken?: boolean;
  setIsQuickSettingsOpen: (open: boolean) => void;
  acdeEvaluation?: ACDEResult | null;
  durationGovernanceMode?: DurationGovernanceMode;
}

export const TerminalView: React.FC<TerminalViewProps> = ({
  candles,
  currentPrice,
  indicators,
  granularity,
  onGranularityChange,
  onRefreshChart,
  symbol,
  decimals,
  currency,
  isLiveMode,

  aiPrediction,
  isLoadingAI,
  onRefreshAI,
  algorithmicDecision,
  regime,
  agents,
  sniperSetup,

  stake,
  onStakeChange,
  duration,
  durationUnit,
  onDurationChange,
  direction,
  onDirectionChange,
  isExecuting,
  onExecuteTrade,
  openTrades,
  closedTrades,
  onEarlyExit,
  onUpdateOpenContractTakeProfit,
  onOpenCritiqueModal,

  sizingMode,
  onSizingModeChange,
  coreRiskMetrics,
  dynamicStake,
  trailingStopConfig,
  onTrailingStopConfigChange,

  isSniperTriggerArmed,
  onToggleSniperTrigger,

  autonomyMode,
  lifecycleState,
  executionMode,
  strategyVersion,
  sbagentAutonomyGrant,
  autonomyPreset,
  appliedSettings,
  lastError,
  onRunAutonomously,
  onStopAutonomy,
  onConfigureAutonomy,
  balance,
  hasDerivToken = false,
  setIsQuickSettingsOpen,
  acdeEvaluation = null,
  durationGovernanceMode = 'ADAPTIVE_AUTO',
}) => {
  const {
    layout,
    togglePanelVisibility,
    togglePanelCollapsed,
    movePanel,
    setDensity,
    resetLayout,
  } = useTerminalLayout();
  const [showCustomize, setShowCustomize] = useState(false);

  const isCompact = layout.density === 'compact';
  const gridGap = isCompact ? 'gap-3' : 'gap-4 sm:gap-5';

  // Filter terminal panels managed inside TerminalView
  const leftOrder: TerminalPanelId[] = layout.panelOrder.filter(
    (id) => id === 'positions'
  );
  const rightOrder: TerminalPanelId[] = layout.panelOrder.filter(
    (id) => id === 'autonomy' || id === 'aiPrediction'
  );

  const renderCollapsibleWrapper = (
    id: TerminalPanelId,
    title: string,
    node: React.ReactNode
  ) => {
    if (layout.hiddenPanels.includes(id)) return null;
    const isCollapsed = layout.collapsedPanels.includes(id);

    if (!isCollapsed) return <div key={id}>{node}</div>;

    return (
      <div
        key={id}
        className="surface-card border border-theme rounded-2xl px-4 py-3 flex items-center justify-between"
      >
        <span className="text-xs font-semibold text-theme-primary">{title}</span>
        <button
          type="button"
          onClick={() => togglePanelCollapsed(id)}
          className="min-h-[34px] px-2.5 py-1 rounded-lg surface-muted border border-theme text-xs text-theme-secondary hover:text-theme-primary inline-flex items-center gap-1 cursor-pointer"
        >
          <ChevronDown className="w-3.5 h-3.5" />
          <span>Expand</span>
        </button>
      </div>
    );
  };

  return (
    <div className={`flex flex-col ${gridGap} tab-crossfade-enter`}>
      {/* Deriv Account Connection Notice (Critical — never hideable) */}
      {!hasDerivToken && (
        <div className="flex items-center justify-between gap-2 p-3 surface-card border border-cyan-500/35 rounded-xl text-xs">
          <span className="text-theme-primary">
            Connect your Deriv Demo (VRTC) or Real (CR) account to stream live balance and execute contracts.
          </span>
        </div>
      )}

      {/* Workspace Density & Panel Layout Control Bar */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="text-[11px] font-medium text-theme-muted">
          Terminal Workspace · {isCompact ? 'Compact' : 'Comfortable'}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex items-center surface-card border border-theme rounded-lg p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setDensity('comfortable')}
              className={`min-h-[30px] px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                !isCompact
                  ? 'surface-elevated text-theme-primary font-semibold'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              Comfortable
            </button>
            <button
              type="button"
              onClick={() => setDensity('compact')}
              className={`min-h-[30px] px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                isCompact
                  ? 'surface-elevated text-theme-primary font-semibold'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              Compact
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowCustomize((v) => !v)}
            className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              showCustomize
                ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-400'
                : 'surface-card border-theme text-theme-secondary hover:text-theme-primary'
            }`}
            aria-expanded={showCustomize}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Customize</span>
          </button>
        </div>
      </div>

      {/* Expandable Layout Customization Panel */}
      {showCustomize && (
        <div className="surface-card border border-theme rounded-2xl p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-theme">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
              <span className="font-bold text-theme-primary">Customize Terminal Panels</span>
            </div>
            <button
              type="button"
              onClick={resetLayout}
              className="min-h-[32px] px-2.5 py-1 rounded-lg surface-muted border border-theme text-[11px] font-semibold text-theme-secondary hover:text-theme-primary inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Layout</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {layout.panelOrder
              .filter((id) => id === 'positions' || id === 'autonomy' || id === 'aiPrediction')
              .map((panelId, idx, arr) => {
                const meta = TERMINAL_PANEL_REGISTRY.find((p) => p.id === panelId);
                if (!meta) return null;
                const isHidden = layout.hiddenPanels.includes(panelId);
                const isCollapsed = layout.collapsedPanels.includes(panelId);
                return (
                  <div
                    key={panelId}
                    className="p-2.5 rounded-xl surface-muted border border-theme flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-theme-primary truncate">{meta.label}</div>
                      <div className="text-[10px] text-theme-muted truncate">{meta.description}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => movePanel(panelId, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded-md surface-card border border-theme text-theme-secondary disabled:opacity-30 cursor-pointer"
                        aria-label={`Move ${meta.label} up`}
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => movePanel(panelId, 1)}
                        disabled={idx === arr.length - 1}
                        className="p-1.5 rounded-md surface-card border border-theme text-theme-secondary disabled:opacity-30 cursor-pointer"
                        aria-label={`Move ${meta.label} down`}
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePanelCollapsed(panelId)}
                        className="p-1.5 rounded-md surface-card border border-theme text-theme-secondary cursor-pointer"
                        title={isCollapsed ? 'Expand panel' : 'Collapse panel'}
                        aria-label={isCollapsed ? `Expand ${meta.label}` : `Collapse ${meta.label}`}
                      >
                        {isCollapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
                      </button>
                      {!meta.critical && (
                        <button
                          type="button"
                          onClick={() => togglePanelVisibility(panelId)}
                          className={`p-1.5 rounded-md border cursor-pointer ${
                            isHidden
                              ? 'surface-card border-theme text-theme-muted'
                              : 'bg-cyan-500/15 border-cyan-500/40 text-cyan-400'
                          }`}
                          title={isHidden ? 'Show panel' : 'Hide panel'}
                          aria-label={isHidden ? `Show ${meta.label}` : `Hide ${meta.label}`}
                        >
                          {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Main Grid Viewport (Chart & Trade Execution prioritized at top) */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 ${gridGap}`}>
        {/* Left Column: Interactive Canvas Chart & Positions Drawer */}
        <div className={`lg:col-span-8 flex flex-col ${gridGap}`}>
          <ChartErrorBoundary
            fallbackSymbol={symbol}
            onReset={() => {
              onRefreshChart();
              onRefreshAI();
            }}
          >
            <InteractiveChart
              candles={candles}
              currentPrice={currentPrice}
              openTrades={openTrades}
              closedTrades={closedTrades}
              indicators={indicators}
              granularity={granularity}
              onGranularityChange={onGranularityChange}
              onRefresh={() => {
                onRefreshChart();
                onRefreshAI();
              }}
              symbol={symbol}
              aiPrediction={aiPrediction}
              onExecuteTrade={(dir) =>
                onExecuteTrade(dir, stake, duration, 'MANUAL', durationUnit, undefined, trailingStopConfig)
              }
              stake={stake}
              onStakeChange={onStakeChange}
              isExecuting={isExecuting}
              currency={currency}
              algorithmicDecision={algorithmicDecision}
              regime={regime}
              agents={agents}
              sniperSetup={sniperSetup}
              onOpenQuickSettings={() => setIsQuickSettingsOpen(true)}
            />
          </ChartErrorBoundary>

          {leftOrder.map((id) =>
            id === 'positions'
              ? renderCollapsibleWrapper(
                  'positions',
                  'Positions & Execution History',
                  <PositionsDrawer
                    openTrades={openTrades}
                    closedTrades={closedTrades}
                    currentPrice={currentPrice}
                    onEarlyExit={onEarlyExit}
                    onUpdateOpenContractTakeProfit={onUpdateOpenContractTakeProfit}
                    onOpenCritiqueModal={onOpenCritiqueModal}
                    decimals={decimals}
                    currency={currency}
                    balance={balance}
                  />
                )
              : null
          )}
        </div>

        {/* Right Column: Trade Controls first, then customizable Autonomy & AI Synthesis */}
        <div className={`lg:col-span-4 flex flex-col ${gridGap}`}>
          <TradeControls
            stake={stake}
            onStakeChange={onStakeChange}
            duration={duration}
            durationUnit={durationUnit}
            onDurationChange={onDurationChange}
            direction={direction}
            onDirectionChange={onDirectionChange}
            onExecuteTrade={(customTSL) =>
              onExecuteTrade(
                direction,
                stake,
                duration,
                'MANUAL',
                durationUnit,
                undefined,
                customTSL ?? trailingStopConfig
              )
            }
            isExecuting={isExecuting}
            aiPrediction={aiPrediction}
            algorithmicDecision={algorithmicDecision}
            currency={currency}
            isLiveMode={isLiveMode}
            sizingMode={sizingMode}
            onSizingModeChange={onSizingModeChange}
            riskMetrics={coreRiskMetrics}
            recommendedKellyStake={dynamicStake}
            sniperSetup={sniperSetup}
            currentPrice={currentPrice}
            trailingStopConfig={trailingStopConfig}
            onTrailingStopConfigChange={onTrailingStopConfigChange}
            onOpenQuickSettings={() => setIsQuickSettingsOpen(true)}
            onExecuteSniperTrade={(dir, s, dur, unit, sniperTSL) => {
              onExecuteTrade(
                dir,
                s,
                dur,
                'MANUAL',
                unit,
                {
                  isSniperTrade: true,
                  confluenceScore: sniperSetup?.score || 85,
                  entryTarget: sniperSetup?.optimalEntryPrice || currentPrice,
                  takeProfitTarget: sniperSetup?.takeProfitPrice,
                  stopLossTarget: sniperSetup?.stopLossPrice,
                },
                sniperTSL ?? trailingStopConfig
              );
            }}
            isSniperTriggerArmed={isSniperTriggerArmed}
            onToggleSniperTrigger={() => {
              onToggleSniperTrigger();
              sound.play('toggle');
            }}
            acdeEvaluation={acdeEvaluation}
            durationGovernanceMode={durationGovernanceMode}
          />

          {rightOrder.map((panelId) => {
            if (panelId === 'autonomy') {
              return renderCollapsibleWrapper(
                'autonomy',
                'Autonomy & Safeguards',
                <AutonomyCard
                  autonomyMode={autonomyMode}
                  lifecycleState={lifecycleState}
                  executionMode={executionMode}
                  strategyVersion={strategyVersion}
                  sbagentAutonomyGrant={sbagentAutonomyGrant}
                  autonomyPreset={autonomyPreset}
                  appliedSettings={appliedSettings}
                  lastError={lastError}
                  onRunAutonomously={onRunAutonomously}
                  onStopAutonomy={onStopAutonomy}
                  onConfigure={onConfigureAutonomy}
                  currentSymbol={symbol}
                  balance={balance}
                />
              );
            }
            if (panelId === 'aiPrediction') {
              return renderCollapsibleWrapper(
                'aiPrediction',
                'AI Market Synthesis',
                <AIPredictionCard
                  prediction={aiPrediction}
                  isLoading={isLoadingAI}
                  onRefresh={onRefreshAI}
                  symbol={symbol}
                />
              );
            }
            return null;
          })}
        </div>
      </div>
    </div>
  );
};
