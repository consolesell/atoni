import { EarlyExitEvaluation, EarlyExitPolicyConfig, TradeRecord } from '../../types/trading';
import {
  isEarlySoldTrade,
  isSettledClosedResult,
  isWinningTrade,
  normalizeContractId,
} from '../contractLifecycle';
import { telegramApiClient } from './telegramApiClient';
import { formatTelegramNotificationHtml } from './telegramNotificationFormatter';
import { TelegramNotificationQueue } from './telegramNotificationQueue';
import {
  ContractMilestoneSnapshot,
  evaluateTelegramEventEligibility,
  extractHighestCrossedMilestone,
  mapEventToCategory,
} from './telegramNotificationRules';
import {
  DEFAULT_TELEGRAM_PREFERENCES,
  TelegramDeliveryTelemetry,
  TelegramEventType,
  TelegramNotificationEvent,
  TelegramNotificationPreferences,
  TelegramPublicServerConfig,
} from './telegramNotificationTypes';

const PREFS_STORAGE_KEY = 'sbatomic_telegram_prefs_v1';

function normalizeAccountMode(mode?: TradeRecord['mode'] | 'DEMO' | 'REAL'): 'DEMO' | 'REAL' {
  return mode === 'REAL' || mode === 'LIVE' ? 'REAL' : 'DEMO';
}

export type SessionSummaryDataProvider = () => {
  sessionId: string;
  accountMode: 'DEMO' | 'REAL';
  accountId?: string | null;
  currency: string;
  activeSymbol: string;
  activeStrategyVersion: string;
  startedAt: number;
  closedTrades: TradeRecord[];
  openTrades: TradeRecord[];
  maxDrawdownPercent: number;
  currentBalance: number;
  rotationsCount: number;
  holdBlocksCount?: number;
};

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export class TelegramNotificationService {
  private storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private queue: TelegramNotificationQueue;
  private preferences: TelegramNotificationPreferences;
  private serverConfig: TelegramPublicServerConfig | null = null;
  private contractMilestones = new Map<string, ContractMilestoneSnapshot>();
  private lastSentByCooldownKey = new Map<string, number>();
  private lastHoldReasonBySymbol = new Map<string, string>();
  private prefListeners: Set<(prefs: TelegramNotificationPreferences) => void> = new Set();
  private serverListeners: Set<(cfg: TelegramPublicServerConfig | null) => void> = new Set();
  private periodicSummaryTimer: ReturnType<typeof setInterval> | null = null;
  private sessionSummaryProvider: SessionSummaryDataProvider | null = null;

  constructor(deps?: {
    storage?: Pick<Storage, 'getItem' | 'setItem'>;
    queue?: TelegramNotificationQueue;
    initialPreferences?: Partial<TelegramNotificationPreferences>;
  }) {
    this.storage = getSafeStorage(deps?.storage);
    this.queue = deps?.queue ?? new TelegramNotificationQueue();
    this.preferences = this.loadPreferences(deps?.initialPreferences);
  }

  private loadPreferences(override?: Partial<TelegramNotificationPreferences>): TelegramNotificationPreferences {
    let base = structuredClone(DEFAULT_TELEGRAM_PREFERENCES);
    if (this.storage) {
      try {
        const raw = this.storage.getItem(PREFS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            base = {
              ...base,
              ...parsed,
              categories: {
                ...base.categories,
                ...(parsed.categories || {}),
              },
              profitMilestones: Array.isArray(parsed.profitMilestones)
                ? parsed.profitMilestones.filter((n: any) => typeof n === 'number' && n > 0 && n <= 1000)
                : base.profitMilestones,
            };
          }
        }
      } catch {
        // Fallback to defaults
      }
    }
    if (override) {
      base = {
        ...base,
        ...override,
        categories: {
          ...base.categories,
          ...(override.categories || {}),
        },
      };
    }
    return base;
  }

  private persistPreferences(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(PREFS_STORAGE_KEY, JSON.stringify(this.preferences));
    } catch {
      // Non-fatal
    }
  }

  public getPreferences(): TelegramNotificationPreferences {
    return {
      ...this.preferences,
      categories: { ...this.preferences.categories },
      profitMilestones: [...this.preferences.profitMilestones],
    };
  }

  public updatePreferences(updates: Partial<TelegramNotificationPreferences>): TelegramNotificationPreferences {
    this.preferences = {
      ...this.preferences,
      ...updates,
      categories: {
        ...this.preferences.categories,
        ...(updates.categories || {}),
      },
      profitMilestones: Array.isArray(updates.profitMilestones)
        ? [...updates.profitMilestones].sort((a, b) => a - b)
        : this.preferences.profitMilestones,
    };
    this.persistPreferences();
    for (const l of this.prefListeners) {
      l(this.getPreferences());
    }
    this.restartPeriodicSummaryScheduler();
    return this.getPreferences();
  }

  public getServerConfig(): TelegramPublicServerConfig | null {
    return this.serverConfig;
  }

  public setServerConfig(cfg: TelegramPublicServerConfig | null): void {
    this.serverConfig = cfg;
    if (cfg && typeof cfg.enabled === 'boolean' && cfg.enabled !== this.preferences.enabled) {
      this.updatePreferences({
        enabled: cfg.enabled,
        destinationLabel: cfg.destinationLabel || this.preferences.destinationLabel,
      });
    }
    for (const l of this.serverListeners) {
      l(this.serverConfig);
    }
  }

  public async refreshServerConfig(): Promise<TelegramPublicServerConfig | null> {
    const res = await telegramApiClient.getConfig();
    if (res.success && res.config) {
      this.setServerConfig(res.config);
      return res.config;
    }
    return this.serverConfig;
  }

  public getQueue(): TelegramNotificationQueue {
    return this.queue;
  }

  public getTelemetry(): TelegramDeliveryTelemetry {
    return this.queue.getTelemetry();
  }

  public subscribeTelemetry(listener: (telemetry: TelegramDeliveryTelemetry) => void): () => void {
    return this.queue.subscribe(listener);
  }

  public subscribePreferences(listener: (prefs: TelegramNotificationPreferences) => void): () => void {
    this.prefListeners.add(listener);
    listener(this.getPreferences());
    return () => {
      this.prefListeners.delete(listener);
    };
  }

  public subscribeServerConfig(listener: (cfg: TelegramPublicServerConfig | null) => void): () => void {
    this.serverListeners.add(listener);
    listener(this.serverConfig);
    return () => {
      this.serverListeners.delete(listener);
    };
  }

  /**
   * Core non-blocking event entry point. Never throws into trading callers.
   */
  public notify(event: TelegramNotificationEvent): { enqueued: boolean; reason?: string; idempotencyKey: string } {
    try {
      const now = event.timestamp ?? Date.now();
      const category = event.category || mapEventToCategory(event.eventType);
      const normalizedEvent: TelegramNotificationEvent = {
        ...event,
        category,
        timestamp: now,
      };

      const check = evaluateTelegramEventEligibility({
        event: normalizedEvent,
        preferences: this.preferences,
        isKeyDeliveredOrQueued: (k) => this.queue.isKeyDeliveredOrQueued(k),
        lastSentByCooldownKey: this.lastSentByCooldownKey,
        now,
      });

      if (!check.allowed) {
        return {
          enqueued: false,
          reason: check.reason,
          idempotencyKey: check.idempotencyKey,
        };
      }

      if (check.cooldownKey && check.cooldownMs > 0) {
        this.lastSentByCooldownKey.set(check.cooldownKey, now);
      }

      const formatted = formatTelegramNotificationHtml(normalizedEvent, this.preferences);
      const cid = normalizeContractId(normalizedEvent.contractId ?? undefined);

      this.queue.enqueue({
        idempotencyKey: check.idempotencyKey,
        eventType: normalizedEvent.eventType,
        category,
        severity: normalizedEvent.severity,
        contractId: cid,
        symbol: normalizedEvent.symbol ?? null,
        summary: formatted.summary,
        htmlPayload: formatted.html,
      });

      return {
        enqueued: true,
        idempotencyKey: check.idempotencyKey,
      };
    } catch (err: any) {
      return {
        enqueued: false,
        reason: err?.message || 'Notification formatting failure',
        idempotencyKey: 'error',
      };
    }
  }

  /**
   * Marks previously restored / hydrated contracts as already seen on startup so
   * app reloads or session recovery do not re-send historical purchase or past settlement alerts.
   */
  public markRecoveredContractsSeen(contracts: TradeRecord[], includeSettlement = false): void {
    const keys: string[] = [];
    for (const t of contracts) {
      const cid = normalizeContractId(t.contract_id ?? t.id);
      if (!cid) continue;
      keys.push(`contract_purchased:${cid}`, `monitoring_started:${cid}`);
      if (includeSettlement && isSettledClosedResult(t.result)) {
        keys.push(`settlement_terminal:${cid}`);
      }
      if (t.trailingActivated) {
        const snap = this.getOrCreateMilestoneSnapshot(cid);
        snap.trailingArmedNotified = true;
      }
    }
    if (keys.length > 0) {
      this.queue.markKeysSeen(keys);
    }
  }

  private getOrCreateMilestoneSnapshot(contractId: string): ContractMilestoneSnapshot {
    let snap = this.contractMilestones.get(contractId);
    if (!snap) {
      snap = {
        contractId,
        firedMilestones: [],
        trailingArmedNotified: false,
        lastNotifiedFloorPercent: null,
        lastNotifiedPeakPercent: null,
        approachingTpNotified: false,
        exitOpportunityNotifiedAt: 0,
      };
      this.contractMilestones.set(contractId, snap);
      if (this.contractMilestones.size > 200) {
        const firstKey = this.contractMilestones.keys().next().value;
        if (firstKey) this.contractMilestones.delete(firstKey);
      }
    }
    return snap;
  }

  // ---------------------------------------------------------------------------
  // Phase 2: Confirmed Contract Purchase Notification
  // ---------------------------------------------------------------------------

  public notifyContractPurchased(params: {
    trade: TradeRecord;
    currency?: string;
    durationGovernanceNote?: string;
    riskCheckSummary?: string;
    rotationContext?: string;
  }): boolean {
    const { trade } = params;
    const cid = normalizeContractId(trade.contract_id ?? trade.id);
    if (!cid) return false;

    const expiryMs =
      trade.brokerConfirmedExpiryMs ??
      (trade.dateExpiry ? trade.dateExpiry * 1000 : null);

    const purchaseRes = this.notify({
      eventType: 'CONTRACT_PURCHASED',
      category: 'purchases',
      severity: 'INFO',
      contractId: cid,
      symbol: trade.symbol,
      accountMode: normalizeAccountMode(trade.mode),
      accountId: trade.accountId,
      currency: params.currency || 'USD',
      direction: trade.decision,
      stake: trade.amount,
      entrySpot: trade.entrySpot ?? trade.entryPrice,
      payout: trade.payout,
      requestedDuration: trade.requestedDuration ?? trade.duration,
      requestedDurationUnit: trade.requestedDurationUnit ?? trade.durationUnit,
      executedDuration: trade.brokerConfirmedDuration ?? trade.duration,
      executedDurationUnit: trade.brokerConfirmedDurationUnit ?? trade.durationUnit,
      expectedExpiryTime: expiryMs,
      executionSource: trade.executionSource || trade.agent,
      agent: trade.agent,
      strategyVersion: trade.strategyVersion,
      confidence: trade.confidence,
      sniperScore: trade.confluenceScore,
      marketRegime: trade.regime,
      rotationId: trade.rotationId,
      rotationContext: params.rotationContext || (trade.rotationId ? `Rotation ${trade.rotationId}` : undefined),
      durationGovernanceNote:
        params.durationGovernanceNote ||
        trade.brokerVerificationNote ||
        (trade.brokerDurationVerified ? 'Strict 45–59m verified' : undefined),
      riskCheckSummary: params.riskCheckSummary || 'Approved within stake & drawdown limits',
      takeProfitPercent: trade.takeProfitPercent ?? 40,
      profitTrailingEnabled: trade.profitTrailingEnabled !== false,
      timestamp: Date.now(),
    });

    this.notify({
      eventType: 'MONITORING_STARTED',
      category: 'monitoring',
      severity: 'INFO',
      contractId: cid,
      symbol: trade.symbol,
      accountMode: normalizeAccountMode(trade.mode),
      accountId: trade.accountId,
      currency: params.currency || 'USD',
      stake: trade.amount,
      takeProfitPercent: trade.takeProfitPercent ?? 40,
      profitTrailingEnabled: trade.profitTrailingEnabled !== false,
      timestamp: Date.now(),
    });

    return purchaseRes.enqueued;
  }

  // ---------------------------------------------------------------------------
  // Phase 3: Live Monitoring, Milestones, Trailing & Early Exit
  // ---------------------------------------------------------------------------

  public evaluateContractMonitoring(params: {
    trade: TradeRecord;
    evaluation: EarlyExitEvaluation;
    policy?: EarlyExitPolicyConfig;
    currency?: string;
    now?: number;
  }): void {
    const { trade, evaluation } = params;
    const now = params.now ?? Date.now();
    const cid = normalizeContractId(trade.contract_id ?? trade.id);
    if (!cid) return;
    if (!trade.isDerivRealTime || typeof trade.bidPrice !== 'number' || trade.bidPrice <= 0) return;

    const snap = this.getOrCreateMilestoneSnapshot(cid);
    const liveProfit = Number((trade.bidPrice - (trade.amount || 0)).toFixed(2));
    const stakeCents = Math.round((trade.amount || 0) * 100);
    const bidCents = Math.round(trade.bidPrice * 100);
    const liveProfitPct =
      stakeCents > 0 && bidCents > 0
        ? Number((((bidCents - stakeCents) / stakeCents) * 100).toFixed(2))
        : 0;
    const tpPct = trade.takeProfitPercent ?? params.policy?.takeProfitPercent ?? 40;
    const ccy = params.currency || 'USD';

    // 1. Profit Milestones (only positive, crossing configured thresholds once per contract)
    if (liveProfit > 0 && liveProfitPct > 0) {
      const crossed = extractHighestCrossedMilestone(
        liveProfitPct,
        this.preferences.profitMilestones,
        snap.firedMilestones
      );
      if (crossed !== null) {
        for (const m of this.preferences.profitMilestones) {
          if (m <= crossed && !snap.firedMilestones.includes(m)) {
            snap.firedMilestones.push(m);
          }
        }
        this.notify({
          eventType: 'PROFIT_MILESTONE_REACHED',
          category: 'milestones',
          severity: 'SUCCESS',
          contractId: cid,
          symbol: trade.symbol,
          accountMode: normalizeAccountMode(trade.mode),
          accountId: trade.accountId,
          currency: ccy,
          milestonePercent: crossed,
          liveProfit,
          liveProfitPercent: liveProfitPct,
          takeProfitPercent: tpPct,
          trailingFloorPercent: trade.currentTrailingFloorPercent,
          timestamp: now,
        });
      }
    }

    // 2. Trailing Profit Activated
    if (trade.trailingActivated && !snap.trailingArmedNotified) {
      snap.trailingArmedNotified = true;
      snap.lastNotifiedFloorPercent =
        typeof trade.currentTrailingFloorPercent === 'number'
          ? Math.floor(trade.currentTrailingFloorPercent)
          : null;
      this.notify({
        eventType: 'TRAILING_ACTIVATED',
        category: 'profitProtection',
        severity: 'SUCCESS',
        contractId: cid,
        symbol: trade.symbol,
        accountMode: normalizeAccountMode(trade.mode),
        accountId: trade.accountId,
        currency: ccy,
        liveProfit,
        liveProfitPercent: liveProfitPct,
        peakProfit: trade.peakProfit,
        peakProfitPercent: trade.peakProfitPercent,
        trailingFloor: trade.currentTrailingFloor,
        trailingFloorPercent: trade.currentTrailingFloorPercent,
        takeProfitPercent: tpPct,
        reason: `Profit trailing armed above +${params.policy?.trailingActivationPercent ?? 15}% threshold.`,
        timestamp: now,
      });
    } else if (
      trade.trailingActivated &&
      typeof trade.currentTrailingFloorPercent === 'number' &&
      snap.lastNotifiedFloorPercent !== null &&
      trade.currentTrailingFloorPercent >= snap.lastNotifiedFloorPercent + 5
    ) {
      snap.lastNotifiedFloorPercent = Math.floor(trade.currentTrailingFloorPercent);
      this.notify({
        eventType: 'TRAILING_FLOOR_LOCKED',
        category: 'profitProtection',
        severity: 'SUCCESS',
        contractId: cid,
        symbol: trade.symbol,
        accountMode: normalizeAccountMode(trade.mode),
        accountId: trade.accountId,
        currency: ccy,
        liveProfit,
        liveProfitPercent: liveProfitPct,
        peakProfit: trade.peakProfit,
        peakProfitPercent: trade.peakProfitPercent,
        trailingFloor: trade.currentTrailingFloor,
        trailingFloorPercent: trade.currentTrailingFloorPercent,
        takeProfitPercent: tpPct,
        reason: `Protected profit floor stepped up to +${trade.currentTrailingFloorPercent.toFixed(1)}%.`,
        timestamp: now,
      });
    }

    // 3. Optional Minor Peak Profit Advance (>= 10% step)
    if (
      this.preferences.notifyMinorTrailingPeaks &&
      typeof trade.peakProfitPercent === 'number' &&
      trade.peakProfitPercent >= 20 &&
      (snap.lastNotifiedPeakPercent === null || trade.peakProfitPercent >= snap.lastNotifiedPeakPercent + 10)
    ) {
      snap.lastNotifiedPeakPercent = Math.floor(trade.peakProfitPercent);
      this.notify({
        eventType: 'PEAK_PROFIT_ADVANCE',
        category: 'profitProtection',
        severity: 'INFO',
        contractId: cid,
        symbol: trade.symbol,
        accountMode: normalizeAccountMode(trade.mode),
        accountId: trade.accountId,
        currency: ccy,
        liveProfit,
        liveProfitPercent: liveProfitPct,
        peakProfit: trade.peakProfit,
        peakProfitPercent: trade.peakProfitPercent,
        trailingFloorPercent: trade.currentTrailingFloorPercent,
        takeProfitPercent: tpPct,
        timestamp: now,
      });
    }

    // 4. Approaching Take-Profit Target (within 5% of target, once per contract)
    if (
      liveProfit > 0 &&
      tpPct >= 15 &&
      liveProfitPct >= tpPct - 5 &&
      liveProfitPct < tpPct &&
      !snap.approachingTpNotified
    ) {
      snap.approachingTpNotified = true;
      this.notify({
        eventType: 'APPROACHING_TAKE_PROFIT',
        category: 'profitProtection',
        severity: 'INFO',
        contractId: cid,
        symbol: trade.symbol,
        accountMode: normalizeAccountMode(trade.mode),
        accountId: trade.accountId,
        currency: ccy,
        liveProfit,
        liveProfitPercent: liveProfitPct,
        takeProfitPercent: tpPct,
        reason: `Live return +${liveProfitPct.toFixed(1)}% is approaching +${tpPct}% take-profit target.`,
        timestamp: now,
      });
    }

    // 5. Exit opportunity detected when target reached but waiting for valid-to-sell or manual confirmation
    if (
      (evaluation.policyTriggered === 'TAKE_PROFIT_TARGET_WAITING_VALID_TO_SELL' ||
        evaluation.policyTriggered === 'TRAILING_PROFIT_WAITING_VALID_TO_SELL') &&
      now - snap.exitOpportunityNotifiedAt > 60_000
    ) {
      snap.exitOpportunityNotifiedAt = now;
      this.notify({
        eventType: 'EXIT_OPPORTUNITY_DETECTED',
        category: 'profitProtection',
        severity: 'WARNING',
        contractId: cid,
        symbol: trade.symbol,
        accountMode: normalizeAccountMode(trade.mode),
        accountId: trade.accountId,
        currency: ccy,
        liveProfit,
        liveProfitPercent: liveProfitPct,
        takeProfitPercent: tpPct,
        reason: evaluation.reason,
        timestamp: now,
      });
    }
  }

  public notifyEarlyExitExecuted(params: {
    trade: TradeRecord;
    soldFor: number;
    profit: number;
    sellReason: string;
    holdingDurationMs?: number;
    currency?: string;
    policyTriggered?: string;
  }): boolean {
    const { trade, soldFor, profit, sellReason } = params;
    const cid = normalizeContractId(trade.contract_id ?? trade.id);
    if (!cid) return false;

    const pnlPct =
      trade.amount > 0 ? Number(((profit / trade.amount) * 100).toFixed(1)) : 0;

    return this.notify({
      eventType: 'EARLY_EXIT_EXECUTED',
      category: 'earlyExits',
      severity: profit >= 0 ? 'SUCCESS' : 'WARNING',
      contractId: cid,
      symbol: trade.symbol,
      accountMode: normalizeAccountMode(trade.mode),
      accountId: trade.accountId,
      currency: params.currency || 'USD',
      direction: trade.decision,
      buyPrice: trade.amount,
      sellPrice: soldFor,
      netPnL: profit,
      netPnLPercent: pnlPct,
      holdingDurationMs: params.holdingDurationMs ?? trade.actualHoldingMs,
      earlyExitReason: sellReason,
      earlyExitDecision: params.policyTriggered || trade.earlyExitPolicyTriggered || 'EARLY_SELLING',
      profitTrailingEnabled: trade.profitTrailingEnabled !== false,
      strategyVersion: trade.strategyVersion,
      timestamp: Date.now(),
    }).enqueued;
  }

  // ---------------------------------------------------------------------------
  // Phase 4: Terminal Settlement Outcomes
  // ---------------------------------------------------------------------------

  public notifyContractSettled(params: {
    trade: TradeRecord;
    currency?: string;
    balanceAfter?: number | null;
  }): boolean {
    const { trade } = params;
    const cid = normalizeContractId(trade.contract_id ?? trade.id);
    if (!cid) return false;

    const res = String(trade.result || '').toUpperCase();
    const profit = Number(trade.profit || 0);
    const earlySold = isEarlySoldTrade(trade);
    const won = isWinningTrade(trade);

    let eventType: TelegramEventType;
    let severity: TelegramNotificationEvent['severity'];
    if (res === 'CANCELLED' || res === 'VOID') {
      eventType = 'CONTRACT_VOID_OR_CANCELLED';
      severity = 'WARNING';
    } else if (res === 'SOLD' && earlySold) {
      eventType = 'CONTRACT_SOLD';
      severity = profit >= 0 ? 'SUCCESS' : 'WARNING';
    } else if (won) {
      eventType = 'CONTRACT_WON';
      severity = 'SUCCESS';
    } else {
      eventType = 'CONTRACT_LOST';
      severity = 'CRITICAL';
    }

    const pnlPct =
      trade.profitPercentage ??
      (trade.amount > 0 ? Number(((profit / trade.amount) * 100).toFixed(1)) : 0);

    const sellOrPayout =
      typeof trade.soldFor === 'number'
        ? trade.soldFor
        : typeof trade.sellPrice === 'number'
        ? trade.sellPrice
        : Number((trade.amount + profit).toFixed(2));

    const method = earlySold
      ? 'EARLY_SELL'
      : trade.settlementSource === 'STATEMENT_RECOVERY'
      ? 'RECONCILED'
      : res === 'CANCELLED' || res === 'VOID'
      ? 'CANCELLED'
      : 'NATURAL_EXPIRY';

    this.contractMilestones.delete(cid);

    return this.notify({
      eventType,
      category: 'settlements',
      severity,
      contractId: cid,
      symbol: trade.symbol,
      accountMode: normalizeAccountMode(trade.mode),
      accountId: trade.accountId,
      currency: params.currency || 'USD',
      direction: trade.decision,
      buyPrice: trade.amount,
      sellPrice: sellOrPayout,
      netPnL: profit,
      netPnLPercent: pnlPct,
      entrySpot: trade.entrySpot ?? trade.entryPrice,
      exitSpot: trade.exitSpot ?? trade.exitPrice,
      holdingDurationMs: trade.actualHoldingMs ?? trade.holdMs,
      settlementMethod: method,
      earlyExitReason: trade.exitReason,
      strategyVersion: trade.strategyVersion,
      balanceAfter: params.balanceAfter,
      timestamp: Date.now(),
    }).enqueued;
  }

  // ---------------------------------------------------------------------------
  // Phase 5, 6, 7 Helpers
  // ---------------------------------------------------------------------------

  public notifyHoldTransition(symbol: string, reason: string, accountMode?: 'DEMO' | 'REAL', accountId?: string | null): void {
    const cleanReason = reason.trim();
    const prev = this.lastHoldReasonBySymbol.get(symbol);
    if (prev === cleanReason) {
      // Rely on cooldown rule unless reason meaningfully changed
    } else {
      this.lastHoldReasonBySymbol.set(symbol, cleanReason);
    }

    this.notify({
      eventType: 'AUTONOMY_HOLD_ENTERED',
      category: 'autonomyLifecycle',
      severity: 'INFO',
      symbol,
      accountMode,
      accountId,
      title: 'AUTONOMOUS DECISION: HOLD',
      reason: cleanReason,
      cooldownMs: prev === cleanReason ? 300_000 : 45_000,
    });
  }

  public notifySymbolRotation(params: {
    previousSymbol: string;
    newSymbol: string;
    reason: string;
    scoreDelta?: number;
    correlationNote?: string;
    accountMode?: 'DEMO' | 'REAL';
    accountId?: string | null;
  }): void {
    this.notify({
      eventType: 'SYMBOL_ROTATED',
      category: 'symbolRotation',
      severity: 'INFO',
      symbol: params.newSymbol,
      previousSymbol: params.previousSymbol,
      newSymbol: params.newSymbol,
      rotationScoreDelta: params.scoreDelta,
      correlationNote: params.correlationNote,
      reason: params.reason,
      accountMode: params.accountMode,
      accountId: params.accountId,
      title: 'ASIRE SYMBOL ROTATION COMMITTED',
    });
  }

  // ---------------------------------------------------------------------------
  // Phase 8: Session Summary Builder & Scheduler
  // ---------------------------------------------------------------------------

  public registerSessionSummaryProvider(provider: SessionSummaryDataProvider): void {
    this.sessionSummaryProvider = provider;
    this.restartPeriodicSummaryScheduler();
  }

  public emitSessionSummary(
    eventType: 'SESSION_STARTED' | 'SESSION_PERIODIC_SUMMARY' | 'SESSION_ENDED',
    note?: string
  ): boolean {
    if (!this.sessionSummaryProvider) return false;
    const data = this.sessionSummaryProvider();
    const settled = data.closedTrades.filter((t) => isSettledClosedResult(t.result));
    const wins = settled.filter((t) => isWinningTrade(t));
    const losses = settled.filter((t) => !isWinningTrade(t));
    const earlyExits = settled.filter((t) => isEarlySoldTrade(t)).length;

    const grossProfit = Number(
      settled.reduce((sum, t) => sum + Math.max(0, Number(t.profit || 0)), 0).toFixed(2)
    );
    const grossLoss = Number(
      settled.reduce((sum, t) => sum + Math.abs(Math.min(0, Number(t.profit || 0))), 0).toFixed(2)
    );
    const netRealizedPnL = Number(
      settled.reduce((sum, t) => sum + Number(t.profit || 0), 0).toFixed(2)
    );
    const profitFactor =
      grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 5.0 : 1.0;
    const winRatePercent =
      settled.length > 0 ? Number(((wins.length / settled.length) * 100).toFixed(1)) : 0;

    return this.notify({
      eventType,
      category: 'sessionSummaries',
      severity: netRealizedPnL < 0 ? 'WARNING' : 'INFO',
      symbol: data.activeSymbol,
      accountMode: data.accountMode,
      accountId: data.accountId,
      currency: data.currency,
      strategyVersion: data.activeStrategyVersion,
      dedupeKey:
        eventType === 'SESSION_STARTED'
          ? `session_started:${data.sessionId}`
          : eventType === 'SESSION_ENDED'
          ? `session_ended:${data.sessionId}:${Date.now()}`
          : `session_periodic:${data.sessionId}:${Math.floor(Date.now() / 30_000)}`,
      sessionSummary: {
        sessionId: data.sessionId,
        accountMode: data.accountMode,
        accountId: data.accountId,
        currency: data.currency,
        activeSymbol: data.activeSymbol,
        activeStrategyVersion: data.activeStrategyVersion,
        startedAt: data.startedAt,
        endedAt: eventType === 'SESSION_ENDED' ? Date.now() : undefined,
        totalTrades: settled.length,
        wins: wins.length,
        losses: losses.length,
        earlyExits,
        openPositionsCount: data.openTrades.length,
        winRatePercent,
        grossProfit,
        grossLoss,
        netRealizedPnL,
        maxDrawdownPercent: data.maxDrawdownPercent,
        profitFactor,
        currentBalance: data.currentBalance,
        rotationsCount: data.rotationsCount,
        holdBlocksCount: data.holdBlocksCount,
        note,
      },
    }).enqueued;
  }

  public restartPeriodicSummaryScheduler(): void {
    if (this.periodicSummaryTimer) {
      clearInterval(this.periodicSummaryTimer);
      this.periodicSummaryTimer = null;
    }
    const intervalMin = this.preferences.periodicSummaryIntervalMinutes;
    if (
      !this.preferences.enabled ||
      !this.preferences.categories.sessionSummaries ||
      !intervalMin ||
      intervalMin <= 0 ||
      !this.sessionSummaryProvider
    ) {
      return;
    }
    const intervalMs = intervalMin * 60 * 1000;
    this.periodicSummaryTimer = setInterval(() => {
      this.emitSessionSummary('SESSION_PERIODIC_SUMMARY', `Automated ${intervalMin}m digest`);
    }, intervalMs);
  }
}

export const telegramNotificationService = new TelegramNotificationService();
