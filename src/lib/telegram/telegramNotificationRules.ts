import { normalizeContractId } from '../contractLifecycle';
import {
  TelegramCategory,
  TelegramEventType,
  TelegramNotificationEvent,
  TelegramNotificationPreferences,
} from './telegramNotificationTypes';

export interface ContractMilestoneSnapshot {
  contractId: string;
  firedMilestones: number[];
  trailingArmedNotified: boolean;
  lastNotifiedFloorPercent: number | null;
  lastNotifiedPeakPercent: number | null;
  approachingTpNotified: boolean;
  exitOpportunityNotifiedAt: number;
}

export interface RuleEvaluationResult {
  allowed: boolean;
  reason?: string;
  idempotencyKey: string;
  cooldownKey?: string;
  cooldownMs: number;
}

const DEFAULT_NON_CONTRACT_COOLDOWNS: Partial<Record<TelegramEventType, number>> = {
  AUTONOMY_HOLD_ENTERED: 300_000,
  STALE_MARKET_FEED: 180_000,
  DERIV_WS_RECONNECTING: 90_000,
  BALANCE_SYNC_FAILED: 180_000,
  FIREBASE_SYNC_FAILED: 300_000,
  SESSION_PERSIST_FAILED: 300_000,
  STAKE_SIZING_REJECTED: 180_000,
  INSUFFICIENT_BALANCE_ALERT: 180_000,
  PURCHASE_REJECTED_ALERT: 90_000,
  RECONCILIATION_PENDING_ALERT: 180_000,
  DAILY_LOSS_APPROACHED: 300_000,
  MAX_DRAWDOWN_WARNING: 300_000,
};

const STRICT_ONCE_PER_CONTRACT_EVENTS = new Set<TelegramEventType>([
  'CONTRACT_PURCHASED',
  'MONITORING_STARTED',
  'TRAILING_ACTIVATED',
  'APPROACHING_TAKE_PROFIT',
  'EARLY_EXIT_EXECUTED',
  'CONTRACT_WON',
  'CONTRACT_LOST',
  'CONTRACT_SOLD',
  'CONTRACT_VOID_OR_CANCELLED',
  'CONTRACT_RECONCILIATION_PENDING',
]);

export function mapEventToCategory(eventType: TelegramEventType): TelegramCategory {
  switch (eventType) {
    case 'CONTRACT_PURCHASED':
      return 'purchases';
    case 'MONITORING_STARTED':
      return 'monitoring';
    case 'PROFIT_MILESTONE_REACHED':
      return 'milestones';
    case 'TRAILING_ACTIVATED':
    case 'TRAILING_FLOOR_LOCKED':
    case 'PEAK_PROFIT_ADVANCE':
    case 'APPROACHING_TAKE_PROFIT':
    case 'EXIT_OPPORTUNITY_DETECTED':
      return 'profitProtection';
    case 'EARLY_EXIT_EXECUTED':
      return 'earlyExits';
    case 'CONTRACT_WON':
    case 'CONTRACT_LOST':
    case 'CONTRACT_SOLD':
    case 'CONTRACT_VOID_OR_CANCELLED':
    case 'CONTRACT_RECONCILIATION_PENDING':
      return 'settlements';
    case 'AUTONOMY_STARTED':
    case 'AUTONOMY_STOPPED':
    case 'AUTONOMY_PAUSED':
    case 'AUTONOMY_RESUMED':
    case 'AUTONOMY_HOLD_ENTERED':
    case 'CIRCUIT_BREAKER_ACTIVATED':
    case 'CIRCUIT_BREAKER_RELEASED':
    case 'AUTONOMY_PERMISSION_REVOKED':
    case 'AUTONOMY_PERMISSION_RESTORED':
    case 'SESSION_RECOVERY_COMPLETED':
    case 'SUBAGENT_STEP_FAILED':
      return 'autonomyLifecycle';
    case 'SYMBOL_ROTATED':
    case 'ROTATION_TARGET_ABANDONED':
    case 'SYMBOL_QUARANTINED':
      return 'symbolRotation';
    case 'STRATEGY_ACCEPTED':
    case 'STRATEGY_REJECTED':
    case 'STRATEGY_SWITCHED':
    case 'STRATEGY_DISABLED_OR_ROLLED_BACK':
    case 'STRATEGY_PERFORMANCE_MILESTONE':
      return 'strategyEvolution';
    case 'DERIV_WS_DISCONNECTED':
    case 'DERIV_WS_RECONNECTING':
    case 'DERIV_WS_RECONNECTED':
    case 'DERIV_AUTH_EXPIRED':
    case 'BALANCE_SYNC_FAILED':
    case 'RECONCILIATION_PENDING_ALERT':
    case 'STALE_MARKET_FEED':
    case 'FIREBASE_SYNC_FAILED':
    case 'SESSION_PERSIST_FAILED':
    case 'CRITICAL_SYSTEM_ERROR':
      return 'connectivityHealth';
    case 'DAILY_LOSS_APPROACHED':
    case 'DAILY_LOSS_BREACHED':
    case 'MAX_DRAWDOWN_WARNING':
    case 'STAKE_SIZING_REJECTED':
    case 'INSUFFICIENT_BALANCE_ALERT':
    case 'PURCHASE_REJECTED_ALERT':
    case 'UNEXPECTED_EXECUTION_STOP':
      return 'riskAlerts';
    case 'SESSION_STARTED':
    case 'SESSION_PERIODIC_SUMMARY':
    case 'SESSION_ENDED':
      return 'sessionSummaries';
  }
}

export function buildEventIdempotencyKey(event: TelegramNotificationEvent): string {
  if (event.dedupeKey && event.dedupeKey.trim()) {
    return event.dedupeKey.trim();
  }

  const cid = normalizeContractId(event.contractId ?? undefined);
  if (cid) {
    if (event.eventType === 'PROFIT_MILESTONE_REACHED') {
      const mPct = Math.round(event.milestonePercent ?? 0);
      return `milestone:${mPct}:${cid}`;
    }
    if (event.eventType === 'TRAILING_FLOOR_LOCKED') {
      const floorStep = Math.round(event.trailingFloorPercent ?? 0);
      return `trailing_floor:${floorStep}:${cid}`;
    }
    if (event.eventType === 'PEAK_PROFIT_ADVANCE') {
      const peakStep = Math.round(event.peakProfitPercent ?? 0);
      return `peak_advance:${peakStep}:${cid}`;
    }
    if (
      event.eventType === 'CONTRACT_WON' ||
      event.eventType === 'CONTRACT_LOST' ||
      event.eventType === 'CONTRACT_SOLD' ||
      event.eventType === 'CONTRACT_VOID_OR_CANCELLED'
    ) {
      // Strictly at most ONE terminal settlement alert per canonical contract ID
      return `settlement_terminal:${cid}`;
    }
    if (STRICT_ONCE_PER_CONTRACT_EVENTS.has(event.eventType)) {
      return `${event.eventType.toLowerCase()}:${cid}`;
    }
    return `${event.eventType.toLowerCase()}:${cid}:${Math.floor((event.timestamp || Date.now()) / 30_000)}`;
  }

  const sym = (event.symbol || 'SYS').toUpperCase();
  const tsBucket = Math.floor((event.timestamp || Date.now()) / Math.max(5_000, event.cooldownMs ?? 15_000));
  return `${event.eventType.toLowerCase()}:${sym}:${tsBucket}`;
}

export function evaluateTelegramEventEligibility(params: {
  event: TelegramNotificationEvent;
  preferences: TelegramNotificationPreferences;
  isKeyDeliveredOrQueued: (idempotencyKey: string) => boolean;
  lastSentByCooldownKey: Map<string, number>;
  now?: number;
}): RuleEvaluationResult {
  const { event, preferences, isKeyDeliveredOrQueued, lastSentByCooldownKey } = params;
  const now = params.now ?? event.timestamp ?? Date.now();
  const category = event.category || mapEventToCategory(event.eventType);
  const idempotencyKey = buildEventIdempotencyKey(event);

  if (!preferences.enabled) {
    return {
      allowed: false,
      reason: 'Telegram notifications disabled.',
      idempotencyKey,
      cooldownMs: 0,
    };
  }

  if (preferences.categories && preferences.categories[category] === false) {
    return {
      allowed: false,
      reason: `Category "${category}" is disabled by operator.`,
      idempotencyKey,
      cooldownMs: 0,
    };
  }

  // Strict purchase safety gate: NEVER send purchase notification without valid canonical contractId
  if (event.eventType === 'CONTRACT_PURCHASED') {
    const cid = normalizeContractId(event.contractId ?? undefined);
    if (!cid) {
      return {
        allowed: false,
        reason: 'Purchase notification blocked: missing confirmed Deriv contract_id.',
        idempotencyKey,
        cooldownMs: 0,
      };
    }
  }

  if (isKeyDeliveredOrQueued(idempotencyKey)) {
    return {
      allowed: false,
      reason: `Duplicate event suppressed (${idempotencyKey}).`,
      idempotencyKey,
      cooldownMs: 0,
    };
  }

  const cooldownMs = event.cooldownMs ?? DEFAULT_NON_CONTRACT_COOLDOWNS[event.eventType] ?? 0;
  const cooldownKey =
    cooldownMs > 0
      ? `${event.eventType}:${event.symbol || 'SYS'}:${(event.reason || '').slice(0, 60)}`
      : undefined;

  if (cooldownKey && cooldownMs > 0) {
    const lastTs = lastSentByCooldownKey.get(cooldownKey);
    if (typeof lastTs === 'number' && now - lastTs < cooldownMs) {
      return {
        allowed: false,
        reason: `Cooldown active for ${event.eventType} (${Math.round((cooldownMs - (now - lastTs)) / 1000)}s left).`,
        idempotencyKey,
        cooldownKey,
        cooldownMs,
      };
    }
  }

  return {
    allowed: true,
    idempotencyKey,
    cooldownKey,
    cooldownMs,
  };
}

export function extractHighestCrossedMilestone(
  profitPercent: number,
  configuredMilestones: number[],
  alreadyFired: number[]
): number | null {
  if (!Number.isFinite(profitPercent) || profitPercent <= 0) return null;
  const sorted = [...configuredMilestones]
    .filter((m) => Number.isFinite(m) && m > 0)
    .sort((a, b) => a - b);

  let highestNewlyCrossed: number | null = null;
  for (const target of sorted) {
    if (profitPercent >= target && !alreadyFired.includes(target)) {
      highestNewlyCrossed = target;
    }
  }
  return highestNewlyCrossed;
}
