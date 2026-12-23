import type { DurationUnit, ExecutionSource } from '../../types/trading';

export type TelegramCategory =
  | 'purchases'
  | 'monitoring'
  | 'milestones'
  | 'profitProtection'
  | 'earlyExits'
  | 'settlements'
  | 'autonomyLifecycle'
  | 'symbolRotation'
  | 'strategyEvolution'
  | 'connectivityHealth'
  | 'riskAlerts'
  | 'sessionSummaries';

export type TelegramSeverity = 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';

export type TelegramDeliveryStatus =
  | 'PENDING'
  | 'RETRYING'
  | 'DELIVERED'
  | 'FAILED'
  | 'DEAD_LETTER';

export type TelegramEventType =
  // Phase 2: Purchases
  | 'CONTRACT_PURCHASED'
  // Phase 3: Monitoring, Milestones, Profit Protection & Early Exits
  | 'MONITORING_STARTED'
  | 'PROFIT_MILESTONE_REACHED'
  | 'TRAILING_ACTIVATED'
  | 'TRAILING_FLOOR_LOCKED'
  | 'PEAK_PROFIT_ADVANCE'
  | 'APPROACHING_TAKE_PROFIT'
  | 'EXIT_OPPORTUNITY_DETECTED'
  | 'EARLY_EXIT_EXECUTED'
  // Phase 4: Settlements
  | 'CONTRACT_WON'
  | 'CONTRACT_LOST'
  | 'CONTRACT_SOLD'
  | 'CONTRACT_VOID_OR_CANCELLED'
  | 'CONTRACT_RECONCILIATION_PENDING'
  // Phase 5: Autonomy Lifecycle & Decisions
  | 'AUTONOMY_STARTED'
  | 'AUTONOMY_STOPPED'
  | 'AUTONOMY_PAUSED'
  | 'AUTONOMY_RESUMED'
  | 'AUTONOMY_HOLD_ENTERED'
  | 'CIRCUIT_BREAKER_ACTIVATED'
  | 'CIRCUIT_BREAKER_RELEASED'
  | 'AUTONOMY_PERMISSION_REVOKED'
  | 'AUTONOMY_PERMISSION_RESTORED'
  | 'SESSION_RECOVERY_COMPLETED'
  | 'SUBAGENT_STEP_FAILED'
  // Phase 6: Symbol Rotation & Strategy Evolution
  | 'SYMBOL_ROTATED'
  | 'ROTATION_TARGET_ABANDONED'
  | 'SYMBOL_QUARANTINED'
  | 'STRATEGY_ACCEPTED'
  | 'STRATEGY_REJECTED'
  | 'STRATEGY_SWITCHED'
  | 'STRATEGY_DISABLED_OR_ROLLED_BACK'
  | 'STRATEGY_PERFORMANCE_MILESTONE'
  // Phase 7: Connectivity, Account, Risk & System Health
  | 'DERIV_WS_DISCONNECTED'
  | 'DERIV_WS_RECONNECTING'
  | 'DERIV_WS_RECONNECTED'
  | 'DERIV_AUTH_EXPIRED'
  | 'BALANCE_SYNC_FAILED'
  | 'RECONCILIATION_PENDING_ALERT'
  | 'STALE_MARKET_FEED'
  | 'DAILY_LOSS_APPROACHED'
  | 'DAILY_LOSS_BREACHED'
  | 'MAX_DRAWDOWN_WARNING'
  | 'STAKE_SIZING_REJECTED'
  | 'INSUFFICIENT_BALANCE_ALERT'
  | 'PURCHASE_REJECTED_ALERT'
  | 'UNEXPECTED_EXECUTION_STOP'
  | 'CRITICAL_SYSTEM_ERROR'
  | 'FIREBASE_SYNC_FAILED'
  | 'SESSION_PERSIST_FAILED'
  // Phase 8: Session Summaries
  | 'SESSION_STARTED'
  | 'SESSION_PERIODIC_SUMMARY'
  | 'SESSION_ENDED';

export interface TelegramNotificationPreferences {
  enabled: boolean;
  destinationLabel: string;
  profitMilestones: number[];
  periodicSummaryIntervalMinutes: 0 | 15 | 30 | 60 | 120;
  includeChartTimeframeContext: boolean;
  notifyMinorTrailingPeaks: boolean;
  categories: Record<TelegramCategory, boolean>;
}

export const DEFAULT_TELEGRAM_PREFERENCES: TelegramNotificationPreferences = {
  enabled: false,
  destinationLabel: 'Primary Trading Desk',
  profitMilestones: [25, 50, 75, 100],
  periodicSummaryIntervalMinutes: 60,
  includeChartTimeframeContext: true,
  notifyMinorTrailingPeaks: false,
  categories: {
    purchases: true,
    monitoring: true,
    milestones: true,
    profitProtection: true,
    earlyExits: true,
    settlements: true,
    autonomyLifecycle: true,
    symbolRotation: true,
    strategyEvolution: true,
    connectivityHealth: true,
    riskAlerts: true,
    sessionSummaries: true,
  },
};

export interface TelegramPublicServerConfig {
  enabled: boolean;
  configured: boolean;
  hasBotToken: boolean;
  maskedBotToken: string | null;
  chatId: string;
  chatIdMasked: string | null;
  destinationLabel: string;
  botUsername: string | null;
  verifiedChatTitle: string | null;
  verifiedChatType: string | null;
  connectionStatus: 'DISCONNECTED' | 'CONFIGURED' | 'CONNECTED' | 'ERROR';
  storageMode: 'ENV' | 'ENCRYPTED_FILE' | 'MEMORY_ONLY';
  persistenceNotice: string;
  lastConnectedAt: number | null;
  lastSuccessfulDeliveryAt: number | null;
  lastFailedDeliveryAt: number | null;
  lastError: string | null;
  updatedAt: number;
}

export interface TelegramNotificationEvent {
  eventType: TelegramEventType;
  category: TelegramCategory;
  severity: TelegramSeverity;
  timestamp?: number;
  contractId?: string | number | null;
  symbol?: string;
  title?: string;
  dedupeKey?: string;
  cooldownMs?: number;
  accountMode?: 'DEMO' | 'REAL';
  accountId?: string | null;
  currency?: string;
  // Purchase / Contract fields
  direction?: 'CALL' | 'PUT' | string;
  stake?: number;
  entrySpot?: number;
  exitSpot?: number;
  payout?: number;
  requestedDuration?: number;
  requestedDurationUnit?: DurationUnit | string;
  executedDuration?: number;
  executedDurationUnit?: DurationUnit | string;
  expectedExpiryTime?: number | null;
  executionSource?: ExecutionSource | string;
  agent?: string;
  strategyVersion?: string;
  confidence?: number;
  sniperScore?: number;
  marketRegime?: string;
  rotationId?: string | null;
  rotationContext?: string;
  durationGovernanceNote?: string;
  riskCheckSummary?: string;
  takeProfitPercent?: number;
  profitTrailingEnabled?: boolean;
  // Monitoring / Exit / Settlement fields
  liveProfit?: number;
  liveProfitPercent?: number;
  peakProfit?: number;
  peakProfitPercent?: number;
  trailingFloor?: number;
  trailingFloorPercent?: number;
  milestonePercent?: number;
  buyPrice?: number;
  sellPrice?: number;
  netPnL?: number;
  netPnLPercent?: number;
  holdingDurationMs?: number;
  settlementMethod?: 'EARLY_SELL' | 'NATURAL_EXPIRY' | 'RECONCILED' | 'CANCELLED' | string;
  earlyExitReason?: string;
  earlyExitDecision?: string;
  balanceAfter?: number | null;
  // Autonomy / Rotation / Strategy / Health fields
  reason?: string;
  previousSymbol?: string;
  newSymbol?: string;
  rotationScoreDelta?: number;
  correlationNote?: string;
  strategyName?: string;
  previousStrategyVersion?: string;
  metricsSummary?: string;
  details?: string[];
  // Session summary fields
  sessionSummary?: {
    sessionId: string;
    accountMode: 'DEMO' | 'REAL';
    accountId?: string | null;
    currency: string;
    activeSymbol: string;
    activeStrategyVersion: string;
    startedAt: number;
    endedAt?: number;
    totalTrades: number;
    wins: number;
    losses: number;
    earlyExits: number;
    openPositionsCount: number;
    winRatePercent: number;
    grossProfit: number;
    grossLoss: number;
    netRealizedPnL: number;
    maxDrawdownPercent: number;
    profitFactor: number;
    currentBalance: number;
    rotationsCount: number;
    holdBlocksCount?: number;
    note?: string;
  };
}

export interface TelegramDeliveryRecord {
  id: string;
  idempotencyKey: string;
  eventType: TelegramEventType;
  category: TelegramCategory;
  severity: TelegramSeverity;
  contractId: string | null;
  symbol: string | null;
  summary: string;
  htmlPayload: string;
  status: TelegramDeliveryStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: number;
  updatedAt: number;
  nextAttemptAt: number;
  deliveredAt: number | null;
  lastError: string | null;
  permanentFailure?: boolean;
  telegramMessageIds?: number[];
}

export interface TelegramDeliveryTelemetry {
  pendingCount: number;
  retryingCount: number;
  deliveredCount: number;
  failedCount: number;
  deadLetterCount: number;
  totalRetryAttempts: number;
  lastSuccessfulDeliveryAt: number | null;
  lastFailedDeliveryAt: number | null;
  lastError: string | null;
  isDispatching: boolean;
  history: TelegramDeliveryRecord[];
}
