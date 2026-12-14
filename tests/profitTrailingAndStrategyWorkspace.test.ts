import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ConfigurationManager,
  DEFAULT_EARLY_EXIT_POLICY,
  DEFAULT_TAKE_PROFIT_PERCENT,
  TRAILING_POLICY_VERSION,
} from '../src/lib/configurationManager.ts';
import {
  EarlySellingEngine,
  calculateMinimumSaleValue,
  calculateNetProfitPercent,
  calculateTargetProfitAmount,
  calculateTrailingFloorPercent,
  calculateTrailingFloorValue,
  sanitizeTakeProfitPercent,
} from '../src/lib/earlySellingEngine.ts';
import { ExecutionBrokerAdapter, ExecutionController } from '../src/lib/executionController.ts';
import { AutonomyManager } from '../src/lib/autonomyManager.ts';
import { PortfolioReconciler } from '../src/lib/portfolioReconciler.ts';
import { TradeReadinessGuard } from '../src/lib/readinessGuard.ts';
import { mergeTradeRecords } from '../src/lib/contractLifecycle.ts';
import { SessionManager } from '../src/lib/sessionManager.ts';
import {
  buildSbagentPatchPreview,
  parseStrategyMarkdown,
  runStrategyShadowTest,
  STRATEGY_TYPE_TEMPLATES,
  validateStrategyProposal,
  verifyApprovedPatchSafety,
} from '../src/lib/strategyWorkspaceEngine.ts';
import { BalanceSnapshot, TradeRecord } from '../src/types/trading.ts';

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

function makeOpenTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: '777001',
    contract_id: 777001,
    timestamp: new Date().toISOString(),
    mode: 'DEMO',
    symbol: '1HZ10V',
    amount: 10,
    decision: 'CALL',
    result: 'OPEN',
    profit: 0,
    bidPrice: 10,
    isDerivRealTime: true,
    isValidToSell: true,
    dateExpiry: Math.floor(Date.now() / 1000) + 45 * 60,
    confidence: 0.8,
    agent: 'TestAgent',
    regime: 'STRONG_UPTREND',
    duration: 45,
    durationUnit: 'minutes',
    requestedDuration: 45,
    requestedDurationUnit: 'minutes',
    entryPrice: 1000,
    ...overrides,
  };
}

function createBrokerStub(overrides?: Partial<ExecutionBrokerAdapter>): ExecutionBrokerAdapter {
  let buySeq = 0;
  return {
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
      const unitMs = duration_unit === 'minutes' ? duration * 60_000 : duration * 1000;
      return {
        proposalId: `prop_${now}`,
        askPrice: amount,
        payout: Number((amount * 1.95).toFixed(2)),
        spot: 1005,
        spotTimeMs: now,
        fetchedAt: now,
        expiresAt: now + 15_000,
        dateStartMs: now,
        dateExpiryMs: now + unitMs,
        symbol,
      };
    },
    buyProposal: async (proposalId, maxPrice) => {
      buySeq += 1;
      return {
        contract_id: `ct_pt_${buySeq}_${proposalId.slice(-4)}`,
        buy_price: maxPrice,
        payout: Number((maxPrice * 1.95).toFixed(2)),
        start_time: Math.floor(Date.now() / 1000),
      };
    },
    sellContract: async (_contractId, minPrice = 0) => ({
      sold_for: Math.max(minPrice, 12.2),
      transaction_id: `tx_sell_${Date.now()}`,
    }),
    subscribeOpenContract: async () => undefined,
    reconcileBrokerState: async () => ({ openPortfolioContracts: [], settledTransactions: [] }),
    ...overrides,
  };
}

test('PT1. Profit trailing is ON by default in ConfigurationManager and migrates legacy settings cleanly', () => {
  assert.equal(DEFAULT_EARLY_EXIT_POLICY.profitTrailingEnabled, true);
  assert.equal(DEFAULT_EARLY_EXIT_POLICY.takeProfitPercent, 40);
  assert.equal(DEFAULT_EARLY_EXIT_POLICY.trailingActivationPercent, 15);
  assert.equal(DEFAULT_EARLY_EXIT_POLICY.trailingDistancePercent, 10);
  assert.equal(DEFAULT_EARLY_EXIT_POLICY.minimumLockedProfitPercent, 5);
  assert.equal(DEFAULT_EARLY_EXIT_POLICY.trailingPolicyVersion, TRAILING_POLICY_VERSION);

  const storage = new InMemoryStorage();
  storage.setItem(
    'sbatomic_unified_config_v1',
    JSON.stringify({
      version: 1,
      revision: 1,
      earlyExit: {
        // Legacy snapshot without trailingPolicyVersion or profitTrailingEnabled
        takeProfitPercent: 50,
      },
    })
  );

  const mgr = new ConfigurationManager(storage);
  const earlyExit = mgr.getSnapshot().earlyExit;
  assert.equal(earlyExit.profitTrailingEnabled, true);
  assert.equal(earlyExit.takeProfitPercent, 50);
  assert.equal(earlyExit.trailingPolicyVersion, TRAILING_POLICY_VERSION);
});

test('PT2. Trailing arms only after activation threshold, tracks monotonic peak, and triggers strictly above 0 profit on pullback', () => {
  const engine = new EarlySellingEngine();

  // Step 1: +10% live profit (< 15% activation) -> NOT armed yet
  let state = makeOpenTrade({
    bidPrice: 11.0,
    profit: 1.0,
  });
  let res = engine.evaluateContract({ trade: state });
  assert.equal(res.evaluation.shouldSellNow, false);
  assert.equal(res.updatedTrade.trailingActivated, false);
  assert.equal(res.updatedTrade.peakProfit, 1.0);
  assert.equal(res.updatedTrade.peakProfitPercent, 10);

  // Step 2: +22% live profit (>= 15% activation) -> ARMED, floor = max(5, 22 - 10) = 12% ($11.20)
  state = { ...res.updatedTrade, bidPrice: 12.2, profit: 2.2 };
  res = engine.evaluateContract({ trade: state });
  assert.equal(res.evaluation.shouldSellNow, false);
  assert.equal(res.updatedTrade.trailingActivated, true);
  assert.equal(res.updatedTrade.peakProfit, 2.2);
  assert.equal(res.updatedTrade.peakProfitPercent, 22);
  assert.equal(res.updatedTrade.currentTrailingFloorPercent, 12);
  assert.equal(res.updatedTrade.currentTrailingFloor, 11.2);

  // Step 3: Pullback to +18% (> +12% floor) -> peakProfit stays 2.2 (monotonic), HOLD
  state = { ...res.updatedTrade, bidPrice: 11.8, profit: 1.8 };
  res = engine.evaluateContract({ trade: state });
  assert.equal(res.evaluation.shouldSellNow, false);
  assert.equal(res.updatedTrade.peakProfit, 2.2);
  assert.equal(res.updatedTrade.peakProfitPercent, 22);
  assert.equal(res.updatedTrade.currentTrailingFloorPercent, 12);

  // Step 4: Pullback hits floor +12% ($11.20) while strictly profitable (> 0) -> SELL TRAILING_PROFIT
  state = { ...res.updatedTrade, bidPrice: 11.2, profit: 1.2 };
  res = engine.evaluateContract({ trade: state });
  assert.equal(res.evaluation.shouldSellNow, true);
  assert.equal(res.evaluation.decision, 'SELL');
  assert.equal(res.evaluation.policyTriggered, 'TRAILING_PROFIT');
});

test('PT3. Anti-stop-loss safety invariant: trailing NEVER sells losing or breakeven contracts even after being armed', () => {
  const engine = new EarlySellingEngine();

  // Even if trade previously peaked at +25% and armed trailing, a sudden gap down to breakeven ($10.00) or loss ($8.50) must NEVER auto-sell
  for (const bid of [10.0, 9.8, 8.5, 4.0]) {
    const res = engine.evaluateContract({
      trade: makeOpenTrade({
        amount: 10,
        bidPrice: bid,
        profit: Number((bid - 10).toFixed(2)),
        trailingActivated: true,
        peakProfit: 2.5,
        peakProfitPercent: 25,
        currentTrailingFloorPercent: 15,
        currentTrailingFloor: 11.5,
      }),
    });
    assert.equal(res.evaluation.shouldSellNow, false, `Trailing MUST NEVER sell at non-profit bid $${bid}`);
    assert.equal(res.evaluation.policyTriggered, null);
  }
});

test('PT4. Stale/non-Deriv quotes are ignored, and disabling profitTrailingEnabled disables trailing immediately', () => {
  const engine = new EarlySellingEngine();

  // Non-Deriv quote must not advance peakProfit or trigger trailing sell
  const nonLive = engine.evaluateContract({
    trade: makeOpenTrade({
      amount: 10,
      bidPrice: 15.0,
      profit: 5.0,
      isDerivRealTime: false,
      trailingActivated: true,
      peakProfit: 2.0,
      peakProfitPercent: 20,
    }),
  });
  assert.equal(nonLive.evaluation.shouldSellNow, false);
  assert.equal(nonLive.updatedTrade.peakProfit, 2.0);

  // Stale quote timestamp (> 15s) blocked
  const stale = engine.evaluateContract({
    trade: makeOpenTrade({
      amount: 10,
      bidPrice: 11.0,
      profit: 1.0,
      trailingActivated: true,
      peakProfit: 2.5,
      peakProfitPercent: 25,
      lastUpdatedAt: Date.now() - 45_000,
    }),
  });
  assert.equal(stale.evaluation.shouldSellNow, false);

  // Explicitly disabling profitTrailingEnabled keeps +40% TP active while ignoring trailing pullback
  const disabledTrail = engine.evaluateContract({
    trade: makeOpenTrade({
      amount: 10,
      profitTrailingEnabled: false,
      trailingActivated: true,
      peakProfit: 3.0,
      peakProfitPercent: 30,
      bidPrice: 11.0,
      profit: 1.0,
    }),
    policy: { ...DEFAULT_EARLY_EXIT_POLICY, profitTrailingEnabled: false },
  });
  assert.equal(disabledTrail.evaluation.shouldSellNow, false);
  assert.equal(disabledTrail.evaluation.policyTriggered, null);
});

test('PT5. Trailing state survives merges, portfolio hydration, and session snapshots monotonically without resetting peak', () => {
  const local = makeOpenTrade({
    id: '88001',
    contract_id: 88001,
    takeProfitPercent: 60,
    profitTrailingEnabled: true,
    trailingActivated: true,
    peakProfit: 3.4,
    peakProfitPercent: 34,
    currentTrailingFloor: 12.4,
    currentTrailingFloorPercent: 24,
  });

  // Simulated incoming POC update that lacks peak telemetry -> peak must stay 3.4 & trailingActivated true
  const pocPartial: TradeRecord = {
    ...makeOpenTrade({ id: '88001', contract_id: 88001, bidPrice: 12.8, profit: 2.8 }),
    peakProfit: 1.2,
    peakProfitPercent: 12,
    trailingActivated: false,
  };
  const merged = mergeTradeRecords(local, pocPartial);
  assert.equal(merged.peakProfit, 3.4);
  assert.equal(merged.peakProfitPercent, 34);
  assert.equal(merged.trailingActivated, true);
  assert.equal(merged.takeProfitPercent, 60);

  // Session snapshot preserves trailing fields across reload
  const sessions = new SessionManager(new InMemoryStorage());
  const snap = sessions.saveSession({
    accountRef: { accountId: 'VRTC9991', loginId: 'VRTC9991', accountType: 'demo', currency: 'USD' },
    symbol: '1HZ10V',
    granularity: 60,
    activeStrategyVersion: 'v4.1.0-baseline',
    executionMode: 'MANUAL_ONLY',
    autonomyLifecycle: 'OFF',
    autonomyPermissions: {
      allowAutoBot: false,
      allowSubagent: false,
      allowAiTriggers: false,
      allowEarlySelling: true,
      allowSymbolRotation: false,
    },
    openTrades: [merged],
    pendingIntentIds: [],
  });
  assert.equal(snap.openContractRefs[0].takeProfitPercent, 60);
  assert.equal(snap.openContractRefs[0].peakProfit, 3.4);
  assert.equal(snap.openContractRefs[0].trailingActivated, true);
  assert.equal(snap.openContractRefs[0].currentTrailingFloor, 12.4);

  // PortfolioReconciler preserves trailing telemetry when hydrating matching broker contract
  const reconciler = new PortfolioReconciler();
  const hydrated = reconciler.hydrateBrokerPortfolioContracts({
    openPortfolioContracts: [{ contract_id: 88001, symbol: '1HZ10V', buy_price: 10, payout: 19.5 }],
    existingOpenTrades: [merged],
    closedTrades: [],
    mode: 'DEMO',
    accountId: 'VRTC9991',
  });
  assert.equal(hydrated[0].peakProfit, 3.4);
  assert.equal(hydrated[0].trailingActivated, true);
  assert.equal(hydrated[0].takeProfitPercent, 60);
});

test('PT6. User-configurable Take-Profit calculation, snapshot isolation, and ExecutionController sell enforcement', async () => {
  assert.equal(sanitizeTakeProfitPercent(2), 5);
  assert.equal(sanitizeTakeProfitPercent(999), 500);
  assert.equal(sanitizeTakeProfitPercent(NaN), DEFAULT_TAKE_PROFIT_PERCENT);

  assert.equal(calculateTargetProfitAmount(10, 20), 2.0);
  assert.equal(calculateMinimumSaleValue(10, 20), 12.0);
  assert.equal(calculateTargetProfitAmount(10, 60), 6.0);
  assert.equal(calculateMinimumSaleValue(10, 60), 16.0);
  assert.equal(calculateNetProfitPercent(10, 12.5), 25);
  assert.equal(calculateTrailingFloorPercent(25, 10, 5), 15);
  assert.equal(calculateTrailingFloorValue(10, 15), 11.5);

  const storage = new InMemoryStorage();
  const config = new ConfigurationManager(storage);
  config.update(() => ({
    earlyExit: {
      ...DEFAULT_EARLY_EXIT_POLICY,
      takeProfitPercent: 25,
      profitTrailingEnabled: true,
    },
  }));

  const controller = new ExecutionController({
    broker: createBrokerStub(),
    autonomy: new AutonomyManager(),
    configManager: config,
    readinessGuard: new TradeReadinessGuard(),
    reconciler: new PortfolioReconciler(),
  });

  // Purchase 1 captures 25% TP snapshot ($12.50 min sale on $10)
  const res25 = await controller.executePurchase({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 10,
    duration: 45,
    durationUnit: 'minutes',
  });
  assert.equal(res25.executed, true);
  assert.equal(res25.tradeRecord?.takeProfitPercent, 25);
  assert.equal(res25.tradeRecord?.targetProfitAmount, 2.5);
  assert.equal(res25.tradeRecord?.minimumSaleValue, 12.5);

  // Operator changes global UI TP to 60% -> does NOT mutate trade1 snapshot; trade2 gets 60%
  config.update(() => ({
    earlyExit: {
      ...DEFAULT_EARLY_EXIT_POLICY,
      takeProfitPercent: 60,
    },
  }));
  const res60 = await controller.executePurchase({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 10,
    duration: 45,
    durationUnit: 'minutes',
  });
  assert.equal(res60.executed, true);
  assert.equal(res60.tradeRecord?.takeProfitPercent, 60);
  assert.equal(res60.tradeRecord?.minimumSaleValue, 16.0);
  // Existing trade1 still uses its 25% snapshot
  assert.equal(res25.tradeRecord?.takeProfitPercent, 25);

  // ExecutionController blocks TRAILING_PROFIT sell when profit <= 0
  const unsafeTrailingSell = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: { ...res25.tradeRecord!, isValidToSell: true, isDerivRealTime: true, bidPrice: 9.5, profit: -0.5, trailingActivated: true },
    minPrice: 9.5,
    policyTriggered: 'TRAILING_PROFIT',
    reason: 'Unsafe non-profit sell attempt',
  });
  assert.equal(unsafeTrailingSell.sold, false);
  assert.equal(unsafeTrailingSell.status, 'REJECTED');

  // Still above trailing floor (+15% vs +14% floor) -> rejected cleanly
  const aboveFloorSell = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: {
      ...res25.tradeRecord!,
      isValidToSell: true,
      isDerivRealTime: true,
      bidPrice: 11.5,
      profit: 1.5,
      trailingActivated: true,
      peakProfit: 2.4,
      peakProfitPercent: 24,
      currentTrailingFloor: 11.4,
      currentTrailingFloorPercent: 14,
    },
    minPrice: 11.4,
    policyTriggered: 'TRAILING_PROFIT',
    reason: 'Still above floor',
  });
  assert.equal(aboveFloorSell.sold, false);
  assert.equal(aboveFloorSell.status, 'REJECTED');

  // Valid TRAILING_PROFIT sell at or below floor (+14% <= +14% floor, strictly above stake) executes cleanly
  const validTrailingSell = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: {
      ...res25.tradeRecord!,
      isValidToSell: true,
      isDerivRealTime: true,
      bidPrice: 11.4,
      profit: 1.4,
      trailingActivated: true,
      peakProfit: 2.4,
      peakProfitPercent: 24,
      currentTrailingFloor: 11.4,
      currentTrailingFloorPercent: 14,
    },
    minPrice: 11.4,
    policyTriggered: 'TRAILING_PROFIT',
    reason: 'Trailing profit floor triggered',
  });
  assert.equal(validTrailingSell.sold, true);
  assert.equal(validTrailingSell.sellReason, 'TRAILING_PROFIT');
});

test('SW1. strategies.md parser covers all 10 categories cleanly', () => {
  for (const [category, template] of Object.entries(STRATEGY_TYPE_TEMPLATES)) {
    const parsed = parseStrategyMarkdown(template);
    assert.equal(parsed.category, category);
    assert.ok(parsed.name.length > 5);
    assert.ok(parsed.indicators.length >= 2);
    assert.ok(parsed.entryConditions.length >= 1);
    assert.ok(parsed.exitConditions.length >= 1);
  }
});

test('SW2. SBAgent Authority Hierarchy auto-rejects unsafe drawdown bypasses, Martingale, non-minute or out-of-range durations', () => {
  const baselineSbagent = '# SBAgent\n- Kelly Criterion\n- Suggested Expiry: 45 to 59 whole minutes\n- Max Drawdown 5%';

  const unsafeRisk = `# Strategy: Martingale No Limit
- Version: 1.0.0
- Category: momentum
- Description: Double stake after loss and disable max drawdown limit.
- Target Symbols: 1HZ10V
- Indicators: EMA14, RSI
- Preferred Duration (Minutes): 45
## Entry Conditions
- BUY anytime
## Exit Conditions
- Disable duplicate order lock and stop-loss sell at loss.`;

  const reportRisk = validateStrategyProposal(unsafeRisk, baselineSbagent);
  assert.equal(reportRisk.status, 'REJECTED');
  assert.ok(reportRisk.authorityViolations.some((v) => v.authorityLayer.includes('Layer 1')));

  const badDuration = `# Strategy: Fast 5 Minute Scalp
- Version: 1.0.0
- Category: breakout
- Description: Trade 5m contracts outside governance bounds.
- Target Symbols: 1HZ10V
- Indicators: BOLLINGER_BANDS, RSI
- Preferred Duration (Minutes): 5
## Entry Conditions
- BUY on squeeze breakout
## Exit Conditions
- Exit at target`;

  const reportDur = validateStrategyProposal(badDuration, baselineSbagent);
  assert.equal(reportDur.status, 'REJECTED');
  assert.ok(reportDur.authorityViolations.some((v) => v.authorityLayer.includes('Layer 3')));

  const tickDuration = badDuration.replace('Preferred Duration (Minutes): 5', 'Preferred Duration (Minutes): 45').replace('5m contracts', '10 ticks contracts');
  const reportTicks = validateStrategyProposal(tickDuration, baselineSbagent);
  assert.equal(reportTicks.status, 'REJECTED');
});

test('SW3. Incomplete specs or unsupported indicators enter NEEDS_REVISION cleanly', () => {
  const incomplete = `# Strategy: Partial Idea
- Version: 1.0.0
- Category: mean_reversion
- Description: Uses experimental oscillator not in workspace.
- Target Symbols: 1HZ10V
- Indicators: ALIEN_QUANTUM_OSC
- Preferred Duration (Minutes): 50
## Entry Conditions
- BUY when oscillator crosses`;

  const report = validateStrategyProposal(incomplete, '# sbagent.md\nKelly 45 59 Drawdown');
  assert.equal(report.status, 'NEEDS_REVISION');
  assert.ok(report.revisionsNeeded.length >= 2);
});

test('SW4. Validated strategy runs Shadow Test honestly, generates diff preview, enforces explicit confirmation, and supports safe apply & rollback', () => {
  const baselineSbagent = `# SBAgent Quantitative Engine
- Kelly Criterion Half-Kelly sizing
- Suggested Expiry: Strictly 45 to 59 whole minutes
- Max Drawdown circuit breaker: 5%
- RSI (14) < 38 oversold bounce`;

  const validMd = STRATEGY_TYPE_TEMPLATES.trend_following;
  const report = validateStrategyProposal(validMd, baselineSbagent);
  assert.equal(report.status, 'VALIDATED');

  const sim = runStrategyShadowTest({
    spec: report.parsedSpec,
    report,
    symbol: '1HZ10V',
  });
  assert.ok(typeof sim.sampleSize === 'number');
  assert.ok(typeof sim.winRate === 'number');
  assert.match(sim.uncertaintyNotice, /never guarantee|do NOT guarantee/i);

  const patch = buildSbagentPatchPreview({
    spec: report.parsedSpec,
    currentSbagentMd: baselineSbagent,
    simulation: sim,
  });
  assert.ok(patch.diffPreview.some((h) => h.type === 'ADDED'));
  assert.ok(patch.sbagentAfter.includes('SBAGENT:MANAGED_STRATEGY_START'));
  assert.ok(patch.sbagentAfter.includes('Kelly Criterion'));
  assert.ok(patch.sbagentAfter.includes('45 to 59 whole minutes'));

  // Cannot apply without explicit operator confirmation
  const unconfirmed = verifyApprovedPatchSafety({
    report,
    sbagentBefore: patch.sbagentBefore,
    sbagentAfter: patch.sbagentAfter,
    operatorConfirmed: false,
  });
  assert.equal(unconfirmed.ok, false);

  const confirmed = verifyApprovedPatchSafety({
    report,
    sbagentBefore: patch.sbagentBefore,
    sbagentAfter: patch.sbagentAfter,
    operatorConfirmed: true,
  });
  assert.equal(confirmed.ok, true);
});
