/**
 * Dynamic currency formatting & stake stepping utilities.
 * Respects the active Deriv account currency (USD, EUR, GBP, AUD, BTC, ETH, USDT, eUSDT, LTC, etc.)
 * and never hardcodes "$" when a different currency is active.
 */

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  AUD: 'A$',
  CAD: 'C$',
  JPY: '¥',
  USDT: 'USDT ',
  EUSDT: 'eUSDT ',
  TUSDT: 'tUSDT ',
  USDC: 'USDC ',
  BTC: '₿',
  ETH: 'Ξ',
  LTC: 'Ł',
};

const CRYPTO_CURRENCIES = new Set(['BTC', 'ETH', 'LTC', 'XRP', 'DOGE']);

export function normalizeCurrency(currency?: string | null): string {
  const code = (currency || 'USD').trim().toUpperCase();
  return code || 'USD';
}

export function getCurrencySymbol(currency?: string | null): string {
  const code = normalizeCurrency(currency);
  return CURRENCY_SYMBOLS[code] ?? `${code} `;
}

export function getCurrencyDecimals(currency?: string | null): number {
  const code = normalizeCurrency(currency);
  if (CRYPTO_CURRENCIES.has(code)) return 5;
  if (code === 'JPY') return 0;
  return 2;
}

export function formatMoney(
  amount: number | null | undefined,
  currency?: string | null,
  options?: { decimals?: number; compact?: boolean; fallback?: string }
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return options?.fallback ?? '--';
  }
  const code = normalizeCurrency(currency);
  const symbol = getCurrencySymbol(code);
  const decimals = options?.decimals ?? getCurrencyDecimals(code);
  const abs = Math.abs(amount);
  const formatted = options?.compact && abs >= 1000
    ? new Intl.NumberFormat('en-US', {
        notation: 'compact',
        maximumFractionDigits: 2,
      }).format(abs)
    : abs.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });

  const sign = amount < 0 ? '-' : '';
  return `${sign}${symbol}${formatted}`;
}

export function formatSignedMoney(
  amount: number | null | undefined,
  currency?: string | null,
  options?: { decimals?: number; fallback?: string }
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return options?.fallback ?? '--';
  }
  const code = normalizeCurrency(currency);
  const symbol = getCurrencySymbol(code);
  const decimals = options?.decimals ?? getCurrencyDecimals(code);
  const absFormatted = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
  return `${sign}${symbol}${absFormatted}`;
}

/**
 * Steps stake cleanly while respecting sub-$1 Deriv minimums (e.g. 0.35 -> 0.50 -> 1.00).
 */
export function stepStake(
  current: number,
  direction: 1 | -1,
  minStake = 0.35,
  maxStake?: number
): number {
  const safeMin = Number.isFinite(minStake) && minStake > 0 ? minStake : 0.35;
  const val = Number.isFinite(current) ? current : safeMin;

  let step = 1;
  if (direction > 0) {
    if (val < 1) step = 0.15;
    else if (val < 5) step = 0.5;
    else if (val < 20) step = 1;
    else if (val < 100) step = 5;
    else step = 10;
  } else {
    if (val <= 1) step = 0.15;
    else if (val <= 5) step = 0.5;
    else if (val <= 20) step = 1;
    else if (val <= 100) step = 5;
    else step = 10;
  }

  let next = Math.round((val + direction * step) * 100) / 100;
  if (direction > 0 && val < 1 && next > 0.9 && next < 1.1) {
    next = 1;
  }
  if (next < safeMin) next = safeMin;
  if (typeof maxStake === 'number' && Number.isFinite(maxStake) && next > maxStake) {
    next = maxStake;
  }
  return Math.round(next * 100) / 100;
}
