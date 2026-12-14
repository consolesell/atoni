import {
  DEFAULT_ASIRE_POLICY,
  DEFAULT_TERMINAL_SETTINGS,
  TerminalSettings,
} from '../types/settings';
import {
  DEFAULT_TERMINAL_CONFIG,
  TerminalConfig,
  validateTerminalConfig,
} from '../config/terminalConfig';
import {
  AutonomyPreset,
  DEFAULT_SBAGENT_PRESET,
} from '../types/autonomy';
import {
  ASIREPolicyConfig,
  DurationGovernancePolicy,
  EarlyExitPolicyConfig,
  ExecutionModeSetting,
  PositionSizingMode,
} from '../types/trading';
import { sanitizeForPersistence } from './securitySanitizer';
import { calculateDynamicStake } from './riskEngine';
import {
  acde,
  DEFAULT_DURATION_GOVERNANCE,
  STRICT_DEFAULT_DURATION_MINUTES,
  STRICT_MAX_DURATION_MINUTES,
  STRICT_MAX_DURATION_SECONDS,
  STRICT_MIN_DURATION_MINUTES,
  STRICT_MIN_DURATION_SECONDS,
} from './adaptiveDurationEngine';

const UNIFIED_CONFIG_STORAGE_KEY = 'sbatomic_unified_config_v1';
const LEGACY_SETTINGS_KEY = 'terminal_settings_v4';
const LEGACY_ZUSTAND_CONFIG_KEY = 'sbatomic_terminal_config_v4';
const LEGACY_AUTONOMY_PRESET_KEY = 'sbagent_autonomy_preset_v1';

export const TRAILING_POLICY_VERSION = 'v1.0';
export const DEFAULT_TAKE_PROFIT_PERCENT = 40;
export const MIN_TAKE_PROFIT_PERCENT = 5;
export const MAX_TAKE_PROFIT_PERCENT = 500;
export const DEFAULT_TRAILING_ACTIVATION_PERCENT = 15;
export const DEFAULT_TRAILING_DISTANCE_PERCENT = 10;
export const DEFAULT_MIN_LOCKED_PROFIT_PERCENT = 5;

export const DEFAULT_EARLY_EXIT_POLICY: EarlyExitPolicyConfig = {
  enabled: true,
  autoExecute: true,
  profitTargetEnabled: true,
  profitTargetPercent: DEFAULT_TAKE_PROFIT_PERCENT,
  takeProfitPercent: DEFAULT_TAKE_PROFIT_PERCENT,
  minTakeProfitPercent: MIN_TAKE_PROFIT_PERCENT,
  maxTakeProfitPercent: MAX_TAKE_PROFIT_PERCENT,
  profitTrailingEnabled: true,
  trailingActivationPercent: DEFAULT_TRAILING_ACTIVATION_PERCENT,
  trailingDistancePercent: DEFAULT_TRAILING_DISTANCE_PERCENT,
  minimumLockedProfitPercent: DEFAULT_MIN_LOCKED_PROFIT_PERCENT,
  trailingPolicyVersion: TRAILING_POLICY_VERSION,
  profitProtectionEnabled: false,
  profitLockTriggerPercent: DEFAULT_TAKE_PROFIT_PERCENT,
  profitProtectionDrawdownPercent: 0,
  trailingStopEnabled: false,
  reversalExitEnabled: false,
  reversalConfidenceThreshold: 72,
  signalDeteriorationEnabled: false,
  maxLossExitEnabled: false,
  maxLossPercent: 50,
  timeDecayExitEnabled: false,
  minRemainingSeconds: 20,
  strategyOverrides: {},
};

export interface UnifiedConfigurationSnapshot {
  version: number;
  revision: number;
  migratedFromLegacy: boolean;
  executionMode: ExecutionModeSetting;
  activeStrategyVersion: string;
  general: TerminalSettings['general'];
  risk: {
    sizingMode: PositionSizingMode;
    fixedStake: number;
    maxStakePercent: number;
    minStake: number;
    maxDailyLoss: number;
    maxDailyTrades: number;
    maxConsecutiveLosses: number;
    maxSessionDrawdownPercent: number;
    maxOpenExposure: number;
    maxConcurrentContracts: number;
    strictDurationCompliance: boolean;
  };
  consensus: TerminalConfig['consensus'] & {
    aiDirectionMatchRequired: boolean;
  };
  market: TerminalConfig['market'] & {
    indicators: TerminalSettings['indicators'];
  };
  autonomy: {
    allowedSymbols: string[];
    autonomousSymbolChange: boolean;
    rotationCooldownSeconds: number;
    consecutiveLossRotationTrigger: number;
    minWinRateForPromotion: number;
    strategyProfile: string;
    autoPromoteSafeEvolution: boolean;
  };
  earlyExit: EarlyExitPolicyConfig;
  durationGovernance: DurationGovernancePolicy;
  asire: ASIREPolicyConfig;
  trailingStop: TerminalSettings['trailingStop'];
  updatedAt: number;
}

export interface SmallBalanceStakeCheck {
  allowed: boolean;
  requestedStake: number;
  effectiveStake: number;
  sizingMode: PositionSizingMode;
  balance: number;
  maxStakeCap: number;
  minStakeFloor: number;
  reason: string;
  blockingSetting?: string;
}

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export class ConfigurationManager {
  private snapshot: UnifiedConfigurationSnapshot;
  private listeners: Set<(snapshot: UnifiedConfigurationSnapshot) => void> = new Set();
  private storage: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
    this.storage = getSafeStorage(storage);
    this.snapshot = this.loadAndMigrate();
  }

  private createDefaultSnapshot(): UnifiedConfigurationSnapshot {
    return {
      version: 1,
      revision: 1,
      migratedFromLegacy: false,
      executionMode: 'SUPERVISED_AUTO',
      activeStrategyVersion: 'v4.1.0-baseline',
      general: { ...DEFAULT_TERMINAL_SETTINGS.general },
      risk: {
        sizingMode: DEFAULT_TERMINAL_SETTINGS.risk.sizingMode,
        fixedStake: DEFAULT_TERMINAL_SETTINGS.general.defaultStake,
        maxStakePercent: DEFAULT_TERMINAL_SETTINGS.risk.maxStakePercent ?? 0.05,
        minStake: Math.max(0.35, DEFAULT_TERMINAL_SETTINGS.risk.minStake ?? 0.35),
        maxDailyLoss: DEFAULT_TERMINAL_SETTINGS.risk.maxDailyLoss,
        maxDailyTrades: DEFAULT_TERMINAL_SETTINGS.risk.maxDailyTrades,
        maxConsecutiveLosses: DEFAULT_TERMINAL_SETTINGS.risk.maxConsecutiveLosses,
        maxSessionDrawdownPercent:
          DEFAULT_TERMINAL_SETTINGS.risk.maxSessionDrawdownPercent ??
          DEFAULT_TERMINAL_CONFIG.risk.maxSessionDrawdownPercent,
        maxOpenExposure: DEFAULT_TERMINAL_SETTINGS.risk.maxOpenExposure ?? 25,
        maxConcurrentContracts:
          DEFAULT_TERMINAL_SETTINGS.risk.maxConcurrentContracts ??
          DEFAULT_TERMINAL_CONFIG.risk.maxConcurrentPositions,
        strictDurationCompliance: DEFAULT_TERMINAL_SETTINGS.risk.strictDurationCompliance,
      },
      consensus: {
        ...DEFAULT_TERMINAL_CONFIG.consensus,
        minConfidence: DEFAULT_TERMINAL_SETTINGS.ai.minConfidence,
        aiDirectionMatchRequired: DEFAULT_TERMINAL_SETTINGS.ai.aiDirectionMatchRequired,
      },
      market: {
        ...DEFAULT_TERMINAL_CONFIG.market,
        indicators: { ...DEFAULT_TERMINAL_SETTINGS.indicators },
      },
      autonomy: {
        allowedSymbols: [...DEFAULT_TERMINAL_CONFIG.autonomy.allowedSymbols],
        autonomousSymbolChange: DEFAULT_TERMINAL_SETTINGS.ai.autonomousSymbolChange,
        rotationCooldownSeconds: DEFAULT_TERMINAL_SETTINGS.ai.rotationCooldownSeconds,
        consecutiveLossRotationTrigger:
          DEFAULT_TERMINAL_CONFIG.autonomy.consecutiveLossRotationTrigger,
        minWinRateForPromotion: DEFAULT_TERMINAL_CONFIG.autonomy.minWinRateForPromotion,
        strategyProfile: DEFAULT_SBAGENT_PRESET.strategyProfile,
        autoPromoteSafeEvolution: false,
      },
      earlyExit: { ...DEFAULT_EARLY_EXIT_POLICY },
      durationGovernance: structuredClone(DEFAULT_DURATION_GOVERNANCE),
      asire: {
        ...DEFAULT_ASIRE_POLICY,
        weights: { ...DEFAULT_ASIRE_POLICY.weights },
      },
      trailingStop: { ...DEFAULT_TERMINAL_SETTINGS.trailingStop },
      updatedAt: Date.now(),
    };
  }

  private safeReadJson(key: string): any {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  public loadAndMigrate(): UnifiedConfigurationSnapshot {
    const base = this.createDefaultSnapshot();
    const unified = this.safeReadJson(UNIFIED_CONFIG_STORAGE_KEY);
    if (unified && typeof unified === 'object') {
      return this.normalizeSnapshot({ ...base, ...unified });
    }

    const legacySettings = this.safeReadJson(LEGACY_SETTINGS_KEY) as Partial<TerminalSettings> | null;
    const legacyConfigRaw = this.safeReadJson(LEGACY_ZUSTAND_CONFIG_KEY);
    const legacyPreset = this.safeReadJson(LEGACY_AUTONOMY_PRESET_KEY) as Partial<AutonomyPreset> | null;
    const hasLegacy = Boolean(legacySettings || legacyConfigRaw || legacyPreset);

    if (!hasLegacy) {
      return base;
    }

    const legacyConfig = legacyConfigRaw ? validateTerminalConfig(legacyConfigRaw) : DEFAULT_TERMINAL_CONFIG;

    const merged: UnifiedConfigurationSnapshot = {
      ...base,
      migratedFromLegacy: true,
      executionMode: legacySettings?.executionMode ?? base.executionMode,
      general: {
        ...base.general,
        ...(legacySettings?.general || {}),
      },
      risk: {
        ...base.risk,
        sizingMode: legacySettings?.risk?.sizingMode ?? base.risk.sizingMode,
        fixedStake: legacySettings?.general?.defaultStake ?? base.risk.fixedStake,
        maxStakePercent:
          legacySettings?.risk?.maxStakePercent ??
          legacyConfig.risk.maxPortfolioExposurePercent ??
          base.risk.maxStakePercent,
        minStake: Math.max(0.35, legacySettings?.risk?.minStake ?? base.risk.minStake),
        maxDailyLoss: legacySettings?.risk?.maxDailyLoss ?? legacyConfig.risk.maxDailyLossUSD,
        maxDailyTrades: legacySettings?.risk?.maxDailyTrades ?? legacyConfig.risk.maxDailyTrades,
        maxConsecutiveLosses:
          legacySettings?.risk?.maxConsecutiveLosses ??
          legacyPreset?.risk?.maxConsecutiveLosses ??
          legacyConfig.risk.maxConsecutiveLosses,
        maxSessionDrawdownPercent:
          legacySettings?.risk?.maxSessionDrawdownPercent ??
          legacyPreset?.risk?.sessionDrawdownCap ??
          legacyConfig.risk.maxSessionDrawdownPercent,
        maxOpenExposure:
          legacySettings?.risk?.maxOpenExposure ??
          legacyPreset?.risk?.maxExposure ??
          base.risk.maxOpenExposure,
        maxConcurrentContracts:
          legacySettings?.risk?.maxConcurrentContracts ?? legacyConfig.risk.maxConcurrentPositions,
        strictDurationCompliance:
          legacySettings?.risk?.strictDurationCompliance ?? base.risk.strictDurationCompliance,
      },
      consensus: {
        ...base.consensus,
        ...legacyConfig.consensus,
        minConfidence: legacySettings?.ai?.minConfidence ?? legacyConfig.consensus.minConfidence,
        aiDirectionMatchRequired:
          legacySettings?.ai?.aiDirectionMatchRequired ?? base.consensus.aiDirectionMatchRequired,
      },
      market: {
        ...base.market,
        ...legacyConfig.market,
        indicators: {
          ...base.market.indicators,
          ...(legacySettings?.indicators || {}),
        },
      },
      autonomy: {
        ...base.autonomy,
        allowedSymbols:
          legacyPreset?.allowedSymbols?.length
            ? [...legacyPreset.allowedSymbols]
            : [...legacyConfig.autonomy.allowedSymbols],
        autonomousSymbolChange:
          legacySettings?.ai?.autonomousSymbolChange ?? base.autonomy.autonomousSymbolChange,
        rotationCooldownSeconds:
          legacySettings?.ai?.rotationCooldownSeconds ??
          legacyPreset?.rotationCooldownSeconds ??
          legacyConfig.autonomy.rotationCooldownSec,
        strategyProfile: legacyPreset?.strategyProfile ?? base.autonomy.strategyProfile,
      },
      earlyExit: {
        ...base.earlyExit,
        ...(legacySettings?.earlyExit || {}),
      },
      durationGovernance: {
        ...base.durationGovernance,
        ...(legacySettings?.durationGovernance || {}),
      },
      asire: {
        ...base.asire,
        ...(legacySettings?.asire || {}),
        weights: {
          ...base.asire.weights,
          ...(legacySettings?.asire?.weights || {}),
        },
        cooldownSeconds:
          legacySettings?.asire?.cooldownSeconds ??
          legacySettings?.ai?.rotationCooldownSeconds ??
          legacyPreset?.rotationCooldownSeconds ??
          base.asire.cooldownSeconds,
      },
      trailingStop: {
        ...base.trailingStop,
        ...(legacySettings?.trailingStop || {}),
      },
      updatedAt: Date.now(),
    };

    const normalized = this.normalizeSnapshot(merged);
    this.persist(normalized);
    return normalized;
  }

  private normalizeSnapshot(raw: UnifiedConfigurationSnapshot): UnifiedConfigurationSnapshot {
    const clamp = (val: number, min: number, max: number) =>
      Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : min;
    const rawDefaultDur = Number(raw.general?.defaultDuration);
    const normalizedDefaultDur =
      Number.isInteger(rawDefaultDur) &&
      rawDefaultDur >= STRICT_MIN_DURATION_MINUTES &&
      rawDefaultDur <= STRICT_MAX_DURATION_MINUTES
        ? rawDefaultDur
        : STRICT_DEFAULT_DURATION_MINUTES;

    return {
      ...raw,
      general: {
        ...raw.general,
        defaultDuration: normalizedDefaultDur,
        defaultDurationUnit: 'minutes',
      },
      risk: {
        ...raw.risk,
        fixedStake: clamp(raw.risk.fixedStake, 0.35, 10000),
        maxStakePercent: clamp(raw.risk.maxStakePercent, 0.01, 0.5),
        minStake: clamp(raw.risk.minStake, 0.35, 1000),
        maxDailyLoss: clamp(raw.risk.maxDailyLoss, 0.5, 50000),
        maxDailyTrades: Math.round(clamp(raw.risk.maxDailyTrades, 1, 1000)),
        maxConsecutiveLosses: Math.round(clamp(raw.risk.maxConsecutiveLosses, 1, 20)),
        maxSessionDrawdownPercent: clamp(raw.risk.maxSessionDrawdownPercent, 1, 50),
        maxOpenExposure: clamp(raw.risk.maxOpenExposure, 0.35, 50000),
        maxConcurrentContracts: Math.round(clamp(raw.risk.maxConcurrentContracts, 1, 20)),
        strictDurationCompliance: true,
      },
      consensus: {
        ...raw.consensus,
        minConfidence: clamp(raw.consensus.minConfidence, 0.2, 0.95),
        agreementRatioRequired: clamp(raw.consensus.agreementRatioRequired, 0.4, 1.0),
      },
      earlyExit: (() => {
        const incoming = raw.earlyExit as Partial<EarlyExitPolicyConfig> | undefined;
        const minTp = clamp(incoming?.minTakeProfitPercent ?? MIN_TAKE_PROFIT_PERCENT, 1, 50);
        const maxTp = clamp(incoming?.maxTakeProfitPercent ?? MAX_TAKE_PROFIT_PERCENT, minTp, 1000);
        const rawTp = incoming?.takeProfitPercent ?? incoming?.profitTargetPercent ?? DEFAULT_TAKE_PROFIT_PERCENT;
        const tp = Number(clamp(Number(rawTp), minTp, maxTp).toFixed(2));
        const hasModernTrailingPolicy = Boolean(incoming?.trailingPolicyVersion);
        const profitTrailingEnabled =
          hasModernTrailingPolicy && typeof incoming?.profitTrailingEnabled === 'boolean'
            ? incoming.profitTrailingEnabled
            : true;
        const trailingActivationPercent = Number(
          clamp(incoming?.trailingActivationPercent ?? DEFAULT_TRAILING_ACTIVATION_PERCENT, 2, Math.max(2, tp - 1)).toFixed(2)
        );
        const trailingDistancePercent = Number(
          clamp(incoming?.trailingDistancePercent ?? DEFAULT_TRAILING_DISTANCE_PERCENT, 1, 100).toFixed(2)
        );
        const minimumLockedProfitPercent = Number(
          clamp(
            incoming?.minimumLockedProfitPercent ?? DEFAULT_MIN_LOCKED_PROFIT_PERCENT,
            1,
            Math.max(1, trailingActivationPercent - 0.5)
          ).toFixed(2)
        );
        return {
          ...DEFAULT_EARLY_EXIT_POLICY,
          enabled: incoming?.enabled ?? true,
          autoExecute: incoming?.autoExecute ?? true,
          profitTargetEnabled: incoming?.profitTargetEnabled ?? true,
          profitTargetPercent: tp,
          takeProfitPercent: tp,
          minTakeProfitPercent: minTp,
          maxTakeProfitPercent: maxTp,
          profitTrailingEnabled,
          trailingActivationPercent,
          trailingDistancePercent,
          minimumLockedProfitPercent,
          trailingPolicyVersion: TRAILING_POLICY_VERSION,
          profitProtectionEnabled: false,
          profitLockTriggerPercent: tp,
          profitProtectionDrawdownPercent: 0,
          trailingStopEnabled: false,
          reversalExitEnabled: false,
          signalDeteriorationEnabled: false,
          maxLossExitEnabled: false,
          timeDecayExitEnabled: false,
          strategyOverrides: {},
        };
      })(),
      trailingStop: {
        ...raw.trailingStop,
        enabled: false,
        profitLockEnabled: false,
        profitLockThresholdPercent: Number(
          clamp(
            raw.earlyExit?.takeProfitPercent ?? raw.earlyExit?.profitTargetPercent ?? DEFAULT_TAKE_PROFIT_PERCENT,
            MIN_TAKE_PROFIT_PERCENT,
            MAX_TAKE_PROFIT_PERCENT
          ).toFixed(2)
        ),
        profitLockSecuredPercent: 0,
      },
      durationGovernance: {
        ...DEFAULT_DURATION_GOVERNANCE,
        ...(raw.durationGovernance || {}),
        globalMinSeconds: Math.round(
          clamp(
            raw.durationGovernance?.globalMinSeconds ?? STRICT_MIN_DURATION_SECONDS,
            STRICT_MIN_DURATION_SECONDS,
            STRICT_MAX_DURATION_SECONDS
          )
        ),
        globalMaxSeconds: Math.round(
          clamp(
            raw.durationGovernance?.globalMaxSeconds ?? STRICT_MAX_DURATION_SECONDS,
            STRICT_MIN_DURATION_SECONDS,
            STRICT_MAX_DURATION_SECONDS
          )
        ),
        globalMinTicks: 0,
        globalMaxTicks: 0,
        allowedUnits: ['minutes'],
        fallbackBehavior: 'HOLD',
        confidenceThreshold: Math.round(clamp(raw.durationGovernance?.confidenceThreshold ?? 50, 20, 95)),
      },
      asire: {
        ...DEFAULT_ASIRE_POLICY,
        ...(raw.asire || {}),
        cooldownSeconds: Math.round(clamp(raw.asire?.cooldownSeconds ?? 60, 10, 600)),
        minScoreImprovement: clamp(raw.asire?.minScoreImprovement ?? 10, 2, 40),
        confirmationEvaluations: Math.round(clamp(raw.asire?.confirmationEvaluations ?? 2, 1, 6)),
        minDataQualityThreshold: clamp(raw.asire?.minDataQualityThreshold ?? 0.45, 0.15, 0.95),
        maxRotationsPerSession: Math.round(clamp(raw.asire?.maxRotationsPerSession ?? 8, 1, 50)),
        repeatedFailureCooldownSeconds: Math.round(
          clamp(raw.asire?.repeatedFailureCooldownSeconds ?? 300, 30, 3600)
        ),
        quarantineFailureThreshold: Math.round(
          clamp(raw.asire?.quarantineFailureThreshold ?? 3, 2, 10)
        ),
        quarantineDurationMs: Math.round(
          clamp(raw.asire?.quarantineDurationMs ?? 300_000, 30_000, 3_600_000)
        ),
        maxDataAgeMs: Math.round(clamp(raw.asire?.maxDataAgeMs ?? 120_000, 10_000, 600_000)),
        minCorrelationSamples: Math.round(clamp(raw.asire?.minCorrelationSamples ?? 15, 5, 100)),
        minHistoricalSamplesForTrust: Math.round(
          clamp(raw.asire?.minHistoricalSamplesForTrust ?? 5, 2, 50)
        ),
        weights: {
          ...DEFAULT_ASIRE_POLICY.weights,
          ...(raw.asire?.weights || {}),
        },
      },
    };
  }

  public getSnapshot(): UnifiedConfigurationSnapshot {
    return this.snapshot;
  }

  public getRevision(): number {
    return this.snapshot.revision;
  }

  public update(
    updater: (prev: UnifiedConfigurationSnapshot) => Partial<UnifiedConfigurationSnapshot>,
    bumpRevision = true
  ): UnifiedConfigurationSnapshot {
    const patch = updater(this.snapshot);
    const next = this.normalizeSnapshot({
      ...this.snapshot,
      ...patch,
      general: { ...this.snapshot.general, ...(patch.general || {}) },
      risk: { ...this.snapshot.risk, ...(patch.risk || {}) },
      consensus: { ...this.snapshot.consensus, ...(patch.consensus || {}) },
      market: {
        ...this.snapshot.market,
        ...(patch.market || {}),
        indicators: {
          ...this.snapshot.market.indicators,
          ...(patch.market?.indicators || {}),
        },
      },
      autonomy: { ...this.snapshot.autonomy, ...(patch.autonomy || {}) },
      earlyExit: { ...this.snapshot.earlyExit, ...(patch.earlyExit || {}) },
      durationGovernance: {
        ...this.snapshot.durationGovernance,
        ...(patch.durationGovernance || {}),
      },
      asire: {
        ...this.snapshot.asire,
        ...(patch.asire || {}),
        weights: {
          ...this.snapshot.asire.weights,
          ...(patch.asire?.weights || {}),
        },
      },
      trailingStop: { ...this.snapshot.trailingStop, ...(patch.trailingStop || {}) },
      revision: bumpRevision ? this.snapshot.revision + 1 : this.snapshot.revision,
      updatedAt: Date.now(),
    });
    this.snapshot = next;
    this.persist(next);
    this.notify();
    return next;
  }

  public syncFromTerminalSettings(settings: TerminalSettings): UnifiedConfigurationSnapshot {
    return this.update((prev) => ({
      executionMode: settings.executionMode ?? prev.executionMode,
      general: { ...settings.general },
      risk: {
        ...prev.risk,
        sizingMode: settings.risk.sizingMode,
        fixedStake: settings.general.defaultStake,
        maxStakePercent: settings.risk.maxStakePercent ?? prev.risk.maxStakePercent,
        minStake: Math.max(0.35, settings.risk.minStake ?? prev.risk.minStake),
        maxDailyLoss: settings.risk.maxDailyLoss,
        maxDailyTrades: settings.risk.maxDailyTrades,
        maxConsecutiveLosses: settings.risk.maxConsecutiveLosses,
        maxSessionDrawdownPercent:
          settings.risk.maxSessionDrawdownPercent ?? prev.risk.maxSessionDrawdownPercent,
        maxOpenExposure: settings.risk.maxOpenExposure ?? prev.risk.maxOpenExposure,
        maxConcurrentContracts:
          settings.risk.maxConcurrentContracts ?? prev.risk.maxConcurrentContracts,
        strictDurationCompliance: settings.risk.strictDurationCompliance,
      },
      consensus: {
        ...prev.consensus,
        minConfidence: settings.ai.minConfidence,
        aiDirectionMatchRequired: settings.ai.aiDirectionMatchRequired,
      },
      market: {
        ...prev.market,
        indicators: { ...settings.indicators },
      },
      autonomy: {
        ...prev.autonomy,
        autonomousSymbolChange: settings.ai.autonomousSymbolChange,
        rotationCooldownSeconds: settings.ai.rotationCooldownSeconds,
      },
      earlyExit: {
        ...prev.earlyExit,
        ...(settings.earlyExit || {}),
      },
      durationGovernance: {
        ...prev.durationGovernance,
        ...(settings.durationGovernance || {}),
      },
      asire: {
        ...prev.asire,
        ...(settings.asire || {}),
        enabled: settings.asire?.enabled ?? settings.ai.autonomousSymbolChange,
        cooldownSeconds: settings.asire?.cooldownSeconds ?? settings.ai.rotationCooldownSeconds,
        weights: {
          ...prev.asire.weights,
          ...(settings.asire?.weights || {}),
        },
      },
      trailingStop: { ...settings.trailingStop },
    }));
  }

  public syncFromTerminalConfig(config: TerminalConfig): UnifiedConfigurationSnapshot {
    return this.update((prev) => ({
      risk: {
        ...prev.risk,
        maxStakePercent: config.risk.maxPortfolioExposurePercent,
        maxSessionDrawdownPercent: config.risk.maxSessionDrawdownPercent,
        maxConcurrentContracts: config.risk.maxConcurrentPositions,
        maxDailyLoss: config.risk.maxDailyLossUSD,
        maxDailyTrades: config.risk.maxDailyTrades,
        maxConsecutiveLosses: config.risk.maxConsecutiveLosses,
      },
      consensus: {
        ...prev.consensus,
        ...config.consensus,
      },
      market: {
        ...prev.market,
        ...config.market,
      },
      autonomy: {
        ...prev.autonomy,
        allowedSymbols: [...config.autonomy.allowedSymbols],
        rotationCooldownSeconds: config.autonomy.rotationCooldownSec,
        consecutiveLossRotationTrigger: config.autonomy.consecutiveLossRotationTrigger,
        minWinRateForPromotion: config.autonomy.minWinRateForPromotion,
      },
    }));
  }

  /**
   * Authoritative small-balance stake validation across FIXED, EQUITY_PERCENT, KELLY_HALF, KELLY_QUARTER.
   * Ensures users understand why $3 / $5 / $10 / $50 accounts succeed or get blocked and which setting caused it.
   */
  public evaluateSmallBalanceStake(params: {
    balance: number;
    requestedStake: number;
    sizingMode?: PositionSizingMode;
    winRate?: number;
    confidence?: number;
  }): SmallBalanceStakeCheck {
    const mode = params.sizingMode ?? this.snapshot.risk.sizingMode;
    const minStakeFloor = Math.max(0.35, this.snapshot.risk.minStake);
    const maxStakePercent = this.snapshot.risk.maxStakePercent;
    const balance = params.balance;
    const maxStakeCap = Number(Math.max(0, balance * maxStakePercent).toFixed(2));

    if (!Number.isFinite(balance) || balance <= 0) {
      return {
        allowed: false,
        requestedStake: params.requestedStake,
        effectiveStake: 0,
        sizingMode: mode,
        balance,
        maxStakeCap: 0,
        minStakeFloor,
        reason: 'Account balance must be greater than $0.00.',
        blockingSetting: 'balance',
      };
    }

    if (mode === 'FIXED') {
      if (params.requestedStake < minStakeFloor) {
        return {
          allowed: false,
          requestedStake: params.requestedStake,
          effectiveStake: 0,
          sizingMode: mode,
          balance,
          maxStakeCap,
          minStakeFloor,
          reason: `FIXED stake $${params.requestedStake.toFixed(2)} is below minimum stake floor ($${minStakeFloor.toFixed(2)}).`,
          blockingSetting: 'risk.minStake',
        };
      }
      if (params.requestedStake > balance) {
        return {
          allowed: false,
          requestedStake: params.requestedStake,
          effectiveStake: 0,
          sizingMode: mode,
          balance,
          maxStakeCap,
          minStakeFloor,
          reason: `FIXED stake $${params.requestedStake.toFixed(2)} exceeds available balance $${balance.toFixed(2)}.`,
          blockingSetting: 'balance',
        };
      }
      return {
        allowed: true,
        requestedStake: params.requestedStake,
        effectiveStake: Number(params.requestedStake.toFixed(2)),
        sizingMode: mode,
        balance,
        maxStakeCap,
        minStakeFloor,
        reason: `FIXED stake $${params.requestedStake.toFixed(2)} approved against $${balance.toFixed(2)} balance.`,
      };
    }

    const sizing = calculateDynamicStake({
      balance,
      winRate: params.winRate ?? 0.62,
      confidence: params.confidence ?? 0.65,
      mode,
      fixedStake: params.requestedStake,
      maxStakePercent,
      minStake: minStakeFloor,
    });

    if (sizing.blocked) {
      const blockingSetting =
        maxStakeCap < minStakeFloor
          ? 'risk.maxStakePercent'
          : sizing.rawKellyFraction <= 0
          ? 'winProbability'
          : 'risk.minStake';
      return {
        allowed: false,
        requestedStake: params.requestedStake,
        effectiveStake: 0,
        sizingMode: mode,
        balance,
        maxStakeCap,
        minStakeFloor,
        reason: sizing.blockReason || sizing.rationale,
        blockingSetting,
      };
    }

    return {
      allowed: true,
      requestedStake: params.requestedStake,
      effectiveStake: sizing.recommendedStake,
      sizingMode: mode,
      balance,
      maxStakeCap,
      minStakeFloor,
      reason: sizing.rationale,
    };
  }

  private persist(snapshot: UnifiedConfigurationSnapshot): void {
    if (!this.storage) return;
    try {
      const safe = sanitizeForPersistence(snapshot);
      this.storage.setItem(UNIFIED_CONFIG_STORAGE_KEY, JSON.stringify(safe));
    } catch {
      // Ignore storage quota errors
    }
  }

  public subscribe(listener: (snapshot: UnifiedConfigurationSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}

export const configurationManager = new ConfigurationManager();
