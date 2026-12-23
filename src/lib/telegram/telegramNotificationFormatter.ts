import { normalizeContractId } from '../contractLifecycle';
import { redactStringSecrets } from '../securitySanitizer';
import {
  TelegramNotificationEvent,
  TelegramNotificationPreferences,
} from './telegramNotificationTypes';

export function escapeTelegramHtml(input: unknown): string {
  const raw = redactStringSecrets(String(input ?? ''));
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function maskAccountId(accountId?: string | null): string {
  const clean = String(accountId || '').trim();
  if (!clean) return '';
  if (clean.length <= 5) return clean;
  return `${clean.slice(0, 4)}***${clean.slice(-2)}`;
}

export function formatUtcTimestamp(ts?: number | null): string {
  const date = new Date(ts && Number.isFinite(ts) ? ts : Date.now());
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

export function formatMoneySigned(amount?: number | null, currency = 'USD'): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '';
  const sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
  return `${sign}${currency === 'USD' ? '$' : `${currency} `}${Math.abs(amount).toFixed(2)}`;
}

export function formatMoneyAbs(amount?: number | null, currency = 'USD'): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '';
  return `${currency === 'USD' ? '$' : `${currency} `}${Math.abs(amount).toFixed(2)}`;
}

export function formatHoldingDuration(ms?: number | null): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m ${secs}s`;
  }
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatDirectionLabel(dir?: string): string {
  const up = String(dir || '').toUpperCase();
  if (up === 'CALL') return 'CALL (Rise)';
  if (up === 'PUT') return 'PUT (Fall)';
  return up || '';
}

function formatAccountLine(event: TelegramNotificationEvent): string | null {
  const mode = event.accountMode;
  const masked = maskAccountId(event.accountId);
  if (!mode && !masked) return null;
  if (mode && masked) return `<b>Account:</b> ${escapeTelegramHtml(mode)} (<code>${escapeTelegramHtml(masked)}</code>)`;
  if (mode) return `<b>Account:</b> ${escapeTelegramHtml(mode)}`;
  return `<b>Account:</b> <code>${escapeTelegramHtml(masked)}</code>`;
}

function headerBadge(event: TelegramNotificationEvent): string {
  switch (event.severity) {
    case 'SUCCESS':
      return '🟢';
    case 'WARNING':
      return '🟠';
    case 'CRITICAL':
      return '🔴';
    default:
      return '🔵';
  }
}

function buildLineList(lines: Array<string | null | undefined | false>): string {
  return lines.filter((l): l is string => typeof l === 'string' && l.length > 0).join('\n');
}

export function formatTelegramNotificationHtml(
  event: TelegramNotificationEvent,
  _prefs?: Partial<TelegramNotificationPreferences>
): { summary: string; html: string } {
  const ts = event.timestamp ?? Date.now();
  const ccy = event.currency || 'USD';
  const cid = normalizeContractId(event.contractId ?? undefined);
  const sym = event.symbol ? escapeTelegramHtml(event.symbol) : null;

  switch (event.eventType) {
    case 'CONTRACT_PURCHASED': {
      const durStr =
        event.executedDuration && event.executedDurationUnit
          ? `${event.executedDuration} ${event.executedDurationUnit}`
          : event.requestedDuration && event.requestedDurationUnit
          ? `${event.requestedDuration} ${event.requestedDurationUnit}`
          : null;
      const reqVsExec =
        event.requestedDuration &&
        event.executedDuration &&
        event.requestedDuration !== event.executedDuration
          ? `${event.requestedDuration}m → ${event.executedDuration}m`
          : durStr;
      const html = buildLineList([
        '🔵 <b>SBAgent | CONTRACT PURCHASED</b>',
        '',
        formatAccountLine(event),
        sym && `<b>Symbol:</b> ${sym}`,
        event.direction && `<b>Direction:</b> ${escapeTelegramHtml(formatDirectionLabel(event.direction))}`,
        cid && `<b>Contract ID:</b> <code>${escapeTelegramHtml(cid)}</code>`,
        typeof event.stake === 'number' && `<b>Stake:</b> ${escapeTelegramHtml(formatMoneyAbs(event.stake, ccy))}`,
        typeof event.entrySpot === 'number' && `<b>Entry Spot:</b> <code>${event.entrySpot}</code>`,
        typeof event.payout === 'number' && `<b>Expected Payout:</b> ${escapeTelegramHtml(formatMoneyAbs(event.payout, ccy))}`,
        reqVsExec && `<b>Duration:</b> ${escapeTelegramHtml(reqVsExec)}`,
        event.expectedExpiryTime && `<b>Expiry:</b> <code>${formatUtcTimestamp(event.expectedExpiryTime)}</code>`,
        event.executionSource && `<b>Execution Source:</b> ${escapeTelegramHtml(event.executionSource)}`,
        event.agent && `<b>Agent:</b> ${escapeTelegramHtml(event.agent)}`,
        event.strategyVersion && `<b>Strategy Version:</b> <code>${escapeTelegramHtml(event.strategyVersion)}</code>`,
        typeof event.confidence === 'number' &&
          `<b>Confidence:</b> ${Math.round(event.confidence <= 1 ? event.confidence * 100 : event.confidence)}%`,
        typeof event.sniperScore === 'number' && `<b>Sniper Confluence:</b> ${Math.round(event.sniperScore)}%`,
        event.marketRegime && `<b>Market Regime:</b> ${escapeTelegramHtml(event.marketRegime)}`,
        typeof event.takeProfitPercent === 'number' && `<b>Take-Profit Target:</b> +${event.takeProfitPercent}%`,
        typeof event.profitTrailingEnabled === 'boolean' &&
          `<b>Profit Trailing:</b> ${event.profitTrailingEnabled ? 'ON' : 'OFF'}`,
        event.rotationContext && `<b>Rotation:</b> ${escapeTelegramHtml(event.rotationContext)}`,
        event.durationGovernanceNote && `<b>Duration Check:</b> ${escapeTelegramHtml(event.durationGovernanceNote)}`,
        event.riskCheckSummary && `<b>Risk Check:</b> ${escapeTelegramHtml(event.riskCheckSummary)}`,
        `<b>Confirmed At:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return {
        summary: `Purchased ${event.symbol || ''} ${formatDirectionLabel(event.direction)} #${cid || ''}`.trim(),
        html,
      };
    }

    case 'MONITORING_STARTED': {
      const html = buildLineList([
        '🔵 <b>SBAgent | CONTRACT MONITORING STARTED</b>',
        '',
        formatAccountLine(event),
        sym && `<b>Symbol:</b> ${sym}`,
        cid && `<b>Contract ID:</b> <code>${escapeTelegramHtml(cid)}</code>`,
        typeof event.stake === 'number' && `<b>Stake:</b> ${escapeTelegramHtml(formatMoneyAbs(event.stake, ccy))}`,
        typeof event.takeProfitPercent === 'number' && `<b>Take-Profit Target:</b> +${event.takeProfitPercent}%`,
        typeof event.profitTrailingEnabled === 'boolean' &&
          `<b>Profit Trailing:</b> ${event.profitTrailingEnabled ? 'ARMED ON THRESHOLD' : 'DISABLED'}`,
        `<b>Started:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return { summary: `Monitoring started for #${cid || event.symbol || ''}`, html };
    }

    case 'PROFIT_MILESTONE_REACHED': {
      const html = buildLineList([
        `🟢 <b>SBAgent | PROFIT MILESTONE (+${Math.round(event.milestonePercent ?? event.liveProfitPercent ?? 0)}%)</b>`,
        '',
        formatAccountLine(event),
        sym && `<b>Symbol:</b> ${sym}`,
        cid && `<b>Contract ID:</b> <code>${escapeTelegramHtml(cid)}</code>`,
        typeof event.liveProfit === 'number' &&
          `<b>Live Profit:</b> ${escapeTelegramHtml(formatMoneySigned(event.liveProfit, ccy))}${
            typeof event.liveProfitPercent === 'number' ? ` (+${event.liveProfitPercent.toFixed(1)}%)` : ''
          }`,
        typeof event.takeProfitPercent === 'number' && `<b>Target Take-Profit:</b> +${event.takeProfitPercent}%`,
        typeof event.trailingFloorPercent === 'number' &&
          `<b>Trailing Floor:</b> +${event.trailingFloorPercent.toFixed(1)}%`,
        `<b>Observed:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return {
        summary: `Milestone +${Math.round(event.milestonePercent ?? 0)}% reached on #${cid || ''}`,
        html,
      };
    }

    case 'TRAILING_ACTIVATED':
    case 'TRAILING_FLOOR_LOCKED':
    case 'PEAK_PROFIT_ADVANCE':
    case 'APPROACHING_TAKE_PROFIT':
    case 'EXIT_OPPORTUNITY_DETECTED': {
      const labelMap: Record<string, string> = {
        TRAILING_ACTIVATED: 'PROFIT TRAILING ACTIVATED',
        TRAILING_FLOOR_LOCKED: 'PROFIT PROTECTION FLOOR RAISED',
        PEAK_PROFIT_ADVANCE: 'NEW PEAK PROFIT RECORDED',
        APPROACHING_TAKE_PROFIT: 'APPROACHING TAKE-PROFIT TARGET',
        EXIT_OPPORTUNITY_DETECTED: 'EARLY EXIT OPPORTUNITY READY',
      };
      const html = buildLineList([
        `🟢 <b>SBAgent | ${labelMap[event.eventType] || 'PROFIT PROTECTION UPDATE'}</b>`,
        '',
        formatAccountLine(event),
        sym && `<b>Symbol:</b> ${sym}`,
        cid && `<b>Contract ID:</b> <code>${escapeTelegramHtml(cid)}</code>`,
        typeof event.liveProfit === 'number' &&
          `<b>Live Profit:</b> ${escapeTelegramHtml(formatMoneySigned(event.liveProfit, ccy))}${
            typeof event.liveProfitPercent === 'number' ? ` (+${event.liveProfitPercent.toFixed(1)}%)` : ''
          }`,
        typeof event.peakProfitPercent === 'number' &&
          `<b>Peak Observed Profit:</b> +${event.peakProfitPercent.toFixed(1)}%${
            typeof event.peakProfit === 'number' ? ` (${escapeTelegramHtml(formatMoneySigned(event.peakProfit, ccy))})` : ''
          }`,
        typeof event.trailingFloorPercent === 'number' &&
          `<b>Locked Trailing Floor:</b> +${event.trailingFloorPercent.toFixed(1)}%${
            typeof event.trailingFloor === 'number' ? ` (${escapeTelegramHtml(formatMoneyAbs(event.trailingFloor, ccy))})` : ''
          }`,
        typeof event.takeProfitPercent === 'number' && `<b>Take-Profit Target:</b> +${event.takeProfitPercent}%`,
        event.reason && `<b>Detail:</b> ${escapeTelegramHtml(event.reason)}`,
        `<b>Timestamp:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return {
        summary: `${labelMap[event.eventType]} #${cid || event.symbol || ''}`,
        html,
      };
    }

    case 'EARLY_EXIT_EXECUTED': {
      const held = formatHoldingDuration(event.holdingDurationMs);
      const html = buildLineList([
        '🟢 <b>SBAgent | EARLY EXIT EXECUTED</b>',
        '',
        formatAccountLine(event),
        sym && `<b>Symbol:</b> ${sym}`,
        event.direction && `<b>Direction:</b> ${escapeTelegramHtml(formatDirectionLabel(event.direction))}`,
        cid && `<b>Contract ID:</b> <code>${escapeTelegramHtml(cid)}</code>`,
        typeof event.buyPrice === 'number' && `<b>Buy Price:</b> ${escapeTelegramHtml(formatMoneyAbs(event.buyPrice, ccy))}`,
        typeof event.sellPrice === 'number' && `<b>Sell Price:</b> ${escapeTelegramHtml(formatMoneyAbs(event.sellPrice, ccy))}`,
        typeof event.netPnL === 'number' &&
          `<b>Realized Profit:</b> ${escapeTelegramHtml(formatMoneySigned(event.netPnL, ccy))}${
            typeof event.netPnLPercent === 'number' ? ` (${event.netPnLPercent >= 0 ? '+' : ''}${event.netPnLPercent.toFixed(1)}%)` : ''
          }`,
        held && `<b>Holding Duration:</b> ${escapeTelegramHtml(held)}`,
        event.earlyExitReason && `<b>Exit Reason:</b> ${escapeTelegramHtml(event.earlyExitReason)}`,
        event.earlyExitDecision && `<b>Trigger Policy:</b> ${escapeTelegramHtml(event.earlyExitDecision)}`,
        typeof event.profitTrailingEnabled === 'boolean' &&
          `<b>Trailing Status:</b> ${event.profitTrailingEnabled ? 'ACTIVE' : 'OFF'}`,
        event.strategyVersion && `<b>Strategy Version:</b> <code>${escapeTelegramHtml(event.strategyVersion)}</code>`,
        `<b>Confirmed At:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return {
        summary: `Early Exit #${cid || ''} (${formatMoneySigned(event.netPnL, ccy)})`,
        html,
      };
    }

    case 'CONTRACT_WON':
    case 'CONTRACT_LOST':
    case 'CONTRACT_SOLD':
    case 'CONTRACT_VOID_OR_CANCELLED':
    case 'CONTRACT_RECONCILIATION_PENDING': {
      const headingMap: Record<string, string> = {
        CONTRACT_WON: '🟢 <b>SBAgent | CONTRACT WON</b>',
        CONTRACT_LOST: '🔴 <b>SBAgent | CONTRACT LOST</b>',
        CONTRACT_SOLD: `${(event.netPnL ?? 0) >= 0 ? '🟢' : '🟠'} <b>SBAgent | CONTRACT SOLD SETTLED</b>`,
        CONTRACT_VOID_OR_CANCELLED: '🟠 <b>SBAgent | CONTRACT CANCELLED / VOID</b>',
        CONTRACT_RECONCILIATION_PENDING: '🟠 <b>SBAgent | SETTLEMENT RECONCILIATION PENDING</b>',
      };
      const held = formatHoldingDuration(event.holdingDurationMs);
      const html = buildLineList([
        headingMap[event.eventType],
        '',
        formatAccountLine(event),
        sym && `<b>Symbol:</b> ${sym}`,
        event.direction && `<b>Direction:</b> ${escapeTelegramHtml(formatDirectionLabel(event.direction))}`,
        cid && `<b>Contract ID:</b> <code>${escapeTelegramHtml(cid)}</code>`,
        typeof event.buyPrice === 'number' && `<b>Buy Price:</b> ${escapeTelegramHtml(formatMoneyAbs(event.buyPrice, ccy))}`,
        typeof event.sellPrice === 'number' && `<b>Sell / Payout Value:</b> ${escapeTelegramHtml(formatMoneyAbs(event.sellPrice, ccy))}`,
        typeof event.netPnL === 'number' &&
          `<b>Net P&amp;L:</b> ${escapeTelegramHtml(formatMoneySigned(event.netPnL, ccy))}${
            typeof event.netPnLPercent === 'number' ? ` (${event.netPnLPercent >= 0 ? '+' : ''}${event.netPnLPercent.toFixed(1)}%)` : ''
          }`,
        typeof event.entrySpot === 'number' && `<b>Entry Spot:</b> <code>${event.entrySpot}</code>`,
        typeof event.exitSpot === 'number' && `<b>Exit Spot:</b> <code>${event.exitSpot}</code>`,
        held && `<b>Holding Duration:</b> ${escapeTelegramHtml(held)}`,
        event.settlementMethod && `<b>Settlement Method:</b> ${escapeTelegramHtml(event.settlementMethod)}`,
        event.earlyExitReason && `<b>Outcome Detail:</b> ${escapeTelegramHtml(event.earlyExitReason)}`,
        event.strategyVersion && `<b>Strategy Version:</b> <code>${escapeTelegramHtml(event.strategyVersion)}</code>`,
        typeof event.balanceAfter === 'number' &&
          `<b>Account Balance:</b> ${escapeTelegramHtml(formatMoneyAbs(event.balanceAfter, ccy))}`,
        `<b>Settled At:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return {
        summary: `${event.eventType.replace('CONTRACT_', '')} #${cid || ''} ${formatMoneySigned(event.netPnL, ccy)}`.trim(),
        html,
      };
    }

    case 'SESSION_STARTED':
    case 'SESSION_PERIODIC_SUMMARY':
    case 'SESSION_ENDED': {
      const s = event.sessionSummary;
      const heading =
        event.eventType === 'SESSION_STARTED'
          ? '🔵 <b>SBAgent | TRADING SESSION STARTED</b>'
          : event.eventType === 'SESSION_ENDED'
          ? '🔵 <b>SBAgent | TRADING SESSION ENDED</b>'
          : '📊 <b>SBAgent | PERIODIC SESSION INTELLIGENCE SUMMARY</b>';

      if (!s) {
        const html = buildLineList([
          heading,
          '',
          formatAccountLine(event),
          sym && `<b>Active Symbol:</b> ${sym}`,
          event.strategyVersion && `<b>Strategy:</b> <code>${escapeTelegramHtml(event.strategyVersion)}</code>`,
          event.reason && `<b>Status:</b> ${escapeTelegramHtml(event.reason)}`,
          `<b>Time:</b> <code>${formatUtcTimestamp(ts)}</code>`,
        ]);
        return { summary: event.title || event.eventType, html };
      }

      const maskedAcct = maskAccountId(s.accountId);
      const html = buildLineList([
        heading,
        '',
        `<b>Account:</b> ${escapeTelegramHtml(s.accountMode)}${maskedAcct ? ` (<code>${escapeTelegramHtml(maskedAcct)}</code>)` : ''}`,
        `<b>Active Symbol:</b> ${escapeTelegramHtml(s.activeSymbol)}`,
        `<b>Active Strategy:</b> <code>${escapeTelegramHtml(s.activeStrategyVersion)}</code>`,
        `<b>Session Trades:</b> ${s.totalTrades} (${s.wins}W / ${s.losses}L, Early Exits: ${s.earlyExits})`,
        `<b>Open Positions:</b> ${s.openPositionsCount}`,
        `<b>Win Rate:</b> ${s.winRatePercent.toFixed(1)}%`,
        `<b>Realized Net P&amp;L:</b> ${escapeTelegramHtml(formatMoneySigned(s.netRealizedPnL, s.currency))}`,
        `<b>Gross Profit / Loss:</b> ${escapeTelegramHtml(formatMoneyAbs(s.grossProfit, s.currency))} / -${escapeTelegramHtml(formatMoneyAbs(s.grossLoss, s.currency))}`,
        `<b>Profit Factor:</b> ${s.profitFactor.toFixed(2)}`,
        `<b>Max Drawdown:</b> ${s.maxDrawdownPercent.toFixed(2)}%`,
        `<b>Current Balance:</b> ${escapeTelegramHtml(formatMoneyAbs(s.currentBalance, s.currency))}`,
        `<b>ASIRE Rotations:</b> ${s.rotationsCount}`,
        s.note && `<b>Note:</b> ${escapeTelegramHtml(s.note)}`,
        `<b>Generated:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return {
        summary: `${event.eventType}: ${s.totalTrades} trades, Net ${formatMoneySigned(s.netRealizedPnL, s.currency)}`,
        html,
      };
    }

    default: {
      const titleText = event.title || event.eventType.replace(/_/g, ' ');
      const html = buildLineList([
        `${headerBadge(event)} <b>SBAgent | ${escapeTelegramHtml(titleText)}</b>`,
        '',
        formatAccountLine(event),
        sym && `<b>Symbol:</b> ${sym}`,
        event.previousSymbol &&
          event.newSymbol &&
          `<b>Rotation:</b> ${escapeTelegramHtml(event.previousSymbol)} → ${escapeTelegramHtml(event.newSymbol)}`,
        typeof event.rotationScoreDelta === 'number' &&
          `<b>Score Delta:</b> +${event.rotationScoreDelta.toFixed(1)} pts`,
        event.correlationNote && `<b>Correlation:</b> ${escapeTelegramHtml(event.correlationNote)}`,
        event.strategyName && `<b>Strategy Name:</b> ${escapeTelegramHtml(event.strategyName)}`,
        event.previousStrategyVersion &&
          event.strategyVersion &&
          `<b>Version Change:</b> <code>${escapeTelegramHtml(event.previousStrategyVersion)}</code> → <code>${escapeTelegramHtml(event.strategyVersion)}</code>`,
        !event.previousStrategyVersion &&
          event.strategyVersion &&
          `<b>Strategy Version:</b> <code>${escapeTelegramHtml(event.strategyVersion)}</code>`,
        cid && `<b>Contract ID:</b> <code>${escapeTelegramHtml(cid)}</code>`,
        event.reason && `<b>Reason:</b> ${escapeTelegramHtml(event.reason)}`,
        event.metricsSummary && `<b>Metrics:</b> ${escapeTelegramHtml(event.metricsSummary)}`,
        ...(event.details || []).slice(0, 6).map((d) => `• ${escapeTelegramHtml(d)}`),
        `<b>Timestamp:</b> <code>${formatUtcTimestamp(ts)}</code>`,
      ]);
      return {
        summary: `${titleText}${event.symbol ? ` (${event.symbol})` : ''}${event.reason ? `: ${event.reason.slice(0, 80)}` : ''}`,
        html,
      };
    }
  }
}
