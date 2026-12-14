import {
  AIPredictionResult,
  Candle,
  EarlyExitDecision,
  EarlyExitEvaluation,
  EarlyExitPolicyConfig,
  TechnicalIndicators,
  TradeRecord,
} from '../types/trading';
import {
  DEFAULT_EARLY_EXIT_POLICY,
  DEFAULT_MIN_LOCKED_PROFIT_PERCENT,
  DEFAULT_TAKE_PROFIT_PERCENT,
  DEFAULT_TRAILING_ACTIVATION_PERCENT,
  DEFAULT_TRAILING_DISTANCE_PERCENT,
  MAX_TAKE_PROFIT_PERCENT,
  MIN_TAKE_PROFIT_PERCENT,
  TRAILING_POLICY_VERSION,
} from './configurationManager';
import { isOpenTrade } from './contractLifecycle';

export const TARGET_PROFIT_RATE = 0.40;

export function sanitizeTakeProfitPercent(
  takeProfitPercent?: number | null,
  minPercent = MIN_TAKE_PROFIT_PERCENT,
  maxPercent = MAX_TAKE_PROFIT_PERCENT
): number {
  const num = Number(takeProfitPercent);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_TAKE_PROFIT_PERCENT;
  return Number(Math.min(maxPercent, Math.max(minPercent, num)).toFixed(2));
}

export function calculateTargetProfitAmount(
  originalStake: number,
  takeProfitPercent = DEFAULT_TAKE_PROFIT_PERCENT
): number {
  if (!Number.isFinite(originalStake) || originalStake <= 0) return 0;
  const pct = Number.isFinite(takeProfitPercent) && takeProfitPercent > 0
    ? takeProfitPercent
    : DEFAULT_TAKE_PROFIT_PERCENT;
  const stakeCents = Math.round(originalStake * 100);
  const targetCents = Math.round(stakeCents * (pct / 100));
  return Number((targetCents / 100).toFixed(2));
}

export function calculateMinimumSaleValue(
  originalStake: number,
  takeProfitPercent = DEFAULT_TAKE_PROFIT_PERCENT
): number {
  if (!Number.isFinite(originalStake) || originalStake <= 0) return 0;
  const pct = Number.isFinite(takeProfitPercent) && takeProfitPercent > 0
    ? takeProfitPercent
    : DEFAULT_TAKE_PROFIT_PERCENT;
  const stakeCents = Math.round(originalStake * 100);
  const targetCents = Math.round(stakeCents * (pct / 100));
  return Number(((stakeCents + targetCents) / 100).toFixed(2));
}

export function calculateNetProfitPercent(originalStake: number, bidPrice: number): number {
  if (!Number.isFinite(originalStake) || originalStake <= 0) return 0;
  if (!Number.isFinite(bidPrice) || bidPrice <= 0) return 0;
  const stakeCents = Math.round(originalStake * 100);
  const bidCents = Math.round(bidPrice * 100);
  if (stakeCents <= 0) return 0;
  return Number((((bidCents - stakeCents) / stakeCents) * 100).toFixed(2));
}

export function calculateTrailingFloorPercent(
  peakProfitPercent: number,
  trailingDistancePercent = DEFAULT_TRAILING_DISTANCE_PERCENT,
  minimumLockedProfitPercent = DEFAULT_MIN_LOCKED_PROFIT_PERCENT
): number {
  const minLock = Math.max(0.01, Number.isFinite(minimumLockedProfitPercent) ? minimumLockedProfitPercent : DEFAULT_MIN_LOCKED_PROFIT_PERCENT);
  const dist = Math.max(0.1, Number.isFinite(trailingDistancePercent) ? trailingDistancePercent : DEFAULT_TRAILING_DISTANCE_PERCENT);
  const peak = Number.isFinite(peakProfitPercent) ? peakProfitPercent : 0;
  return Number(Math.max(minLock, peak - dist).toFixed(2));
}

export function calculateTrailingFloorValue(
  originalStake: number,
  floorPercent: number
): number {
  if (!Number.isFinite(originalStake) || originalStake <= 0) return 0;
  const safeFloorPct = Math.max(0.01, Number.isFinite(floorPercent) ? floorPercent : DEFAULT_MIN_LOCKED_PROFIT_PERCENT);
  const stakeCents = Math.round(originalStake * 100);
  const profitCents = Math.max(1, Math.round(stakeCents * (safeFloorPct / 100)));
  return Number(((stakeCents + profitCents) / 100).toFixed(2));
}

export interface EarlySellingEvaluationInput {
  trade: TradeRecord;
  policy?: EarlyExitPolicyConfig;
  currentSpot?: number;
  candles?: Candle[];
  indicators?: Partial<TechnicalIndicators> | null;
  aiPrediction?: AIPredictionResult | null;
  decimals?: number;
  now?: number;
}

export interface EarlySellingEvaluationOutput {
  evaluation: EarlyExitEvaluation;
  updatedTrade: TradeRecord;
  profitLockTriggeredNow?: boolean;
  profitLockSecuredAmount?: number;
}

export class EarlySellingEngine {
  /**
   * Resolves the active take-profit + profit-trailing exit policy.
   * Legacy spot stop-losses, max-loss cuts, reversal exits, and time-decay cuts
   * remain disabled so losing contracts are never sold automatically.
   */
  public resolvePolicy(
    basePolicy: EarlyExitPolicyConfig | undefined,
    _strategyVersion?: string
  ): EarlyExitPolicyConfig {
    const minTp = Math.max(1, Math.min(50, basePolicy?.minTakeProfitPercent ?? MIN_TAKE_PROFIT_PERCENT));
    const maxTp = Math.max(minTp, Math.min(1000, basePolicy?.maxTakeProfitPercent ?? MAX_TAKE_PROFIT_PERCENT));
    const rawTp = basePolicy?.takeProfitPercent ?? basePolicy?.profitTargetPercent ?? DEFAULT_TAKE_PROFIT_PERCENT;
    const takeProfitPercent = sanitizeTakeProfitPercent(rawTp, minTp, maxTp);
    const trailingActivationPercent = Math.max(
      2,
      Math.min(
        Math.max(2, takeProfitPercent - 0.5),
        Number.isFinite(basePolicy?.trailingActivationPercent)
          ? Number(basePolicy!.trailingActivationPercent)
          : DEFAULT_TRAILING_ACTIVATION_PERCENT
      )
    );
    const trailingDistancePercent = Math.max(
      1,
      Math.min(
        100,
        Number.isFinite(basePolicy?.trailingDistancePercent)
          ? Number(basePolicy!.trailingDistancePercent)
          : DEFAULT_TRAILING_DISTANCE_PERCENT
      )
    );
    const minimumLockedProfitPercent = Math.max(
      0.5,
      Math.min(
        Math.max(0.5, trailingActivationPercent - 0.5),
        Number.isFinite(basePolicy?.minimumLockedProfitPercent)
          ? Number(basePolicy!.minimumLockedProfitPercent)
          : DEFAULT_MIN_LOCKED_PROFIT_PERCENT
      )
    );
    const profitTrailingEnabled =
      typeof basePolicy?.profitTrailingEnabled === 'boolean'
        ? basePolicy.profitTrailingEnabled
        : true;

    return {
      ...DEFAULT_EARLY_EXIT_POLICY,
      enabled: basePolicy?.enabled ?? true,
      autoExecute: basePolicy?.autoExecute ?? true,
      profitTargetEnabled: basePolicy?.profitTargetEnabled ?? true,
      profitTargetPercent: takeProfitPercent,
      takeProfitPercent,
      minTakeProfitPercent: minTp,
      maxTakeProfitPercent: maxTp,
      profitTrailingEnabled,
      trailingActivationPercent: Number(trailingActivationPercent.toFixed(2)),
      trailingDistancePercent: Number(trailingDistancePercent.toFixed(2)),
      minimumLockedProfitPercent: Number(minimumLockedProfitPercent.toFixed(2)),
      trailingPolicyVersion: basePolicy?.trailingPolicyVersion || TRAILING_POLICY_VERSION,
      profitProtectionEnabled: false,
      profitLockTriggerPercent: takeProfitPercent,
      profitProtectionDrawdownPercent: 0,
      trailingStopEnabled: false,
      reversalExitEnabled: false,
      signalDeteriorationEnabled: false,
      maxLossExitEnabled: false,
      timeDecayExitEnabled: false,
      strategyOverrides: {},
    };
  }

  public evaluateContract(input: EarlySellingEvaluationInput): EarlySellingEvaluationOutput {
    const now = input.now ?? Date.now();
    const policy = this.resolvePolicy(input.policy, input.trade.strategyVersion);
    const contractTpPercent =
      typeof input.trade.takeProfitPercent === 'number' &&
      Number.isFinite(input.trade.takeProfitPercent) &&
      input.trade.takeProfitPercent > 0
        ? sanitizeTakeProfitPercent(
            input.trade.takeProfitPercent,
            policy.minTakeProfitPercent,
            policy.maxTakeProfitPercent
          )
        : policy.takeProfitPercent;

    // Trailing respects explicit operator OFF toggle globally or contract-level snapshot OFF
    const trailingEnabled = Boolean(
      policy.profitTrailingEnabled !== false && input.trade.profitTrailingEnabled !== false
    );

    const workingTrade: TradeRecord = {
      ...input.trade,
      takeProfitPercent: contractTpPercent,
      takeProfitEnabled: policy.profitTargetEnabled,
      profitTrailingEnabled: input.trade.profitTrailingEnabled ?? policy.profitTrailingEnabled,
      trailingActivated: Boolean(input.trade.trailingActivated),
      trailingPolicyVersion: input.trade.trailingPolicyVersion ?? policy.trailingPolicyVersion,
      trailingStopEnabled: false,
      profitLockEnabled: false,
    };

    const contractId = workingTrade.contract_id ?? workingTrade.id;
    const isValidToSell = Boolean(workingTrade.isValidToSell);
    const originalStake =
      typeof workingTrade.amount === 'number' && Number.isFinite(workingTrade.amount) && workingTrade.amount > 0
        ? workingTrade.amount
        : 0;
    const stakeCents = Math.round(originalStake * 100);
    const targetProfitCents = Math.round(stakeCents * (contractTpPercent / 100));
    const minSaleCents = stakeCents + targetProfitCents;
    const targetProfitAmount = Number((targetProfitCents / 100).toFixed(2));
    const minimumSaleValue = Number((minSaleCents / 100).toFixed(2));

    workingTrade.targetProfitAmount = targetProfitAmount;
    workingTrade.takeProfitAmount = targetProfitAmount;
    workingTrade.minimumSaleValue = minimumSaleValue;

    const bidPrice =
      typeof workingTrade.bidPrice === 'number' && Number.isFinite(workingTrade.bidPrice) && workingTrade.bidPrice > 0
        ? workingTrade.bidPrice
        : null;
    const isQuoteStale =
      typeof workingTrade.lastUpdatedAt === 'number' &&
      Number.isFinite(workingTrade.lastUpdatedAt) &&
      workingTrade.lastUpdatedAt > 0 &&
      now - workingTrade.lastUpdatedAt > 30_000;
    const hasLiveBrokerQuote = Boolean(workingTrade.isDerivRealTime && bidPrice !== null && !isQuoteStale);

    // Live net profit strictly from authentic broker bid_price minus original purchase stake
    const bidCents = bidPrice !== null ? Math.round(bidPrice * 100) : null;
    const liveNetCents = hasLiveBrokerQuote && bidCents !== null ? bidCents - stakeCents : 0;
    const liveProfit = Number((liveNetCents / 100).toFixed(2));
    const returnPercent =
      stakeCents > 0 && hasLiveBrokerQuote
        ? Number(((liveNetCents / stakeCents) * 100).toFixed(2))
        : 0;

    // Peak profit only advances on verified live Deriv quotes; never reset on stale ticks
    const prevPeakProfit =
      typeof workingTrade.peakProfit === 'number' && Number.isFinite(workingTrade.peakProfit)
        ? Math.max(0, workingTrade.peakProfit)
        : 0;
    const prevPeakPercent =
      typeof workingTrade.peakProfitPercent === 'number' && Number.isFinite(workingTrade.peakProfitPercent)
        ? Math.max(0, workingTrade.peakProfitPercent)
        : originalStake > 0
        ? Number(((prevPeakProfit / originalStake) * 100).toFixed(2))
        : 0;

    const updatedPeakProfit = hasLiveBrokerQuote
      ? Math.max(prevPeakProfit, Math.max(0, liveProfit))
      : prevPeakProfit;
    const peakReturnPercent = hasLiveBrokerQuote
      ? Math.max(
          prevPeakPercent,
          originalStake > 0 ? Number(((updatedPeakProfit / originalStake) * 100).toFixed(2)) : 0,
          Math.max(0, returnPercent)
        )
      : prevPeakPercent;

    workingTrade.peakProfit = Number(updatedPeakProfit.toFixed(2));
    workingTrade.peakProfitPercent = Number(peakReturnPercent.toFixed(2));

    const remainingSeconds =
      typeof workingTrade.dateExpiry === 'number' && workingTrade.dateExpiry > 0
        ? Math.max(0, Math.round((workingTrade.dateExpiry * 1000 - now) / 1000))
        : null;

    const makeResult = (
      decision: EarlyExitDecision,
      shouldSellNow: boolean,
      reason: string,
      policyTriggered: string | null,
      urgency: EarlyExitEvaluation['urgency']
    ): EarlySellingEvaluationOutput => {
      const finalSell = Boolean(
        shouldSellNow &&
          isValidToSell &&
          hasLiveBrokerQuote &&
          isOpenTrade(workingTrade) &&
          liveNetCents > 0
      );
      const evaluation: EarlyExitEvaluation = {
        contractId,
        symbol: workingTrade.symbol,
        decision: finalSell ? 'SELL' : shouldSellNow ? 'MONITOR' : decision,
        shouldSellNow: finalSell,
        isValidToSell,
        reason,
        policyTriggered,
        urgency,
        expectedPnL: liveProfit,
        expectedReturnPercent: returnPercent,
        peakReturnPercent: workingTrade.peakProfitPercent ?? peakReturnPercent,
        remainingSeconds,
        bidPrice,
        evaluatedAt: now,
      };
      workingTrade.earlyExitDecision = evaluation.decision;
      workingTrade.earlyExitReason = evaluation.reason;
      workingTrade.earlyExitPolicyTriggered = evaluation.policyTriggered || undefined;
      workingTrade.earlyExitEvaluatedAt = now;

      return {
        evaluation,
        updatedTrade: workingTrade,
        profitLockTriggeredNow: Boolean(workingTrade.trailingActivated && !input.trade.trailingActivated),
        profitLockSecuredAmount:
          workingTrade.trailingActivated && workingTrade.currentTrailingFloor
            ? Number(Math.max(0, workingTrade.currentTrailingFloor - originalStake).toFixed(2))
            : 0,
      };
    };

    if (!isOpenTrade(workingTrade)) {
      if (workingTrade.result === 'SOLD' && !workingTrade.targetSellState) {
        workingTrade.targetSellState = 'BROKER_CONFIRMED_SOLD';
      }
      return makeResult('HOLD', false, `Contract already ${workingTrade.result}.`, null, 'LOW');
    }

    if (remainingSeconds !== null && remainingSeconds <= 0) {
      if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
        workingTrade.targetSellState = 'MONITORING';
      }
      return makeResult('MONITOR', false, 'Contract reached expiry window; awaiting broker settlement.', null, 'LOW');
    }

    if (!policy.enabled) {
      workingTrade.targetSellState = 'MONITORING';
      return makeResult('HOLD', false, 'Automated take-profit and trailing monitoring disabled.', null, 'LOW');
    }

    if (stakeCents <= 0) {
      workingTrade.targetSellState = 'MONITORING';
      return makeResult('MONITOR', false, 'Invalid contract stake; cannot evaluate profit rules.', null, 'LOW');
    }

    if (!hasLiveBrokerQuote || bidCents === null || bidPrice === null) {
      if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
        workingTrade.targetSellState = 'MONITORING';
      }
      return makeResult(
        'MONITOR',
        false,
        `Monitoring contract for +${contractTpPercent}% target ($${targetProfitAmount.toFixed(2)} net / $${minimumSaleValue.toFixed(2)} min sale); awaiting live Deriv bid quote.`,
        null,
        'LOW'
      );
    }

    // 1. Take-Profit Target Check (configurable %, snapshot-preserved)
    const targetReached =
      policy.profitTargetEnabled !== false &&
      liveNetCents >= targetProfitCents &&
      bidCents >= minSaleCents;
    if (targetReached) {
      workingTrade.targetTriggeredAt = workingTrade.targetTriggeredAt ?? now;
      workingTrade.requestedSellPrice = minimumSaleValue;

      if (!isValidToSell) {
        if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
          workingTrade.targetSellState = 'MONITORING';
        }
        return makeResult(
          'MONITOR',
          false,
          `+${contractTpPercent}% target reached (+$${liveProfit.toFixed(2)}, bid $${bidPrice.toFixed(2)} >= $${minimumSaleValue.toFixed(2)}), waiting for Deriv is_valid_to_sell confirmation.`,
          'TAKE_PROFIT_TARGET_WAITING_VALID_TO_SELL',
          'HIGH'
        );
      }

      if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
        workingTrade.targetSellState = 'TARGET_REACHED';
      }
      return makeResult(
        'SELL',
        true,
        `+${contractTpPercent}% take-profit target achieved: live net +$${liveProfit.toFixed(2)} >= +$${targetProfitAmount.toFixed(2)} (bid $${bidPrice.toFixed(2)} >= min sale $${minimumSaleValue.toFixed(2)}).`,
        'TAKE_PROFIT_TARGET',
        'HIGH'
      );
    }

    // 2. Profit Trailing Check (ON by default; strictly profit-protecting, NEVER a stop-loss)
    if (trailingEnabled) {
      if (!workingTrade.trailingActivated && liveNetCents > 0 && returnPercent >= policy.trailingActivationPercent) {
        workingTrade.trailingActivated = true;
        workingTrade.trailingActivatedAt = workingTrade.trailingActivatedAt ?? now;
      }

      if (workingTrade.trailingActivated) {
        const floorPercent = calculateTrailingFloorPercent(
          workingTrade.peakProfitPercent ?? peakReturnPercent,
          policy.trailingDistancePercent,
          policy.minimumLockedProfitPercent
        );
        const floorValue = calculateTrailingFloorValue(originalStake, floorPercent);
        workingTrade.currentTrailingFloorPercent = floorPercent;
        workingTrade.currentTrailingFloor = floorValue;

        if (liveNetCents <= 0) {
          if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
            workingTrade.targetSellState = 'MONITORING';
          }
          return makeResult(
            'MONITOR',
            false,
            `Profit trailing armed (peak +${(workingTrade.peakProfitPercent ?? peakReturnPercent).toFixed(1)}%), but live net ${liveProfit >= 0 ? '+' : ''}$${liveProfit.toFixed(2)} is not profitable; never sells a losing contract.`,
            null,
            'LOW'
          );
        }

        if (floorPercent > 0 && returnPercent <= floorPercent) {
          workingTrade.trailingTriggeredAt = workingTrade.trailingTriggeredAt ?? now;
          workingTrade.requestedSellPrice = floorValue;

          if (!isValidToSell) {
            if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
              workingTrade.targetSellState = 'MONITORING';
            }
            return makeResult(
              'MONITOR',
              false,
              `Trailing profit floor +${floorPercent.toFixed(1)}% ($${floorValue.toFixed(2)}) triggered from peak +${(workingTrade.peakProfitPercent ?? peakReturnPercent).toFixed(1)}%, waiting for Deriv is_valid_to_sell.`,
              'TRAILING_PROFIT_WAITING_VALID_TO_SELL',
              'HIGH'
            );
          }

          if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
            workingTrade.targetSellState = 'TARGET_REACHED';
          }
          return makeResult(
            'SELL',
            true,
            `Trailing profit exit triggered at +${returnPercent.toFixed(1)}% (+$${liveProfit.toFixed(2)}) <= floor +${floorPercent.toFixed(1)}% ($${floorValue.toFixed(2)}) from peak +${(workingTrade.peakProfitPercent ?? peakReturnPercent).toFixed(1)}%.`,
            'TRAILING_PROFIT',
            'HIGH'
          );
        }

        if (workingTrade.targetSellState !== 'SELL_SUBMITTED' && workingTrade.targetSellState !== 'BROKER_CONFIRMED_SOLD') {
          workingTrade.targetSellState = 'MONITORING';
        }
        return makeResult(
          'PROTECT',
          false,
          `Profit trailing armed: live +${returnPercent.toFixed(1)}% (+$${liveProfit.toFixed(2)}) | peak +${(workingTrade.peakProfitPercent ?? peakReturnPercent).toFixed(1)}% | floor +${floorPercent.toFixed(1)}% ($${floorValue.toFixed(2)}) | TP +${contractTpPercent}%.`,
          null,
          'LOW'
        );
      }
    }

    if (workingTrade.targetSellState !== 'SELL_SUBMITTED' && workingTrade.targetSellState !== 'BROKER_CONFIRMED_SOLD') {
      workingTrade.targetSellState = 'MONITORING';
    }

    return makeResult(
      'HOLD',
      false,
      `Monitoring for +${contractTpPercent}% target (+$${targetProfitAmount.toFixed(2)} / $${minimumSaleValue.toFixed(2)})${trailingEnabled ? ` • trail arms at +${policy.trailingActivationPercent}%` : ' • trailing OFF'}: live ${liveProfit >= 0 ? '+' : ''}$${liveProfit.toFixed(2)} (${returnPercent >= 0 ? '+' : ''}${returnPercent.toFixed(1)}%).`,
      null,
      'LOW'
    );
  }
}

export const earlySellingEngine = new EarlySellingEngine();
