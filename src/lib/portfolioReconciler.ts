import { DurationUnit, PendingPurchaseIntent, PortfolioPnLSummary, TradeRecord } from '../types/trading';
import {
  contractIdsMatch,
  isOpenTrade,
  isSettledClosedResult,
  isTerminalTrade,
  mergeTradeLists,
  mergeTradeRecords,
  normalizeContractId,
  normalizeSettledResult,
} from './contractLifecycle';
import { calculateMinimumSaleValue, calculateTargetProfitAmount } from './earlySellingEngine';
import { STRICT_DEFAULT_DURATION_MINUTES } from './adaptiveDurationEngine';

export interface ReconcileBrokerInput {
  openPortfolioContracts?: Array<{
    contract_id: number | string;
    symbol?: string;
    buy_price?: number;
    payout?: number;
    contract_type?: string;
    date_start?: number;
    expiry_time?: number;
  }>;
  settledTransactions?: Array<{
    contract_id?: number | string;
    transaction_id?: number | string;
    buy_price?: number;
    sell_price?: number;
    payout?: number;
    amount?: number;
    action?: string;
    action_type?: string;
    shortcode?: string;
    transaction_time?: number;
    balance_after?: number;
  }>;
  portfolioChecked?: boolean;
  statementChecked?: boolean;
}

export class PortfolioReconciler {
  private pendingIntents: Map<string, PendingPurchaseIntent> = new Map();
  private unresolvedTimeoutIds: Set<string> = new Set();

  public buildClientOrderKey(params: {
    accountId: string;
    symbol: string;
    contractType: 'CALL' | 'PUT';
    amount: number;
    duration: number;
    durationUnit: DurationUnit;
  }): string {
    return `${params.accountId}:${params.symbol}:${params.contractType}:${params.amount.toFixed(2)}:${params.duration}${params.durationUnit}`;
  }

  public hasInFlightOrPendingIntent(clientOrderKey?: string): boolean {
    for (const intent of this.pendingIntents.values()) {
      if (intent.status === 'RECONCILIATION_PENDING') return true;
      if (
        intent.status === 'SUBMITTED' &&
        (!clientOrderKey || intent.clientOrderKey === clientOrderKey)
      ) {
        return true;
      }
    }
    return this.unresolvedTimeoutIds.size > 0;
  }

  public hasUnresolvedTimeout(): boolean {
    return this.unresolvedTimeoutIds.size > 0;
  }

  public hasPendingReconciliation(): boolean {
    if (this.unresolvedTimeoutIds.size > 0) return true;
    for (const intent of this.pendingIntents.values()) {
      if (intent.status === 'RECONCILIATION_PENDING') return true;
    }
    return false;
  }

  public getPendingIntents(): PendingPurchaseIntent[] {
    return Array.from(this.pendingIntents.values());
  }

  public registerIntent(params: {
    intentId: string;
    accountId: string;
    symbol: string;
    contractType: 'CALL' | 'PUT';
    amount: number;
    duration: number;
    durationUnit: DurationUnit;
    proposalId?: string;
    now?: number;
  }): { ok: boolean; intent?: PendingPurchaseIntent; reason?: string } {
    const clientOrderKey = this.buildClientOrderKey(params);
    if (this.hasInFlightOrPendingIntent(clientOrderKey)) {
      return {
        ok: false,
        reason: `Duplicate or unresolved purchase intent active for ${params.symbol} (${params.contractType} $${params.amount.toFixed(2)}).`,
      };
    }

    const intent: PendingPurchaseIntent = {
      intentId: params.intentId,
      clientOrderKey,
      symbol: params.symbol,
      contractType: params.contractType,
      amount: params.amount,
      duration: params.duration,
      durationUnit: params.durationUnit,
      accountId: params.accountId,
      status: 'SUBMITTED',
      createdAt: params.now ?? Date.now(),
      proposalId: params.proposalId,
    };
    this.pendingIntents.set(params.intentId, intent);
    return { ok: true, intent };
  }

  public attachProposalId(intentId: string, proposalId: string): void {
    const existing = this.pendingIntents.get(intentId);
    if (existing) {
      existing.proposalId = proposalId;
    }
  }

  public markIntentConfirmed(intentId: string, contractId: string | number): void {
    this.unresolvedTimeoutIds.delete(intentId);
    const existing = this.pendingIntents.get(intentId);
    if (existing) {
      existing.status = 'CONFIRMED';
      existing.contractId = contractId;
      this.pendingIntents.delete(intentId);
    }
  }

  public markIntentFailed(intentId: string): void {
    this.unresolvedTimeoutIds.delete(intentId);
    const existing = this.pendingIntents.get(intentId);
    if (existing) {
      existing.status = 'FAILED';
      this.pendingIntents.delete(intentId);
    }
  }

  /**
   * Purchase timeouts MUST enter RECONCILIATION_PENDING — never allow immediate blind retry.
   */
  public markIntentTimedOut(intentId: string): void {
    this.unresolvedTimeoutIds.add(intentId);
    const existing = this.pendingIntents.get(intentId);
    if (existing) {
      existing.status = 'RECONCILIATION_PENDING';
    }
  }

  /**
   * Reconciles local open trades and timed-out intents against authoritative broker portfolio & settlement records.
   */
  public reconcile(params: {
    openTrades: TradeRecord[];
    broker: ReconcileBrokerInput;
  }): {
    matchedOpenContractIds: Array<string | number>;
    newlySettledContractIds: Array<string | number>;
    resolvedTimeoutIntents: string[];
    updatedOpenTrades: TradeRecord[];
    stillPendingReconciliation: boolean;
  } {
    const brokerOpen = params.broker.openPortfolioContracts || [];
    const brokerSettled = params.broker.settledTransactions || [];
    const portfolioChecked = params.broker.portfolioChecked !== false;
    const statementChecked = params.broker.statementChecked !== false;

    const openIds = new Set(
      brokerOpen
        .map((c) => normalizeContractId(c.contract_id))
        .filter((id): id is string => Boolean(id))
    );
    const settledMap = new Map<string, NonNullable<ReconcileBrokerInput['settledTransactions']>[number]>();
    for (const tx of brokerSettled) {
      const cid = normalizeContractId(tx.contract_id);
      if (cid) {
        settledMap.set(cid, tx);
      }
    }

    const resolvedTimeoutIntents: string[] = [];
    const matchedOpenContractIds: Array<string | number> = [];
    const newlySettledContractIds: Array<string | number> = [];

    // Resolve any pending/timed-out intents against broker open contracts or account statement transactions
    for (const [intentId, intent] of this.pendingIntents.entries()) {
      const intentCid = normalizeContractId(intent.contractId);
      if (intentCid && openIds.has(intentCid)) {
        matchedOpenContractIds.push(intentCid);
        this.pendingIntents.delete(intentId);
        this.unresolvedTimeoutIds.delete(intentId);
        resolvedTimeoutIntents.push(intentId);
        continue;
      }

      if (intentCid && settledMap.has(intentCid)) {
        newlySettledContractIds.push(intentCid);
        this.pendingIntents.delete(intentId);
        this.unresolvedTimeoutIds.delete(intentId);
        resolvedTimeoutIntents.push(intentId);
        continue;
      }

      // If no contractId was returned before timeout, match against newly discovered open portfolio contract
      const matchedPortfolio = brokerOpen.find(
        (c) =>
          (!c.symbol || c.symbol === intent.symbol) &&
          (typeof c.buy_price !== 'number' || Math.abs(c.buy_price - intent.amount) < 0.05) &&
          (!c.date_start || c.date_start * 1000 >= intent.createdAt - 120_000)
      );

      if (matchedPortfolio) {
        matchedOpenContractIds.push(matchedPortfolio.contract_id);
        this.pendingIntents.delete(intentId);
        this.unresolvedTimeoutIds.delete(intentId);
        resolvedTimeoutIntents.push(intentId);
        continue;
      }

      // Match against account statement transactions (e.g. fast contract that already settled during timeout)
      const matchedStatementTx = brokerSettled.find((tx) => {
        if (tx.contract_id === undefined || tx.contract_id === null) return false;
        const action = String(tx.action_type || tx.action || '').toLowerCase();
        if (action && action !== 'buy' && action !== 'sell') return false;
        const txAmount =
          typeof tx.buy_price === 'number'
            ? tx.buy_price
            : typeof tx.amount === 'number'
            ? Math.abs(tx.amount)
            : null;
        const amountMatch = txAmount === null || Math.abs(txAmount - intent.amount) < 0.05;
        const symbolMatch = !tx.shortcode || tx.shortcode.includes(intent.symbol);
        const timeMatch = !tx.transaction_time || tx.transaction_time * 1000 >= intent.createdAt - 120_000;
        return amountMatch && symbolMatch && timeMatch;
      });

      if (matchedStatementTx && matchedStatementTx.contract_id !== undefined) {
        newlySettledContractIds.push(matchedStatementTx.contract_id);
        this.pendingIntents.delete(intentId);
        this.unresolvedTimeoutIds.delete(intentId);
        resolvedTimeoutIntents.push(intentId);
      } else if (intent.status === 'RECONCILIATION_PENDING' && portfolioChecked && statementChecked) {
        // Broker portfolio AND account statement both verified clean with no matching contract: timeout did not fill
        this.pendingIntents.delete(intentId);
        this.unresolvedTimeoutIds.delete(intentId);
        resolvedTimeoutIntents.push(intentId);
      }
    }

    // Only clear orphan timeout flags when no pending reconciliations remain and statement/portfolio checks succeeded
    if (this.pendingIntents.size === 0 && portfolioChecked && statementChecked) {
      this.unresolvedTimeoutIds.clear();
    }

    const updatedOpenTrades = params.openTrades.map((trade) => {
      const tradeCid = normalizeContractId(trade.contract_id);
      if (tradeCid && openIds.has(tradeCid)) {
        matchedOpenContractIds.push(tradeCid);
        return {
          ...trade,
          isDerivRealTime: true,
        };
      }
      return trade;
    });

    return {
      matchedOpenContractIds: Array.from(new Set(matchedOpenContractIds)),
      newlySettledContractIds: Array.from(new Set(newlySettledContractIds)),
      resolvedTimeoutIntents,
      updatedOpenTrades,
      stillPendingReconciliation: this.hasPendingReconciliation(),
    };
  }

  /**
   * Hydrates local openTrades with authoritative open contracts returned by Deriv `portfolio: 1`.
   * Preserves existing local open trades across temporary disconnects unless confirmed settled,
   * and recovers open contracts that occurred prior to page reload/reconnect.
   */
  public hydrateBrokerPortfolioContracts(params: {
    openPortfolioContracts: NonNullable<ReconcileBrokerInput['openPortfolioContracts']>;
    existingOpenTrades: TradeRecord[];
    closedTrades: TradeRecord[];
    mode: TradeRecord['mode'];
    accountId?: string | null;
    defaultSymbol?: string;
    sessionId?: string | null;
  }): TradeRecord[] {
    const closedIds = new Set(
      params.closedTrades
        .filter((t) => isTerminalTrade(t))
        .map((t) => normalizeContractId(t.contract_id ?? t.id))
        .filter((id): id is string => Boolean(id))
    );

    const hydrated: TradeRecord[] = [];
    for (const c of params.openPortfolioContracts || []) {
      const cid = normalizeContractId(c.contract_id);
      if (!cid || closedIds.has(cid)) continue;

      const existing = params.existingOpenTrades.find((t) =>
        contractIdsMatch(t.contract_id ?? t.id, cid)
      );
      const rawType = String(c.contract_type || '').toUpperCase();
      const decision: TradeRecord['decision'] = rawType.includes('PUT') || rawType.includes('SELL')
        ? 'PUT'
        : 'CALL';
      const inferredSymbol =
        c.symbol ||
        existing?.symbol ||
        params.defaultSymbol ||
        'R_100';

      const stakeAmt =
        typeof c.buy_price === 'number' && c.buy_price > 0 ? c.buy_price : existing?.amount ?? 1;

      const brokerPatch: TradeRecord = {
        id: existing?.id || cid,
        contract_id: c.contract_id,
        timestamp: existing?.timestamp || (c.date_start ? new Date(c.date_start * 1000).toISOString() : new Date().toISOString()),
        mode: existing?.mode || params.mode,
        symbol: inferredSymbol,
        amount: stakeAmt,
        decision: existing?.decision || decision,
        result: existing && isOpenTrade(existing) ? existing.result : 'PENDING',
        profit: existing?.profit ?? 0,
        payout: typeof c.payout === 'number' ? c.payout : existing?.payout,
        confidence: existing?.confidence ?? 0.65,
        agent: existing?.agent || 'Deriv Portfolio',
        regime: existing?.regime || 'NEUTRAL',
        duration: existing?.duration ?? STRICT_DEFAULT_DURATION_MINUTES,
        durationUnit: existing?.durationUnit ?? 'minutes',
        entryPrice: existing?.entryPrice ?? 0,
        dateStart: c.date_start ?? existing?.dateStart,
        dateExpiry: c.expiry_time ?? existing?.dateExpiry,
        targetProfitAmount:
          existing?.targetProfitAmount ??
          calculateTargetProfitAmount(stakeAmt, existing?.takeProfitPercent),
        minimumSaleValue:
          existing?.minimumSaleValue ??
          calculateMinimumSaleValue(stakeAmt, existing?.takeProfitPercent),
        takeProfitPercent: existing?.takeProfitPercent,
        profitTrailingEnabled: existing?.profitTrailingEnabled,
        trailingActivated: existing?.trailingActivated,
        peakProfit: existing?.peakProfit,
        peakProfitPercent: existing?.peakProfitPercent,
        currentTrailingFloor: existing?.currentTrailingFloor,
        currentTrailingFloorPercent: existing?.currentTrailingFloorPercent,
        trailingActivatedAt: existing?.trailingActivatedAt,
        trailingPolicyVersion: existing?.trailingPolicyVersion,
        targetSellState: existing?.targetSellState ?? 'MONITORING',
        isDerivRealTime: true,
        status: 'open',
        accountId: existing?.accountId ?? params.accountId ?? undefined,
        sessionId: existing?.sessionId ?? params.sessionId ?? undefined,
        settlementSource: existing?.settlementSource ?? 'PORTFOLIO_RECONCILE',
        lastUpdatedAt: Date.now(),
      };

      hydrated.push(existing ? mergeTradeRecords(existing, brokerPatch) : brokerPatch);
    }

    // Preserve local open trades that haven't been settled yet even if temporarily absent during reconnect
    const preservedOpen = params.existingOpenTrades.filter(
      (t) => isOpenTrade(t) && !closedIds.has(normalizeContractId(t.contract_id ?? t.id) || '')
    );

    return mergeTradeLists(hydrated, preservedOpen);
  }

  /**
   * Resolves missed contract settlements from Deriv `statement: 1` responses.
   * Recovers both open trades whose `proposal_open_contract` settlement fired offline and
   * terminal sell transactions from the active account statement.
   */
  public resolveBrokerStatementSettlements(params: {
    settledTransactions: NonNullable<ReconcileBrokerInput['settledTransactions']>;
    openTrades: TradeRecord[];
    closedTrades: TradeRecord[];
    mode: TradeRecord['mode'];
    accountId?: string | null;
  }): TradeRecord[] {
    const settledUpdates: TradeRecord[] = [];
    const buyTxByCid = new Map<string, NonNullable<ReconcileBrokerInput['settledTransactions']>[number]>();
    for (const tx of params.settledTransactions || []) {
      const cid = normalizeContractId(tx.contract_id);
      if (!cid) continue;
      const action = String(tx.action_type || tx.action || '').toLowerCase();
      if (action === 'buy') {
        buyTxByCid.set(cid, tx);
      }
    }

    for (const tx of params.settledTransactions || []) {
      const cid = normalizeContractId(tx.contract_id);
      if (!cid) continue;
      const action = String(tx.action_type || tx.action || '').toLowerCase();
      if (action !== 'sell') continue;

      const existingClosed = params.closedTrades.find((t) =>
        contractIdsMatch(t.contract_id ?? t.id, cid)
      );
      if (existingClosed && isTerminalTrade(existingClosed)) {
        continue;
      }

      const matchingOpen = params.openTrades.find((t) =>
        contractIdsMatch(t.contract_id ?? t.id, cid)
      );
      const buyTx = buyTxByCid.get(cid);
      const stake =
        matchingOpen?.amount ??
        (typeof tx.buy_price === 'number' && tx.buy_price > 0
          ? tx.buy_price
          : typeof buyTx?.amount === 'number'
          ? Math.abs(buyTx.amount)
          : undefined);
      const sellPrice =
        typeof tx.sell_price === 'number'
          ? tx.sell_price
          : typeof tx.amount === 'number'
          ? tx.amount
          : undefined;

      if (typeof stake !== 'number' || typeof sellPrice !== 'number') {
        continue;
      }

      const profit = Number((sellPrice - stake).toFixed(2));
      const txTimeSec = tx.transaction_time;
      const isEarlySold =
        matchingOpen?.earlyExited ||
        (matchingOpen?.dateExpiry && txTimeSec ? txTimeSec < matchingOpen.dateExpiry - 1 : false);
      const normalizedResult = normalizeSettledResult({
        pocStatus: isEarlySold ? 'sold' : profit > 0 ? 'won' : 'lost',
        profit,
        earlyExited: Boolean(isEarlySold),
      });

      const shortcode = String(tx.shortcode || buyTx?.shortcode || '');
      const shortcodeParts = shortcode.split('_');
      const inferredSymbol =
        matchingOpen?.symbol ||
        (shortcodeParts.length >= 2 && shortcodeParts[1] ? shortcodeParts[1] : undefined);
      if (!inferredSymbol) continue;

      const inferredDecision: TradeRecord['decision'] =
        matchingOpen?.decision ||
        (shortcode.startsWith('PUT') ? 'PUT' : 'CALL');

      const baseRecord: TradeRecord = matchingOpen ?? {
        id: cid,
        contract_id: tx.contract_id,
        timestamp: buyTx?.transaction_time
          ? new Date(buyTx.transaction_time * 1000).toISOString()
          : txTimeSec
          ? new Date(txTimeSec * 1000).toISOString()
          : new Date().toISOString(),
        mode: params.mode,
        symbol: inferredSymbol,
        amount: stake,
        decision: inferredDecision,
        result: 'PENDING',
        profit: 0,
        confidence: 0.6,
        agent: 'Deriv Statement Sync',
        regime: 'NEUTRAL',
        duration: STRICT_DEFAULT_DURATION_MINUTES,
        durationUnit: 'minutes',
        entryPrice: 0,
        accountId: params.accountId ?? undefined,
      };

      const targetAmount =
        baseRecord.targetProfitAmount ??
        calculateTargetProfitAmount(stake, baseRecord.takeProfitPercent);
      const minSaleVal =
        baseRecord.minimumSaleValue ??
        calculateMinimumSaleValue(stake, baseRecord.takeProfitPercent);
      const inferredEarlyReason =
        baseRecord.sellReason ??
        (sellPrice >= minSaleVal - 0.001 && Math.round(profit * 100) >= Math.round(targetAmount * 100)
          ? 'TAKE_PROFIT_TARGET'
          : baseRecord.trailingActivated && profit > 0
          ? 'TRAILING_PROFIT'
          : 'MANUAL');

      const settledTrade = mergeTradeRecords(baseRecord, {
        id: baseRecord.id,
        contract_id: tx.contract_id,
        result: normalizedResult,
        profit,
        payout: typeof tx.payout === 'number' ? tx.payout : baseRecord.payout,
        sellPrice,
        soldFor: sellPrice,
        sellTransactionId: tx.transaction_id,
        earlyExited: Boolean(isEarlySold || normalizedResult === 'SOLD'),
        sellReason: isEarlySold ? inferredEarlyReason : 'BROKER_EXPIRY',
        targetSellState: isEarlySold ? 'BROKER_CONFIRMED_SOLD' : baseRecord.targetSellState,
        exitReason: isEarlySold
          ? baseRecord.exitReason ||
            (inferredEarlyReason === 'TAKE_PROFIT_TARGET' || inferredEarlyReason === 'TARGET_40_PERCENT'
              ? `+${baseRecord.takeProfitPercent ?? 40}% Target Auto-Sold (Broker Statement Sync)`
              : inferredEarlyReason === 'TRAILING_PROFIT'
              ? 'Trailing Profit Auto-Sold (Broker Statement Sync)'
              : 'Manual Early Exit (Broker Statement Sync)')
          : profit > 0
          ? 'Broker Statement Win (Expiry)'
          : 'Broker Statement Loss (Expiry)',
        settlementSource: 'STATEMENT_RECONCILE',
        settledAt: txTimeSec ? txTimeSec * 1000 : Date.now(),
        status: 'closed',
        isDerivRealTime: false,
      });

      settledUpdates.push(settledTrade);
    }

    return settledUpdates;
  }

  /**
   * Computes strictly separated P&L buckets:
   * - realizedPnL: confirmed broker settlements only (WIN/LOSS/WON/LOST/SOLD)
   * - liveDerivPnL: live proposal_open_contract P/L only
   * - estimatedPnL: always isolated (never merged into realized or live Deriv P/L)
   */
  public computePnLSummary(
    openTrades: TradeRecord[],
    closedTrades: TradeRecord[]
  ): PortfolioPnLSummary {
    const realizedPnL = Number(
      closedTrades
        .filter((t) => isSettledClosedResult(t.result))
        .reduce((acc, t) => acc + (Number.isFinite(t.profit) ? t.profit : 0), 0)
        .toFixed(2)
    );

    const liveDerivPnL = Number(
      openTrades
        .filter((t) => t.isDerivRealTime && typeof t.profit === 'number')
        .reduce((acc, t) => acc + (t.profit || 0), 0)
        .toFixed(2)
    );

    return {
      realizedPnL,
      liveDerivPnL,
      estimatedPnL: 0,
      openContractsCount: openTrades.length,
      pendingReconciliationCount: this.hasPendingReconciliation()
        ? Math.max(1, this.pendingIntents.size, this.unresolvedTimeoutIds.size)
        : 0,
    };
  }

  public reset(): void {
    this.pendingIntents.clear();
    this.unresolvedTimeoutIds.clear();
  }
}

export const portfolioReconciler = new PortfolioReconciler();
