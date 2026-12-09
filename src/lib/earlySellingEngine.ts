import {
  AIPredictionResult,
  Candle,
  EarlyExitDecision,
  EarlyExitEvaluation,
  EarlyExitPolicyConfig,
  TechnicalIndicators,
  TradeRecord,
} from '../types/trading';
import { DEFAULT_EARLY_EXIT_POLICY } from './configurationManager';
import { isOpenTrade } from './contractLifecycle';

export const TARGET_PROFIT_RATE = 0.40;

export function calculateTargetProfitAmount(originalStake: number): number {
  if (!Number.isFinite(originalStake) || originalStake <= 0) return 0;
  const stakeCents = Math.round(originalStake * 100);
  const targetCents = Math.round(stakeCents * TARGET_PROFIT_RATE);
  return Number((targetCents / 100).toFixed(2));
}

export function calculateMinimumSaleValue(originalStake: number): number {
  if (!Number.isFinite(originalStake) || originalStake <= 0) return 0;
  const stakeCents = Math.round(originalStake * 100);
  const targetCents = Math.round(stakeCents * TARGET_PROFIT_RATE);
  return Number(((stakeCents + targetCents) / 100).toFixed(2));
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
   * Strict target-only +40% policy resolver: all other automated early-exit
   * conditions (trailing stop, profit protection, reversal, deterioration,
   * max-loss cut, time decay) remain permanently disabled.
   */
  public resolvePolicy(
    basePolicy: EarlyExitPolicyConfig | undefined,
    _strategyVersion?: string
  ): EarlyExitPolicyConfig {
    return {
      ...DEFAULT_EARLY_EXIT_POLICY,
      enabled: basePolicy?.enabled ?? true,
      autoExecute: basePolicy?.autoExecute ?? true,
      profitTargetEnabled: true,
      profitTargetPercent: 40,
      profitProtectionEnabled: false,
      profitLockTriggerPercent: 40,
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
    const workingTrade: TradeRecord = {
      ...input.trade,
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
    const targetProfitCents = Math.round(stakeCents * TARGET_PROFIT_RATE);
    const minSaleCents = stakeCents + targetProfitCents;
    const targetProfitAmount = Number((targetProfitCents / 100).toFixed(2));
    const minimumSaleValue = Number((minSaleCents / 100).toFixed(2));

    workingTrade.targetProfitAmount = targetProfitAmount;
    workingTrade.minimumSaleValue = minimumSaleValue;

    const bidPrice =
      typeof workingTrade.bidPrice === 'number' && Number.isFinite(workingTrade.bidPrice) && workingTrade.bidPrice > 0
        ? workingTrade.bidPrice
        : null;
    const hasLiveBrokerQuote = Boolean(workingTrade.isDerivRealTime && bidPrice !== null);

    // Live net profit strictly from authentic broker bid_price minus original purchase stake
    const bidCents = bidPrice !== null ? Math.round(bidPrice * 100) : null;
    const liveNetCents = hasLiveBrokerQuote && bidCents !== null ? bidCents - stakeCents : 0;
    const liveProfit = Number((liveNetCents / 100).toFixed(2));
    const returnPercent =
      stakeCents > 0 && hasLiveBrokerQuote
        ? Number(((liveNetCents / stakeCents) * 100).toFixed(2))
        : 0;

    const prevPeakProfit = workingTrade.peakProfit ?? 0;
    const updatedPeakProfit = Math.max(prevPeakProfit, liveProfit);
    const peakReturnPercent =
      originalStake > 0 ? Number(((updatedPeakProfit / originalStake) * 100).toFixed(2)) : 0;
    workingTrade.peakProfit = updatedPeakProfit;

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
      const finalSell = Boolean(shouldSellNow && isValidToSell && hasLiveBrokerQuote && isOpenTrade(workingTrade));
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
        peakReturnPercent,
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
        profitLockTriggeredNow: false,
        profitLockSecuredAmount: 0,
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
      return makeResult('HOLD', false, 'Target-only +40% auto-sell monitoring disabled.', null, 'LOW');
    }

    if (stakeCents <= 0) {
      workingTrade.targetSellState = 'MONITORING';
      return makeResult('MONITOR', false, 'Invalid contract stake; cannot evaluate +40% profit target.', null, 'LOW');
    }

    if (!hasLiveBrokerQuote || bidCents === null || bidPrice === null) {
      if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
        workingTrade.targetSellState = 'MONITORING';
      }
      return makeResult(
        'MONITOR',
        false,
        `Monitoring contract for +40% target ($${targetProfitAmount.toFixed(2)} net / $${minimumSaleValue.toFixed(2)} min sale); awaiting live Deriv bid quote.`,
        null,
        'LOW'
      );
    }

    const targetReached = liveNetCents >= targetProfitCents && bidCents >= minSaleCents;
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
          `+40% target reached (+$${liveProfit.toFixed(2)}, bid $${bidPrice.toFixed(2)} >= $${minimumSaleValue.toFixed(2)}), waiting for Deriv is_valid_to_sell confirmation.`,
          'TARGET_40_PERCENT_WAITING_VALID_TO_SELL',
          'HIGH'
        );
      }

      if (workingTrade.targetSellState !== 'SELL_SUBMITTED') {
        workingTrade.targetSellState = 'TARGET_REACHED';
      }
      return makeResult(
        'SELL',
        true,
        `+40% profit target achieved: live net +$${liveProfit.toFixed(2)} >= +$${targetProfitAmount.toFixed(2)} (bid $${bidPrice.toFixed(2)} >= min sale $${minimumSaleValue.toFixed(2)}).`,
        'TARGET_40_PERCENT',
        'HIGH'
      );
    }

    if (workingTrade.targetSellState !== 'SELL_SUBMITTED' && workingTrade.targetSellState !== 'BROKER_CONFIRMED_SOLD') {
      workingTrade.targetSellState = 'MONITORING';
    }

    return makeResult(
      'HOLD',
      false,
      `Monitoring for +40% target (+$${targetProfitAmount.toFixed(2)} / $${minimumSaleValue.toFixed(2)}): live ${liveProfit >= 0 ? '+' : ''}$${liveProfit.toFixed(2)} (${returnPercent >= 0 ? '+' : ''}${returnPercent.toFixed(1)}%).`,
      null,
      'LOW'
    );
  }
}

export const earlySellingEngine = new EarlySellingEngine();
