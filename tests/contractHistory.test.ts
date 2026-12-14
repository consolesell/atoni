import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildAccountHistoryScope,
  contractIdsMatch,
  getCanonicalTradeKey,
  isEarlySoldTrade,
  isLosingTrade,
  isOpenTrade,
  isSettledClosedResult,
  isTerminalTrade,
  isWinningTrade,
  LocalContractHistoryStore,
  mergeTradeLists,
  mergeTradeRecords,
  normalizeContractId,
  normalizeSettledResult,
} from '../src/lib/contractLifecycle.ts';
import { AutonomyManager } from '../src/lib/autonomyManager.ts';
import { ConfigurationManager } from '../src/lib/configurationManager.ts';
import { ExecutionBrokerAdapter, ExecutionController } from '../src/lib/executionController.ts';
import { FirebaseSyncManager, FirestoreSyncTransport } from '../src/lib/firebaseSyncManager.ts';
import { PortfolioReconciler } from '../src/lib/portfolioReconciler.ts';
import { TradeReadinessGuard } from '../src/lib/readinessGuard.ts';
import { calculateCoreRiskMetrics } from '../src/lib/riskEngine.ts';
import { StrategyEvolutionManager } from '../src/lib/strategyEvolutionManager.ts';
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

function makeTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: '9001001',
    contract_id: 9001001,
    timestamp: new Date(Date.now() - 10_000).toISOString(),
    mode: 'DEMO',
    symbol: '1HZ10V',
    amount: 5,
    decision: 'CALL',
    result: 'PENDING',
    profit: 0,
    payout: 9.75,
    confidence: 0.78,
    agent: 'Consensus',
    regime: 'UPTREND',
    duration: 45,
    durationUnit: 'minutes',
    requestedDuration: 45,
    requestedDurationUnit: 'minutes',
    entryPrice: 1000.25,
    ...overrides,
  };
}

function createFreshBalanceSnapshot(amount = 500): BalanceSnapshot {
  const now = Date.now();
  return {
    account_id: 'VRTC1122',
    login_id: 'VRTC1122',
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

test('H1. Canonical contract_id normalization, matching, and proposalId separation', () => {
  assert.equal(normalizeContractId(9001001), '9001001');
  assert.equal(normalizeContractId(' 9001001 '), '9001001');
  assert.equal(normalizeContractId(undefined), null);
  assert.equal(normalizeContractId('null'), null);

  assert.equal(contractIdsMatch(9001001, '9001001'), true);
  assert.equal(contractIdsMatch(9001001, '9001002'), false);

  const tradeWithBoth = makeTrade({ id: 'prop_abc', contract_id: 55443322, proposalId: 'prop_abc' });
  assert.equal(getCanonicalTradeKey(tradeWithBoth), '55443322');
});

test('H2. Lifecycle status helpers handle WIN, LOSS, WON, LOST, SOLD, OPEN, PENDING, CANCELLED, FAILED consistently', () => {
  assert.equal(isOpenTrade(makeTrade({ result: 'PENDING' })), true);
  assert.equal(isOpenTrade(makeTrade({ result: 'OPEN' })), true);
  assert.equal(isOpenTrade(makeTrade({ result: 'SOLD' })), false);

  assert.equal(isTerminalTrade(makeTrade({ result: 'SOLD' })), true);
  assert.equal(isTerminalTrade(makeTrade({ result: 'CANCELLED' })), true);
  assert.equal(isTerminalTrade(makeTrade({ result: 'FAILED' })), true);

  assert.equal(isSettledClosedResult('WON'), true);
  assert.equal(isSettledClosedResult('LOST'), true);
  assert.equal(isSettledClosedResult('SOLD'), true);
  assert.equal(isSettledClosedResult('CANCELLED'), false);

  const soldProfit = makeTrade({ result: 'SOLD', earlyExited: true, profit: 1.8 });
  const soldLoss = makeTrade({ result: 'SOLD', earlyExited: true, profit: -1.4 });
  assert.equal(isEarlySoldTrade(soldProfit), true);
  assert.equal(isWinningTrade(soldProfit), true);
  assert.equal(isLosingTrade(soldProfit), false);
  assert.equal(isWinningTrade(soldLoss), false);
  assert.equal(isLosingTrade(soldLoss), true);

  assert.equal(normalizeSettledResult({ pocStatus: 'sold', profit: 2.0, earlyExited: true }), 'SOLD');
  assert.equal(normalizeSettledResult({ pocStatus: 'won', profit: 4.5 }), 'WIN');
  assert.equal(normalizeSettledResult({ pocStatus: 'lost', profit: -5 }), 'LOSS');
  assert.equal(normalizeSettledResult({ pocStatus: 'cancelled', profit: 0 }), 'CANCELLED');
});

test('H3. ExecutionController rejects missing contract_id, keys by real contract_id, and gates early sell on is_valid_to_sell', async () => {
  const storage = new InMemoryStorage();
  const configManager = new ConfigurationManager(storage);
  const autonomy = new AutonomyManager();
  let returnMissingContractId = false;

  const broker: ExecutionBrokerAdapter = {
    getConnectionState: () => 'ONLINE',
    getAuthSession: () => ({
      isAuthorized: true,
      loginid: 'VRTC1122',
      accountId: 'VRTC1122',
      currency: 'USD',
      accountType: 'demo',
    }),
    getSelectedAccountId: () => 'VRTC1122',
    getBalanceSnapshot: () => createFreshBalanceSnapshot(500),
    areRequiredSubscriptionsActive: () => true,
    requestProposalQuote: async ({ amount, symbol, duration, duration_unit }) => {
      const now = Date.now();
      const unitMs = duration_unit === 'minutes' ? duration * 60_000 : duration * 1000;
      return {
        proposalId: `prop_${now}`,
        askPrice: amount,
        payout: Number((amount * 1.95).toFixed(2)),
        spot: 1001.5,
        spotTimeMs: now,
        fetchedAt: now,
        expiresAt: now + 15_000,
        dateStartMs: now,
        dateExpiryMs: now + unitMs,
        symbol,
        brokerDurationVerified: true,
      };
    },
    buyProposal: async (_proposalId, maxPrice) => ({
      contract_id: returnMissingContractId ? '' : 778899,
      buy_price: maxPrice,
      payout: Number((maxPrice * 1.95).toFixed(2)),
      start_time: Math.floor(Date.now() / 1000),
      transaction_id: 9911,
    }),
    sellContract: async (_id, price) => ({ sold_for: price || 3.2, transaction_id: 9912 }),
    subscribeOpenContract: async () => undefined,
    reconcileBrokerState: async () => ({ openPortfolioContracts: [], settledTransactions: [] }),
  };

  const controller = new ExecutionController({
    broker,
    autonomy,
    configManager,
    readinessGuard: new TradeReadinessGuard(),
    reconciler: new PortfolioReconciler(),
  });

  // Missing contract_id -> hard failure
  returnMissingContractId = true;
  const badRes = await controller.executePurchase({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 5,
    duration: 45,
    durationUnit: 'minutes',
  });
  assert.equal(badRes.executed, false);
  assert.equal(badRes.status, 'FAILED');

  // Valid purchase -> canonical contract_id key != proposalId, +40% target populated
  returnMissingContractId = false;
  const okRes = await controller.executePurchase({
    source: 'MANUAL',
    symbol: '1HZ10V',
    contractType: 'CALL',
    stake: 5,
    duration: 45,
    durationUnit: 'minutes',
  });
  assert.equal(okRes.executed, true);
  assert.equal(okRes.tradeRecord?.id, '778899');
  assert.equal(okRes.tradeRecord?.contract_id, 778899);
  assert.equal(okRes.tradeRecord?.targetProfitAmount, 2);
  assert.equal(okRes.tradeRecord?.minimumSaleValue, 7);
  assert.equal(okRes.tradeRecord?.targetSellState, 'MONITORING');
  assert.notEqual(okRes.tradeRecord?.id, okRes.tradeRecord?.proposalId);

  // Sell blocked cleanly when isValidToSell is false
  const blockedSell = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: makeTrade({ id: '778899', contract_id: 778899, isValidToSell: false, isDerivRealTime: true, bidPrice: 7.0 }),
    policyTriggered: 'TARGET_40_PERCENT',
    reason: 'Target +40% attempt without valid_to_sell',
  });
  assert.equal(blockedSell.sold, false);

  // Autonomous early sell below +40% ($3.20 on $5 stake) is strictly rejected
  const blockedSubTargetAutoSell = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: makeTrade({ id: '778899', contract_id: 778899, isValidToSell: true, isDerivRealTime: true, bidPrice: 3.2 }),
    policyTriggered: 'TARGET_40_PERCENT',
    minPrice: 3.2,
    reason: 'Below target',
  });
  assert.equal(blockedSubTargetAutoSell.sold, false);

  // Autonomous +40% sell succeeds cleanly when live bid >= 1.40x stake ($7.00 on $5)
  const autoTargetSell = await controller.executeSell({
    source: 'EARLY_SELLING',
    trade: makeTrade({ id: '778899', contract_id: 778899, isValidToSell: true, isDerivRealTime: true, bidPrice: 7.0 }),
    policyTriggered: 'TARGET_40_PERCENT',
    minPrice: 7.0,
    reason: '+40% profit target achieved',
  });
  assert.equal(autoTargetSell.sold, true);
  assert.equal(autoTargetSell.soldFor, 7.0);
  assert.equal(autoTargetSell.profit, 2.0);
  assert.equal(autoTargetSell.sellReason, 'TAKE_PROFIT_TARGET');

  // Independent manual resale remains permitted at operator price when isValidToSell is true
  const manualSell = await controller.executeSell({
    source: 'MANUAL',
    trade: makeTrade({ id: '778899', contract_id: 778899, isValidToSell: true }),
    minPrice: 3.2,
    reason: 'Manual operator exit',
  });
  assert.equal(manualSell.sold, true);
  assert.equal(manualSell.soldFor, 3.2);
  assert.equal(manualSell.sellReason, 'MANUAL');
});

test('H4. Late POC enrichment merges cleanly without reverting terminal outcome or double-counting StrategyEvolution', () => {
  const storage = new InMemoryStorage();
  const strategy = new StrategyEvolutionManager(storage);

  const initialSell = makeTrade({
    id: '881122',
    contract_id: 881122,
    result: 'SOLD',
    earlyExited: true,
    sellReason: 'TARGET_40_PERCENT',
    targetProfitAmount: 2.0,
    minimumSaleValue: 7.0,
    targetSellState: 'BROKER_CONFIRMED_SOLD',
    profit: 2.0,
    sellPrice: 7.0,
    exitPrice: undefined,
    settlementSource: 'SELL_RESPONSE',
  });

  const latePocEnrichment = makeTrade({
    id: '881122',
    contract_id: '881122',
    result: 'WIN',
    profit: 2.02,
    exitPrice: 1004.88,
    exitSpot: 1004.88,
    settlementSource: 'POC_STREAM',
  });

  const merged = mergeTradeRecords(initialSell, latePocEnrichment);
  // Preserves SOLD badge and TARGET_40_PERCENT reason while picking up authoritative exitPrice & profit
  assert.equal(merged.result, 'SOLD');
  assert.equal(merged.earlyExited, true);
  assert.equal(merged.sellReason, 'TARGET_40_PERCENT');
  assert.equal(merged.exitPrice, 1004.88);
  assert.equal(merged.profit, 2.02);

  // Stale PENDING update cannot revert terminal SOLD outcome
  const revertedAttempt = mergeTradeRecords(merged, { id: '881122', result: 'PENDING', profit: 0 });
  assert.equal(revertedAttempt.result, 'SOLD');
  assert.equal(revertedAttempt.profit, 2.02);
  assert.equal(revertedAttempt.sellReason, 'TARGET_40_PERCENT');

  // StrategyEvolutionManager deduplicates same contract_id
  strategy.recordCompletedTrade(merged, false);
  strategy.recordCompletedTrade({ ...merged, profit: 2.0 }, false);
  const activeMetrics = strategy.getActiveVersion().metrics;
  assert.equal(activeMetrics.tradesCount, 1);
  assert.equal(activeMetrics.wins, 1);
});

test('H5. PortfolioReconciler preserves open trades on disconnect and recovers portfolio & statement settlements cleanly', () => {
  const reconciler = new PortfolioReconciler();
  const localOpen = makeTrade({ id: '44001', contract_id: 44001, result: 'PENDING', amount: 5 });

  // Temporary disconnect (portfolio not verified) must NOT drop open trades
  const duringDisconnect = reconciler.reconcile({
    openTrades: [localOpen],
    broker: { openPortfolioContracts: [], portfolioChecked: false, statementChecked: false },
  });
  assert.equal(duringDisconnect.updatedOpenTrades.length, 1);

  // Hydrate portfolio contracts (recovers unseen contract 44002 without duplicating 44001)
  const hydrated = reconciler.hydrateBrokerPortfolioContracts({
    openPortfolioContracts: [
      { contract_id: 44001, symbol: '1HZ10V', buy_price: 5, payout: 9.75 },
      { contract_id: 44002, symbol: 'R_25', buy_price: 10, payout: 19.5, contract_type: 'PUT', date_start: Math.floor(Date.now() / 1000) },
    ],
    existingOpenTrades: [localOpen],
    closedTrades: [],
    mode: 'DEMO',
    accountId: 'VRTC1122',
  });
  assert.equal(hydrated.length, 2);
  assert.ok(hydrated.some((t) => contractIdsMatch(t.contract_id, 44002) && t.symbol === 'R_25'));

  // Statement recovery resolves missed settlement for 44002
  const recovered = reconciler.resolveBrokerStatementSettlements({
    settledTransactions: [
      { contract_id: 44002, action_type: 'buy', amount: -10, shortcode: 'PUT_R_25_10_123_180', transaction_time: Math.floor(Date.now() / 1000) - 180 },
      { contract_id: 44002, action_type: 'sell', amount: 19.5, sell_price: 19.5, buy_price: 10, shortcode: 'PUT_R_25_10_123_180', transaction_time: Math.floor(Date.now() / 1000) },
    ],
    openTrades: hydrated,
    closedTrades: [],
    mode: 'DEMO',
    accountId: 'VRTC1122',
  });
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].result, 'WIN');
  assert.equal(recovered[0].profit, 9.5);
});

test('H6. Consistent P&L & win-rate across riskEngine and portfolioReconciler for mixed WIN/WON/LOSS/LOST/SOLD/OPEN/CANCELLED', () => {
  const trades: TradeRecord[] = [
    makeTrade({ id: '1', contract_id: 1, result: 'WIN', profit: 4.5, amount: 5 }),
    makeTrade({ id: '2', contract_id: 2, result: 'WON', profit: 4.5, amount: 5 }),
    makeTrade({ id: '3', contract_id: 3, result: 'SOLD', earlyExited: true, profit: 1.5, amount: 5 }),
    makeTrade({ id: '4', contract_id: 4, result: 'LOSS', profit: -5, amount: 5 }),
    makeTrade({ id: '5', contract_id: 5, result: 'LOST', profit: -5, amount: 5 }),
    makeTrade({ id: '6', contract_id: 6, result: 'SOLD', earlyExited: true, profit: -2, amount: 5 }),
    makeTrade({ id: '7', contract_id: 7, result: 'OPEN', profit: 0, amount: 5 }),
    makeTrade({ id: '8', contract_id: 8, result: 'CANCELLED', profit: 0, amount: 5 }),
  ];

  const reconciler = new PortfolioReconciler();
  const pnlSummary = reconciler.computePnLSummary([], trades);
  const riskMetrics = calculateCoreRiskMetrics(trades, 500);

  // Only first 6 are settled closed trades (3 wins: #1,#2,#3; 3 losses: #4,#5,#6)
  assert.equal(pnlSummary.realizedPnL, -1.5);
  assert.equal(pnlSummary.openContractsCount, 0);

  assert.equal(riskMetrics.totalTrades, 6);
  assert.equal(riskMetrics.winningTrades, 3);
  assert.equal(riskMetrics.losingTrades, 3);
  assert.equal(riskMetrics.winRate, 50);
  assert.equal(Number((riskMetrics.grossProfits - riskMetrics.grossLosses).toFixed(2)), -1.5);
});

test('H7. Account-scoped LocalContractHistoryStore isolates accounts, strips secrets, and FirebaseSyncManager prevents terminal overwrites', async () => {
  const storage = new InMemoryStorage();
  const store = new LocalContractHistoryStore(storage);

  const scopeDemo = buildAccountHistoryScope('VRTC1111', false);
  const scopeReal = buildAccountHistoryScope('CR2222', true);

  const secretPollutedTrade = {
    ...makeTrade({ id: '301', contract_id: 301, result: 'WIN', profit: 4.5 }),
    token: 'SECRET_SHOULD_BE_STRIPPED',
  } as any;

  store.save(scopeDemo, [], [secretPollutedTrade]);
  store.save(scopeReal, [], [makeTrade({ id: '302', contract_id: 302, result: 'LOSS', profit: -5, mode: 'REAL' })]);

  const loadedDemo = store.load(scopeDemo);
  const loadedReal = store.load(scopeReal);
  assert.equal(loadedDemo.closedTrades.length, 1);
  assert.equal(loadedDemo.closedTrades[0].id, '301');
  assert.equal((loadedDemo.closedTrades[0] as any).token, undefined);
  assert.equal(loadedReal.closedTrades.length, 1);
  assert.equal(loadedReal.closedTrades[0].id, '302');

  // FirebaseSyncManager terminal-outcome overwrite protection (local queue + remote conflict)
  const remoteDb = new Map<string, Record<string, any>>([
    ['users/u1/tradingHistory/999', makeTrade({ id: '999', contract_id: 999, result: 'WIN', profit: 4.75 })],
  ]);
  const transport: FirestoreSyncTransport = {
    readDoc: async (segs) => remoteDb.get(segs.join('/')) ?? null,
    writeDoc: async (segs, data) => {
      remoteDb.set(segs.join('/'), data);
    },
  };
  const syncMgr = new FirebaseSyncManager({ transport, storage, isOnline: true });

  // Remote is WIN -> stale PENDING write must NOT overwrite remote WIN
  await syncMgr.enqueueSync({
    uid: 'u1',
    collectionName: 'tradingHistory',
    docId: '999',
    data: makeTrade({ id: '999', contract_id: 999, result: 'PENDING', profit: 0 }),
    version: 1,
    updatedAt: Date.now() + 10_000,
    flushImmediately: true,
  });
  assert.equal(remoteDb.get('users/u1/tradingHistory/999')?.result, 'WIN');

  // Queued WIN -> queued PENDING must NOT overwrite queued WIN
  const offlineMgr = new FirebaseSyncManager({ transport, storage: new InMemoryStorage(), isOnline: false });
  await offlineMgr.enqueueSync({
    uid: 'u1',
    collectionName: 'tradingHistory',
    docId: '888',
    data: makeTrade({ id: '888', contract_id: 888, result: 'WIN', profit: 3.5 }),
    updatedAt: 1000,
    flushImmediately: false,
  });
  const staleRes = await offlineMgr.enqueueSync({
    uid: 'u1',
    collectionName: 'tradingHistory',
    docId: '888',
    data: makeTrade({ id: '888', contract_id: 888, result: 'PENDING', profit: 0 }),
    updatedAt: 2000,
    flushImmediately: false,
  });
  assert.equal(staleRes.queued, false);
});
