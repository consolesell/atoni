import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AdaptiveContractDurationEngine,
  DEFAULT_DURATION_GOVERNANCE,
  PRESET_DURATIONS,
  formatDurationLabel,
  fromDerivDurationUnit,
  normalizeDurationUnit,
  toDerivDurationUnit,
} from '../src/lib/adaptiveDurationEngine.ts';
import {
  EarlySellingEngine,
  calculateMinimumSaleValue,
  calculateTargetProfitAmount,
} from '../src/lib/earlySellingEngine.ts';
import { evaluateTrailingStop } from '../src/lib/trailingStopEngine.ts';
import { parseVoiceTradeCommand } from '../src/lib/voiceInputEngine.ts';
import { SBAgent } from '../src/lib/sbagentAutonomyEngine.ts';
import { AutonomySessionContext, DEFAULT_SBAGENT_PRESET } from '../src/types/autonomy.ts';
import { AutonomyManager } from '../src/lib/autonomyManager.ts';
import { ConfigurationManager } from '../src/lib/configurationManager.ts';
import { ExecutionBrokerAdapter, ExecutionController } from '../src/lib/executionController.ts';
import { PortfolioReconciler } from '../src/lib/portfolioReconciler.ts';
import { TradeReadinessGuard } from '../src/lib/readinessGuard.ts';
import { StrategyEvolutionManager, BASELINE_STRATEGY_PARAMETERS } from '../src/lib/strategyEvolutionManager.ts';
import { evaluateSniperConfluence } from '../src/lib/sniperEngine.ts';
import { runAlgorithmicDecisionEngine, DEFAULT_AGENTS } from '../src/lib/decisionEngine.ts';
import {
  BalanceSnapshot,
  Candle,
  DurationGovernancePolicy,
  DurationRecommendation,
  MarketRegime,
  TechnicalIndicators,
  TradeRecord,
} from '../src/types/trading.ts';

class InMemoryStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  private map = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

function createFreshBalanceSnapshot(amount = 500): BalanceSnapshot {
  const now = Date.now();
  return {
    account_id: 'VRTC9991',
    login_id: 'VRTC9991',
    account_type: 'demo',
    currency: 'USD',
    amount,
    freshness: 'LIVE',
    source: 'SUBSCRIPTION',
    connection_state: 'ONLINE',
    last_updated: now,
    session_generation: 1,
  };
}

function createSyntheticCandles(
  count: number,
  options?: { basePrice?: number; rangePct?: number; spikeLastPct?: number }
): Candle[] {
  const basePrice = options?.basePrice ?? 1000;
  const rangePct = options?.rangePct ?? 0.002;
  const candles: Candle[] = [];
  let price = basePrice;
  const startEpoch = Math.floor(Date.now() / 1000) - count * 60;

  for (let i = 0; i < count; i++) {
    const isLastWindow = options?.spikeLastPct && i >= count - 6;
    const stepRange = isLastWindow ? options.spikeLastPct! : rangePct;
    const dir = i % 2 === 0 ? 1 : -0.45;
    const delta = price * stepRange * dir;
    const open = price;
    const close = Number((open + delta).toFixed(4));
    const high = Number((Math.max(open, close) + price * stepRange * 0.4).toFixed(4));
    const low = Number((Math.min(open, close) - price * stepRange * 0.35).toFixed(4));
    candles.push({
      epoch: startEpoch + i * 60,
      open,
      high,
      low,
      close,
      volume: 10,
    });
    price = close;
  }
  return candles;
}

function createBasicIndicators(price = 1005, overrides?: Partial<TechnicalIndicators>): TechnicalIndicators {
  return {
    rsi: [52, 55, 58],
    rsiNow: 58,
    ma14: [1000, 1002, 1004],
    ma14Now: 1004,
    ma50: [995, 997, 999],
    ma50Now: 999,
    macd: { macdLine: [0.5], signalLine: [0.3], histogram: [0.2] },
    macdNow: 0.5,
    bb: [{ upper: 1015, middle: 1002, lower: 989 }],
    bbNow: { upper: 1015, middle: 1002, lower: 989 },
    atr: [2.1, 2.2, 2.3],
    atrNow: 2.3,
    volatility: 0.0023,
    currentPrice: price,
    pattern: {
      pattern: 'NONE',
      strength: 0.5,
      signal: 'NEUTRAL',
    },
    vwapAnalysis: {
      vwap: price,
      deviation: 0,
      signal: 'NEUTRAL',
      currentPrice: price,
    },
    mood: {
      mood: 'BULLISH',
      strength: 0.7,
      ratio: 0.7,
    },
    regime: { type: 'UPTREND', confidence: 0.75 },
    mtfAnalysis: {
      consistency: 0.82,
      direction: 'BULLISH',
      strength: 0.85,
    },
    microAnalysis: {
      momentum: 0.72,
      volatility: 0.002,
      prediction: 'BULLISH',
      confidence: 0.8,
    },
    ...overrides,
  };
}

function createBrokerStub(overrides?: Partial<ExecutionBrokerAdapter>): {
  adapter: ExecutionBrokerAdapter;
  quoteRequests: Array<{ symbol: string; duration: number; duration_unit: string }>;
} {
  const quoteRequests: Array<{ symbol: string; duration: number; duration_unit: string }> = [];
  let buySeq = 0;

  const adapter: ExecutionBrokerAdapter = {
    getConnectionState: () => 'ONLINE',
    getAuthSession: () => ({
      isAuthorized: true,
      loginid: 'VRTC9991',
      accountId: 'VRTC9991',
      currency: 'USD',
      accountType: 'demo',
    }),
    getSelectedAccountId: () => 'VRTC9991',
    getBalanceSnapshot: () => createFreshBalanceSnapshot(500),
    areRequiredSubscriptionsActive: () => true,
    requestProposalQuote: async ({ amount, symbol, duration, duration_unit }) => {
      const now = Date.now();
      quoteRequests.push({ symbol, duration, duration_unit });
      const unitSec =
        duration_unit === 'ticks'
          ? duration * 2
          : duration_unit === 'seconds'
          ? duration
          : duration_unit === 'minutes'
          ? duration * 60
          : duration_unit === 'hours'
          ? duration * 3600
          : duration * 86400;
      return {
        proposalId: `prop_${now}_${quoteRequests.length}`,
        askPrice: amount,
        payout: Number((amount * 1.95).toFixed(2)),
        spot: 1005.2,
        spotTimeMs: now,
        fetchedAt: now,
        expiresAt: now + 15_000,
        dateStartMs: now,
        dateExpiryMs: now + unitSec * 1000,
        symbol,
      };
    },
    buyProposal: async (proposalId, maxPrice) => {
      buySeq += 1;
      return {
        contract_id: `ct_${buySeq}_${proposalId.slice(-4)}`,
        buy_price: maxPrice,
        payout: Number((maxPrice * 1.95).toFixed(2)),
        start_time: Math.floor(Date.now() / 1000),
      };
    },
    sellContract: async (_contractId, minPrice = 0) => ({
      sold_for: Math.max(minPrice, 2.65),
      transaction_id: `tx_sell_${Date.now()}`,
    }),
    subscribeOpenContract: async () => {},
    reconcileBrokerState: async () => ({ openPortfolioContracts: [], settledTransactions: [] }),
    ...overrides,
  };

  return { adapter, quoteRequests };
}

test('J1. All 6 execution sources (Manual, Auto-Bot, SBAgent, Copilot, Sniper, Gemini AI) route through ACDE & ExecutionController', async () => {
  const storage = new InMemoryStorage();
  const config = new ConfigurationManager(storage);
  config.update(() => ({
    risk: {
      sizingMode: 'FIXED',
      fixedStake: 2,
      maxDailyTrades: 50,
      maxOpenExposure: 100,
      maxConcurrentContracts: 5,
      maxDailyLoss: 50,
      maxSessionDrawdownPercent: 15,
      maxConsecutiveLosses: 5,
      maxStakePercent: 0.1,
      minStake: 0.35,
      strictDurationCompliance: true,
    },
  }));

  const autonomy = new AutonomyManager();
  autonomy.start({
    permissions: {
      allowAutoBot: true,
      allowSubagent: true,
      allowAiTriggers: true,
      allowEarlySelling: true,
      allowSymbolRotation: false,
    },
    reason: 'test_j1',
  });

  const broker = createBrokerStub();
  const reconciler = new PortfolioReconciler();
  const controller = new ExecutionController({
    broker: broker.adapter,
    autonomy,
    configManager: config,
    readinessGuard: new TradeReadinessGuard(),
    reconciler,
  });

  const now = Date.now();
  const makeRec = (source: DurationRecommendation['source'], value = 48): DurationRecommendation => ({
    value,
    unit: 'minutes',
    confidence: 82,
    strategyId: 'test_strat',
    strategyVersion: 'v4.1.0-baseline',
    symbol: '1HZ10V',
    marketRegime: 'STRONG_UPTREND',
    signalTimestamp: now - 1000,
    timeframeContext: 'Chart 60s (decoupled)',
    expectedHoldingWindow: `${value}m`,
    validUntil: now + 60_000,
    rationale: 'Structured J1 test recommendation',
    source,
  });

  // Also test decisionEngine & sniperEngine structured duration output strictly in 45..59m
  const candles = createSyntheticCandles(35);
  const indicators = createBasicIndicators(candles[candles.length - 1].close);
  const regime: MarketRegime = { type: 'STRONG_UPTREND', confidence: 0.85 };
  const decision = runAlgorithmicDecisionEngine(candles, indicators, DEFAULT_AGENTS, 0.38, 0, { symbol: '1HZ10V' });
  assert.ok(decision.durationRecommendation, 'Decision engine must produce structured DurationRecommendation');
  assert.equal(decision.durationRecommendation.unit, 'minutes');
  assert.ok(decision.duration >= 45 && decision.duration <= 59, `Decision duration ${decision.duration} must stay in 45..59m`);
  const sniper = evaluateSniperConfluence(candles[candles.length - 1].close, candles, indicators, regime, decision, DEFAULT_AGENTS, '1HZ10V', 60);
  assert.equal(sniper.recommendedDuration.unit, 'minutes', 'Sniper must carry explicit minutes unit');
  assert.ok(sniper.recommendedDuration.value >= 45 && sniper.recommendedDuration.value <= 59);

  const autoBotVal = decision.durationRecommendation.value;
  const sources: Array<{ src: 'MANUAL' | 'AUTO_BOT' | 'SUBAGENT_MD' | 'COPILOT' | 'GEMINI_AI'; isSniper?: boolean; dur: number; rec?: DurationRecommendation }> = [
    { src: 'MANUAL', dur: 48 },
    { src: 'AUTO_BOT', dur: autoBotVal, rec: decision.durationRecommendation },
    { src: 'SUBAGENT_MD', dur: 48, rec: makeRec('SUBAGENT_MD', 48) },
    { src: 'COPILOT', dur: 48, rec: makeRec('COPILOT', 48) },
    { src: 'AUTO_BOT', isSniper: true, dur: 48, rec: makeRec('SNIPER', 48) },
    { src: 'GEMINI_AI', dur: 48, rec: makeRec('GEMINI_AI', 48) },
  ];

  for (const item of sources) {
    const res = await controller.executePurchase({
      source: item.src,
      symbol: '1HZ10V',
      contractType: 'CALL',
      stake: 2,
      duration: item.dur,
      durationUnit: 'minutes',
      chartTimeframeSeconds: 60,
      isSniperTrade: item.isSniper,
      durationRecommendation: item.rec ?? null,
      autonomyGeneration: item.src === 'MANUAL' ? undefined : autonomy.getGeneration(),
    });
    assert.equal(res.executed, true, `${item.src} (sniper=${!!item.isSniper}) should execute cleanly: ${res.reason}`);
    assert.equal(res.tradeRecord?.requestedDuration, item.dur);
    assert.equal(res.tradeRecord?.requestedDurationUnit, 'minutes');
    assert.equal(res.tradeRecord?.chartTimeframeSeconds, 60);
  }

  assert.equal(broker.quoteRequests.length, 6);
});

test('J2. Unitless numeric AI duration is NEVER treated as minutes and is rejected', async () => {
  const engine = new AdaptiveContractDurationEngine();

  // Bare number rejected by validateStructuredRecommendation
  const bareNumberRes = engine.validateStructuredRecommendation(15 as any, { symbol: '1HZ10V' }, 'GEMINI_AI');
  assert.equal(bareNumberRes.valid, false);
  assert.match(bareNumberRes.reason || '', /unitless|Structured/i);

  // Object missing explicit unit is rejected
  const missingUnitRes = engine.validateStructuredRecommendation(
    { value: 15, symbol: '1HZ10V', validUntil: Date.now() + 60_000 },
    { symbol: '1HZ10V' },
    'GEMINI_AI'
  );
  assert.equal(missingUnitRes.valid, false);
  assert.match(missingUnitRes.reason || '', /unit|never interpreted as minutes/i);

  // ExecutionController blocks GEMINI_AI without structured DurationRecommendation
  const autonomy = new AutonomyManager();
  autonomy.start({
    permissions: { allowAutoBot: true, allowSubagent: true, allowAiTriggers: true, allowEarlySelling: true, allowSymbolRotation: false },
    reason: 'test_j2',
  });
  const config = new ConfigurationManager(new InMemoryStorage());
  const controller = new ExecutionController({
    broker: createBrokerStub().adapter,
    autonomy,
    configManager: config,
    readinessGuard: new TradeReadinessGuard(),
    reconciler: new PortfolioReconciler(),
  });

  const aiBlocked = await controller.executePurchase({
    source: 'GEMINI_AI',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 1,
    duration: 48,
    durationUnit: 'minutes',
    durationRecommendation: null,
    autonomyGeneration: autonomy.getGeneration(),
  });
  assert.equal(aiBlocked.executed, false);
  assert.equal(aiBlocked.status, 'BLOCKED');
  assert.match(aiBlocked.reason, /DurationRecommendation|minutes/i);
});

test('J3. Expired, stale, invalid-unit, and symbol-mismatched recommendations are rejected', () => {
  const engine = new AdaptiveContractDurationEngine();
  const now = Date.now();
  const baseValid: DurationRecommendation = {
    value: 48,
    unit: 'minutes',
    confidence: 80,
    strategyId: 'strat',
    strategyVersion: 'v4.1.0-baseline',
    symbol: '1HZ10V',
    marketRegime: 'NEUTRAL',
    signalTimestamp: now - 5_000,
    timeframeContext: 'Chart 60s',
    expectedHoldingWindow: '48m',
    validUntil: now + 60_000,
    rationale: 'Base valid',
    source: 'GEMINI_AI',
  };

  assert.equal(engine.validateStructuredRecommendation(baseValid, { symbol: '1HZ10V', now }).valid, true);

  // Expired validUntil
  const expired = engine.validateStructuredRecommendation(
    { ...baseValid, validUntil: now - 1 },
    { symbol: '1HZ10V', now }
  );
  assert.equal(expired.valid, false);
  assert.match(expired.reason || '', /expired/i);

  // Stale market context
  const stale = engine.validateStructuredRecommendation(
    { ...baseValid, signalTimestamp: now - 10 * 60_000 },
    { symbol: '1HZ10V', now, maxSignalAgeMs: 5 * 60_000 }
  );
  assert.equal(stale.valid, false);
  assert.match(stale.reason || '', /stale/i);

  // Invalid unit
  const badUnit = engine.validateStructuredRecommendation(
    { ...baseValid, unit: 'weeks' as any },
    { symbol: '1HZ10V', now }
  );
  assert.equal(badUnit.valid, false);
  assert.match(badUnit.reason || '', /unit/i);

  // Symbol mismatch
  const symMismatch = engine.validateStructuredRecommendation(
    { ...baseValid, symbol: 'R_100' },
    { symbol: '1HZ10V', now }
  );
  assert.equal(symMismatch.valid, false);
  assert.match(symMismatch.reason || '', /mismatch/i);
});

test('J4. Volatility normalization against symbol-specific historical ATR produces distinct adaptive durations', () => {
  const engine = new AdaptiveContractDurationEngine();
  const regime: MarketRegime = { type: 'SIDEWAYS', confidence: 0.7 };

  // Low-baseline quiet symbol experiencing a sharp 2.2x expansion spike in recent bars -> compressed duration
  const quietBaseExpanding = createSyntheticCandles(40, { rangePct: 0.001, spikeLastPct: 0.005 });
  // Naturally high-vol symbol where 0.005 is QUIET compared to its historical 0.015 baseline -> extended duration
  const wildBaseQuieting = createSyntheticCandles(40, { rangePct: 0.015, spikeLastPct: 0.005 });

  const expansionRes = engine.computeMarketAwareDuration({
    symbol: 'R_10',
    candles: quietBaseExpanding,
    indicators: createBasicIndicators(quietBaseExpanding[quietBaseExpanding.length - 1].close),
    regime,
    confidence: 0.75,
  });

  const contractionRes = engine.computeMarketAwareDuration({
    symbol: '1HZ100V',
    candles: wildBaseQuieting,
    indicators: createBasicIndicators(wildBaseQuieting[wildBaseQuieting.length - 1].close),
    regime,
    confidence: 0.75,
  });

  assert.ok(
    expansionRes.volatilityProfile.relativeAtrRatio > contractionRes.volatilityProfile.relativeAtrRatio,
    `Relative ATR ratio must normalize against each symbol's own baseline (${expansionRes.volatilityProfile.relativeAtrRatio} vs ${contractionRes.volatilityProfile.relativeAtrRatio})`
  );

  assert.equal(expansionRes.unit, 'minutes');
  assert.equal(contractionRes.unit, 'minutes');
  assert.ok(expansionRes.duration >= 45 && expansionRes.duration <= 59);
  assert.ok(contractionRes.duration >= 45 && contractionRes.duration <= 59);
  assert.ok(
    expansionRes.duration < contractionRes.duration,
    `Volatility-expanding symbol should receive shorter 45-59m horizon (${expansionRes.duration}m) than cooling high-vol symbol (${contractionRes.duration}m)`
  );
});

test('J5. Chart granularity is decoupled from contract expiry duration', () => {
  const engine = new AdaptiveContractDurationEngine();
  const candles = createSyntheticCandles(40, { rangePct: 0.002 });
  const indicators = createBasicIndicators(candles[candles.length - 1].close);
  const regime: MarketRegime = { type: 'STRONG_UPTREND', confidence: 0.8 };

  const res1m = engine.computeMarketAwareDuration({
    symbol: '1HZ10V',
    candles,
    indicators,
    regime,
    confidence: 0.75,
    chartTimeframeSeconds: 60,
  });

  const res15m = engine.computeMarketAwareDuration({
    symbol: '1HZ10V',
    candles,
    indicators,
    regime,
    confidence: 0.75,
    chartTimeframeSeconds: 900,
  });

  assert.equal(res1m.duration, res15m.duration);
  assert.equal(res1m.unit, res15m.unit);
  assert.notEqual(res15m.duration, 15, '900s chart timeframe must NOT force 15m contract duration');
  assert.equal(res1m.chartTimeframeSeconds, 60);
  assert.equal(res15m.chartTimeframeSeconds, 900);
});

test('J6. ACDE returns HOLD on low confidence or tight Bollinger compression under HOLD policy', () => {
  const engine = new AdaptiveContractDurationEngine();
  const candles = createSyntheticCandles(40, { rangePct: 0.001 });
  const holdPolicy: DurationGovernancePolicy = {
    ...DEFAULT_DURATION_GOVERNANCE,
    confidenceThreshold: 65,
    fallbackBehavior: 'HOLD',
  };

  // Low confidence -> HOLD
  const lowConf = engine.computeMarketAwareDuration({
    symbol: '1HZ10V',
    candles,
    indicators: createBasicIndicators(candles[candles.length - 1].close),
    regime: { type: 'SIDEWAYS', confidence: 0.45 },
    confidence: 0.45,
    governance: holdPolicy,
  });
  assert.equal(lowConf.action, 'HOLD');
  assert.equal(lowConf.recommendation, null);
  assert.match(lowConf.holdReason || '', /confidence/i);

  // Extreme Bollinger squeeze -> HOLD
  const px = candles[candles.length - 1].close;
  const squeeze = engine.computeMarketAwareDuration({
    symbol: '1HZ10V',
    candles,
    indicators: createBasicIndicators(px, {
      bbNow: { upper: px + 0.05, middle: px, lower: px - 0.05 },
    }),
    regime: { type: 'CONSOLIDATION', confidence: 0.7 },
    confidence: 0.8,
    governance: holdPolicy,
  });
  assert.equal(squeeze.action, 'HOLD');
  assert.match(squeeze.holdReason || '', /Bollinger compression/i);
});

test('J7. Strict 45–59m governance preserves valid minutes and rejects out-of-range, fractional, or non-minute durations without silent clamping', () => {
  const engine = new AdaptiveContractDurationEngine();
  const govManual: DurationGovernancePolicy = {
    ...DEFAULT_DURATION_GOVERNANCE,
    mode: 'MANUAL_OVERRIDE',
  };

  // Valid whole minute inside 45..59 is approved unmodified
  const manualValid = engine.resolveExecutionDuration({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    requestedDuration: 50,
    requestedUnit: 'minutes',
    governance: govManual,
  });
  assert.equal(manualValid.approved, true);
  assert.equal(manualValid.duration, 50);
  assert.equal(manualValid.unit, 'minutes');
  assert.equal(manualValid.wasAdjusted, false);

  // Out-of-range (<45, >59), fractional, and non-minute durations are strictly rejected in BOTH manual & auto modes
  for (const mode of ['MANUAL_OVERRIDE', 'ADAPTIVE_AUTO'] as const) {
    for (const badCase of [
      { duration: 0, unit: 'minutes' as const },
      { duration: 1, unit: 'minutes' as const },
      { duration: 44, unit: 'minutes' as const },
      { duration: 60, unit: 'minutes' as const },
      { duration: 47.5, unit: 'minutes' as const },
      { duration: 5, unit: 'ticks' as const },
      { duration: 2700, unit: 'seconds' as const },
      { duration: 1, unit: 'hours' as const },
      { duration: 1, unit: 'days' as const },
    ]) {
      const rejected = engine.resolveExecutionDuration({
        source: mode === 'MANUAL_OVERRIDE' ? 'MANUAL' : 'AUTO_BOT',
        symbol: '1HZ10V',
        contractType: 'CALL',
        requestedDuration: badCase.duration,
        requestedUnit: badCase.unit,
        governance: { ...govManual, mode },
      });
      assert.equal(rejected.approved, false, `${mode} must reject ${badCase.duration} ${badCase.unit}`);
      assert.equal(rejected.wasAdjusted, false);
      assert.ok(rejected.rejectionReason);
    }
  }
});

test('J8. Broker contracts_for metadata enforces 45–59m overlap and returns HOLD without fallback when unsupported', () => {
  const engine = new AdaptiveContractDurationEngine();
  engine.registerContractsForMetadata('frxEURUSD', [
    {
      contract_type: 'CALL',
      contract_category: 'callput',
      expiry_type: 'intraday',
      min_contract_duration: '15m',
      max_contract_duration: '4h',
    },
    {
      contract_type: 'PUT',
      contract_category: 'callput',
      expiry_type: 'intraday',
      min_contract_duration: '15m',
      max_contract_duration: '4h',
    },
  ]);

  const bounds = engine.getSymbolDurationBounds('frxEURUSD', 'CALL');
  assert.equal(bounds.source, 'DERIV_CONTRACTS_FOR');
  assert.equal(bounds.hasPermittedStrictMinute, true);
  assert.equal(bounds.minMinute, 45);
  assert.equal(bounds.maxMinute, 59);
  assert.equal(bounds.effectiveBounds.minSeconds, 2700);
  assert.equal(bounds.effectiveBounds.maxSeconds, 3540);

  // Symbol whose broker contract metadata stops at 30m has zero overlap with 45..59m -> MUST return HOLD (never substitute 30m)
  engine.registerContractsForMetadata('SHORT_ONLY', [
    {
      contract_type: 'CALL',
      contract_category: 'callput',
      expiry_type: 'intraday',
      min_contract_duration: '1m',
      max_contract_duration: '30m',
    },
  ]);

  const supportShort = engine.checkStrictDurationSupport('SHORT_ONLY', 'CALL');
  assert.equal(supportShort.supported, false);

  const normalizedShort = engine.normalizeToLegalDuration({
    symbol: 'SHORT_ONLY',
    requestedDuration: 45,
    requestedUnit: 'minutes',
    contractType: 'CALL',
  });
  assert.equal(normalizedShort.valid, false);
  assert.match(normalizedShort.rejectionReason || '', /cannot satisfy strict 45.*59|does not support/i);

  const candles = createSyntheticCandles(40, { rangePct: 0.002 });
  const holdAcde = engine.computeMarketAwareDuration({
    symbol: 'SHORT_ONLY',
    candles,
    indicators: createBasicIndicators(candles[candles.length - 1].close),
    regime: { type: 'STRONG_UPTREND', confidence: 0.85 },
    confidence: 0.85,
  });
  assert.equal(holdAcde.action, 'HOLD');
  assert.equal(holdAcde.recommendation, null);
  assert.match(holdAcde.holdReason || '', /45.*59|does not support/i);
});

test('J9. Proposal expiry mismatch and missing date_expiry reject quote before purchase', async () => {
  const now = Date.now();
  const broker = createBrokerStub({
    requestProposalQuote: async ({ amount, symbol }) => ({
      proposalId: 'prop_mismatch',
      askPrice: amount,
      payout: amount * 1.95,
      spot: 1000,
      spotTimeMs: now,
      fetchedAt: now,
      expiresAt: now + 15_000,
      dateStartMs: now,
      // Requested 45 minutes (2700s) but broker returned 60s expiry
      dateExpiryMs: now + 60_000,
      symbol,
    }),
  });

  const autonomy = new AutonomyManager();
  const controller = new ExecutionController({
    broker: broker.adapter,
    autonomy,
    configManager: new ConfigurationManager(new InMemoryStorage()),
    readinessGuard: new TradeReadinessGuard(),
    reconciler: new PortfolioReconciler(),
  });

  const res = await controller.executePurchase({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 1,
    duration: 45,
    durationUnit: 'minutes',
  });

  assert.equal(res.executed, false);
  assert.equal(res.status, 'BLOCKED');
  assert.match(res.reason, /expiry mismatch|60.*2700/i);

  // Missing dateExpiryMs must also be rejected strictly
  const engine = new AdaptiveContractDurationEngine();
  const missingExpiry = engine.verifyBrokerProposalExpiry({
    symbol: '1HZ10V',
    requestedDuration: 45,
    requestedUnit: 'minutes',
    dateStartMs: now,
    fetchedAt: now,
    now,
  });
  assert.equal(missingExpiry.verified, false);
  assert.match(missingExpiry.note || '', /omitted date_expiry/i);
});

test('J10. Non-minute durations (ticks, seconds, hours, days) are strictly rejected across ACDE and ExecutionController', async () => {
  const engine = new AdaptiveContractDurationEngine();
  const now = Date.now();

  for (const badUnit of ['ticks', 'seconds', 'hours', 'days'] as const) {
    const recRes = engine.validateStructuredRecommendation(
      {
        value: badUnit === 'ticks' ? 5 : 45,
        unit: badUnit,
        symbol: '1HZ10V',
        validUntil: now + 60_000,
        signalTimestamp: now,
      },
      { symbol: '1HZ10V', now },
      'GEMINI_AI'
    );
    assert.equal(recRes.valid, false, `Structured recommendation must reject ${badUnit}`);

    const expiryRes = engine.verifyBrokerProposalExpiry({
      symbol: '1HZ10V',
      requestedDuration: badUnit === 'ticks' ? 5 : 45,
      requestedUnit: badUnit,
      dateStartMs: now,
      dateExpiryMs: now + 45 * 60_000,
      spotTimeMs: now,
      fetchedAt: now,
      now,
    });
    assert.equal(expiryRes.verified, false, `Proposal expiry verification must reject ${badUnit}`);
  }

  const broker = createBrokerStub();
  const controller = new ExecutionController({
    broker: broker.adapter,
    autonomy: new AutonomyManager(),
    configManager: new ConfigurationManager(new InMemoryStorage()),
    readinessGuard: new TradeReadinessGuard(),
    reconciler: new PortfolioReconciler(),
  });

  const tickBlocked = await controller.executePurchase({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 1,
    duration: 5,
    durationUnit: 'ticks',
    chartTimeframeSeconds: 300,
  });
  assert.equal(tickBlocked.executed, false);
  assert.equal(tickBlocked.status, 'BLOCKED');
  assert.equal(broker.quoteRequests.length, 0);
});

test('J11. Separated persistence preserves requested 45-59m duration, broker expiry, chart timeframe, and actual +40% exit time', async () => {
  const broker = createBrokerStub();
  const controller = new ExecutionController({
    broker: broker.adapter,
    autonomy: new AutonomyManager(),
    configManager: new ConfigurationManager(new InMemoryStorage()),
    readinessGuard: new TradeReadinessGuard(),
    reconciler: new PortfolioReconciler(),
  });

  const buyRes = await controller.executePurchase({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 2,
    duration: 50,
    durationUnit: 'minutes',
    chartTimeframeSeconds: 60,
  });
  assert.equal(buyRes.executed, true);
  const openTrade = buyRes.tradeRecord!;
  const origBrokerExpiry = openTrade.brokerConfirmedExpiryMs;
  assert.ok(origBrokerExpiry && origBrokerExpiry >= Date.now() + 2_900_000);
  assert.equal(openTrade.targetProfitAmount, 0.8);
  assert.equal(openTrade.minimumSaleValue, 2.8);

  const saleTs = (openTrade.brokerConfirmedStartMs ?? Date.parse(openTrade.timestamp)) + 23_000;
  const sellRes = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: { ...openTrade, isValidToSell: true, isDerivRealTime: true, bidPrice: 2.8 },
    minPrice: 2.8,
    policyTriggered: 'TARGET_40_PERCENT',
    reason: '+40% profit target achieved',
    now: saleTs,
  });

  assert.equal(sellRes.sold, true);
  assert.equal(sellRes.requestedSellPrice, 2.8);
  assert.equal(sellRes.sellReason, 'TAKE_PROFIT_TARGET');
  assert.equal(sellRes.actualSaleTime, saleTs);
  assert.equal(sellRes.actualHoldingMs, 23_000);
  // Original requested duration and broker expiry on openTrade remain completely untouched
  assert.equal(openTrade.requestedDuration, 50);
  assert.equal(openTrade.requestedDurationUnit, 'minutes');
  assert.equal(openTrade.brokerConfirmedExpiryMs, origBrokerExpiry);
  assert.equal(openTrade.chartTimeframeSeconds, 60);
});

test('J12. StrategyEvolutionManager chronological 70/30 OOS attribution flags < minSampleCount as uncalibrated', () => {
  const sem = new StrategyEvolutionManager(new InMemoryStorage());
  const baseTs = Date.now() - 100 * 60_000;

  const makeClosed = (i: number, duration: number, isWin: boolean): TradeRecord => ({
    id: `t_${i}`,
    timestamp: new Date(baseTs + i * 60_000).toISOString(),
    symbol: '1HZ10V',
    decision: 'CALL',
    amount: 1,
    confidence: 0.8,
    entryPrice: 1000,
    exitPrice: isWin ? 1005 : 995,
    profit: isWin ? 0.95 : -1,
    result: isWin ? 'WIN' : 'LOSS',
    duration,
    durationUnit: 'minutes',
    requestedDuration: duration,
    requestedDurationUnit: 'minutes',
    chartTimeframeSeconds: 60,
    agent: 'Consensus',
    regime: 'STRONG_UPTREND',
    mode: 'DEMO',
    strategyVersion: 'v4.1.0-baseline',
  });

  // Small sample bucket (4 trades < 8 minSampleCount) -> must be marked uncalibrated even with 100% win rate
  const smallTrades = [0, 1, 2, 3].map((i) => makeClosed(i, 45, true));
  const smallEval = sem.evaluateDurationHorizons({
    symbol: '1HZ10V',
    regime: 'STRONG_UPTREND',
    minSamples: 8,
    closedTrades: smallTrades,
  });
  assert.equal(smallEval.uncalibrated, true);
  assert.equal(smallEval.bestBucket, null);
  assert.equal(smallEval.buckets[0]?.uncalibrated, true);

  // Calibrated bucket (10 trades >= 8, chronological 70/30 OOS positive) + uncalibrated bucket
  const mixedTrades: TradeRecord[] = [
    ...smallTrades,
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => makeClosed(i + 10, 50, i !== 2)),
  ];
  const calEval = sem.evaluateDurationHorizons({
    symbol: '1HZ10V',
    regime: 'STRONG_UPTREND',
    minSamples: 8,
    outOfSampleRatio: 0.3,
    closedTrades: mixedTrades,
  });
  assert.equal(calEval.uncalibrated, false);
  assert.equal(calEval.bestBucket?.duration, 50);
  assert.equal(calEval.bestBucket?.outOfSampleTrades, 3);
  assert.ok((calEval.bestBucket?.outOfSampleExpectancy ?? 0) > 0);
});

test('J13. Hard guard forbids lengthening duration after losses in StrategyEvolutionManager and ACDE', () => {
  const sem = new StrategyEvolutionManager(new InMemoryStorage());
  const rejected = sem.validateCandidateProposal({
    proposedParameters: { ...BASELINE_STRATEGY_PARAMETERS },
    rationale: 'Extend horizon to 59m after consecutive losses',
    closedTrades: [],
    postLossDurationLengtheningRequested: true,
  });
  assert.equal(rejected.riskCheckPassed, false);
  assert.ok(
    rejected.riskRejectionReasons.some((r) => /Lengthening contract duration|recover losses/i.test(r))
  );

  // ACDE caps duration <= lastLossDuration inside 45..59m when consecutiveLosses > 0
  const engine = new AdaptiveContractDurationEngine();
  const candles = createSyntheticCandles(40, { rangePct: 0.002 });
  const capped = engine.computeMarketAwareDuration({
    symbol: '1HZ10V',
    candles,
    indicators: createBasicIndicators(candles[candles.length - 1].close),
    regime: { type: 'STRONG_UPTREND', confidence: 0.85 },
    confidence: 0.85,
    consecutiveLosses: 2,
    lastLossDuration: { value: 48, unit: 'minutes' },
    governance: {
      ...DEFAULT_DURATION_GOVERNANCE,
      recalibrationPolicy: { minSampleCount: 8, outOfSampleRatio: 0.3, neverLengthenAfterLoss: true },
    },
  });
  assert.equal(capped.unit, 'minutes');
  assert.ok(capped.duration >= 45 && capped.duration <= 48, `Expected ACDE horizon in 45..48m post-loss, got ${capped.duration}m`);
});

test('J14. UI unit labels, Deriv wire codes, and canonical presets strictly enforce 45–59 whole minutes', () => {
  assert.equal(formatDurationLabel(45, 'minutes'), '45m');
  assert.equal(formatDurationLabel(59, 'minutes'), '59m');

  assert.equal(toDerivDurationUnit('ticks'), 't');
  assert.equal(toDerivDurationUnit('seconds'), 's');
  assert.equal(toDerivDurationUnit('minutes'), 'm');
  assert.equal(toDerivDurationUnit('hours'), 'h');
  assert.equal(toDerivDurationUnit('days'), 'd');

  assert.equal(fromDerivDurationUnit('m'), 'minutes');
  assert.equal(normalizeDurationUnit('invalid'), null);

  assert.ok(PRESET_DURATIONS.length >= 5);
  for (const p of PRESET_DURATIONS) {
    assert.equal(p.unit, 'minutes');
    assert.ok(Number.isInteger(p.value) && p.value >= 45 && p.value <= 59);
  }
});

test('J15. Voice parser and SBAgent enforce strict 45–59 whole minutes across autonomy & voice inputs', () => {
  const validVoice = parseVoiceTradeCommand('Set duration to 52 minutes');
  assert.equal(validVoice?.type, 'SET_DURATION');
  assert.equal(validVoice?.payload?.duration, 52);
  assert.equal(validVoice?.payload?.unit, 'minutes');
  assert.match(validVoice?.feedbackMessage || '', /set to 52 minutes/i);

  for (const invalidPhrase of [
    'Set duration to 15 minutes',
    'Set duration to 60 minutes',
    'Set duration to 47.5 minutes',
    'Target 5 ticks',
    'Set duration to 30 seconds',
  ]) {
    const res = parseVoiceTradeCommand(invalidPhrase);
    assert.equal(res?.type, 'SET_DURATION');
    assert.match(res?.feedbackMessage || '', /rejected/i);
  }

  const autonomyCtx: AutonomySessionContext = {
    symbol: '1HZ10V',
    accountMode: 'DEMO',
    balance: 100,
    regime: 'STRONG_UPTREND',
    openExposure: 0,
    risk: DEFAULT_SBAGENT_PRESET.risk,
    allowedSymbols: DEFAULT_SBAGENT_PRESET.allowedSymbols,
    strategyRef: DEFAULT_SBAGENT_PRESET.strategyProfile,
  };
  SBAgent.onAutonomyGranted(autonomyCtx);
  const cfgRes = SBAgent.configureForAutonomy(autonomyCtx);
  assert.equal(cfgRes.ok, true);
  assert.equal(cfgRes.appliedSettings?.calibratedDurationUnit, 'minutes');
  assert.ok(
    Number.isInteger(cfgRes.appliedSettings?.calibratedDuration) &&
      (cfgRes.appliedSettings?.calibratedDuration ?? 0) >= 45 &&
      (cfgRes.appliedSettings?.calibratedDuration ?? 0) <= 59
  );
  SBAgent.onAutonomyRevoked('test_done');
});

test('J16. Target-Only +40% exact thresholds ($1/$5/$10/$20), sub-target hold, and legacy exit suppression', () => {
  assert.equal(calculateTargetProfitAmount(1), 0.4);
  assert.equal(calculateMinimumSaleValue(1), 1.4);
  assert.equal(calculateTargetProfitAmount(5), 2.0);
  assert.equal(calculateMinimumSaleValue(5), 7.0);
  assert.equal(calculateTargetProfitAmount(10), 4.0);
  assert.equal(calculateMinimumSaleValue(10), 14.0);
  assert.equal(calculateTargetProfitAmount(20), 8.0);
  assert.equal(calculateMinimumSaleValue(20), 28.0);

  const engine = new EarlySellingEngine();
  const futureExpiry = Math.floor(Date.now() / 1000) + 45 * 60;

  for (const stake of [1, 5, 10, 20]) {
    const minSale = calculateMinimumSaleValue(stake);
    // Below target (+10%, +25%, +39%) MUST HOLD
    for (const mult of [1.1, 1.25, 1.39]) {
      const bid = Number((stake * mult).toFixed(2));
      const holdRes = engine.evaluateContract({
        trade: {
          id: `t_${stake}_${mult}`,
          contract_id: 500 + stake,
          timestamp: new Date().toISOString(),
          mode: 'DEMO',
          symbol: '1HZ10V',
          amount: stake,
          decision: 'CALL',
          result: 'PENDING',
          profit: Number((bid - stake).toFixed(2)),
          bidPrice: bid,
          isDerivRealTime: true,
          isValidToSell: true,
          dateExpiry: futureExpiry,
          confidence: 0.25, // low confidence / deterioration must NOT sell early
          agent: 'Test',
          regime: 'STRONG_DOWNTREND', // reversal must NOT sell early
          duration: 45,
          durationUnit: 'minutes',
          entryPrice: 1000,
        },
        aiPrediction: {
          recommendation: 'SELL',
          confidence_score: 92,
          ai_predicted_win_probability: 0.92,
          regime_verdict: 'STRONG_DOWNTREND',
          primary_catalyst: 'Strong reversal',
          risk_factors: [],
          reason: 'Strong reversal',
        },
      });
      assert.equal(holdRes.evaluation.shouldSellNow, false, `Must HOLD stake $${stake} at bid $${bid}`);
      assert.equal(holdRes.evaluation.policyTriggered, null);
    }

    // Exact +40% boundary MUST SELL
    const hitRes = engine.evaluateContract({
      trade: {
        id: `t_${stake}_hit`,
        contract_id: 900 + stake,
        timestamp: new Date().toISOString(),
        mode: 'DEMO',
        symbol: '1HZ10V',
        amount: stake,
        decision: 'CALL',
        result: 'PENDING',
        profit: Number((minSale - stake).toFixed(2)),
        bidPrice: minSale,
        isDerivRealTime: true,
        isValidToSell: true,
        dateExpiry: futureExpiry,
        confidence: 0.75,
        agent: 'Test',
        regime: 'NEUTRAL',
        duration: 45,
        durationUnit: 'minutes',
        entryPrice: 1000,
      },
    });
    assert.equal(hitRes.evaluation.shouldSellNow, true, `Must SELL stake $${stake} at exact $${minSale}`);
    assert.equal(hitRes.evaluation.policyTriggered, 'TAKE_PROFIT_TARGET');
    assert.equal(hitRes.updatedTrade.targetSellState, 'TARGET_REACHED');
  }

  // Non-Deriv / simulated quotes must NOT trigger +40% auto-sell
  const simHold = engine.evaluateContract({
    trade: {
      id: 't_sim_quote',
      contract_id: 9999,
      timestamp: new Date().toISOString(),
      mode: 'DEMO',
      symbol: '1HZ10V',
      amount: 10,
      decision: 'CALL',
      result: 'PENDING',
      profit: 6,
      bidPrice: 16,
      isDerivRealTime: false,
      isValidToSell: true,
      dateExpiry: futureExpiry,
      confidence: 0.8,
      agent: 'Test',
      regime: 'UPTREND',
      duration: 45,
      durationUnit: 'minutes',
      entryPrice: 1000,
    },
  });
  assert.equal(simHold.evaluation.shouldSellNow, false);

  // TrailingStopEngine remains permanently non-triggering
  const tslRes = evaluateTrailingStop(
    {
      id: 't_tsl',
      timestamp: new Date().toISOString(),
      mode: 'DEMO',
      symbol: '1HZ10V',
      amount: 10,
      decision: 'CALL',
      result: 'PENDING',
      profit: 5,
      confidence: 0.8,
      agent: 'Test',
      regime: 'UPTREND',
      duration: 45,
      entryPrice: 1000,
      trailingStopEnabled: true,
      profitLockEnabled: true,
      currentTrailingStopPrice: 1005,
    },
    990
  );
  assert.equal(tslRes.isTriggered, false);
  assert.equal(tslRes.profitLockTriggeredNow, false);
  assert.equal(tslRes.updatedTrade.trailingStopEnabled, false);
  assert.equal(tslRes.updatedTrade.profitLockEnabled, false);
});

test('J17. Failed or rejected broker sell keeps contract open, releases sell lock, and never fabricates close', async () => {
  const broker = createBrokerStub({
    sellContract: async () => {
      throw new Error('Deriv sell rejected: Resale price below requested min_price');
    },
  });
  const controller = new ExecutionController({
    broker: broker.adapter,
    autonomy: new AutonomyManager(),
    configManager: new ConfigurationManager(new InMemoryStorage()),
    readinessGuard: new TradeReadinessGuard(),
    reconciler: new PortfolioReconciler(),
  });

  const openTrade: TradeRecord = {
    id: '551199',
    contract_id: 551199,
    timestamp: new Date().toISOString(),
    mode: 'DEMO',
    symbol: '1HZ10V',
    amount: 10,
    decision: 'CALL',
    result: 'OPEN',
    profit: 4.0,
    bidPrice: 14.0,
    isDerivRealTime: true,
    isValidToSell: true,
    dateExpiry: Math.floor(Date.now() / 1000) + 45 * 60,
    confidence: 0.8,
    agent: 'Test',
    regime: 'UPTREND',
    duration: 45,
    durationUnit: 'minutes',
    entryPrice: 1000,
    targetSellState: 'TARGET_REACHED',
  };

  const failRes = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: openTrade,
    minPrice: 14.0,
    policyTriggered: 'TARGET_40_PERCENT',
    reason: '+40% profit target achieved',
  });

  assert.equal(failRes.sold, false);
  assert.equal(failRes.status, 'FAILED');
  assert.equal(failRes.soldFor, undefined);
  assert.equal(controller.isSellPending('551199'), false);
});

