import { TradeRecord } from '../types/trading';
import { sanitizeForPersistence } from './securitySanitizer';

export type CanonicalTradeResult = TradeRecord['result'];

const OPEN_RESULTS = new Set<string>(['PENDING', 'OPEN']);
const TERMINAL_RESULTS = new Set<string>([
  'WIN',
  'LOSS',
  'SOLD',
  'WON',
  'LOST',
  'CANCELLED',
  'FAILED',
]);

/**
 * Normalizes a Deriv contract_id (which may arrive as number or string) into a clean string key.
 * Returns null if empty or missing.
 */
export function normalizeContractId(id: unknown): string | null {
  if (id === undefined || id === null) return null;
  const trimmed = String(id).trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null;
  return trimmed;
}

/**
 * Strict string-normalized equality check for Deriv contract IDs (e.g. 12345 === "12345").
 */
export function contractIdsMatch(a: unknown, b: unknown): boolean {
  const na = normalizeContractId(a);
  const nb = normalizeContractId(b);
  return Boolean(na && nb && na === nb);
}

/**
 * Returns the canonical identity key for a trade record.
 * Prefers real Deriv `contract_id`; falls back to `trade.id` only before contract confirmation.
 */
export function getCanonicalTradeKey(trade: Pick<TradeRecord, 'id' | 'contract_id'>): string {
  return normalizeContractId(trade.contract_id) ?? String(trade.id || '').trim();
}

export function isOpenTradeResult(result?: string | null): boolean {
  if (!result) return true;
  return OPEN_RESULTS.has(String(result).toUpperCase());
}

export function isOpenTrade(trade?: Pick<TradeRecord, 'result'> | null): boolean {
  if (!trade) return false;
  return isOpenTradeResult(trade.result);
}

export function isTerminalTradeResult(result?: string | null): boolean {
  if (!result) return false;
  return TERMINAL_RESULTS.has(String(result).toUpperCase());
}

export function isTerminalTrade(trade?: Pick<TradeRecord, 'result'> | null): boolean {
  if (!trade) return false;
  return isTerminalTradeResult(trade.result);
}

export function isSettledClosedResult(result?: string | null): boolean {
  if (!result) return false;
  const upper = String(result).toUpperCase();
  return upper === 'WIN' || upper === 'WON' || upper === 'LOSS' || upper === 'LOST' || upper === 'SOLD';
}

export function isEarlySoldTrade(trade?: Pick<TradeRecord, 'result' | 'earlyExited'> | null): boolean {
  if (!trade) return false;
  return String(trade.result || '').toUpperCase() === 'SOLD' || Boolean(trade.earlyExited);
}

export function isWinningTrade(trade?: Pick<TradeRecord, 'result' | 'profit'> | null): boolean {
  if (!trade) return false;
  const upper = String(trade.result || '').toUpperCase();
  if (upper === 'WIN' || upper === 'WON') return true;
  if (upper === 'LOSS' || upper === 'LOST' || upper === 'CANCELLED' || upper === 'FAILED' || upper === 'PENDING' || upper === 'OPEN') {
    return false;
  }
  if (upper === 'SOLD') {
    return Number(trade.profit || 0) > 0;
  }
  return Number(trade.profit || 0) > 0;
}

export function isLosingTrade(trade?: Pick<TradeRecord, 'result' | 'profit'> | null): boolean {
  if (!trade) return false;
  const upper = String(trade.result || '').toUpperCase();
  if (upper === 'LOSS' || upper === 'LOST') return true;
  if (upper === 'WIN' || upper === 'WON' || upper === 'CANCELLED' || upper === 'FAILED' || upper === 'PENDING' || upper === 'OPEN') {
    return false;
  }
  if (upper === 'SOLD') {
    return Number(trade.profit || 0) <= 0;
  }
  return false;
}

/**
 * Normalizes a Deriv settled contract status + profit into a canonical TradeRecord result.
 * Preserves `'SOLD'` when sold early so early-exit analytics and UI remain distinct while
 * win/loss helpers still classify profitable vs losing exits accurately.
 */
export function normalizeSettledResult(params: {
  pocStatus?: string | null;
  profit: number;
  earlyExited?: boolean;
}): TradeRecord['result'] {
  const statusLower = String(params.pocStatus || '').toLowerCase();
  if (statusLower === 'cancelled') return 'CANCELLED';
  if (statusLower === 'sold' || params.earlyExited) return 'SOLD';
  if (statusLower === 'won') return 'WIN';
  if (statusLower === 'lost') return 'LOSS';
  return params.profit > 0 ? 'WIN' : 'LOSS';
}

/**
 * Checks whether an incoming trade payload is safe to merge onto an existing trade record
 * without losing terminal outcomes, entry metadata, or broker-confirmed fields.
 */
export function mergeTradeRecords(
  existing: TradeRecord,
  incoming: Partial<TradeRecord> & Pick<TradeRecord, 'id'>
): TradeRecord {
  const existingTerminal = isTerminalTrade(existing);
  const incomingTerminal = incoming.result ? isTerminalTradeResult(incoming.result) : false;

  // Never let a stale OPEN/PENDING update revert a broker-confirmed terminal settlement
  const resolvedResult: TradeRecord['result'] =
    existingTerminal && !incomingTerminal
      ? existing.result
      : incoming.result ?? existing.result;

  const resolvedContractId =
    normalizeContractId(incoming.contract_id) ?? normalizeContractId(existing.contract_id) ?? existing.contract_id;

  const pickFinite = (a?: number, b?: number): number | undefined => {
    if (typeof a === 'number' && Number.isFinite(a) && a !== 0) return a;
    if (typeof b === 'number' && Number.isFinite(b) && b !== 0) return b;
    if (typeof a === 'number' && Number.isFinite(a)) return a;
    return typeof b === 'number' && Number.isFinite(b) ? b : undefined;
  };

  // For settlement fields: if existing already has a terminal outcome and incoming also has terminal
  // enrichment (e.g., late POC carrying authoritative exit_tick / exitSpot / profit after fast `sell`),
  // prefer finite non-zero exit details from incoming unless incoming lacks them.
  const mergedProfit =
    existingTerminal && !incomingTerminal
      ? existing.profit
      : typeof incoming.profit === 'number' && Number.isFinite(incoming.profit)
      ? incoming.profit
      : existing.profit;

  const mergedExitPrice =
    existingTerminal && !incomingTerminal
      ? existing.exitPrice
      : pickFinite(incoming.exitPrice, existing.exitPrice);

  const mergedExitSpot =
    existingTerminal && !incomingTerminal
      ? existing.exitSpot
      : pickFinite(incoming.exitSpot, existing.exitSpot);

  const resolvedEarlyExited = Boolean(
    existing.earlyExited ||
      incoming.earlyExited ||
      String(resolvedResult).toUpperCase() === 'SOLD'
  );

  // If `sell` occurred first (marking SOLD) and late `poc` arrives with status='sold' or won/lost,
  // keep 'SOLD' if earlyExited is true.
  const finalResult =
    resolvedEarlyExited && isSettledClosedResult(resolvedResult) && resolvedResult !== 'SOLD'
      ? 'SOLD'
      : resolvedResult;

  return {
    ...existing,
    ...incoming,
    id: existing.id || incoming.id,
    contract_id: resolvedContractId,
    proposalId: incoming.proposalId ?? existing.proposalId,
    result: finalResult,
    profit: mergedProfit,
    payout: pickFinite(incoming.payout, existing.payout),
    amount: pickFinite(incoming.amount, existing.amount) ?? existing.amount,
    entryPrice: pickFinite(existing.entryPrice, incoming.entryPrice) ?? incoming.entryPrice ?? 0,
    entrySpot: pickFinite(existing.entrySpot, incoming.entrySpot),
    exitPrice: mergedExitPrice,
    exitSpot: mergedExitSpot,
    sellPrice: pickFinite(incoming.sellPrice, existing.sellPrice),
    sellTransactionId: incoming.sellTransactionId ?? existing.sellTransactionId,
    earlyExited: resolvedEarlyExited,
    requestedDuration: existing.requestedDuration ?? incoming.requestedDuration ?? existing.duration,
    requestedDurationUnit: existing.requestedDurationUnit ?? incoming.requestedDurationUnit ?? existing.durationUnit,
    brokerConfirmedDuration: incoming.brokerConfirmedDuration ?? existing.brokerConfirmedDuration,
    brokerConfirmedDurationUnit: incoming.brokerConfirmedDurationUnit ?? existing.brokerConfirmedDurationUnit,
    brokerConfirmedStartMs: existing.brokerConfirmedStartMs ?? incoming.brokerConfirmedStartMs,
    brokerConfirmedExpiryMs: existing.brokerConfirmedExpiryMs ?? incoming.brokerConfirmedExpiryMs,
    chartTimeframeSeconds: existing.chartTimeframeSeconds ?? incoming.chartTimeframeSeconds,
    takeProfitPercent: existing.takeProfitPercent ?? incoming.takeProfitPercent,
    takeProfitAmount: pickFinite(existing.takeProfitAmount, incoming.takeProfitAmount),
    targetProfitAmount: pickFinite(existing.targetProfitAmount, incoming.targetProfitAmount),
    minimumSaleValue: pickFinite(existing.minimumSaleValue, incoming.minimumSaleValue),
    profitTrailingEnabled: existing.profitTrailingEnabled ?? incoming.profitTrailingEnabled,
    trailingActivated: Boolean(existing.trailingActivated || incoming.trailingActivated),
    trailingActivatedAt: existing.trailingActivatedAt ?? incoming.trailingActivatedAt,
    trailingTriggeredAt: existing.trailingTriggeredAt ?? incoming.trailingTriggeredAt,
    trailingPolicyVersion: existing.trailingPolicyVersion ?? incoming.trailingPolicyVersion,
    peakProfit: Math.max(existing.peakProfit ?? 0, incoming.peakProfit ?? 0),
    peakProfitPercent: Math.max(existing.peakProfitPercent ?? 0, incoming.peakProfitPercent ?? 0),
    currentTrailingFloor: incoming.currentTrailingFloor ?? existing.currentTrailingFloor,
    currentTrailingFloorPercent:
      incoming.currentTrailingFloorPercent ?? existing.currentTrailingFloorPercent,
    targetTriggeredAt: incoming.targetTriggeredAt ?? existing.targetTriggeredAt,
    requestedSellPrice: pickFinite(incoming.requestedSellPrice, existing.requestedSellPrice),
    soldFor: pickFinite(incoming.soldFor, existing.soldFor),
    sellReason:
      incoming.sellReason ??
      existing.sellReason ??
      (!resolvedEarlyExited && isTerminalTradeResult(finalResult) ? 'BROKER_EXPIRY' : undefined),
    targetSellState:
      finalResult === 'SOLD'
        ? (incoming.targetSellState ?? existing.targetSellState ?? 'BROKER_CONFIRMED_SOLD')
        : (incoming.targetSellState ?? existing.targetSellState),
    strategyVersion: existing.strategyVersion ?? incoming.strategyVersion,
    executionSource: existing.executionSource ?? incoming.executionSource,
    rotationId: existing.rotationId ?? incoming.rotationId,
    sessionId: existing.sessionId ?? incoming.sessionId,
    accountId: existing.accountId ?? incoming.accountId,
    aiCritique: existing.aiCritique ?? incoming.aiCritique,
    settlementSource:
      incomingTerminal && incoming.settlementSource
        ? incoming.settlementSource
        : existing.settlementSource ?? incoming.settlementSource,
    syncStatus: incoming.syncStatus ?? existing.syncStatus,
    settledAt:
      existing.settledAt ??
      incoming.settledAt ??
      (isTerminalTradeResult(finalResult) ? Date.now() : undefined),
    lastUpdatedAt: Math.max(existing.lastUpdatedAt || 0, incoming.lastUpdatedAt || 0, Date.now()),
  };
}

/**
 * Deduplicates and merges two lists of TradeRecord keyed canonically by `contract_id` (falling back to `id`).
 * Preserves newest-first timestamp ordering and protects terminal records against stale open overwrites.
 */
export function mergeTradeLists(primary: TradeRecord[], secondary: TradeRecord[]): TradeRecord[] {
  const byKey = new Map<string, TradeRecord>();
  const orderedInputs = [...primary, ...secondary];

  for (const raw of orderedInputs) {
    if (!raw || !raw.symbol) continue;
    const key = getCanonicalTradeKey(raw);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, raw);
    } else {
      byKey.set(key, mergeTradeRecords(existing, raw));
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const ta = new Date(a.timestamp).getTime() || 0;
    const tb = new Date(b.timestamp).getTime() || 0;
    return tb - ta;
  });
}

// ── Account-Scoped Local Contract History Persistence ──

export interface LocalContractHistoryPayload {
  version: number;
  accountScope: string;
  updatedAt: number;
  openTrades: TradeRecord[];
  closedTrades: TradeRecord[];
}

const LOCAL_HISTORY_KEY_PREFIX = 'sbatomic_contract_history_v1';

export function buildAccountHistoryScope(accountId?: string | null, isLiveMode?: boolean): string {
  const cleanId = accountId ? String(accountId).trim() : '';
  if (cleanId) return cleanId;
  return isLiveMode ? 'real_default' : 'demo_default';
}

export class LocalContractHistoryStore {
  private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  private maxClosedTrades: number;

  constructor(
    storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
    maxClosedTrades = 250
  ) {
    this.storage =
      storage ??
      (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
    this.maxClosedTrades = maxClosedTrades;
  }

  private getKey(scope: string): string {
    return `${LOCAL_HISTORY_KEY_PREFIX}_${scope || 'demo_default'}`;
  }

  public load(scope: string): { openTrades: TradeRecord[]; closedTrades: TradeRecord[] } {
    if (!this.storage) return { openTrades: [], closedTrades: [] };
    try {
      const raw = this.storage.getItem(this.getKey(scope));
      if (!raw) return { openTrades: [], closedTrades: [] };
      const parsed = JSON.parse(raw) as Partial<LocalContractHistoryPayload>;
      const openTrades = Array.isArray(parsed.openTrades)
        ? parsed.openTrades.filter((t) => t && isOpenTrade(t))
        : [];
      const closedTrades = Array.isArray(parsed.closedTrades)
        ? parsed.closedTrades.filter((t) => t && isTerminalTrade(t))
        : [];
      return {
        openTrades: mergeTradeLists([], openTrades),
        closedTrades: mergeTradeLists([], closedTrades).slice(0, this.maxClosedTrades),
      };
    } catch {
      return { openTrades: [], closedTrades: [] };
    }
  }

  public save(
    scope: string,
    openTrades: TradeRecord[],
    closedTrades: TradeRecord[]
  ): LocalContractHistoryPayload | null {
    if (!this.storage) return null;
    try {
      const sanitizedOpen = sanitizeForPersistence(
        mergeTradeLists([], openTrades.filter((t) => isOpenTrade(t))).slice(0, 50)
      );
      const sanitizedClosed = sanitizeForPersistence(
        mergeTradeLists([], closedTrades.filter((t) => isTerminalTrade(t))).slice(0, this.maxClosedTrades)
      );
      const payload: LocalContractHistoryPayload = {
        version: 1,
        accountScope: scope || 'demo_default',
        updatedAt: Date.now(),
        openTrades: sanitizedOpen,
        closedTrades: sanitizedClosed,
      };
      this.storage.setItem(this.getKey(scope), JSON.stringify(payload));
      return payload;
    } catch {
      return null;
    }
  }

  public clear(scope: string): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.getKey(scope));
    } catch {}
  }
}

export const localContractHistoryStore = new LocalContractHistoryStore();
