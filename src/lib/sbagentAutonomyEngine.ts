import {
  AutonomyPreset,
  AutonomySessionContext,
  AutonomyConfigResult,
  AppliedAutonomySettings,
  DEFAULT_SBAGENT_PRESET,
} from '../types/autonomy';
import {
  acde,
  STRICT_DEFAULT_DURATION_MINUTES,
} from './adaptiveDurationEngine';
import { auditLogger } from './auditLogger';

const PRESET_STORAGE_KEY = 'sbagent_autonomy_preset_v1';

export function loadAutonomyPreset(): AutonomyPreset {
  if (typeof window === 'undefined') return DEFAULT_SBAGENT_PRESET;
  try {
    const raw = localStorage.getItem(PRESET_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_SBAGENT_PRESET, ...parsed };
    }
  } catch (e) {
    console.warn('[sbagentAutonomyEngine] Error loading preset from localStorage:', e);
  }
  return DEFAULT_SBAGENT_PRESET;
}

export function saveAutonomyPreset(preset: AutonomyPreset): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(preset));
  } catch (e) {
    console.warn('[sbagentAutonomyEngine] Error saving preset to localStorage:', e);
  }
}

export interface PrerequisitesValidationParams {
  isDerivConnected: boolean;
  isDerivAuthorized?: boolean;
  symbol: string;
  balance: number;
  preset: AutonomyPreset;
}

export function validateAutonomyPrerequisites(
  params: PrerequisitesValidationParams
): string[] {
  const blockers: string[] = [];

  if (!params.isDerivConnected) {
    blockers.push('Deriv WebSocket stream not connected.');
  }

  if (params.isDerivAuthorized === false) {
    blockers.push('Deriv account not authorized. Sign in with a Deriv Demo (VRTC) or Real account.');
  }

  if (!params.symbol || typeof params.symbol !== 'string' || params.symbol.trim() === '') {
    blockers.push('Active market symbol not calibrated.');
  }

  if (params.balance <= 0) {
    blockers.push('Account balance must be greater than $0.00 to run autonomous execution.');
  }

  if (params.preset.risk.maxStake < 0.5) {
    blockers.push('Maximum stake ceiling cannot be lower than $0.50.');
  }

  if (params.preset.risk.sessionDrawdownCap < 1.0 || params.preset.risk.sessionDrawdownCap > 25.0) {
    blockers.push('Session drawdown protection must be calibrated between 1% and 25%.');
  }

  if (!params.preset.allowedSymbols || params.preset.allowedSymbols.length === 0) {
    blockers.push('At least one allowed rotation symbol must be specified.');
  }

  return blockers;
}

export interface SBAgentAutonomyState {
  autonomyGranted: boolean;
  grantedAt: number | null;
  context: AutonomySessionContext | null;
  lastPlan: AppliedAutonomySettings | null;
}

class SBAgentAutonomyController {
  public state: SBAgentAutonomyState = {
    autonomyGranted: false,
    grantedAt: null,
    context: null,
    lastPlan: null,
  };

  /**
   * Called when human operator grants explicit autonomy to SBAgent
   */
  public onAutonomyGranted(ctx: AutonomySessionContext): void {
    this.state.autonomyGranted = true;
    this.state.grantedAt = Date.now();
    this.state.context = ctx;

    auditLogger.record({
      type: 'RISK_SHIELD',
      symbol: ctx.symbol,
      action: 'SBAGENT_AUTONOMY_MODE_GRANTED',
      reason: `Human operator explicitly granted autonomous execution for ${ctx.symbol} in ${ctx.accountMode} mode.`,
      agentConsensus: 'EXPLICIT_GRANT_ESTABLISHED',
      consensusScore: 100,
    });
  }

  /**
   * Called when autonomy is stopped or revoked
   */
  public onAutonomyRevoked(reason = 'user'): void {
    const wasGranted = this.state.autonomyGranted;
    this.state.autonomyGranted = false;
    this.state.grantedAt = null;
    this.state.context = null;

    if (wasGranted) {
      auditLogger.record({
        type: 'RISK_SHIELD',
        symbol: this.state.lastPlan?.symbol || 'UNKNOWN',
        action: 'SBAGENT_AUTONOMY_REVOKED',
        reason: `Autonomy revoked by ${reason}. All auto-trading loops immediately severed.`,
        agentConsensus: 'GRANT_TERMINATED',
      });
    }
  }

  /**
   * Intelligent self-configuration before any trade order is permitted
   */
  public configureForAutonomy(ctx: AutonomySessionContext): AutonomyConfigResult {
    // 1. Hard gate: SBAgent must see explicit autonomy grant
    if (!this.state.autonomyGranted) {
      return {
        ok: false,
        blockers: ['SBAgent autonomy grant has not been established. Explicit human grant required.'],
      };
    }

    const blockers: string[] = [];

    // 2. Market-aware contract duration calibration via ACDE (strict 45-59m whole minutes)
    const extCtx = ctx as AutonomySessionContext & {
      candles?: any[];
      indicators?: any;
      chartTimeframeSeconds?: number;
      governance?: any;
    };
    const strategyId = ctx.strategyRef || 'sbagent.md-v4.1';
    const support = acde.checkStrictDurationSupport(ctx.symbol, 'CALL', extCtx.governance, strategyId);
    if (!support.supported) {
      blockers.push(
        support.reason || `${ctx.symbol} does not support strict 45–59 minute contracts.`
      );
    }

    const hasCandles = Array.isArray(extCtx.candles) && extCtx.candles.length >= 5;
    const acdeResult = hasCandles
      ? acde.computeMarketAwareDuration({
          symbol: ctx.symbol,
          candles: extCtx.candles || [],
          indicators: extCtx.indicators || null,
          regime: {
            type: (ctx.regime as any) || 'NEUTRAL',
            confidence: 0.65,
          },
          confidence: 0.65,
          chartTimeframeSeconds: extCtx.chartTimeframeSeconds,
          strategyId,
          governance: extCtx.governance,
          source: 'SUBAGENT_MD',
        })
      : null;

    if (acdeResult && acdeResult.action === 'HOLD') {
      blockers.push(acdeResult.holdReason || 'ACDE withheld contract duration allocation.');
    }

    const candidateDuration = acdeResult ? acdeResult.duration : STRICT_DEFAULT_DURATION_MINUTES;
    const candidateUnit = acdeResult ? acdeResult.unit : 'minutes';

    const durRes = acde.resolveExecutionDuration({
      source: 'SUBAGENT_MD',
      symbol: ctx.symbol,
      contractType: 'CALL',
      requestedDuration: candidateDuration,
      requestedUnit: candidateUnit,
      governance: extCtx.governance,
      recommendation: acdeResult?.recommendation ?? null,
      strategyId,
    });

    const legalDuration = durRes.duration;
    const legalUnit = durRes.unit;
    if (!durRes.approved) {
      blockers.push(durRes.rejectionReason || 'Contract duration failed ACDE broker governance check.');
    }

    // 3. Mathematical Half-Kelly stake calibration (respects balance <= 0, negative Kelly, and equity ceiling)
    if (!Number.isFinite(ctx.balance) || ctx.balance <= 0) {
      blockers.push('Account balance must be greater than $0.00.');
    }
    const winProbEstimate = 0.65;
    const payoutFactor = 0.95;
    const q = 1 - winProbEstimate;
    const b = payoutFactor;
    const rawKelly = (b * winProbEstimate - q) / b;
    let calibratedStake = 0;
    if (rawKelly <= 0) {
      blockers.push('Negative Kelly expectancy — autonomous sizing blocked.');
    } else {
      const halfKellyPercent = Math.min(rawKelly * 0.5, 0.05); // Cap at 5% equity
      const equityCeiling = Math.min(ctx.risk.maxStake, Number((ctx.balance * 0.05).toFixed(2)));
      calibratedStake = Number(Math.min(equityCeiling, ctx.balance * halfKellyPercent).toFixed(2));
      if (calibratedStake < 0.35) {
        blockers.push(`Equity-capped stake ($${calibratedStake.toFixed(2)}) is below Deriv $0.35 minimum contract size.`);
        calibratedStake = 0;
      }
    }

    // 4. Regime-aware agent weights
    const regime = ctx.regime || 'NEUTRAL';
    const agentWeights: Record<string, number> = {
      trend_following: regime.includes('TREND') ? 0.40 : 0.20,
      mean_reversion: regime.includes('CONSOLIDATION') || regime.includes('SIDEWAYS') ? 0.40 : 0.20,
      volatility_breakout: regime.includes('VOLATILITY') ? 0.35 : 0.25,
      candlestick_pattern: 0.20,
    };

    // 5. Build full applied settings plan
    const appliedSettings: AppliedAutonomySettings = {
      strategyName: strategyId,
      symbol: ctx.symbol,
      calibratedStake,
      calibratedDuration: legalDuration,
      calibratedDurationUnit: legalUnit,
      appliedRecommendation: acdeResult?.recommendation ?? null,
      acdeSummary:
        acdeResult?.recommendation?.rationale ||
        acdeResult?.holdReason ||
        `Strict ${legalDuration}m autonomous duration calibration ready.`,
      regime,
      agentWeights,
      consensusThreshold: ctx.risk.sizingMode === 'CONSERVATIVE_KELLY' ? 0.75 : 0.62,
      sessionDrawdownCap: ctx.risk.sessionDrawdownCap,
      maxExposure: ctx.risk.maxExposure,
      holdRules: {
        bbWidthTooTight: true,
        mtfConflict: true,
        consecutiveLossLimit: ctx.risk.maxConsecutiveLosses,
      },
      circuitBreakerArmed: true,
      timestamp: Date.now(),
    };

    if (blockers.length > 0) {
      return { ok: false, blockers };
    }

    this.state.lastPlan = appliedSettings;
    return {
      ok: true,
      appliedSettings,
    };
  }

  /**
   * Autonomous decision-making: uses consensus, HOLD rules, and calibrated confidence
   */
  public decide(snapshot: AutonomousMarketSnapshot): AutonomousDecision {
    if (!this.state.autonomyGranted) {
      return { action: 'HOLD', reason: 'No autonomy grant active' };
    }

    const plan = this.state.lastPlan;
    const holdRules = plan?.holdRules;

    // HOLD Rule 1: Consecutive Loss Limit
    if (holdRules && snapshot.consecutiveLosses >= holdRules.consecutiveLossLimit) {
      return {
        action: 'HOLD',
        reason: `Consecutive loss ceiling (${snapshot.consecutiveLosses}/${holdRules.consecutiveLossLimit}) reached. Cooling down.`,
      };
    }

    // HOLD Rule 2: Bollinger Band width compression
    const bb = snapshot.indicators?.bollingerBands;
    if (holdRules?.bbWidthTooTight && bb && bb.upper && bb.lower && bb.middle) {
      const bandwidth = (bb.upper - bb.lower) / (bb.middle || 1);
      if (bandwidth < 0.001) {
        return {
          action: 'HOLD',
          reason: 'Bollinger Band width ultra-compressed (<0.1% bandwidth). Squeeze pause.',
        };
      }
    }

    // HOLD Rule 3: Consensus Threshold Gate
    const threshold = plan?.consensusThreshold ?? 0.62;
    if (snapshot.consensusScore < threshold) {
      return {
        action: 'HOLD',
        reason: `Consensus agreement score (${Math.round(snapshot.consensusScore * 100)}%) below required threshold (${Math.round(threshold * 100)}%).`,
      };
    }

    // Directional Execution
    if (snapshot.consensusDirection === 'BUY') {
      return {
        action: 'BUY',
        direction: 'CALL',
        confidence: snapshot.algorithmicConfidence,
        reason: `Consensus agreement (${Math.round(snapshot.consensusScore * 100)}%) confirmed BUY/CALL.`,
      };
    }

    if (snapshot.consensusDirection === 'SELL') {
      return {
        action: 'SELL',
        direction: 'PUT',
        confidence: snapshot.algorithmicConfidence,
        reason: `Consensus agreement (${Math.round(snapshot.consensusScore * 100)}%) confirmed SELL/PUT.`,
      };
    }

    return {
      action: 'HOLD',
      reason: 'Neutral market alignment across agent ensemble.',
    };
  }
}

export interface AutonomousDecision {
  action: 'BUY' | 'SELL' | 'HOLD';
  direction?: 'CALL' | 'PUT';
  confidence?: number;
  reason: string;
}

export interface AutonomousMarketSnapshot {
  symbol: string;
  currentPrice: number;
  candles: any[];
  indicators: any;
  regime: string;
  consecutiveLosses: number;
  openExposure: number;
  balance: number;
  consensusScore: number;
  consensusDirection: 'BUY' | 'SELL' | 'NEUTRAL';
  algorithmicConfidence: number;
}

export const SBAgent = new SBAgentAutonomyController();
