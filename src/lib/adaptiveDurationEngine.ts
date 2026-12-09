import {
  ACDEResult,
  BrokerContractDurationBounds,
  BrokerDurationVerification,
  Candle,
  DerivDurationUnitCode,
  DurationBounds,
  DurationGovernancePolicy,
  DurationRecommendation,
  DurationRecommendationSource,
  DurationUnit,
  MarketRegime,
  SymbolVolatilityProfile,
  TechnicalIndicators,
  EarlyExitPolicyConfig,
} from '../types/trading';
import { EnhancedTradeDuration, TradeDurationUnit } from '../types/sniper';
import { getSymbolDetails } from './derivSymbols';
import { strategyEvolutionManager } from './strategyEvolutionManager';

export const STRICT_MIN_DURATION_MINUTES = 45;
export const STRICT_MAX_DURATION_MINUTES = 59;
export const STRICT_MIN_DURATION_SECONDS = STRICT_MIN_DURATION_MINUTES * 60; // 2700
export const STRICT_MAX_DURATION_SECONDS = STRICT_MAX_DURATION_MINUTES * 60; // 3540
export const STRICT_DEFAULT_DURATION_MINUTES = 45;
export const STRICT_DURATION_UNIT: DurationUnit = 'minutes';

export const DEFAULT_DURATION_GOVERNANCE: DurationGovernancePolicy = {
  mode: 'ADAPTIVE_AUTO',
  globalMinSeconds: STRICT_MIN_DURATION_SECONDS,
  globalMaxSeconds: STRICT_MAX_DURATION_SECONDS,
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
};

export const PRESET_DURATIONS: EnhancedTradeDuration[] = [
  { value: 45, unit: 'minutes', seconds: 45 * 60, label: '45m', category: 'swing', rationale: 'Minimum 45-minute institutional horizon' },
  { value: 48, unit: 'minutes', seconds: 48 * 60, label: '48m', category: 'swing', rationale: 'Volatility-adjusted 48-minute structural leg' },
  { value: 50, unit: 'minutes', seconds: 50 * 60, label: '50m', category: 'swing', rationale: 'Balanced 50-minute trend continuation cycle' },
  { value: 52, unit: 'minutes', seconds: 52 * 60, label: '52m', category: 'swing', rationale: 'Mid-envelope 52-minute equilibrium horizon' },
  { value: 55, unit: 'minutes', seconds: 55 * 60, label: '55m', category: 'swing', rationale: 'Extended 55-minute directional follow-through' },
  { value: 58, unit: 'minutes', seconds: 58 * 60, label: '58m', category: 'swing', rationale: 'High-conviction 58-minute trend drift' },
  { value: 59, unit: 'minutes', seconds: 59 * 60, label: '59m', category: 'swing', rationale: 'Maximum 59-minute structural cycle' },
];

export const VALID_DURATION_UNITS: readonly DurationUnit[] = [
  'ticks',
  'seconds',
  'minutes',
  'hours',
  'days',
];

export function isValidDurationUnit(unit: unknown): unit is DurationUnit {
  return typeof unit === 'string' && (VALID_DURATION_UNITS as readonly string[]).includes(unit);
}

export function normalizeDurationUnit(unit: unknown): DurationUnit | null {
  if (typeof unit !== 'string') return null;
  const cleaned = unit.trim().toLowerCase();
  if (cleaned === 't' || cleaned === 'tick' || cleaned === 'ticks') return 'ticks';
  if (cleaned === 's' || cleaned === 'sec' || cleaned === 'second' || cleaned === 'seconds') return 'seconds';
  if (cleaned === 'm' || cleaned === 'min' || cleaned === 'minute' || cleaned === 'minutes') return 'minutes';
  if (cleaned === 'h' || cleaned === 'hr' || cleaned === 'hour' || cleaned === 'hours') return 'hours';
  if (cleaned === 'd' || cleaned === 'day' || cleaned === 'days') return 'days';
  return null;
}

export function toDerivDurationUnit(unit: DurationUnit): DerivDurationUnitCode {
  switch (unit) {
    case 'ticks':
      return 't';
    case 'seconds':
      return 's';
    case 'minutes':
      return 'm';
    case 'hours':
      return 'h';
    case 'days':
      return 'd';
  }
}

export function fromDerivDurationUnit(code: string): DurationUnit | null {
  return normalizeDurationUnit(code);
}

export function durationToSeconds(value: number, unit: DurationUnit): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  switch (unit) {
    case 'ticks':
      // Approximation solely for rough horizon comparisons; NEVER used for broker tick expiry check
      return value;
    case 'seconds':
      return value;
    case 'minutes':
      return value * 60;
    case 'hours':
      return value * 3600;
    case 'days':
      return value * 86400;
  }
}

export function formatDurationLabel(value: number, unit: DurationUnit): string {
  const short: Record<DurationUnit, string> = {
    ticks: value === 1 ? 'Tick' : 'Ticks',
    seconds: 's',
    minutes: 'm',
    hours: 'h',
    days: 'd',
  };
  return unit === 'ticks' ? `${value} ${short[unit]}` : `${value}${short[unit]}`;
}

export function parseDerivContractDurationToken(token?: string): {
  value: number;
  unit: DurationUnit;
  seconds: number;
} | null {
  if (!token || typeof token !== 'string') return null;
  const match = token.trim().match(/^(\d+(?:\.\d+)?)\s*([tsmhd])$/i);
  if (!match) return null;
  const val = Number(match[1]);
  const unit = normalizeDurationUnit(match[2]);
  if (!Number.isFinite(val) || val <= 0 || !unit) return null;
  return {
    value: val,
    unit,
    seconds: durationToSeconds(val, unit),
  };
}

export interface NormalizedLegalDurationResult {
  valid: boolean;
  adjusted: boolean;
  duration: number;
  unit: DurationUnit;
  originalDuration: number;
  originalUnit: DurationUnit;
  exactLegalString: string;
  adjustmentReason?: string;
  rejectionReason?: string;
}

export interface StructuredRecommendationValidationResult {
  valid: boolean;
  recommendation: DurationRecommendation | null;
  reason?: string;
}

export interface AdaptiveDurationInput {
  symbol: string;
  contractType?: 'CALL' | 'PUT';
  candles: Candle[];
  indicators?: Partial<TechnicalIndicators> | null;
  regime: MarketRegime;
  confidence?: number; // 0..1 or 0..100
  chartTimeframeSeconds?: number; // Explicitly separated context input — NOT coupled 1:1 to expiry
  strategyId?: string;
  strategyVersion?: string;
  consecutiveLosses?: number;
  lastLossDuration?: { value: number; unit: DurationUnit } | null;
  earlyExitPolicy?: EarlyExitPolicyConfig | null;
  governance?: DurationGovernancePolicy | null;
  aiRecommendation?: Partial<DurationRecommendation> | null;
  expectedSignalDecaySeconds?: number;
  source?: DurationRecommendationSource;
  now?: number;
}

export class AdaptiveContractDurationEngine {
  private contractsForCache = new Map<string, BrokerContractDurationBounds>();
  private readonly METADATA_TTL_MS = 10 * 60 * 1000;

  /**
   * Registers Deriv `contracts_for` API available contract metadata for a symbol.
   */
  public registerContractsForMetadata(
    symbol: string,
    availableContracts: Array<Record<string, any>>,
    now = Date.now()
  ): void {
    if (!symbol || !Array.isArray(availableContracts) || availableContracts.length === 0) return;

    for (const contractType of ['CALL', 'PUT'] as const) {
      const matching = availableContracts.filter((c) => {
        const ct = String(c?.contract_type || '').toUpperCase();
        const cat = String(c?.contract_category || '').toLowerCase();
        return ct === contractType || cat === 'callput';
      });
      if (matching.length === 0) continue;

      let minTick: number | undefined;
      let maxTick: number | undefined;
      let minTimeSec: number | undefined;
      let maxTimeSec: number | undefined;
      const unitsSet = new Set<DurationUnit>();
      let rawMin = '';
      let rawMax = '';

      for (const c of matching) {
        const minParsed = parseDerivContractDurationToken(c.min_contract_duration);
        const maxParsed = parseDerivContractDurationToken(c.max_contract_duration);
        if (c.min_contract_duration && !rawMin) rawMin = String(c.min_contract_duration);
        if (c.max_contract_duration && !rawMax) rawMax = String(c.max_contract_duration);

        if (minParsed?.unit === 'ticks') {
          unitsSet.add('ticks');
          minTick = minTick === undefined ? minParsed.value : Math.min(minTick, minParsed.value);
          if (maxParsed?.unit === 'ticks') {
            maxTick = maxTick === undefined ? maxParsed.value : Math.max(maxTick, maxParsed.value);
          } else {
            maxTick = maxTick ?? 10;
          }
        }

        if (minParsed && minParsed.unit !== 'ticks') {
          minTimeSec = minTimeSec === undefined ? minParsed.seconds : Math.min(minTimeSec, minParsed.seconds);
        }
        if (maxParsed && maxParsed.unit !== 'ticks') {
          maxTimeSec = maxTimeSec === undefined ? maxParsed.seconds : Math.max(maxTimeSec, maxParsed.seconds);
        }

        const expiryType = String(c?.expiry_type || '').toLowerCase();
        if (expiryType === 'tick') {
          unitsSet.add('ticks');
        } else if (expiryType === 'intraday') {
          if (!minTimeSec || minTimeSec < 60) unitsSet.add('seconds');
          unitsSet.add('minutes');
          unitsSet.add('hours');
        } else if (expiryType === 'daily') {
          unitsSet.add('days');
        }
      }

      if (unitsSet.size === 0) {
        unitsSet.add('minutes');
        unitsSet.add('hours');
      }
      if (minTimeSec !== undefined && minTimeSec < 60) {
        unitsSet.add('seconds');
      }
      if (maxTimeSec !== undefined && maxTimeSec >= 3600) {
        unitsSet.add('hours');
      }
      if (maxTimeSec !== undefined && maxTimeSec >= 86400) {
        unitsSet.add('days');
      }

      this.contractsForCache.set(`${symbol}:${contractType}`, {
        symbol,
        contractType,
        supportedUnits: Array.from(unitsSet),
        minTickDuration: minTick,
        maxTickDuration: maxTick,
        minTimeSeconds: minTimeSec,
        maxTimeSeconds: maxTimeSec,
        rawMinContractDuration: rawMin || undefined,
        rawMaxContractDuration: rawMax || undefined,
        source: 'DERIV_CONTRACTS_FOR',
        fetchedAt: now,
      });
    }
  }

  public getCachedMetadata(
    symbol: string,
    contractType: 'CALL' | 'PUT' = 'CALL',
    now = Date.now()
  ): BrokerContractDurationBounds | null {
    const cached = this.contractsForCache.get(`${symbol}:${contractType}`);
    if (!cached) return null;
    if (now - cached.fetchedAt > this.METADATA_TTL_MS) return null;
    return cached;
  }

  public getSymbolDurationBounds(
    symbol: string,
    contractType: 'CALL' | 'PUT' = 'CALL',
    governance?: DurationGovernancePolicy | null,
    strategyId?: string,
    now = Date.now()
  ): BrokerContractDurationBounds & { effectiveBounds: DurationBounds; hasPermittedStrictMinute: boolean; minMinute: number; maxMinute: number } {
    const cached = this.getCachedMetadata(symbol, contractType, now);
    const symDetails = getSymbolDetails(symbol);
    const isForex = symDetails.market === 'forex' || /^frx/i.test(symbol);
    const is1Hz = /^1HZ/i.test(symbol);

    const base: BrokerContractDurationBounds = cached || {
      symbol,
      contractType,
      supportedUnits: isForex
        ? ['minutes', 'hours', 'days']
        : ['ticks', 'seconds', 'minutes', 'hours', 'days'],
      minTickDuration: isForex ? undefined : 1,
      maxTickDuration: isForex ? undefined : 10,
      minTimeSeconds: isForex ? 900 : is1Hz ? 15 : 15,
      maxTimeSeconds: 365 * 86400,
      source: 'SYMBOL_DEFAULT',
      fetchedAt: now,
    };

    const gov = governance || DEFAULT_DURATION_GOVERNANCE;
    const symGov = gov.perSymbolBounds?.[symbol] || {};
    const stratGov = (strategyId && gov.perStrategyBounds?.[strategyId]) || {};

    // Strict 45-59m governance envelope cannot be widened below 45m or above 59m
    const minSeconds = Math.max(
      STRICT_MIN_DURATION_SECONDS,
      base.minTimeSeconds ?? STRICT_MIN_DURATION_SECONDS,
      gov.globalMinSeconds ?? STRICT_MIN_DURATION_SECONDS,
      symGov.minSeconds ?? 0,
      stratGov.minSeconds ?? 0
    );
    const maxSeconds = Math.min(
      STRICT_MAX_DURATION_SECONDS,
      base.maxTimeSeconds ?? STRICT_MAX_DURATION_SECONDS,
      gov.globalMaxSeconds ?? STRICT_MAX_DURATION_SECONDS,
      symGov.maxSeconds ?? Infinity,
      stratGov.maxSeconds ?? Infinity
    );

    const allowedSets = [
      base.supportedUnits,
      ['minutes'] as DurationUnit[],
      gov.allowedUnits,
      symGov.allowedUnits,
      stratGov.allowedUnits,
    ].filter((arr): arr is DurationUnit[] => Array.isArray(arr) && arr.length > 0);

    const intersectedUnits = VALID_DURATION_UNITS.filter((u) =>
      allowedSets.every((set) => set.includes(u))
    );

    const minMinute = Math.ceil(minSeconds / 60);
    const maxMinute = Math.floor(maxSeconds / 60);
    const hasPermittedStrictMinute =
      intersectedUnits.includes('minutes') &&
      minMinute <= maxMinute &&
      maxMinute >= STRICT_MIN_DURATION_MINUTES &&
      minMinute <= STRICT_MAX_DURATION_MINUTES;

    return {
      ...base,
      supportedUnits: intersectedUnits,
      hasPermittedStrictMinute,
      minMinute,
      maxMinute,
      effectiveBounds: {
        minSeconds,
        maxSeconds,
        minTicks: 0,
        maxTicks: 0,
        allowedUnits: intersectedUnits,
      },
    };
  }

  /**
   * Checks whether a symbol + contract type supports at least one whole-minute duration inside 45..59m.
   */
  public checkStrictDurationSupport(
    symbol: string,
    contractType: 'CALL' | 'PUT' = 'CALL',
    governance?: DurationGovernancePolicy | null,
    strategyId?: string,
    now = Date.now()
  ): { supported: boolean; minMinute: number; maxMinute: number; reason?: string } {
    const bounds = this.getSymbolDurationBounds(symbol, contractType, governance, strategyId, now);
    if (!bounds.supportedUnits.includes('minutes')) {
      return {
        supported: false,
        minMinute: STRICT_MIN_DURATION_MINUTES,
        maxMinute: STRICT_MAX_DURATION_MINUTES,
        reason: `${symbol} (${contractType}) does not support minute-denominated contracts under broker/governance rules.`,
      };
    }
    if (!bounds.hasPermittedStrictMinute) {
      return {
        supported: false,
        minMinute: bounds.minMinute,
        maxMinute: bounds.maxMinute,
        reason: `${symbol} (${contractType}) broker duration bounds [${bounds.effectiveBounds.minSeconds}s..${bounds.effectiveBounds.maxSeconds}s] cannot satisfy strict ${STRICT_MIN_DURATION_MINUTES}–${STRICT_MAX_DURATION_MINUTES} minute policy.`,
      };
    }
    return {
      supported: true,
      minMinute: Math.max(STRICT_MIN_DURATION_MINUTES, bounds.minMinute),
      maxMinute: Math.min(STRICT_MAX_DURATION_MINUTES, bounds.maxMinute),
    };
  }

  /**
   * Validates a duration + explicit unit strictly against the 45-59 whole-minute policy
   * and Deriv contract metadata. NEVER silently rounds, clamps, or converts units.
   */
  public normalizeToLegalDuration(params: {
    symbol: string;
    requestedDuration: number;
    requestedUnit: DurationUnit;
    contractType?: 'CALL' | 'PUT';
    strategyId?: string;
    governance?: DurationGovernancePolicy | null;
    allowAdjustment?: boolean;
  }): NormalizedLegalDurationResult {
    const origVal = Number(params.requestedDuration);
    const origUnit = params.requestedUnit;

    if (!isValidDurationUnit(origUnit)) {
      return {
        valid: false,
        adjusted: false,
        duration: origVal,
        unit: 'minutes',
        originalDuration: origVal,
        originalUnit: 'minutes',
        exactLegalString: 'INVALID',
        rejectionReason: `Invalid duration unit "${String(origUnit)}". Strict policy requires explicit "minutes" unit.`,
      };
    }

    if (origUnit !== 'minutes') {
      return {
        valid: false,
        adjusted: false,
        duration: origVal,
        unit: origUnit,
        originalDuration: origVal,
        originalUnit: origUnit,
        exactLegalString: formatDurationLabel(origVal, origUnit),
        rejectionReason: `Duration unit "${origUnit}" is forbidden. Strict policy requires whole minutes (45–59 minutes) with unit "minutes" ("m") — no silent conversion allowed.`,
      };
    }

    if (!Number.isFinite(origVal) || !Number.isInteger(origVal)) {
      return {
        valid: false,
        adjusted: false,
        duration: origVal,
        unit: origUnit,
        originalDuration: origVal,
        originalUnit: origUnit,
        exactLegalString: 'INVALID',
        rejectionReason: `Duration value "${params.requestedDuration}" must be a whole integer between ${STRICT_MIN_DURATION_MINUTES} and ${STRICT_MAX_DURATION_MINUTES} minutes (no silent rounding).`,
      };
    }

    if (origVal < STRICT_MIN_DURATION_MINUTES || origVal > STRICT_MAX_DURATION_MINUTES) {
      return {
        valid: false,
        adjusted: false,
        duration: origVal,
        unit: origUnit,
        originalDuration: origVal,
        originalUnit: origUnit,
        exactLegalString: formatDurationLabel(origVal, origUnit),
        rejectionReason: `Duration ${origVal} minutes (${origVal * 60}s) rejected: permitted range is strictly ${STRICT_MIN_DURATION_MINUTES}–${STRICT_MAX_DURATION_MINUTES} minutes (${STRICT_MIN_DURATION_SECONDS}–${STRICT_MAX_DURATION_SECONDS}s) with no clamping or fallback.`,
      };
    }

    const support = this.checkStrictDurationSupport(
      params.symbol,
      params.contractType || 'CALL',
      params.governance,
      params.strategyId
    );
    if (!support.supported || origVal < support.minMinute || origVal > support.maxMinute) {
      return {
        valid: false,
        adjusted: false,
        duration: origVal,
        unit: origUnit,
        originalDuration: origVal,
        originalUnit: origUnit,
        exactLegalString: formatDurationLabel(origVal, origUnit),
        rejectionReason:
          support.reason ||
          `Duration ${origVal} minutes is unsupported by ${params.symbol} broker bounds [${support.minMinute}..${support.maxMinute} minutes].`,
      };
    }

    return {
      valid: true,
      adjusted: false,
      duration: origVal,
      unit: 'minutes',
      originalDuration: origVal,
      originalUnit: 'minutes',
      exactLegalString: `${origVal} minutes`,
    };
  }

  /**
   * Validates structured DurationRecommendation strictly against 45-59 whole minutes.
   * NEVER treats a unitless number as minutes; rejects expired/stale/mismatched/out-of-range recs.
   */
  public validateStructuredRecommendation(
    raw: any,
    context: { symbol: string; now?: number; maxSignalAgeMs?: number },
    sourceFallback: DurationRecommendationSource = 'GEMINI_AI'
  ): StructuredRecommendationValidationResult {
    const now = context.now ?? Date.now();
    const maxSignalAgeMs = context.maxSignalAgeMs ?? 5 * 60 * 1000;

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        valid: false,
        recommendation: null,
        reason: 'Missing structured DurationRecommendation object; unitless numeric durations are rejected.',
      };
    }

    const rawUnit = typeof raw.unit === 'string' ? raw.unit.trim().toLowerCase() : '';
    if (rawUnit !== 'minutes') {
      return {
        valid: false,
        recommendation: null,
        reason: `Invalid duration recommendation unit "${String(raw.unit)}". Must explicitly equal "minutes" (no shorthand or unitless inference).`,
      };
    }

    const value = Number(raw.value);
    if (
      !Number.isFinite(value) ||
      !Number.isInteger(value) ||
      value < STRICT_MIN_DURATION_MINUTES ||
      value > STRICT_MAX_DURATION_MINUTES
    ) {
      return {
        valid: false,
        recommendation: null,
        reason: `Duration recommendation value "${raw.value}" rejected: must be a whole integer in [${STRICT_MIN_DURATION_MINUTES}..${STRICT_MAX_DURATION_MINUTES}] minutes.`,
      };
    }

    if (raw.symbol && String(raw.symbol) !== context.symbol) {
      return {
        valid: false,
        recommendation: null,
        reason: `Duration recommendation symbol "${raw.symbol}" mismatches active symbol "${context.symbol}".`,
      };
    }

    const validUntil = Number(raw.validUntil);
    if (!Number.isFinite(validUntil) || validUntil <= now) {
      return {
        valid: false,
        recommendation: null,
        reason: Number.isFinite(validUntil)
          ? `Duration recommendation expired at ${new Date(validUntil).toISOString()}.`
          : 'Duration recommendation missing required validUntil expiration timestamp.',
      };
    }

    const signalTimestamp = Number(raw.signalTimestamp ?? now);
    if (!Number.isFinite(signalTimestamp) || now - signalTimestamp > maxSignalAgeMs) {
      return {
        valid: false,
        recommendation: null,
        reason: 'Duration recommendation market context signalTimestamp is stale.',
      };
    }

    const rawConf = Number(raw.confidence);
    const normalizedConfidence = Number.isFinite(rawConf)
      ? rawConf <= 1
        ? Math.round(rawConf * 100)
        : Math.min(100, Math.round(rawConf))
      : 55;

    const rec: DurationRecommendation = {
      value,
      unit: 'minutes',
      confidence: normalizedConfidence,
      strategyId: String(raw.strategyId || 'ai_advisor'),
      strategyVersion: String(raw.strategyVersion || 'v4.1.0-baseline'),
      symbol: String(raw.symbol || context.symbol),
      marketRegime: String(raw.marketRegime || 'NEUTRAL'),
      signalTimestamp,
      timeframeContext: String(raw.timeframeContext || 'unspecified'),
      expectedHoldingWindow: String(raw.expectedHoldingWindow || formatDurationLabel(value, 'minutes')),
      validUntil,
      rationale: String(raw.rationale || 'Structured 45-59m duration advisory'),
      source: (raw.source || sourceFallback) as DurationRecommendationSource,
    };

    return { valid: true, recommendation: rec };
  }

  /**
   * Computes symbol-specific volatility distribution from the symbol's own candle history.
   * Never uses a single global 0.004/0.005 volatility constant across all symbols.
   */
  public computeSymbolVolatilityProfile(
    symbol: string,
    candles: Candle[],
    indicators?: Partial<TechnicalIndicators> | null
  ): SymbolVolatilityProfile {
    if (!candles || candles.length < 6) {
      const vol = Math.max(0.0001, Number(indicators?.volatility || 0.001));
      return {
        symbol,
        currentAtr: indicators?.atrNow ?? null,
        medianHistoricalAtr: indicators?.atrNow ?? null,
        relativeAtrRatio: 1.0,
        realizedVolatility: vol,
        baselineRealizedVolatility: vol,
        volatilityAcceleration: 1.0,
        sampleCount: candles?.length || 0,
      };
    }

    const trSeries: number[] = [];
    const returnsSeries: number[] = [];

    for (let i = 1; i < candles.length; i++) {
      const curr = candles[i];
      const prev = candles[i - 1];
      const tr = Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prev.close),
        Math.abs(curr.low - prev.close)
      );
      const normTr = curr.close > 0 ? tr / curr.close : 0;
      if (Number.isFinite(normTr) && normTr >= 0) trSeries.push(normTr);
      if (prev.close > 0 && curr.close > 0) {
        returnsSeries.push((curr.close - prev.close) / prev.close);
      }
    }

    const sortedAtr = [...trSeries].sort((a, b) => a - b);
    const medianHistoricalAtr =
      sortedAtr.length > 0 ? sortedAtr[Math.floor(sortedAtr.length / 2)] : 0.001;

    const recentSlice = trSeries.slice(-Math.min(5, trSeries.length));
    const recentMeanNormAtr =
      recentSlice.length > 0
        ? recentSlice.reduce((a, b) => a + b, 0) / recentSlice.length
        : medianHistoricalAtr;

    const currentPrice = indicators?.currentPrice || candles[candles.length - 1].close || 1;
    const currentNormAtr =
      indicators?.atrNow && currentPrice > 0
        ? indicators.atrNow / currentPrice
        : recentMeanNormAtr;

    const relativeAtrRatio =
      medianHistoricalAtr > 0 ? currentNormAtr / medianHistoricalAtr : 1.0;

    // Realized volatility std dev of recent window vs full baseline window
    const calcStd = (arr: number[]) => {
      if (arr.length < 2) return 0;
      const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
      const variance = arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length;
      return Math.sqrt(variance);
    };

    const baselineVol = Math.max(1e-6, calcStd(returnsSeries));
    const recentReturns = returnsSeries.slice(-Math.min(8, returnsSeries.length));
    const prevReturns = returnsSeries.slice(
      Math.max(0, returnsSeries.length - 16),
      Math.max(0, returnsSeries.length - 8)
    );
    const recentVol = Math.max(1e-6, calcStd(recentReturns));
    const priorVol = prevReturns.length >= 4 ? Math.max(1e-6, calcStd(prevReturns)) : baselineVol;
    const volatilityAcceleration = priorVol > 0 ? recentVol / priorVol : 1.0;

    return {
      symbol,
      currentAtr: Number((currentNormAtr * currentPrice).toFixed(6)),
      medianHistoricalAtr: Number((medianHistoricalAtr * currentPrice).toFixed(6)),
      relativeAtrRatio: Number(relativeAtrRatio.toFixed(3)),
      realizedVolatility: Number(recentVol.toFixed(6)),
      baselineRealizedVolatility: Number(baselineVol.toFixed(6)),
      volatilityAcceleration: Number(volatilityAcceleration.toFixed(3)),
      sampleCount: candles.length,
    };
  }

  /**
   * Computes market-aware adaptive duration strictly within 45–59 whole minutes,
   * decoupled from chart timeframe granularity. Returns HOLD if the symbol/contract
   * does not support a whole-minute duration inside 45..59m.
   */
  public computeMarketAwareDuration(input: AdaptiveDurationInput): ACDEResult {
    const now = input.now ?? Date.now();
    const governance = input.governance || DEFAULT_DURATION_GOVERNANCE;
    const strategyVersion =
      input.strategyVersion || strategyEvolutionManager.getActiveVersion().version;
    const strategyId = input.strategyId || 'acde_multi_factor';
    const rawConf = input.confidence ?? 0.6;
    const confPct = rawConf <= 1 ? rawConf * 100 : rawConf;

    // 1. Symbol-normalized volatility & ATR profile (Factor 2 & Factor 3)
    const volProfile = this.computeSymbolVolatilityProfile(
      input.symbol,
      input.candles,
      input.indicators
    );

    // 2. Verify broker & governance support within strict 45-59m window BEFORE choosing
    const support = this.checkStrictDurationSupport(
      input.symbol,
      input.contractType || 'CALL',
      governance,
      strategyId,
      now
    );

    if (!support.supported) {
      return {
        action: 'HOLD',
        duration: STRICT_DEFAULT_DURATION_MINUTES,
        unit: 'minutes',
        originalDuration: STRICT_DEFAULT_DURATION_MINUTES,
        originalUnit: 'minutes',
        wasAdjusted: false,
        holdReason:
          support.reason ||
          `${input.symbol} does not support any contract within strict 45–59 minutes (HOLD).`,
        recommendation: null,
        volatilityProfile: volProfile,
        calibration: {
          uncalibrated: true,
          sampleCount: 0,
          reason: 'Symbol/contract unsupported in strict 45–59m window.',
        },
        chartTimeframeSeconds: input.chartTimeframeSeconds,
        evaluatedAt: now,
      };
    }

    const minAllowedMin = support.minMinute;
    const maxAllowedMin = support.maxMinute;

    // 3. Regime & data quality gate (Factor 1)
    if (input.regime.type === 'INSUFFICIENT_DATA' || (input.candles && input.candles.length < 5)) {
      return {
        action: 'HOLD',
        duration: minAllowedMin,
        unit: 'minutes',
        originalDuration: minAllowedMin,
        originalUnit: 'minutes',
        wasAdjusted: false,
        holdReason: 'Insufficient market candles for reliable 45–59m duration estimation (HOLD).',
        recommendation: null,
        volatilityProfile: volProfile,
        calibration: {
          uncalibrated: true,
          sampleCount: 0,
          reason: 'Insufficient candle history.',
        },
        chartTimeframeSeconds: input.chartTimeframeSeconds,
        evaluatedAt: now,
      };
    }

    // 4. Confidence gate
    const minConfPct = governance.confidenceThreshold ?? 50;
    if (confPct < minConfPct) {
      return {
        action: 'HOLD',
        duration: minAllowedMin,
        unit: 'minutes',
        originalDuration: minAllowedMin,
        originalUnit: 'minutes',
        wasAdjusted: false,
        holdReason: `Signal confidence (${confPct.toFixed(0)}%) below ACDE confidence floor (${minConfPct}%).`,
        recommendation: null,
        volatilityProfile: volProfile,
        calibration: {
          uncalibrated: true,
          sampleCount: 0,
          reason: 'Blocked by ACDE confidence gate.',
        },
        chartTimeframeSeconds: input.chartTimeframeSeconds,
        evaluatedAt: now,
      };
    }

    // 5. Historical duration calibration check (Factor 8)
    const calibrationEval = strategyEvolutionManager.evaluateDurationHorizons({
      symbol: input.symbol,
      strategyVersion,
      regime: input.regime.type,
      minSamples: governance.recalibrationPolicy?.minSampleCount ?? 8,
      outOfSampleRatio: governance.recalibrationPolicy?.outOfSampleRatio ?? 0.3,
    });

    // 6. Compute Factors 1–10 strictly inside [45..59] minutes
    const ind = input.indicators || {};
    const mtf = ind.mtfAnalysis;
    const micro = ind.microAnalysis;
    const pattern = ind.pattern;
    const bb = ind.bbNow;
    const currentPrice =
      ind.currentPrice ||
      (input.candles.length > 0 ? input.candles[input.candles.length - 1].close : 0);

    const factors: string[] = [];
    // Structural midpoint inside strict 45-59m window (chart granularity stays completely independent)
    let targetMinutes = 52;

    // Volatility & acceleration scaling using symbol's own ATR baseline
    if (volProfile.relativeAtrRatio >= 1.65 || volProfile.volatilityAcceleration >= 1.45) {
      targetMinutes -= 4.5;
      factors.push(
        `Elevated relative ATR ${volProfile.relativeAtrRatio.toFixed(2)}x (accel ${volProfile.volatilityAcceleration.toFixed(2)}x) → tighter 45–49m window`
      );
    } else if (volProfile.relativeAtrRatio <= 0.72) {
      targetMinutes += 4.0;
      factors.push(
        `Quiet symbol volatility (${volProfile.relativeAtrRatio.toFixed(2)}x median ATR) → extended 55–59m drift window`
      );
    }

    // Factor 1: Market Regime
    if (input.regime.type === 'STRONG_UPTREND' || input.regime.type === 'STRONG_DOWNTREND') {
      targetMinutes += 3.5;
      factors.push(`Strong trend (${input.regime.type}) favors extended trend ride`);
    } else if (input.regime.type === 'HIGH_VOLATILITY') {
      targetMinutes -= 4.0;
      factors.push('High volatility turbulence tightens horizon toward 45m floor');
    } else if (input.regime.type === 'CONSOLIDATION' || input.regime.type === 'SIDEWAYS') {
      targetMinutes -= 3.0;
      factors.push('Consolidation regime favors lower end of 45–59m window');
    }

    // Factor 4 & 5: Momentum strength/persistence + directional stability
    const momentumAbs = Math.abs(micro?.momentum ?? 0);
    if (momentumAbs > 0.65 && (micro?.confidence ?? 0.5) >= 0.7) {
      targetMinutes -= 2.0;
      factors.push('Crisp impulse momentum stability');
    }

    // Factor 6: Candle structure / engulfing / 3-soldier persistence
    if (
      pattern?.pattern === 'BULLISH_ENGULFING' ||
      pattern?.pattern === 'BEARISH_ENGULFING'
    ) {
      targetMinutes -= 2.0;
      factors.push('Engulfing breakout candle');
    } else if (
      pattern?.pattern === 'THREE_WHITE_SOLDIERS' ||
      pattern?.pattern === 'THREE_BLACK_CROWS'
    ) {
      targetMinutes += 2.0;
      factors.push('3-candle persistent structure');
    }

    // Factor 7: Multi-timeframe agreement
    if (mtf && mtf.consistency >= 0.75) {
      targetMinutes += 2.5;
      factors.push(`MTF alignment (${Math.round(mtf.consistency * 100)}%) supports follow-through`);
    } else if (mtf && mtf.consistency < 0.45) {
      targetMinutes -= 2.5;
      factors.push('Weak MTF agreement pulls duration closer to 45m floor');
    }

    // Factor 9: Expected signal decay
    const signalDecaySeconds =
      input.expectedSignalDecaySeconds ??
      (volProfile.relativeAtrRatio >= 1.5
        ? 2700
        : mtf && mtf.consistency >= 0.75
        ? 3540
        : 3120);
    if (signalDecaySeconds >= STRICT_MIN_DURATION_SECONDS && signalDecaySeconds <= STRICT_MAX_DURATION_SECONDS) {
      targetMinutes = targetMinutes * 0.75 + (signalDecaySeconds / 60) * 0.25;
    } else if (signalDecaySeconds < STRICT_MIN_DURATION_SECONDS) {
      targetMinutes -= 2.0;
    }

    // Factor 10: Strict +40% auto-sell monitoring window note
    if (input.earlyExitPolicy?.enabled && input.earlyExitPolicy.autoExecute) {
      factors.push('+40% target-only live exit monitoring active');
    }

    // Calibrated historical duration nudge ONLY when calibrated and within strict 45-59m
    if (
      !calibrationEval.uncalibrated &&
      calibrationEval.bestBucket &&
      calibrationEval.bestBucket.durationUnit === 'minutes' &&
      calibrationEval.bestBucket.duration >= STRICT_MIN_DURATION_MINUTES &&
      calibrationEval.bestBucket.duration <= STRICT_MAX_DURATION_MINUTES
    ) {
      targetMinutes = targetMinutes * 0.55 + calibrationEval.bestBucket.duration * 0.45;
      factors.push(
        `Calibrated history favors ${calibrationEval.bestBucket.duration}m`
      );
    }

    // Bollinger extreme tight squeeze -> HOLD check if severe chop
    if (bb && bb.upper && bb.lower && currentPrice > 0) {
      const bbWidth = (bb.upper - bb.lower) / currentPrice;
      if (bbWidth < 0.0012) {
        return {
          action: 'HOLD',
          duration: minAllowedMin,
          unit: 'minutes',
          originalDuration: minAllowedMin,
          originalUnit: 'minutes',
          wasAdjusted: false,
          holdReason: `Bollinger compression (${(bbWidth * 100).toFixed(3)}%) makes directional expiry edge unreliable.`,
          recommendation: null,
          volatilityProfile: volProfile,
          calibration: {
            uncalibrated: calibrationEval.uncalibrated,
            sampleCount: calibrationEval.totalMatchingTrades,
            reason: calibrationEval.reason,
          },
          chartTimeframeSeconds: input.chartTimeframeSeconds,
          signalDecaySeconds,
          evaluatedAt: now,
        };
      }
    }

    // Validated AI recommendation blend (only if structured, explicit 'minutes' in 45..59, non-expired, symbol-matching)
    if (input.aiRecommendation) {
      const aiCheck = this.validateStructuredRecommendation(
        input.aiRecommendation,
        { symbol: input.symbol, now },
        'GEMINI_AI'
      );
      if (aiCheck.valid && aiCheck.recommendation) {
        targetMinutes = targetMinutes * 0.7 + aiCheck.recommendation.value * 0.3;
        factors.push(`AI structured advisory (${aiCheck.recommendation.value}m)`);
      }
    }

    let chosenValue = Math.max(
      minAllowedMin,
      Math.min(maxAllowedMin, Math.round(targetMinutes))
    );

    // Never lengthen duration after a recent loss when policy forbids it
    if (
      governance.recalibrationPolicy?.neverLengthenAfterLoss !== false &&
      (input.consecutiveLosses ?? 0) > 0 &&
      input.lastLossDuration &&
      input.lastLossDuration.unit === 'minutes' &&
      Number.isInteger(input.lastLossDuration.value) &&
      input.lastLossDuration.value >= minAllowedMin &&
      input.lastLossDuration.value <= maxAllowedMin &&
      chosenValue > input.lastLossDuration.value
    ) {
      chosenValue = input.lastLossDuration.value;
      factors.push('No-loss-recovery-lengthening guard kept horizon capped');
    }

    const normalized = this.normalizeToLegalDuration({
      symbol: input.symbol,
      requestedDuration: chosenValue,
      requestedUnit: 'minutes',
      contractType: input.contractType,
      strategyId,
      governance,
      allowAdjustment: false,
    });

    if (!normalized.valid) {
      return {
        action: 'HOLD',
        duration: minAllowedMin,
        unit: 'minutes',
        originalDuration: chosenValue,
        originalUnit: 'minutes',
        wasAdjusted: false,
        holdReason: normalized.rejectionReason || 'Duration outside strict 45–59m broker & governance bounds.',
        recommendation: null,
        volatilityProfile: volProfile,
        calibration: {
          uncalibrated: calibrationEval.uncalibrated,
          sampleCount: calibrationEval.totalMatchingTrades,
          reason: calibrationEval.reason,
        },
        chartTimeframeSeconds: input.chartTimeframeSeconds,
        signalDecaySeconds,
        evaluatedAt: now,
      };
    }

    return this.buildSelectResult({
      duration: normalized.duration,
      unit: 'minutes',
      originalDuration: normalized.originalDuration,
      originalUnit: 'minutes',
      wasAdjusted: false,
      confPct,
      strategyId,
      strategyVersion,
      symbol: input.symbol,
      regime: input.regime.type,
      chartTimeframeSeconds: input.chartTimeframeSeconds,
      factors,
      volProfile,
      calibrationEval,
      signalDecaySeconds,
      source: input.source || 'ACDE',
      now,
    });
  }

  private buildSelectResult(params: {
    duration: number;
    unit: DurationUnit;
    originalDuration: number;
    originalUnit: DurationUnit;
    wasAdjusted: boolean;
    adjustmentReason?: string;
    confPct: number;
    strategyId: string;
    strategyVersion: string;
    symbol: string;
    regime: string;
    chartTimeframeSeconds?: number;
    factors: string[];
    volProfile: SymbolVolatilityProfile;
    calibrationEval: ReturnType<typeof strategyEvolutionManager.evaluateDurationHorizons>;
    signalDecaySeconds: number;
    source: DurationRecommendationSource;
    now: number;
  }): ACDEResult {
    const label = formatDurationLabel(params.duration, params.unit);
    const rec: DurationRecommendation = {
      value: params.duration,
      unit: params.unit,
      confidence: Math.round(params.confPct),
      strategyId: params.strategyId,
      strategyVersion: params.strategyVersion,
      symbol: params.symbol,
      marketRegime: params.regime,
      signalTimestamp: params.now,
      timeframeContext: params.chartTimeframeSeconds
        ? `Chart ${params.chartTimeframeSeconds}s (decoupled)`
        : 'Market structure',
      expectedHoldingWindow: label,
      validUntil: params.now + 120_000,
      rationale:
        params.factors.slice(0, 3).join(' • ') ||
        `ACDE normalized volatility horizon (${label})`,
      source: params.source,
    };

    return {
      action: 'SELECT',
      duration: params.duration,
      unit: params.unit,
      originalDuration: params.originalDuration,
      originalUnit: params.originalUnit,
      wasAdjusted: params.wasAdjusted,
      adjustmentReason: params.adjustmentReason,
      recommendation: rec,
      volatilityProfile: params.volProfile,
      calibration: {
        uncalibrated: params.calibrationEval.uncalibrated,
        sampleCount: params.calibrationEval.totalMatchingTrades,
        bestBucketKey: params.calibrationEval.bestBucket?.bucketKey,
        reason: params.calibrationEval.reason,
      },
      chartTimeframeSeconds: params.chartTimeframeSeconds,
      signalDecaySeconds: params.signalDecaySeconds,
      evaluatedAt: params.now,
    };
  }

  /**
   * Resolves exact execution duration right before proposal request in ExecutionController.
   * Respects MANUAL_OVERRIDE for manual requests unless broker/safety rules reject it,
   * while strictly validating structured recommendations for autonomous/AI sources.
   */
  public resolveExecutionDuration(params: {
    source: DurationRecommendationSource | string;
    symbol: string;
    contractType: 'CALL' | 'PUT';
    requestedDuration: number;
    requestedUnit: DurationUnit;
    governance?: DurationGovernancePolicy | null;
    recommendation?: Partial<DurationRecommendation> | null;
    strategyId?: string;
    now?: number;
  }): {
    approved: boolean;
    duration: number;
    unit: DurationUnit;
    originalDuration: number;
    originalUnit: DurationUnit;
    wasAdjusted: boolean;
    adjustmentReason?: string;
    rejectionReason?: string;
    validatedRecommendation: DurationRecommendation | null;
  } {
    const now = params.now ?? Date.now();
    const governance = params.governance || DEFAULT_DURATION_GOVERNANCE;
    const isManual = params.source === 'MANUAL';

    // Validate recommendation if provided by AI/Autonomous source or attached to manual
    let validatedRec: DurationRecommendation | null = null;
    if (params.recommendation) {
      const recCheck = this.validateStructuredRecommendation(
        params.recommendation,
        { symbol: params.symbol, now },
        (params.source as DurationRecommendationSource) || 'ACDE'
      );
      if (!recCheck.valid) {
        return {
          approved: false,
          duration: params.requestedDuration,
          unit: params.requestedUnit,
          originalDuration: params.requestedDuration,
          originalUnit: params.requestedUnit,
          wasAdjusted: false,
          rejectionReason: recCheck.reason || 'Structured duration recommendation failed validation.',
          validatedRecommendation: null,
        };
      }
      validatedRec = recCheck.recommendation;
    }

    // Strict 45-59m enforcement: NEVER adjust, round, clamp, or convert units silently
    const legalCheck = this.normalizeToLegalDuration({
      symbol: params.symbol,
      requestedDuration: params.requestedDuration,
      requestedUnit: params.requestedUnit,
      contractType: params.contractType,
      strategyId: params.strategyId,
      governance,
      allowAdjustment: false,
    });

    if (!legalCheck.valid) {
      return {
        approved: false,
        duration: params.requestedDuration,
        unit: params.requestedUnit,
        originalDuration: params.requestedDuration,
        originalUnit: params.requestedUnit,
        wasAdjusted: false,
        rejectionReason: legalCheck.rejectionReason,
        validatedRecommendation: validatedRec,
      };
    }

    return {
      approved: true,
      duration: legalCheck.duration,
      unit: legalCheck.unit,
      originalDuration: legalCheck.originalDuration,
      originalUnit: legalCheck.originalUnit,
      wasAdjusted: false,
      validatedRecommendation: validatedRec,
    };
  }

  /**
   * Verifies that a broker proposal quote's timestamps and expiry match the requested
   * 45-59 whole-minute contract duration before buying.
   */
  public verifyBrokerProposalExpiry(params: {
    symbol: string;
    requestedDuration: number;
    requestedUnit: DurationUnit;
    dateStartMs?: number;
    dateExpiryMs?: number;
    spotTimeMs?: number;
    brokerQuoteExpiresAtMs?: number;
    fetchedAt: number;
    now?: number;
    governance?: DurationGovernancePolicy | null;
  }): BrokerDurationVerification {
    const now = params.now ?? params.fetchedAt ?? Date.now();
    const derivCode = toDerivDurationUnit(params.requestedUnit);
    const maxQuoteAgeMs = 15_000;

    if (
      params.requestedUnit !== 'minutes' ||
      !Number.isInteger(params.requestedDuration) ||
      params.requestedDuration < STRICT_MIN_DURATION_MINUTES ||
      params.requestedDuration > STRICT_MAX_DURATION_MINUTES
    ) {
      return {
        verified: false,
        requestedDuration: params.requestedDuration,
        requestedDurationUnit: params.requestedUnit,
        brokerDurationUnit: derivCode,
        brokerConfirmedStartMs: params.dateStartMs,
        brokerConfirmedExpiryMs: params.dateExpiryMs,
        note: `Strict 45–59 minute policy rejected broker proposal check for ${params.requestedDuration} ${params.requestedUnit}.`,
      };
    }

    if (params.spotTimeMs !== undefined && now - params.spotTimeMs > maxQuoteAgeMs) {
      return {
        verified: false,
        requestedDuration: params.requestedDuration,
        requestedDurationUnit: params.requestedUnit,
        brokerDurationUnit: derivCode,
        brokerConfirmedStartMs: params.dateStartMs,
        brokerConfirmedExpiryMs: params.dateExpiryMs,
        note: `Stale spot_time (${Math.round((now - params.spotTimeMs) / 1000)}s old).`,
      };
    }

    if (params.brokerQuoteExpiresAtMs !== undefined && params.brokerQuoteExpiresAtMs <= now) {
      return {
        verified: false,
        requestedDuration: params.requestedDuration,
        requestedDurationUnit: params.requestedUnit,
        brokerDurationUnit: derivCode,
        brokerConfirmedStartMs: params.dateStartMs,
        brokerConfirmedExpiryMs: params.dateExpiryMs,
        note: 'Proposal valid_until quote window already expired.',
      };
    }

    if (params.dateExpiryMs !== undefined && params.dateExpiryMs <= now) {
      return {
        verified: false,
        requestedDuration: params.requestedDuration,
        requestedDurationUnit: params.requestedUnit,
        brokerDurationUnit: derivCode,
        brokerConfirmedStartMs: params.dateStartMs,
        brokerConfirmedExpiryMs: params.dateExpiryMs,
        note: 'Broker date_expiry is in the past.',
      };
    }

    const expectedSec = durationToSeconds(params.requestedDuration, 'minutes');
    if (params.dateExpiryMs !== undefined) {
      const startRef = params.dateStartMs ?? params.fetchedAt;
      const observedSec = (params.dateExpiryMs - startRef) / 1000;
      // Strict tolerance: match requested 45-59m duration closely AND stay strictly within 45-59m bounds
      const toleranceSec = Math.max(5, Math.min(90, expectedSec * 0.03));

      if (
        Math.abs(observedSec - expectedSec) > toleranceSec ||
        observedSec < STRICT_MIN_DURATION_SECONDS - 15 ||
        observedSec > STRICT_MAX_DURATION_SECONDS + 15
      ) {
        return {
          verified: false,
          requestedDuration: params.requestedDuration,
          requestedDurationUnit: params.requestedUnit,
          brokerDurationUnit: derivCode,
          brokerConfirmedStartMs: params.dateStartMs,
          brokerConfirmedExpiryMs: params.dateExpiryMs,
          observedHorizonSeconds: Number(observedSec.toFixed(1)),
          expectedHorizonSeconds: expectedSec,
          toleranceSeconds: Number(toleranceSec.toFixed(1)),
          note: `Broker expiry mismatch: observed ${observedSec.toFixed(1)}s vs requested ${expectedSec}s (±${toleranceSec.toFixed(1)}s tolerance, strict [${STRICT_MIN_DURATION_SECONDS}s..${STRICT_MAX_DURATION_SECONDS}s]).`,
        };
      }

      return {
        verified: true,
        requestedDuration: params.requestedDuration,
        requestedDurationUnit: params.requestedUnit,
        brokerDurationUnit: derivCode,
        brokerConfirmedStartMs: params.dateStartMs,
        brokerConfirmedExpiryMs: params.dateExpiryMs,
        observedHorizonSeconds: Number(observedSec.toFixed(1)),
        expectedHorizonSeconds: expectedSec,
        toleranceSeconds: Number(toleranceSec.toFixed(1)),
        note: `Broker expiry verified (${observedSec.toFixed(0)}s ≈ requested ${expectedSec}s within strict 45–59m policy).`,
      };
    }

    return {
      verified: false,
      requestedDuration: params.requestedDuration,
      requestedDurationUnit: params.requestedUnit,
      brokerDurationUnit: derivCode,
      brokerConfirmedStartMs: params.dateStartMs,
      brokerConfirmedExpiryMs: params.dateExpiryMs,
      expectedHorizonSeconds: expectedSec,
      note: 'Broker proposal response omitted date_expiry; cannot verify 45–59 minute contract expiry.',
    };
  }
}

export const acde = new AdaptiveContractDurationEngine();

export function toEnhancedTradeDuration(
  acdeResult: ACDEResult,
  recommendedBy = 'ACDE'
): EnhancedTradeDuration {
  const sec = durationToSeconds(acdeResult.duration, acdeResult.unit);

  return {
    value: acdeResult.duration,
    unit: acdeResult.unit as TradeDurationUnit,
    seconds: sec,
    label: `${formatDurationLabel(acdeResult.duration, acdeResult.unit)} (${acdeResult.action === 'HOLD' ? 'HOLD' : 'ACDE'})`,
    category: 'swing',
    recommendedBy: acdeResult.recommendation?.source || recommendedBy,
    rationale: acdeResult.holdReason || acdeResult.recommendation?.rationale || 'Strict 45–59m market-aware horizon',
    confidence: acdeResult.recommendation?.confidence,
    strategyId: acdeResult.recommendation?.strategyId,
    strategyVersion: acdeResult.recommendation?.strategyVersion,
    uncalibrated: acdeResult.calibration.uncalibrated,
    action: acdeResult.action,
    holdReason: acdeResult.holdReason,
  };
}
