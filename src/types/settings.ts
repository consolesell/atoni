import {
  ASIREPolicyConfig,
  DurationGovernancePolicy,
  DurationUnit,
  EarlyExitPolicyConfig,
  ExecutionModeSetting,
} from './trading';

export interface GeneralSettings {
  defaultStake: number; // default: 1.00
  defaultDuration: number; // default: 45 (strict 45-59 minutes)
  defaultDurationUnit: DurationUnit; // default: 'minutes'
  defaultDirection: 'CALL' | 'PUT'; // default: 'CALL'
  defaultSymbol: string; // default: '1HZ10V'
  autoRefreshIntervalSeconds: number; // default: 30
}

export interface RiskSettings {
  maxDailyLoss: number; // default: 50 ($)
  maxDailyTrades: number; // default: 100
  maxConsecutiveLosses: number; // default: 3
  sizingMode: 'FIXED' | 'KELLY_HALF' | 'KELLY_QUARTER' | 'EQUITY_PERCENT';
  maxStakePercent?: number; // default: 0.05
  minStake?: number; // default: 0.35
  maxOpenExposure?: number; // default: 25
  maxConcurrentContracts?: number; // default: 4
  maxSessionDrawdownPercent?: number; // default: 5.0
  virtualAnchorBalance: number; // default: 10.00 ($)
  autoReplenishThreshold: number; // default: 1.00 ($)
  strictDurationCompliance: boolean; // default: true
}

export interface TrailingStopSettings {
  enabled: boolean;
  distanceType: 'ATR' | 'PERCENT' | 'POINTS';
  distanceValue: number; // default: 1.5
  profitLockEnabled: boolean; // default: true
  profitLockThresholdPercent: number; // default: 50 (%)
  profitLockSecuredPercent: number; // default: 50 (%)
}

export interface IndicatorSettings {
  rsiPeriod: number; // default: 14
  rsiOverbought: number; // default: 70
  rsiOversold: number; // default: 30
  bbPeriod: number; // default: 20
  bbStdDev: number; // default: 2.0
  fastMaPeriod: number; // default: 14
  slowMaPeriod: number; // default: 50
  atrPeriod: number; // default: 14
}

export interface AISettings {
  minConfidence: number; // default: 0.65 (65%)
  aiDirectionMatchRequired: boolean; // default: false
  autonomousSymbolChange: boolean; // default: true
  rotationCooldownSeconds: number; // default: 60
  reasoningDeepeningOnLoss: boolean; // default: true
  maxMartingaleRecoverySteps: number; // default: 3
  martingaleMultiplier: number; // default: 1.85
  geminiApiKeys: string[];
  selectedModel: string;
}

export interface AudioSettings {
  soundEnabled: boolean; // default: true
  soundVolume: number; // 0 to 100, default: 80
  voiceEnabled: boolean; // default: true
  voicePersona: string; // default: 'sbagent_core'
  voiceRate: number; // default: 1.0
  voicePitch: number; // default: 1.0
  speakTradeSignals: boolean; // default: true
  speakProfitLock: boolean; // default: true
  speakAutoReplenish: boolean; // default: true
  kokoroVoice?: string; // 'af_heart' | 'af_bella'
  useNeuralTTS?: boolean; // default: true
}

export interface ConnectionSettings {
  derivAppId: string; // default: '33zsnNh6YJ2HWm30oZZJR'
  derivRedirectUrl: string; // default: 'https://deriv-ai-trader-pro.ai.studio/'
  keepAlivePingSeconds: number; // default: 20
  reconnectBackoffMs: number; // default: 4000
  latencyWarningThresholdMs: number; // default: 150
  fallbackSimulationAllowed: boolean; // default: true
}

export interface InterfaceSettings {
  compactMode: boolean; // default: false
  showTickTape: boolean; // default: true
  showConfluencePill: boolean; // default: true
  highContrastCharts: boolean; // default: false
  visibleCandlesCount: number; // default: 120
  animationsEnabled: boolean; // default: true
  hapticsEnabled?: boolean; // default: true
  reducedMotion?: boolean; // default: false
}

export interface TerminalSettings {
  version: number;
  general: GeneralSettings;
  risk: RiskSettings;
  trailingStop: TrailingStopSettings;
  earlyExit?: EarlyExitPolicyConfig;
  executionMode?: ExecutionModeSetting;
  durationGovernance?: DurationGovernancePolicy;
  asire?: ASIREPolicyConfig;
  indicators: IndicatorSettings;
  ai: AISettings;
  audio: AudioSettings;
  connection: ConnectionSettings;
  interface: InterfaceSettings;
  updatedAt: string;
}

export const DEFAULT_ASIRE_POLICY: ASIREPolicyConfig = {
  enabled: true,
  sensitivity: 'BALANCED',
  cooldownSeconds: 60,
  minScoreImprovement: 10,
  confirmationEvaluations: 2,
  minDataQualityThreshold: 0.45,
  maxRotationsPerSession: 8,
  repeatedFailureCooldownSeconds: 300,
  quarantineFailureThreshold: 3,
  quarantineDurationMs: 300_000,
  maxDataAgeMs: 120_000,
  minCorrelationSamples: 15,
  minHistoricalSamplesForTrust: 5,
  weights: {
    signalQuality: 0.16,
    directionalAgreement: 0.12,
    stabilityScore: 0.10,
    volatilitySuitability: 0.10,
    strategyCompatibility: 0.12,
    historicalExpectancy: 0.08,
    recentPerformance: 0.06,
    dataFreshness: 0.08,
    riskExposure: 0.06,
    regimeCompatibility: 0.06,
    durationCompatibility: 0.06,
  },
};

export const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  version: 4,
  general: {
    defaultStake: 1.0,
    defaultDuration: 45,
    defaultDurationUnit: 'minutes',
    defaultDirection: 'CALL',
    defaultSymbol: '1HZ10V',
    autoRefreshIntervalSeconds: 30,
  },
  risk: {
    maxDailyLoss: 50.0,
    maxDailyTrades: 100,
    maxConsecutiveLosses: 3,
    sizingMode: 'KELLY_HALF',
    maxStakePercent: 0.05,
    minStake: 0.35,
    maxOpenExposure: 25.0,
    maxConcurrentContracts: 4,
    maxSessionDrawdownPercent: 5.0,
    virtualAnchorBalance: 10.0,
    autoReplenishThreshold: 1.0,
    strictDurationCompliance: true,
  },
  trailingStop: {
    enabled: false,
    distanceType: 'ATR',
    distanceValue: 1.5,
    profitLockEnabled: false,
    profitLockThresholdPercent: 40,
    profitLockSecuredPercent: 0,
  },
  executionMode: 'SUPERVISED_AUTO',
  earlyExit: {
    enabled: true,
    autoExecute: true,
    profitTargetEnabled: true,
    profitTargetPercent: 40,
    takeProfitPercent: 40,
    minTakeProfitPercent: 5,
    maxTakeProfitPercent: 500,
    profitTrailingEnabled: true,
    trailingActivationPercent: 15,
    trailingDistancePercent: 10,
    minimumLockedProfitPercent: 5,
    trailingPolicyVersion: 'v1.0',
    profitProtectionEnabled: false,
    profitLockTriggerPercent: 40,
    profitProtectionDrawdownPercent: 0,
    trailingStopEnabled: false,
    reversalExitEnabled: false,
    reversalConfidenceThreshold: 72,
    signalDeteriorationEnabled: false,
    maxLossExitEnabled: false,
    maxLossPercent: 50,
    timeDecayExitEnabled: false,
    minRemainingSeconds: 20,
  },
  durationGovernance: {
    mode: 'ADAPTIVE_AUTO',
    globalMinSeconds: 2700,
    globalMaxSeconds: 3540,
    globalMinTicks: 0,
    globalMaxTicks: 0,
    allowedUnits: ['minutes'],
    confidenceThreshold: 50,
    fallbackBehavior: 'HOLD',
    recalibrationPolicy: {
      minSampleCount: 8,
      outOfSampleRatio: 0.3,
      neverLengthenAfterLoss: true,
    },
    perSymbolBounds: {},
    perStrategyBounds: {},
  },
  asire: {
    ...DEFAULT_ASIRE_POLICY,
    weights: { ...DEFAULT_ASIRE_POLICY.weights },
  },
  indicators: {
    rsiPeriod: 14,
    rsiOverbought: 70,
    rsiOversold: 30,
    bbPeriod: 20,
    bbStdDev: 2.0,
    fastMaPeriod: 14,
    slowMaPeriod: 50,
    atrPeriod: 14,
  },
  ai: {
    minConfidence: 0.45,
    aiDirectionMatchRequired: false,
    autonomousSymbolChange: true,
    rotationCooldownSeconds: 60,
    reasoningDeepeningOnLoss: true,
    maxMartingaleRecoverySteps: 3,
    martingaleMultiplier: 1.85,
    geminiApiKeys: [],
    selectedModel: 'auto',
  },
  audio: {
    soundEnabled: true,
    soundVolume: 80,
    voiceEnabled: true,
    voicePersona: 'sbagent_core',
    voiceRate: 1.0,
    voicePitch: 1.0,
    speakTradeSignals: true,
    speakProfitLock: true,
    speakAutoReplenish: true,
    kokoroVoice: 'af_heart',
    useNeuralTTS: true,
  },
  connection: {
    derivAppId: '33zsnNh6YJ2HWm30oZZJR',
    derivRedirectUrl: 'https://deriv-ai-trader-pro.ai.studio/',
    keepAlivePingSeconds: 20,
    reconnectBackoffMs: 4000,
    latencyWarningThresholdMs: 150,
    fallbackSimulationAllowed: false,
  },
  interface: {
    compactMode: false,
    showTickTape: true,
    showConfluencePill: true,
    highContrastCharts: false,
    visibleCandlesCount: 120,
    animationsEnabled: true,
    hapticsEnabled: true,
    reducedMotion: false,
  },
  updatedAt: new Date().toISOString(),
};
