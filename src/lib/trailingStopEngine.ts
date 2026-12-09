import { Candle, TechnicalIndicators, TradeRecord, TrailingStopConfig } from '../types/trading';

export const DEFAULT_TRAILING_STOP_CONFIG: TrailingStopConfig = {
  enabled: false,
  distanceType: 'ATR',
  distanceValue: 1.5,
  profitLockEnabled: false,
  profitLockThresholdPercent: 40,
  profitLockSecuredPercent: 0,
};

export interface TrailingStopPreset {
  id: string;
  label: string;
  description: string;
  config: TrailingStopConfig;
}

export const TRAILING_STOP_PRESETS: TrailingStopPreset[] = [
  {
    id: 'target_only_40',
    label: 'Target-Only (+40% Take Profit)',
    description: 'Strict +40% net profit target-only automatic selling; trailing stops disabled',
    config: {
      enabled: false,
      distanceType: 'ATR',
      distanceValue: 1.5,
      profitLockEnabled: false,
      profitLockThresholdPercent: 40,
      profitLockSecuredPercent: 0,
    },
  },
];

/**
 * Compute the numerical trailing stop distance in price units (retained for legacy UI compatibility).
 */
export function calculateTrailingDistance(
  entryPrice: number,
  candles: Candle[],
  indicators?: TechnicalIndicators | null,
  config: TrailingStopConfig = DEFAULT_TRAILING_STOP_CONFIG
): number {
  if (config.distanceType === 'PERCENT') {
    return Math.max(0.0001, entryPrice * (config.distanceValue / 100));
  }

  if (config.distanceType === 'POINTS') {
    return Math.max(0.0001, config.distanceValue);
  }

  let atr = 0;
  if (indicators?.atr && indicators.atr.length > 0) {
    const validAtr = indicators.atr.filter((v) => !isNaN(v) && v > 0);
    if (validAtr.length > 0) {
      atr = validAtr[validAtr.length - 1];
    }
  }

  if (!atr || atr <= 0) {
    if (candles && candles.length >= 5) {
      const slice = candles.slice(-14);
      let sumTr = 0;
      for (let i = 1; i < slice.length; i++) {
        const high = slice[i].high;
        const low = slice[i].low;
        const prevClose = slice[i - 1].close;
        const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
        sumTr += tr;
      }
      atr = sumTr / (slice.length - 1);
    }
  }

  if (!atr || isNaN(atr) || atr <= 0) {
    atr = entryPrice * 0.0035;
  }

  const distance = atr * config.distanceValue;
  return Math.max(0.0001, distance);
}

/**
 * Initialize trailing stop fields cleanly with trailing & profit-lock disabled under target-only +40% policy.
 */
export function initializeTrailingStopParams(
  entryPrice: number,
  direction: 'CALL' | 'PUT',
  trailingDistance: number,
  decimals: number = 3,
  _config?: TrailingStopConfig
) {
  const isCall = direction === 'CALL';
  const initialStopPrice = isCall
    ? Number((entryPrice - trailingDistance).toFixed(decimals))
    : Number((entryPrice + trailingDistance).toFixed(decimals));

  return {
    trailingDistance,
    initialStopPrice,
    currentTrailingStopPrice: initialStopPrice,
    highestFavorablePrice: entryPrice,
    lowestFavorablePrice: entryPrice,
    lockedInProfit: 0,
    peakProfit: 0,
    profitLockEnabled: false,
    profitLockThresholdPercent: 40,
    profitLockTriggered: false,
    profitLockSecuredAmount: 0,
  };
}

/**
 * Trailing stop auto-exits and synthetic balance profit-locks are strictly disabled under Target-Only +40% governance.
 * Always returns `isTriggered: false` and `profitLockTriggeredNow: false`.
 */
export function evaluateTrailingStop(
  trade: TradeRecord,
  _currentPrice: number,
  _decimals: number = 3
): {
  updatedTrade: TradeRecord;
  isTriggered: boolean;
  triggerReason?: string;
  settlementProfit: number;
  profitLockTriggeredNow?: boolean;
  profitLockSecuredAmount?: number;
} {
  return {
    updatedTrade: {
      ...trade,
      trailingStopEnabled: false,
      profitLockEnabled: false,
    },
    isTriggered: false,
    settlementProfit: 0,
    profitLockTriggeredNow: false,
    profitLockSecuredAmount: 0,
  };
}
