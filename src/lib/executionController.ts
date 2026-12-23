import {
  BalanceSnapshot,
  ConnectionState,
  DurationUnit,
  ExecutionRequest,
  ExecutionResult,
  PredictionContext,
  TradeRecord,
} from '../types/trading';
import { AutonomyManager, autonomyManager as defaultAutonomyManager } from './autonomyManager';
import { auditLogger as defaultAuditLogger } from './auditLogger';
import {
  ConfigurationManager,
  configurationManager as defaultConfigurationManager,
} from './configurationManager';
import { derivWS as defaultDerivWS } from './derivWS';
import { portfolioReconciler as defaultPortfolioReconciler, PortfolioReconciler } from './portfolioReconciler';
import { tradeReadinessGuard as defaultReadinessGuard, TradeReadinessGuard } from './readinessGuard';
import { TradeProposalQuote } from './riskEngine';
import {
  acde,
  STRICT_MAX_DURATION_MINUTES,
  STRICT_MIN_DURATION_MINUTES,
  toDerivDurationUnit,
} from './adaptiveDurationEngine';
import {
  calculateMinimumSaleValue,
  calculateNetProfitPercent,
  calculateTargetProfitAmount,
  calculateTrailingFloorPercent,
  calculateTrailingFloorValue,
  earlySellingEngine,
  sanitizeTakeProfitPercent,
} from './earlySellingEngine';
import { sanitizeForPersistence } from './securitySanitizer';
import { balanceManager as defaultBalanceManager } from './balanceManager';
import { isOpenTrade, normalizeContractId } from './contractLifecycle';
import { intelligenceManager as defaultIntelligenceManager } from './intelligenceManager';
import { symbolIntelligenceEngine as defaultSymbolIntelligenceEngine } from './symbolIntelligenceEngine';
import { telegramNotificationService } from './telegram/telegramNotificationService';

export interface ExecutionBrokerAdapter {
  getConnectionState: () => ConnectionState;
  getAuthSession: () => {
    isAuthorized: boolean;
    loginid?: string;
    accountId?: string;
    currency?: string;
    expiresAt?: number;
    accountType?: 'demo' | 'real';
  };
  getSelectedAccountId: () => string | null;
  getBalanceSnapshot: () => BalanceSnapshot;
  areRequiredSubscriptionsActive: () => boolean;
  fetchContractsForSymbol?: (symbol: string, currency?: string) => Promise<boolean>;
  requestProposalQuote: (params: {
    symbol: string;
    amount: number;
    contract_type: 'CALL' | 'PUT';
    duration: number;
    duration_unit: DurationUnit;
    currency?: string;
  }) => Promise<TradeProposalQuote>;
  buyProposal: (
    proposalId: string,
    maxPrice: number,
    options?: {
      symbol?: string;
      contractType?: 'CALL' | 'PUT';
      duration?: number;
      durationUnit?: DurationUnit;
      currency?: string;
    }
  ) => Promise<{
    contract_id: string | number;
    buy_price: number;
    payout?: number;
    start_time?: number;
    longcode?: string;
  }>;
  sellContract: (
    contractId: string | number,
    minPrice?: number
  ) => Promise<{
    sold_for: number;
    transaction_id?: string | number;
  }>;
  subscribeOpenContract?: (contractId: string | number) => Promise<void>;
  reconcileBrokerState?: () => Promise<{
    openPortfolioContracts?: Array<any>;
    settledTransactions?: Array<any>;
  }>;
}

export interface ExecutionPortfolioContextProvider {
  getOpenTrades: () => TradeRecord[];
  getDailyLoss: () => number;
  getDrawdownPercent: () => number;
  getConsecutiveLosses: () => number;
  getDailyTradesCount: () => number;
}

export interface PredictionContextValidator {
  validatePredictionContext: (
    context: PredictionContext,
    expected: {
      symbol: string;
      granularity?: number;
      strategyVersion?: string;
      autonomyGeneration?: number;
      configRevision?: number;
      now?: number;
    }
  ) => { valid: boolean; reason?: string };
}

export interface SellExecutionRequest {
  source: 'MANUAL' | 'EARLY_SELLING';
  trade: TradeRecord;
  minPrice?: number;
  reason: string;
  policyTriggered?: string | null;
  now?: number;
}

export interface SellExecutionResult {
  sold: boolean;
  contractId: string | number;
  soldFor?: number;
  profit?: number;
  requestedSellPrice?: number;
  targetTriggeredAt?: number;
  sellReason?: 'TAKE_PROFIT_TARGET' | 'TRAILING_PROFIT' | 'TARGET_40_PERCENT' | 'MANUAL';
  transactionId?: string | number;
  actualSaleTime?: number;
  actualHoldingMs?: number;
  reason: string;
  status: 'SOLD' | 'REJECTED' | 'IN_FLIGHT' | 'FAILED';
}

export interface ExecutionAuditEvent {
  id: string;
  timestamp: number;
  type: 'PURCHASE' | 'SELL';
  source: string;
  symbol: string;
  status: string;
  reason: string;
  contractId?: string | number;
  proposalId?: string;
  amount?: number;
}

function createDefaultBrokerAdapter(): ExecutionBrokerAdapter {
  return {
    getConnectionState: () => defaultDerivWS.getConnectionState(),
    getAuthSession: () => defaultDerivWS.getAuthSession(),
    getSelectedAccountId: () => defaultDerivWS.getSelectedAccountId(),
    getBalanceSnapshot: () => defaultBalanceManager.getSnapshot(),
    areRequiredSubscriptionsActive: () => defaultDerivWS.areRequiredSubscriptionsActive(),
    fetchContractsForSymbol: (symbol, currency) =>
      defaultDerivWS.fetchContractsForSymbol(symbol, currency),
    requestProposalQuote: (p) =>
      defaultDerivWS.requestProposalQuote({
        ...p,
        duration_unit: toDerivDurationUnit(p.duration_unit),
      }),
    buyProposal: async (proposalId, maxPrice) => {
      const res = await defaultDerivWS.buyProposal({
        proposalId,
        maxPrice,
        timeoutMs: 15_000,
      });
      return {
        contract_id: res.contractId,
        buy_price: res.buyPrice,
        payout: res.payout,
        start_time: res.startTime,
      };
    },
    sellContract: (contractId, price = 0) => defaultDerivWS.sellContractAsync(contractId, price),
    subscribeOpenContract: async (contractId) => {
      defaultDerivWS.subscribeProposalOpenContract(contractId);
    },
    reconcileBrokerState: async () => {
      const snap = await defaultDerivWS.requestReconciliationSnapshot();
      return {
        openPortfolioContracts: snap.openContracts,
        settledTransactions: snap.settledTransactions,
      };
    },
  };
}

export class ExecutionController {
  private broker: ExecutionBrokerAdapter;
  private autonomy: AutonomyManager;
  private configManager: ConfigurationManager;
  private readinessGuard: TradeReadinessGuard;
  private reconciler: PortfolioReconciler;
  private portfolioProvider: ExecutionPortfolioContextProvider;
  private predictionValidator?: PredictionContextValidator;
  private transitionGuard: { isTransitionBlockingPurchases: (symbol?: string) => { blocked: boolean; reason?: string } };
  private pendingSellContractIds: Set<string> = new Set();
  private executionInFlight = false;
  private eventLog: ExecutionAuditEvent[] = [];
  private listeners: Set<(events: ExecutionAuditEvent[]) => void> = new Set();

  constructor(deps?: {
    broker?: ExecutionBrokerAdapter;
    autonomy?: AutonomyManager;
    configManager?: ConfigurationManager;
    readinessGuard?: TradeReadinessGuard;
    reconciler?: PortfolioReconciler;
    portfolioProvider?: ExecutionPortfolioContextProvider;
    predictionValidator?: PredictionContextValidator;
    transitionGuard?: { isTransitionBlockingPurchases: (symbol?: string) => { blocked: boolean; reason?: string } };
  }) {
    this.broker = deps?.broker ?? createDefaultBrokerAdapter();
    this.autonomy = deps?.autonomy ?? defaultAutonomyManager;
    this.configManager = deps?.configManager ?? defaultConfigurationManager;
    this.readinessGuard = deps?.readinessGuard ?? defaultReadinessGuard;
    this.reconciler = deps?.reconciler ?? defaultPortfolioReconciler;
    this.portfolioProvider = deps?.portfolioProvider ?? {
      getOpenTrades: () => [],
      getDailyLoss: () => 0,
      getDrawdownPercent: () => 0,
      getConsecutiveLosses: () => 0,
      getDailyTradesCount: () => 0,
    };
    this.predictionValidator = deps?.predictionValidator ?? defaultIntelligenceManager;
    this.transitionGuard = deps?.transitionGuard ?? defaultSymbolIntelligenceEngine;
  }

  public setPortfolioProvider(provider: ExecutionPortfolioContextProvider): void {
    this.portfolioProvider = provider;
  }

  public setPredictionValidator(validator: PredictionContextValidator): void {
    this.predictionValidator = validator;
  }

  public setBrokerAdapter(broker: ExecutionBrokerAdapter): void {
    this.broker = broker;
  }

  public getRecentEvents(): ExecutionAuditEvent[] {
    return [...this.eventLog];
  }

  public isPurchaseLocked(): boolean {
    return this.executionInFlight || this.reconciler.hasInFlightOrPendingIntent();
  }

  public isSellPending(contractId: string | number): boolean {
    return this.pendingSellContractIds.has(String(contractId));
  }

  public clearPendingSells(): void {
    this.pendingSellContractIds.clear();
  }

  public async executePurchase(request: ExecutionRequest): Promise<ExecutionResult> {
    const now = Date.now();
    const cfg = this.configManager.getSnapshot();

    // 1. Central Autonomy Authorization Check (skipped only for MANUAL)
    const authCheck = this.autonomy.authorizeExecution({
      source: request.source,
      requestGeneration: request.autonomyGeneration,
      operation: 'PURCHASE',
    });
    if (!authCheck.authorized) {
      const reason = authCheck.reason || `Execution source ${request.source} is unauthorized.`;
      this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
      return {
        executed: false,
        status: 'BLOCKED',
        blockers: [reason],
        reason,
        timestamp: now,
      };
    }

    // 2. Prediction freshness & market context check when autonomous/AI request attaches PredictionContext
    if (request.source !== 'MANUAL' && request.predictionContext && this.predictionValidator) {
      const predCheck = this.predictionValidator.validatePredictionContext(request.predictionContext, {
        symbol: request.symbol,
        strategyVersion: request.strategyVersion || cfg.activeStrategyVersion,
        autonomyGeneration: this.autonomy.getGeneration(),
        configRevision: cfg.revision,
        now,
      });
      if (!predCheck.valid) {
        const reason = predCheck.reason || 'AI prediction context is stale or mismatched.';
        this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
        return {
          executed: false,
          status: 'BLOCKED',
          blockers: [reason],
          reason,
          timestamp: now,
        };
      }
    }

    // 3. Single concurrent execution lock + daily trade cap check
    const dailyTradesCount = this.portfolioProvider.getDailyTradesCount();
    if (dailyTradesCount >= cfg.risk.maxDailyTrades) {
      const reason = `Daily trade ceiling reached (${dailyTradesCount}/${cfg.risk.maxDailyTrades}).`;
      this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
      return {
        executed: false,
        status: 'BLOCKED',
        blockers: [reason],
        reason,
        timestamp: now,
      };
    }

    const transitionCheck = this.transitionGuard.isTransitionBlockingPurchases(request.symbol);
    if (transitionCheck.blocked) {
      const reason = transitionCheck.reason || 'Symbol transition pending verification; purchase locked.';
      this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
      return {
        executed: false,
        status: 'BLOCKED',
        blockers: [reason],
        reason,
        timestamp: now,
      };
    }

    if (this.executionInFlight) {
      const reason = 'Another purchase execution is already in flight; duplicate order prevented.';
      this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
      return {
        executed: false,
        status: 'BLOCKED',
        blockers: [reason],
        reason,
        timestamp: now,
      };
    }

    // 4. Authoritative ACDE duration validation & metadata check
    if (this.broker.fetchContractsForSymbol) {
      await this.broker.fetchContractsForSymbol(request.symbol).catch(() => false);
    }

    const effectiveGovernance = request.durationGovernanceMode
      ? { ...cfg.durationGovernance, mode: request.durationGovernanceMode }
      : cfg.durationGovernance;

    const attachedRecommendation =
      request.durationRecommendation ?? request.aiPrediction?.duration_recommendation ?? null;

    if (
      (request.source === 'GEMINI_AI' || request.source === 'LOCAL_AI') &&
      !attachedRecommendation
    ) {
      const reason =
        'AI-initiated trade rejected: structured DurationRecommendation with explicit unit and validUntil is required (bare numeric durations are never inferred as minutes).';
      this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
      return {
        executed: false,
        status: 'BLOCKED',
        blockers: [reason],
        reason,
        timestamp: now,
      };
    }

    const durationResolution = acde.resolveExecutionDuration({
      source: request.source,
      symbol: request.symbol,
      contractType: request.contractType,
      requestedDuration: request.duration,
      requestedUnit: request.durationUnit,
      governance: effectiveGovernance,
      recommendation: attachedRecommendation,
      strategyId: request.agent || request.source,
      now,
    });

    if (!durationResolution.approved) {
      const reason = durationResolution.rejectionReason || 'Contract duration rejected by ACDE governance.';
      this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
      return {
        executed: false,
        status: 'BLOCKED',
        blockers: [reason],
        reason,
        timestamp: now,
      };
    }

    const resolvedOrigDur = request.originalDuration ?? durationResolution.originalDuration;
    const resolvedOrigUnit = request.originalDurationUnit ?? durationResolution.originalUnit;
    const resolvedAdjustReason =
      [request.durationAdjustmentReason, durationResolution.adjustmentReason]
        .filter(Boolean)
        .join('; ') || undefined;

    const openTrades = this.portfolioProvider.getOpenTrades();
    const openExposure = openTrades.reduce((acc, t) => acc + (t.amount || 0), 0);
    const balanceSnapshot = this.broker.getBalanceSnapshot();
    const authSession = this.broker.getAuthSession();
    const selectedAccountId = this.broker.getSelectedAccountId();
    const connectionState = this.broker.getConnectionState();

    // 5. Register pending intent before touching broker
    const intentId = `intent_${now}_${Math.random().toString(36).slice(2, 7)}`;
    const registration = this.reconciler.registerIntent({
      intentId,
      accountId: selectedAccountId || 'UNSELECTED',
      symbol: request.symbol,
      contractType: request.contractType,
      amount: request.stake,
      duration: durationResolution.duration,
      durationUnit: durationResolution.unit,
      now,
    });

    if (!registration.ok) {
      const reason = registration.reason || 'Duplicate or pending purchase intent active.';
      this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
      return {
        executed: false,
        status: 'BLOCKED',
        blockers: [reason],
        reason,
        timestamp: now,
      };
    }

    if (request.source !== 'MANUAL') {
      this.autonomy.registerAutonomousIntent(intentId);
    }

    this.executionInFlight = true;
    const preAuthGen = this.autonomy.getGeneration();

    try {
      // 6. Pre-proposal readiness guard (note duplicateIntentActive is evaluated excluding the intent we just registered)
      const tokenExpired =
        typeof authSession.expiresAt === 'number' &&
        authSession.expiresAt > 0 &&
        now >= authSession.expiresAt;

      const preReadiness = this.readinessGuard.evaluate({
        hasValidAuth: Boolean(authSession.isAuthorized),
        tokenExpired,
        selectedAccountId,
        confirmedAccountId: authSession.accountId || authSession.loginid || null,
        connectionState,
        isSessionAuthenticated: Boolean(authSession.isAuthorized),
        balanceSnapshot,
        requiredSubscriptionsActive: this.broker.areRequiredSubscriptionsActive(),
        hasUnresolvedPurchaseTimeout: this.reconciler.hasUnresolvedTimeout(),
        hasPendingReconciliation: this.reconciler.hasPendingReconciliation(),
        emergencyStopActive:
          request.source !== 'MANUAL' && this.autonomy.getLifecycle() !== 'ACTIVE',
        symbol: request.symbol,
        stake: request.stake,
        confidence: request.confidence ?? 0.65,
        sizingMode: request.source === 'MANUAL' ? 'FIXED' : cfg.risk.sizingMode,
        maxStakePercent: cfg.risk.maxStakePercent,
        minStake: cfg.risk.minStake,
        openExposure,
        maxOpenExposure: cfg.risk.maxOpenExposure,
        openContractsCount: openTrades.length,
        maxConcurrentContracts: cfg.risk.maxConcurrentContracts,
        dailyLoss: this.portfolioProvider.getDailyLoss(),
        maxDailyLoss: cfg.risk.maxDailyLoss,
        drawdownPercent: this.portfolioProvider.getDrawdownPercent(),
        maxDrawdownPercent: cfg.risk.maxSessionDrawdownPercent,
        consecutiveLosses: this.portfolioProvider.getConsecutiveLosses(),
        maxConsecutiveLosses: cfg.risk.maxConsecutiveLosses,
        duplicateIntentActive: false,
        now,
      });

      if (!preReadiness.ready) {
        this.reconciler.markIntentFailed(intentId);
        const reason = preReadiness.blockers.join(' | ');
        this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
        if (/insufficient|balance/i.test(reason)) {
          telegramNotificationService.notify({
            eventType: 'INSUFFICIENT_BALANCE_ALERT',
            category: 'riskAlerts',
            severity: 'CRITICAL',
            symbol: request.symbol,
            accountMode: authSession.accountType === 'real' ? 'REAL' : 'DEMO',
            accountId: selectedAccountId || authSession.loginid,
            currency: balanceSnapshot.currency,
            stake: request.stake,
            reason,
          });
        } else if (/stake|sizing|maxStakePercent|minStake|exposure/i.test(reason)) {
          telegramNotificationService.notify({
            eventType: 'STAKE_SIZING_REJECTED',
            category: 'riskAlerts',
            severity: 'WARNING',
            symbol: request.symbol,
            accountMode: authSession.accountType === 'real' ? 'REAL' : 'DEMO',
            accountId: selectedAccountId || authSession.loginid,
            currency: balanceSnapshot.currency,
            stake: request.stake,
            reason,
          });
        } else if (request.source !== 'MANUAL' || authSession.isAuthorized) {
          telegramNotificationService.notify({
            eventType: 'PURCHASE_REJECTED_ALERT',
            category: 'riskAlerts',
            severity: 'WARNING',
            symbol: request.symbol,
            accountMode: authSession.accountType === 'real' ? 'REAL' : 'DEMO',
            accountId: selectedAccountId || authSession.loginid,
            currency: balanceSnapshot.currency,
            stake: request.stake,
            reason,
          });
        }
        return {
          executed: false,
          status: 'BLOCKED',
          blockers: preReadiness.blockers,
          reason,
          timestamp: now,
        };
      }

      // 6b. Independent final strict 45-59m duration boundary immediately before proposal submission
      const durationValidStrict =
        durationResolution.unit === 'minutes' &&
        Number.isInteger(durationResolution.duration) &&
        durationResolution.duration >= STRICT_MIN_DURATION_MINUTES &&
        durationResolution.duration <= STRICT_MAX_DURATION_MINUTES;
      const brokerSupportCheck = acde.checkStrictDurationSupport(
        request.symbol,
        request.contractType,
        effectiveGovernance,
        request.agent || request.source,
        now
      );
      const recMismatch =
        Boolean(durationResolution.validatedRecommendation) &&
        (durationResolution.validatedRecommendation!.unit !== 'minutes' ||
          durationResolution.validatedRecommendation!.value !== durationResolution.duration);

      if (!durationValidStrict || !brokerSupportCheck.supported || recMismatch) {
        this.reconciler.markIntentFailed(intentId);
        const reason = !brokerSupportCheck.supported
          ? brokerSupportCheck.reason || `${request.symbol} does not support strict 45–59 minute contracts.`
          : recMismatch
          ? 'Structured DurationRecommendation diverges from execution duration.'
          : `Final execution boundary rejected ${durationResolution.duration} ${durationResolution.unit}: permitted range is strictly 45–59 whole minutes.`;
        this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, undefined, request.stake);
        return {
          executed: false,
          status: 'BLOCKED',
          blockers: [reason],
          reason,
          timestamp: Date.now(),
        };
      }

      // 7. Request verified Deriv proposal quote
      const quote = await this.broker.requestProposalQuote({
        symbol: request.symbol,
        amount: request.stake,
        contract_type: request.contractType,
        duration: durationResolution.duration,
        duration_unit: durationResolution.unit,
        currency: balanceSnapshot.currency,
      });

      // Verify broker quote expiry consistency independently even on custom broker adapters
      const expiryCheck = acde.verifyBrokerProposalExpiry({
        symbol: request.symbol,
        requestedDuration: durationResolution.duration,
        requestedUnit: durationResolution.unit,
        dateStartMs: quote.dateStartMs,
        dateExpiryMs: quote.dateExpiryMs,
        spotTimeMs: quote.spotTimeMs,
        brokerQuoteExpiresAtMs: quote.brokerQuoteExpiresAtMs,
        fetchedAt: quote.fetchedAt,
        now: Date.now(),
        governance: effectiveGovernance,
      });
      if (!expiryCheck.verified || quote.brokerDurationVerified === false) {
        this.reconciler.markIntentFailed(intentId);
        const reason =
          quote.brokerVerificationNote ||
          expiryCheck.note ||
          'Broker proposal expiry failed strict 45–59 minute verification.';
        this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, quote.proposalId, request.stake);
        return {
          executed: false,
          status: 'BLOCKED',
          blockers: [reason],
          reason,
          proposalId: quote.proposalId,
          timestamp: Date.now(),
        };
      }
      quote.brokerDurationVerified = true;
      quote.brokerVerificationNote = quote.brokerVerificationNote || expiryCheck.note;

      this.reconciler.attachProposalId(intentId, quote.proposalId);

      // 8. Re-check Stop/Cancellation right before sending final buy order!
      if (request.source !== 'MANUAL') {
        const recheckAuth = this.autonomy.authorizeExecution({
          source: request.source,
          requestGeneration: preAuthGen,
          operation: 'PURCHASE',
        });
        if (!recheckAuth.authorized || !this.autonomy.hasQueuedAutonomousIntent(intentId)) {
          this.reconciler.markIntentFailed(intentId);
          const reason = recheckAuth.reason || 'Autonomous execution was stopped while awaiting broker proposal.';
          this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, quote.proposalId, request.stake);
          return {
            executed: false,
            status: 'BLOCKED',
            blockers: [reason],
            reason,
            proposalId: quote.proposalId,
            timestamp: Date.now(),
          };
        }
      }

      // 9. Post-proposal readiness & quote integrity check
      const postNow = Date.now();
      const postReadiness = this.readinessGuard.evaluate({
        hasValidAuth: Boolean(authSession.isAuthorized),
        tokenExpired,
        selectedAccountId,
        confirmedAccountId: authSession.accountId || authSession.loginid || null,
        connectionState: this.broker.getConnectionState(),
        isSessionAuthenticated: Boolean(authSession.isAuthorized),
        balanceSnapshot: this.broker.getBalanceSnapshot(),
        requiredSubscriptionsActive: this.broker.areRequiredSubscriptionsActive(),
        hasUnresolvedPurchaseTimeout: this.reconciler.hasUnresolvedTimeout(),
        hasPendingReconciliation: this.reconciler.hasPendingReconciliation(),
        emergencyStopActive:
          request.source !== 'MANUAL' && this.autonomy.getLifecycle() !== 'ACTIVE',
        symbol: request.symbol,
        stake: request.stake,
        confidence: request.confidence ?? 0.65,
        sizingMode: request.source === 'MANUAL' ? 'FIXED' : cfg.risk.sizingMode,
        maxStakePercent: cfg.risk.maxStakePercent,
        minStake: cfg.risk.minStake,
        openExposure,
        maxOpenExposure: cfg.risk.maxOpenExposure,
        openContractsCount: openTrades.length,
        maxConcurrentContracts: cfg.risk.maxConcurrentContracts,
        dailyLoss: this.portfolioProvider.getDailyLoss(),
        maxDailyLoss: cfg.risk.maxDailyLoss,
        drawdownPercent: this.portfolioProvider.getDrawdownPercent(),
        maxDrawdownPercent: cfg.risk.maxSessionDrawdownPercent,
        consecutiveLosses: this.portfolioProvider.getConsecutiveLosses(),
        maxConsecutiveLosses: cfg.risk.maxConsecutiveLosses,
        duplicateIntentActive: false,
        proposal: quote,
        now: postNow,
      });

      if (!postReadiness.ready) {
        this.reconciler.markIntentFailed(intentId);
        const reason = postReadiness.blockers.join(' | ');
        this.recordEvent('PURCHASE', request.source, request.symbol, 'BLOCKED', reason, undefined, quote.proposalId, request.stake);
        return {
          executed: false,
          status: 'BLOCKED',
          blockers: postReadiness.blockers,
          reason,
          proposalId: quote.proposalId,
          timestamp: postNow,
        };
      }

      // 10. Execute Deriv Purchase against Proposal ID
      const maxPurchasePrice = Number(quote.askPrice.toFixed(2));
      const buyResult = await this.broker.buyProposal(quote.proposalId, maxPurchasePrice, {
        symbol: request.symbol,
        contractType: request.contractType,
        duration: durationResolution.duration,
        durationUnit: durationResolution.unit,
        currency: balanceSnapshot.currency,
      });

      const canonicalContractId = normalizeContractId(buyResult.contract_id);
      if (!canonicalContractId) {
        throw new Error('Broker buy confirmation returned an empty contract_id.');
      }

      this.reconciler.markIntentConfirmed(intentId, canonicalContractId);
      if (this.broker.subscribeOpenContract) {
        void this.broker.subscribeOpenContract(buyResult.contract_id).catch(() => {});
      }

      const mode: TradeRecord['mode'] =
        authSession.accountType === 'real' ? 'REAL' : 'DEMO';

      const brokerConfirmedStartMs =
        quote.dateStartMs ??
        (buyResult.start_time ? buyResult.start_time * 1000 : Date.now());
      const brokerConfirmedExpiryMs = quote.dateExpiryMs;
      const rotCtx = defaultSymbolIntelligenceEngine.getActiveRotationContext();
      const resolvedRotationId =
        request.rotationId ??
        (rotCtx.symbol === request.symbol && rotCtx.rotationId ? rotCtx.rotationId : undefined);
      const resolvedSessionId = request.sessionId ?? rotCtx.sessionId ?? undefined;
      const resolvedAccountId = selectedAccountId || authSession.accountId || authSession.loginid || undefined;

      const stakePaid = buyResult.buy_price ?? maxPurchasePrice;
      const exitPolicy = earlySellingEngine.resolvePolicy(cfg.earlyExit, request.strategyVersion || cfg.activeStrategyVersion);
      const snapshottedTakeProfitPercent = sanitizeTakeProfitPercent(
        request.takeProfitPercent ?? exitPolicy.takeProfitPercent,
        exitPolicy.minTakeProfitPercent,
        exitPolicy.maxTakeProfitPercent
      );
      const snapshottedTrailingEnabled =
        typeof request.profitTrailingEnabled === 'boolean'
          ? request.profitTrailingEnabled
          : exitPolicy.profitTrailingEnabled;
      const targetProfitAmount = calculateTargetProfitAmount(stakePaid, snapshottedTakeProfitPercent);
      const minimumSaleValue = calculateMinimumSaleValue(stakePaid, snapshottedTakeProfitPercent);

      const tradeRecord: TradeRecord = {
        id: canonicalContractId,
        contract_id: buyResult.contract_id,
        proposalId: quote.proposalId,
        timestamp: new Date().toISOString(),
        mode,
        symbol: request.symbol,
        amount: stakePaid,
        decision: request.contractType,
        result: 'PENDING',
        profit: 0,
        payout: buyResult.payout ?? quote.payout,
        confidence: request.confidence ?? 0.65,
        compositeSignal: request.compositeSignal,
        agent: request.agent || request.source,
        regime: request.regime || 'NEUTRAL',
        duration: durationResolution.duration,
        durationUnit: durationResolution.unit,
        requestedDuration: durationResolution.duration,
        requestedDurationUnit: durationResolution.unit,
        brokerConfirmedDuration: durationResolution.duration,
        brokerConfirmedDurationUnit: 'minutes',
        originalRequestedDuration: resolvedOrigDur,
        originalRequestedDurationUnit: resolvedOrigUnit,
        durationAdjustmentReason: resolvedAdjustReason,
        chartTimeframeSeconds: request.chartTimeframeSeconds,
        brokerConfirmedStartMs,
        brokerConfirmedExpiryMs,
        brokerDurationVerified: true,
        brokerVerificationNote: quote.brokerVerificationNote ?? expiryCheck.note,
        durationRecommendation:
          durationResolution.validatedRecommendation ?? request.durationRecommendation ?? null,
        earlyExited: false,
        takeProfitPercent: snapshottedTakeProfitPercent,
        targetProfitAmount,
        minimumSaleValue,
        targetSellState: 'MONITORING',
        profitTrailingEnabled: snapshottedTrailingEnabled,
        trailingActivated: false,
        peakProfit: 0,
        peakProfitPercent: 0,
        trailingPolicyVersion: exitPolicy.trailingPolicyVersion,
        isSniperTrade: request.isSniperTrade,
        confluenceScore: request.confluenceScore,
        entryPrice: quote.spot ?? 0,
        entrySpot: quote.spot,
        dateStart: buyResult.start_time,
        dateExpiry: brokerConfirmedExpiryMs ? Math.round(brokerConfirmedExpiryMs / 1000) : undefined,
        isDerivRealTime: true,
        status: 'open',
        strategyVersion: request.strategyVersion || cfg.activeStrategyVersion,
        executionSource: request.source,
        rotationId: resolvedRotationId,
        sessionId: resolvedSessionId,
        accountId: resolvedAccountId,
        syncStatus: 'LOCAL_ONLY',
        lastUpdatedAt: Date.now(),
        trailingStopEnabled: false,
        profitLockEnabled: false,
        takeProfitEnabled: exitPolicy.profitTargetEnabled,
        takeProfitAmount: targetProfitAmount,
        targetPrice: request.targetPrice,
        stopPrice: request.stopPrice,
      };

      this.recordEvent(
        'PURCHASE',
        request.source,
        request.symbol,
        'EXECUTED',
        `Contract ${buyResult.contract_id} purchased at $${tradeRecord.amount.toFixed(2)}`,
        buyResult.contract_id,
        quote.proposalId,
        tradeRecord.amount
      );

      defaultAuditLogger.record({
        type: 'AUTONOMOUS_TRADE',
        symbol: request.symbol,
        action: `BUY_${request.contractType}_${request.source}`,
        reason: request.reasoning || `Authorized execution (${request.source}) at $${tradeRecord.amount.toFixed(2)}.`,
        agentConsensus: request.agent || request.source,
        consensusScore: Math.round((request.confidence ?? 0.65) * 100),
      });

      return {
        executed: true,
        status: 'EXECUTED',
        contractId: buyResult.contract_id,
        proposalId: quote.proposalId,
        buyPrice: tradeRecord.amount,
        payout: tradeRecord.payout,
        blockers: [],
        reason: `Executed ${request.contractType} contract #${buyResult.contract_id}.`,
        tradeRecord,
        timestamp: Date.now(),
      };
    } catch (err: any) {
      const msg = String(err?.message || err || 'Unknown purchase error');
      const isTimeoutOrAmbiguous =
        /timeout|timed out|socket|disconnect|ambiguous|network|no response/i.test(msg);

      if (isTimeoutOrAmbiguous) {
        this.reconciler.markIntentTimedOut(intentId);
        if (this.broker.reconcileBrokerState) {
          void this.broker
            .reconcileBrokerState()
            .then((brokerState) => {
              this.reconciler.reconcile({
                openTrades: this.portfolioProvider.getOpenTrades(),
                broker: {
                  openPortfolioContracts: brokerState.openPortfolioContracts,
                  settledTransactions: brokerState.settledTransactions,
                  portfolioChecked: true,
                  statementChecked: true,
                },
              });
            })
            .catch(() => {});
        }
        this.recordEvent(
          'PURCHASE',
          request.source,
          request.symbol,
          'RECONCILIATION_PENDING',
          `Purchase timeout entered broker reconciliation: ${msg}`,
          undefined,
          undefined,
          request.stake
        );
        telegramNotificationService.notify({
          eventType: 'RECONCILIATION_PENDING_ALERT',
          category: 'connectivityHealth',
          severity: 'WARNING',
          symbol: request.symbol,
          stake: request.stake,
          reason: `Purchase timed out (${msg}) and entered broker reconciliation.`,
        });
        return {
          executed: false,
          status: 'RECONCILIATION_PENDING',
          reconciliationPending: true,
          blockers: [`Purchase outcome uncertain (${msg}); broker reconciliation required.`],
          reason: `Purchase timed out — entered RECONCILIATION_PENDING to prevent duplicate order.`,
          timestamp: Date.now(),
        };
      }

      this.reconciler.markIntentFailed(intentId);
      this.recordEvent('PURCHASE', request.source, request.symbol, 'FAILED', msg, undefined, undefined, request.stake);
      telegramNotificationService.notify({
        eventType: 'PURCHASE_REJECTED_ALERT',
        category: 'riskAlerts',
        severity: 'CRITICAL',
        symbol: request.symbol,
        stake: request.stake,
        reason: msg,
      });
      return {
        executed: false,
        status: 'FAILED',
        blockers: [msg],
        reason: msg,
        timestamp: Date.now(),
      };
    } finally {
      this.autonomy.clearAutonomousIntent(intentId);
      this.executionInFlight = false;
    }
  }

  public async executeSell(request: SellExecutionRequest): Promise<SellExecutionResult> {
    const now = request.now ?? Date.now();
    const { trade } = request;
    const contractId = normalizeContractId(trade.contract_id);

    if (!contractId) {
      return {
        sold: false,
        contractId: trade.id,
        reason: 'Missing Deriv contract_id; cannot issue sell request.',
        status: 'REJECTED',
      };
    }

    if (!isOpenTrade(trade)) {
      return {
        sold: false,
        contractId,
        reason: `Contract #${contractId} is already settled (${trade.result}).`,
        status: 'REJECTED',
      };
    }

    if (typeof trade.dateExpiry === 'number' && trade.dateExpiry > 0 && now >= trade.dateExpiry * 1000) {
      return {
        sold: false,
        contractId,
        reason: `Contract #${contractId} has reached expiry; waiting for broker settlement.`,
        status: 'REJECTED',
      };
    }

    if (!trade.isValidToSell) {
      return {
        sold: false,
        contractId,
        reason: `Contract #${contractId} does not have Deriv is_valid_to_sell confirmation.`,
        status: 'REJECTED',
      };
    }

    const authCheck = this.autonomy.authorizeExecution({
      source: request.source,
      operation: 'SELL',
    });
    if (!authCheck.authorized) {
      return {
        sold: false,
        contractId,
        reason: authCheck.reason || 'Early sell unauthorized.',
        status: 'REJECTED',
      };
    }

    const cfg = this.configManager.getSnapshot();
    const policy = earlySellingEngine.resolvePolicy(cfg.earlyExit, trade.strategyVersion);
    let effectiveMinPrice = request.minPrice ?? 0;
    let targetTriggeredAt = trade.targetTriggeredAt;
    let sellReason: 'TAKE_PROFIT_TARGET' | 'TRAILING_PROFIT' | 'TARGET_40_PERCENT' | 'MANUAL' = 'MANUAL';

    if (request.source !== 'MANUAL') {
      const triggered = request.policyTriggered;
      const isTakeProfit = triggered === 'TAKE_PROFIT_TARGET' || triggered === 'TARGET_40_PERCENT';
      const isTrailing = triggered === 'TRAILING_PROFIT';

      if (!isTakeProfit && !isTrailing) {
        return {
          sold: false,
          contractId,
          reason: `Autonomous exit policy "${triggered || 'UNKNOWN'}" is rejected. Only TAKE_PROFIT_TARGET or TRAILING_PROFIT auto-selling is permitted.`,
          status: 'REJECTED',
        };
      }

      if (!trade.isDerivRealTime || typeof trade.bidPrice !== 'number' || !Number.isFinite(trade.bidPrice) || trade.bidPrice <= 0) {
        return {
          sold: false,
          contractId,
          reason: `Contract #${contractId} lacks a live Deriv bid_price quote; automated sell blocked.`,
          status: 'REJECTED',
        };
      }

      const stakeCents = Math.round((trade.amount || 0) * 100);
      if (stakeCents <= 0) {
        return {
          sold: false,
          contractId,
          reason: `Contract #${contractId} has invalid original stake; automated sell blocked.`,
          status: 'REJECTED',
        };
      }

      const bidCents = Math.round(trade.bidPrice * 100);
      const liveNetCents = bidCents - stakeCents;
      if (liveNetCents <= 0) {
        return {
          sold: false,
          contractId,
          reason: `Contract #${contractId} is not in positive net profit ($${(liveNetCents / 100).toFixed(2)}); automated sell blocked to prevent loss exit.`,
          status: 'REJECTED',
        };
      }

      if (isTakeProfit) {
        const contractTpPct = sanitizeTakeProfitPercent(
          trade.takeProfitPercent ?? policy.takeProfitPercent,
          policy.minTakeProfitPercent,
          policy.maxTakeProfitPercent
        );
        const targetProfitCents = Math.round(stakeCents * (contractTpPct / 100));
        const minSaleCents = stakeCents + targetProfitCents;
        if (liveNetCents < targetProfitCents || bidCents < minSaleCents) {
          const minSaleUsd = (minSaleCents / 100).toFixed(2);
          return {
            sold: false,
            contractId,
            reason: `Live bid $${trade.bidPrice.toFixed(2)} below +${contractTpPct}% minimum sale value ($${minSaleUsd}).`,
            status: 'REJECTED',
          };
        }

        const strictMinimumSale = calculateMinimumSaleValue(trade.amount, contractTpPct);
        effectiveMinPrice = Math.max(strictMinimumSale, Number(request.minPrice || 0));
        targetTriggeredAt = targetTriggeredAt ?? now;
        sellReason = triggered === 'TARGET_40_PERCENT' && contractTpPct === 40
          ? 'TAKE_PROFIT_TARGET'
          : 'TAKE_PROFIT_TARGET';
      } else if (isTrailing) {
        const trailingAllowed = Boolean(
          policy.profitTrailingEnabled !== false && trade.profitTrailingEnabled !== false
        );
        if (!trailingAllowed) {
          return {
            sold: false,
            contractId,
            reason: `Profit trailing is disabled for contract #${contractId}; trailing sell blocked.`,
            status: 'REJECTED',
          };
        }
        if (!trade.trailingActivated) {
          return {
            sold: false,
            contractId,
            reason: `Profit trailing has not armed yet on contract #${contractId}; trailing sell blocked.`,
            status: 'REJECTED',
          };
        }

        const returnPercent = calculateNetProfitPercent(trade.amount, trade.bidPrice);
        const peakPct = Math.max(
          trade.peakProfitPercent ?? 0,
          trade.amount > 0 && trade.peakProfit ? (trade.peakProfit / trade.amount) * 100 : 0
        );
        const floorPct = calculateTrailingFloorPercent(
          peakPct,
          policy.trailingDistancePercent,
          policy.minimumLockedProfitPercent
        );
        if (floorPct <= 0 || returnPercent > floorPct) {
          return {
            sold: false,
            contractId,
            reason: `Live profit +${returnPercent.toFixed(1)}% is still above trailing floor +${floorPct.toFixed(1)}%; holding contract.`,
            status: 'REJECTED',
          };
        }

        const floorUsd = calculateTrailingFloorValue(trade.amount, floorPct);
        const minPositiveSale = Number(((stakeCents + 1) / 100).toFixed(2));
        // Protect against slippage below original stake while allowing broker fill if bid gapped past floor but remains profitable
        effectiveMinPrice = Math.max(
          minPositiveSale,
          Math.min(floorUsd, Number((trade.bidPrice - 0.01).toFixed(2)))
        );
        if (trade.bidPrice >= floorUsd) {
          effectiveMinPrice = Math.max(effectiveMinPrice, floorUsd);
        }
        targetTriggeredAt = targetTriggeredAt ?? now;
        sellReason = 'TRAILING_PROFIT';
      }
    }

    const lockKey = String(contractId);
    if (this.pendingSellContractIds.has(lockKey)) {
      return {
        sold: false,
        contractId,
        reason: `Sell request already in flight for contract #${contractId}.`,
        status: 'IN_FLIGHT',
      };
    }

    this.pendingSellContractIds.add(lockKey);
    try {
      const res = await this.broker.sellContract(contractId, effectiveMinPrice);
      const soldFor = Number(res.sold_for);
      if (!Number.isFinite(soldFor) || soldFor <= 0) {
        throw new Error('Broker sell response missing valid sold_for value.');
      }
      const profit = Number((soldFor - (trade.amount || 0)).toFixed(2));
      const actualSaleTime = now;
      const startRef =
        trade.brokerConfirmedStartMs ??
        (trade.dateStart ? trade.dateStart * 1000 : Date.parse(trade.timestamp || '')) ??
        actualSaleTime;
      const actualHoldingMs = Math.max(0, actualSaleTime - (Number.isFinite(startRef) ? startRef : actualSaleTime));

      this.recordEvent(
        'SELL',
        request.source,
        trade.symbol,
        'SOLD',
        `${request.reason} (sold_for=$${soldFor.toFixed(2)}, min_price=$${effectiveMinPrice.toFixed(2)}, P/L=${profit >= 0 ? '+' : ''}$${profit.toFixed(2)})`,
        contractId,
        undefined,
        soldFor
      );
      defaultAuditLogger.record({
        type: 'RISK_SHIELD',
        symbol: trade.symbol,
        action: `${sellReason}_${request.source}`,
        reason: `${request.reason} → sold #$${soldFor.toFixed(2)} (Net ${profit >= 0 ? '+' : ''}$${profit.toFixed(2)}).`,
        pnlImpact: profit,
      });

      return {
        sold: true,
        contractId,
        soldFor,
        profit,
        requestedSellPrice: effectiveMinPrice,
        targetTriggeredAt,
        sellReason,
        transactionId: res.transaction_id,
        actualSaleTime,
        actualHoldingMs,
        reason: request.reason,
        status: 'SOLD',
      };
    } catch (err: any) {
      const msg = String(err?.message || err || 'Deriv sell error');
      this.recordEvent('SELL', request.source, trade.symbol, 'FAILED', msg, contractId);
      if (this.broker.reconcileBrokerState) {
        void this.broker
          .reconcileBrokerState()
          .then((brokerState) => {
            this.reconciler.reconcile({
              openTrades: this.portfolioProvider.getOpenTrades(),
              broker: {
                openPortfolioContracts: brokerState.openPortfolioContracts,
                settledTransactions: brokerState.settledTransactions,
                portfolioChecked: true,
                statementChecked: true,
              },
            });
          })
          .catch(() => {});
      }
      return {
        sold: false,
        contractId,
        reason: msg,
        status: 'FAILED',
      };
    } finally {
      this.pendingSellContractIds.delete(lockKey);
    }
  }

  private recordEvent(
    type: 'PURCHASE' | 'SELL',
    source: string,
    symbol: string,
    status: string,
    reason: string,
    contractId?: string | number,
    proposalId?: string,
    amount?: number
  ): void {
    const evt: ExecutionAuditEvent = sanitizeForPersistence({
      id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      type,
      source,
      symbol,
      status,
      reason,
      contractId,
      proposalId,
      amount,
    });
    this.eventLog.unshift(evt);
    if (this.eventLog.length > 100) {
      this.eventLog = this.eventLog.slice(0, 100);
    }
    for (const listener of this.listeners) {
      listener([...this.eventLog]);
    }
  }

  public subscribeEvents(listener: (events: ExecutionAuditEvent[]) => void): () => void {
    this.listeners.add(listener);
    listener([...this.eventLog]);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const executionController = new ExecutionController();
defaultSymbolIntelligenceEngine.setPurchaseLockChecker(() => executionController.isPurchaseLocked());
