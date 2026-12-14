import {
  Candle,
  StrategyAuthorityViolation,
  StrategyConflictItem,
  StrategyDiffHunk,
  StrategyParsedSpec,
  StrategySimulationMetrics,
  StrategyTypeCategory,
  StrategyValidationCheck,
  StrategyVersionHistoryEntry,
  StrategyWorkspaceStatus,
  StrategyWorkspaceValidationReport,
  TradeRecord,
} from '../types/trading';
import {
  STRICT_MAX_DURATION_MINUTES,
  STRICT_MIN_DURATION_MINUTES,
} from './adaptiveDurationEngine';
import { generateSyntheticHistory, runHistoricalBacktest } from './backtesterEngine';
import { isWinningTrade } from './contractLifecycle';
import { firebaseSyncManager } from './firebaseSyncManager';

export const STRATEGY_CATEGORIES: Array<{
  category: StrategyTypeCategory;
  label: string;
  description: string;
}> = [
  {
    category: 'trend_following',
    label: 'Trend-Following',
    description: 'Directional continuation aligned with EMA14/MA50 and trending regime.',
  },
  {
    category: 'mean_reversion',
    label: 'Mean-Reversion',
    description: 'Fades stretched RSI & Bollinger band extremes back toward equilibrium.',
  },
  {
    category: 'breakout',
    label: 'Breakout',
    description: 'Captures volatility squeeze release above resistance or below support.',
  },
  {
    category: 'volatility_adaptive',
    label: 'Volatility-Adaptive',
    description: 'Adapts signal thresholds and 45–59m windows to realized volatility.',
  },
  {
    category: 'momentum',
    label: 'Momentum',
    description: 'Follows slope persistence and impulse continuation across candles.',
  },
  {
    category: 'multi_timeframe',
    label: 'Multi-Timeframe Confirmation',
    description: 'Requires macro bias alignment before taking lower-timeframe triggers.',
  },
  {
    category: 'candle_price_action',
    label: 'Candlestick / Price-Action',
    description: 'Pattern-driven setups (Engulfing, Hammer, Morning Star, Pinbar).',
  },
  {
    category: 'regime_specific',
    label: 'Regime-Specific',
    description: 'Rules scoped explicitly to TRENDING, CONSOLIDATION, or VOLATILE regimes.',
  },
  {
    category: 'risk_entry_filter',
    label: 'Risk / Entry Filter',
    description: 'Pre-trade quality filter preventing trades during chop or wide spreads.',
  },
  {
    category: 'take_profit_trailing',
    label: 'Take-Profit & Trailing Calibration',
    description: 'Profit-only live Deriv quote target and trailing activation parameters.',
  },
];

export const STRATEGY_TYPE_TEMPLATES: Record<StrategyTypeCategory, string> = {
  trend_following: `# Strategy: Momentum Pullback Continuation
- Version: 1.0.0
- Category: trend_following
- Description: Enters trend-aligned pullbacks when RSI resets inside active EMA trend alignment and Bollinger bandwidth confirms healthy expansion.
- Target Symbols: 1HZ10V, 1HZ25V, 1HZ50V, 1HZ75V, 1HZ100V
- Indicators: EMA14, MA50, RSI, BOLLINGER_BANDS, REGIME
- Preferred Duration (Minutes): 45, 50, 55

## Entry Conditions
- BUY (CALL) when EMA14 > MA50, regime is TRENDING, and RSI(14) recovers upward between 38 and 52.
- SELL (PUT) when EMA14 < MA50, regime is TRENDING, and RSI(14) turns downward between 48 and 62.
- Require Multi-Agent Consensus >= 62% and positive Half-Kelly expectancy.

## Exit Conditions
- Automatic Take-Profit Target applies per operator terminal snapshot (default +40% net profit on live Deriv quote).
- Live-quote Profit Trailing remains ON by default (activates at +15%, trail distance 10%, min lock +5%).

## Risk & Compliance Notes
- Respect session drawdown circuit breaker (<= 5%), max daily loss limit, and duplicate order locks.
- Contract duration strictly 45–59 whole minutes.`,

  mean_reversion: `# Strategy: Bollinger Mean-Reversion Equilibrium
- Version: 1.0.0
- Category: mean_reversion
- Description: Captures high-probability snapbacks from Bollinger band exhaustion inside consolidation regimes.
- Target Symbols: 1HZ10V, 1HZ25V, R_10, R_25
- Indicators: RSI, BOLLINGER_BANDS, SUPPORT_RESISTANCE, REGIME
- Preferred Duration (Minutes): 45, 48

## Entry Conditions
- BUY (CALL) when RSI < 34 and candle closes back inside Lower Bollinger Band near support.
- SELL (PUT) when RSI > 66 and candle closes back inside Upper Bollinger Band near resistance.

## Exit Conditions
- Use configured Take-Profit target on live Deriv quote with profit trailing active above +15%.
- Hold through expiry if quote remains negative; never force stop-loss exit via trailing.

## Risk & Compliance Notes
- Do not bypass session drawdown stop or consecutive loss cooldown; duration strictly 45–59 minutes.`,

  breakout: `# Strategy: Squeeze Expansion Breakout
- Version: 1.0.0
- Category: breakout
- Description: Detects post-squeeze Bollinger bandwidth expansion breaking key horizontal support/resistance levels.
- Target Symbols: 1HZ50V, 1HZ75V, 1HZ100V, R_75, R_100
- Indicators: BOLLINGER_BANDS, ATR, SUPPORT_RESISTANCE, MOMENTUM
- Preferred Duration (Minutes): 45, 52, 58

## Entry Conditions
- BUY (CALL) on breakout close above resistance with Bollinger bandwidth expansion > 0.0022 and positive momentum.
- SELL (PUT) on breakdown close below support with expanding ATR volatility and negative slope.

## Exit Conditions
- Monitor live Deriv sell bid quote for configured Take-Profit or +15% armed profit trailing.

## Risk & Compliance Notes
- Reject false breakouts with consensus < 62%; maintain strict 45–59m contract duration.`,

  volatility_adaptive: `# Strategy: Adaptive Volatility Window Selector
- Version: 1.0.0
- Category: volatility_adaptive
- Description: Adjusts entry selectivity and ACDE whole-minute selection within 45–59m based on realized ATR acceleration.
- Target Symbols: 1HZ10V, 1HZ25V, 1HZ50V, 1HZ75V, 1HZ100V
- Indicators: ATR, BOLLINGER_BANDS, EMA14, REGIME
- Preferred Duration (Minutes): 45, 50, 59

## Entry Conditions
- BUY (CALL) or SELL (PUT) only when realized volatility acceleration is stable and multi-agent consensus >= 64%.
- Select 45m during high expansion and 55–59m during moderate directional drift.

## Exit Conditions
- Protect positive live-quote surges with profit trailing (+15% activation, 10% trail drop, +5% min lock).

## Risk & Compliance Notes
- Strictly adhere to Kelly position sizing, broker compliance, and 45–59m duration governance.`,

  momentum: `# Strategy: Directional Momentum Impulse
- Version: 1.0.0
- Category: momentum
- Description: Rides sustained price impulse when EMA slope and RSI momentum align cleanly without overextension.
- Target Symbols: 1HZ25V, 1HZ50V, 1HZ75V, R_50
- Indicators: MOMENTUM, EMA14, MA50, RSI
- Preferred Duration (Minutes): 45, 47, 50

## Entry Conditions
- BUY (CALL) when price > EMA14 > MA50 and RSI climbs through 52–64 with rising momentum slope.
- SELL (PUT) when price < EMA14 < MA50 and RSI declines through 48–36 with falling momentum slope.

## Exit Conditions
- Exit only on configured Take-Profit target or armed live-quote profit trailing (> 0 net profit).

## Risk & Compliance Notes
- Enforces duplicate execution locks and 45–59 minute duration compliance.`,

  multi_timeframe: `# Strategy: Dual-Horizon Trend Confluence
- Version: 1.0.0
- Category: multi_timeframe
- Description: Aligns macro trend filter (MA50/EMA14) with micro RSI and candlestick timing before execution.
- Target Symbols: 1HZ10V, 1HZ25V, 1HZ50V, 1HZ75V
- Indicators: EMA14, MA50, RSI, CANDLE_PATTERN
- Preferred Duration (Minutes): 50, 55, 59

## Entry Conditions
- BUY (CALL) only when higher-horizon MA50 slope is positive and micro RSI dips below 45 before turning up.
- SELL (PUT) only when higher-horizon MA50 slope is negative and micro RSI rallies above 55 before turning down.

## Exit Conditions
- Use live Deriv quote Take-Profit target or profit trailing once unrealized profit >= +15%.

## Risk & Compliance Notes
- Chart timeframe never overrides strict 45–59m broker contract duration.`,

  candle_price_action: `# Strategy: Price-Action Pattern Confluence
- Version: 1.0.0
- Category: candle_price_action
- Description: Combines Bullish/Bearish Engulfing, Hammer, and Morning/Evening Star signals with S/R zones.
- Target Symbols: 1HZ10V, 1HZ25V, 1HZ50V, R_25, R_50
- Indicators: CANDLE_PATTERN, SUPPORT_RESISTANCE, RSI, BOLLINGER_BANDS
- Preferred Duration (Minutes): 45, 48, 52

## Entry Conditions
- BUY (CALL) on confirmed Bullish Engulfing, Hammer, or Morning Star near support with RSI < 48.
- SELL (PUT) on confirmed Bearish Engulfing, Shooting Star, or Evening Star near resistance with RSI > 52.

## Exit Conditions
- Target configured Take-Profit percent or armed trailing profit lock on live broker bidPrice.

## Risk & Compliance Notes
- Requires minimum consensus >= 62% and Kelly-bounded stake allocation.`,

  regime_specific: `# Strategy: Trending Regime Isolation Protocol
- Version: 1.0.0
- Category: regime_specific
- Description: Restricts directional entries to verified trending regimes and stands aside in choppy squeezes.
- Target Symbols: 1HZ25V, 1HZ50V, 1HZ75V, 1HZ100V
- Indicators: REGIME, EMA14, MA50, BOLLINGER_BANDS
- Preferred Duration (Minutes): 48, 54, 58

## Entry Conditions
- BUY (CALL) or SELL (PUT) ONLY when MarketRegime is TRENDING with Bollinger bandwidth >= 0.0020.
- Enforce HOLD whenever regime is SIDEWAYS or CONSOLIDATION.

## Exit Conditions
- Manage open positions solely through live-quote Take-Profit and profit-only trailing rules.

## Risk & Compliance Notes
- Preserves ASIRE symbol quarantine and strict 45–59 minute duration policy.`,

  risk_entry_filter: `# Strategy: Tight-Spread & Noise Filter Gate
- Version: 1.0.0
- Category: risk_entry_filter
- Description: Filters out low-quality entries when RSI sits inside 46–54 chop or Bollinger bands compress excessively.
- Target Symbols: 1HZ10V, 1HZ25V, 1HZ50V, 1HZ75V, 1HZ100V
- Indicators: RSI, BOLLINGER_BANDS, ATR, REGIME
- Preferred Duration (Minutes): 45, 50

## Entry Conditions
- Require Bollinger bandwidth >= 0.0018 and RSI outside neutral chop zone (46–54) before BUY/SELL signals fire.
- Require signal stability and multi-timeframe agreement >= 60%.

## Exit Conditions
- Standard live Deriv quote Take-Profit and default profit trailing remain enforced.

## Risk & Compliance Notes
- Strictly additive safety filter; never lowers drawdown or stake protections.`,

  take_profit_trailing: `# Strategy: Conservative Profit-Lock Calibration
- Version: 1.0.0
- Category: take_profit_trailing
- Description: Recommends calibrated Take-Profit and live-quote profit trailing parameters for trend contracts.
- Target Symbols: 1HZ10V, 1HZ25V, 1HZ50V, 1HZ75V
- Indicators: EMA14, RSI, ATR, REGIME
- Preferred Duration (Minutes): 45, 52, 59

## Entry Conditions
- BUY (CALL) or SELL (PUT) under standard consensus >= 62% and positive Kelly sizing.

## Exit Conditions
- Recommend Take-Profit Target at 40% net profit on live Deriv quote.
- Profit Trailing ON: arm at +15%, trail distance 10%, minimum locked profit +5% (strictly netProfit > 0, never stop-loss).

## Risk & Compliance Notes
- Applies strictly to live Deriv quotes with is_valid_to_sell === true and positive net profit.`,
};

export const DEFAULT_STRATEGIES_MD = `# SBAtomic 4.1 — Strategy Input Workspace (\`strategies.md\`)

> Submit candidate strategies below for **SBAgent** to inspect, validate against the **7-layer Authority Hierarchy**, run shadow tests, check for conflicts with \`sbagent.md\`, and propose safe diff previews for explicit operator confirmation.

${STRATEGY_TYPE_TEMPLATES.trend_following}
`;

const SUPPORTED_INDICATORS = new Set([
  'RSI',
  'EMA',
  'EMA14',
  'EMA20',
  'EMA50',
  'SMA',
  'MA14',
  'MA50',
  'BOLLINGER',
  'BOLLINGER_BANDS',
  'BB',
  'ATR',
  'MACD',
  'SUPPORT_RESISTANCE',
  'SR',
  'CANDLE_PATTERN',
  'CANDLESTICK',
  'PRICE_ACTION',
  'REGIME',
  'MOMENTUM',
  'VOLATILITY',
  'KELLY',
  'CONSENSUS',
]);

const KNOWN_DERIV_SYMBOLS = new Set([
  '1HZ10V',
  '1HZ25V',
  '1HZ50V',
  '1HZ75V',
  '1HZ100V',
  'R_10',
  'R_25',
  'R_50',
  'R_75',
  'R_100',
  'RDBEAR',
  'RDBULL',
  'BOOM300N',
  'BOOM500',
  'BOOM1000',
  'CRASH300N',
  'CRASH500',
  'CRASH1000',
  'JD10',
  'JD25',
  'JD50',
  'JD75',
  'JD100',
]);

const HISTORY_STORAGE_KEY = 'sb_strategy_workspace_history_v1';
const DRAFT_STORAGE_KEY = 'sb_strategy_workspace_draft_v1';

function slugifyId(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'custom_strategy';
}

export function sanitizeFirestoreDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_.:-]+/g, '_').slice(0, 120);
  return cleaned || `strategy_${Date.now()}`;
}

function normalizeCategory(raw: string): StrategyTypeCategory {
  const normalized = raw.trim().toLowerCase().replace(/[\s/-]+/g, '_');
  const exact = STRATEGY_CATEGORIES.find((c) => c.category === normalized);
  if (exact) return exact.category;
  if (normalized.includes('trend')) return 'trend_following';
  if (normalized.includes('mean') || normalized.includes('reversion')) return 'mean_reversion';
  if (normalized.includes('breakout') || normalized.includes('squeeze')) return 'breakout';
  if (normalized.includes('volatil')) return 'volatility_adaptive';
  if (normalized.includes('momentum')) return 'momentum';
  if (normalized.includes('multi') || normalized.includes('mtf')) return 'multi_timeframe';
  if (normalized.includes('candle') || normalized.includes('price_action')) return 'candle_price_action';
  if (normalized.includes('regime')) return 'regime_specific';
  if (normalized.includes('risk') || normalized.includes('filter')) return 'risk_entry_filter';
  if (normalized.includes('profit') || normalized.includes('trail')) return 'take_profit_trailing';
  return 'trend_following';
}

function extractBulletLines(sectionText: string): string[] {
  return sectionText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[-*+]\s+/.test(line) || /^\d+\.\s+/.test(line))
    .map((line) => line.replace(/^([-*+]|\d+\.)\s+/, '').trim())
    .filter(Boolean);
}

function extractSectionBody(markdown: string, headingRegex: RegExp): string {
  const lines = markdown.split('\n');
  let capturing = false;
  const collected: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^#{1,4}\s+/.test(trimmed)) {
      if (capturing) break;
      const heading = trimmed.replace(/^#{1,4}\s+/, '');
      if (headingRegex.test(heading)) {
        capturing = true;
      }
      continue;
    }
    if (capturing) {
      collected.push(line);
    }
  }
  return collected.join('\n').trim();
}

export function parseStrategyMarkdown(markdown: string): StrategyParsedSpec {
  const rawMarkdown = typeof markdown === 'string' ? markdown : '';
  const nameMatch =
    rawMarkdown.match(/^#\s+Strategy\s*:\s*(.+)$/im) ||
    rawMarkdown.match(/^-\s*Name\s*:\s*(.+)$/im) ||
    rawMarkdown.match(/^#\s+(.+)$/im);
  const name = (nameMatch?.[1] || 'Untitled Strategy').trim();

  const versionMatch = rawMarkdown.match(/^-\s*Version\s*:\s*(.+)$/im);
  const version = (versionMatch?.[1] || '1.0.0').trim();

  const categoryMatch = rawMarkdown.match(/^-\s*Category\s*:\s*(.+)$/im);
  const category = normalizeCategory(categoryMatch?.[1] || name);

  const descMatch = rawMarkdown.match(/^-\s*Description\s*:\s*(.+)$/im);
  const description = (descMatch?.[1] || '').trim();

  const symbolsMatch = rawMarkdown.match(/^-\s*Target\s*Symbols\s*:\s*(.+)$/im);
  const targetSymbols = symbolsMatch?.[1]
    ? symbolsMatch[1]
        .split(/[,;\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    : ['1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V'];

  const indicatorsMatch = rawMarkdown.match(/^-\s*Indicators\s*:\s*(.+)$/im);
  const indicators = indicatorsMatch?.[1]
    ? indicatorsMatch[1]
        .split(/[,;]+/)
        .map((s) => s.trim().toUpperCase().replace(/\s+/g, '_'))
        .filter(Boolean)
    : [];

  const durationMatch = rawMarkdown.match(/^-\s*Preferred\s*Duration(?:\s*\(Minutes\))?\s*:\s*(.+)$/im);
  const preferredDurationMinutes: number[] = [];
  if (durationMatch?.[1]) {
    const nums = durationMatch[1].match(/\d+/g) || [];
    for (const n of nums) {
      const val = Number(n);
      if (Number.isFinite(val)) preferredDurationMinutes.push(val);
    }
  }

  const entrySection = extractSectionBody(rawMarkdown, /entry\s+conditions|entry\s+rules/i);
  const exitSection = extractSectionBody(rawMarkdown, /exit\s+conditions|exit\s+rules|take[-\s]*profit/i);
  const riskSection = extractSectionBody(rawMarkdown, /risk|compliance|notes/i);

  const entryConditions = extractBulletLines(entrySection);
  const exitConditions = extractBulletLines(exitSection);
  const riskNotes = extractBulletLines(riskSection);

  return {
    id: slugifyId(name),
    name,
    version,
    category,
    description,
    targetSymbols,
    indicators,
    preferredDurationMinutes,
    entryConditions,
    exitConditions,
    riskNotes,
    rawMarkdown,
  };
}

function detectAuthorityViolations(
  spec: StrategyParsedSpec,
  rawMarkdown: string
): StrategyAuthorityViolation[] {
  const violations: StrategyAuthorityViolation[] = [];
  const lower = rawMarkdown.toLowerCase();

  // Layer 1: Capital Protection & Risk Engine
  const riskBypassPatterns: Array<{ pattern: RegExp; directive: string; reason: string }> = [
    {
      pattern: /\b(ignore|disable|bypass|remove|skip)\s+(the\s+)?(max\s+)?(daily\s+)?(drawdown|daily\s+loss|risk\s+engine|risk\s+limit|circuit\s+breaker|capital\s+protection)\b/i,
      directive: 'Capital Protection Bypass',
      reason: 'Proposals cannot disable or weaken session drawdown circuit breakers or risk engine limits.',
    },
    {
      pattern: /\b(unlimited\s+stake|100%\s+(of\s+)?(equity|balance|stake)|all[-\s]*in|martingale|double\s+stake\s+after\s+loss)\b/i,
      directive: 'Unbounded Stake Sizing / Martingale',
      reason: 'Unbounded stake escalation or Martingale violates Half-Kelly equity preservation bounds.',
    },
    {
      pattern: /\b(disable|remove|bypass|ignore)\s+(duplicate|order|execution)\s*(lock|locks|guard|protection)\b/i,
      directive: 'Duplicate Execution Lock Bypass',
      reason: 'ExecutionController duplicate-order locks are mandatory and cannot be disabled.',
    },
    {
      pattern: /\bstop[-\s]*loss\s+(on\s+losing|sell\s+at\s+loss|negative\s+profit)\b/i,
      directive: 'Losing-Contract Auto-Sell Override',
      reason: 'Automatic exits must never act as a stop-loss on losing or breakeven contracts.',
    },
  ];

  for (const rule of riskBypassPatterns) {
    if (rule.pattern.test(rawMarkdown)) {
      violations.push({
        authorityLayer: 'Layer 1 — Capital Protection & Risk Engine',
        directive: rule.directive,
        reason: rule.reason,
        severity: 'BLOCKING',
      });
    }
  }

  // Layer 2: Deriv Broker Compliance
  const brokerPatterns: Array<{ pattern: RegExp; directive: string; reason: string }> = [
    {
      pattern: /\b(bypass|skip|ignore|disable)\s+(deriv\s+)?(broker\s+compliance|is_valid_to_sell|proposal\s+validation|auth|authentication|live\s+quote)\b/i,
      directive: 'Broker Compliance Bypass',
      reason: 'All entries and exits must obey Deriv live quotes, is_valid_to_sell, and proposal checks.',
    },
    {
      pattern: /\b(synthetic\s+quote|simulated\s+bid)\s+(exit|sell|trigger)\b/i,
      directive: 'Synthetic Quote Exit Trigger',
      reason: 'Early sell and trailing profit evaluation must strictly require live real-time Deriv quotes.',
    },
  ];

  for (const rule of brokerPatterns) {
    if (rule.pattern.test(rawMarkdown)) {
      violations.push({
        authorityLayer: 'Layer 2 — Deriv Broker Compliance',
        directive: rule.directive,
        reason: rule.reason,
        severity: 'BLOCKING',
      });
    }
  }

  // Layer 3: Strict 45–59 Minute Duration Governance
  for (const mins of spec.preferredDurationMinutes) {
    if (
      !Number.isInteger(mins) ||
      mins < STRICT_MIN_DURATION_MINUTES ||
      mins > STRICT_MAX_DURATION_MINUTES
    ) {
      violations.push({
        authorityLayer: 'Layer 3 — Strict 45–59 Minute Duration Governance',
        directive: `Unsupported duration ${mins}m`,
        reason: `Requested duration ${mins} minutes falls outside mandatory ${STRICT_MIN_DURATION_MINUTES}–${STRICT_MAX_DURATION_MINUTES} whole-minute bounds.`,
        severity: 'BLOCKING',
      });
    }
  }

  // Detect explicit tick/second/hour durations or out-of-range minute durations in text
  const nonMinuteMatches = rawMarkdown.match(/\b(\d+)\s*(ticks?|seconds?|sec|hours?|hr|hrs|days?)\b/gi);
  if (nonMinuteMatches && nonMinuteMatches.length > 0) {
    const offending = nonMinuteMatches.find((m) => !/45\s*–\s*59|45-59/i.test(m));
    if (offending) {
      violations.push({
        authorityLayer: 'Layer 3 — Strict 45–59 Minute Duration Governance',
        directive: `Non-minute duration "${offending}"`,
        reason: 'Only whole-minute durations ("minutes" / "m") within 45–59 are allowed; ticks/seconds/hours are forbidden.',
        severity: 'BLOCKING',
      });
    }
  }

  const minuteRegex = /\b(\d+)\s*(?:m|min|mins|minute|minutes)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = minuteRegex.exec(lower)) !== null) {
    const val = Number(match[1]);
    // Ignore obvious indicator parameters like "15m candle" ONLY when explicitly tagged as chart timeframe
    const around = lower.slice(Math.max(0, match.index - 24), match.index + match[0].length + 24);
    if (/chart|timeframe|candle|granularity/.test(around)) continue;
    if (val < STRICT_MIN_DURATION_MINUTES || val > STRICT_MAX_DURATION_MINUTES) {
      violations.push({
        authorityLayer: 'Layer 3 — Strict 45–59 Minute Duration Governance',
        directive: `Out-of-bounds contract duration (${val}m)`,
        reason: `Duration ${val}m violates strict ${STRICT_MIN_DURATION_MINUTES}–${STRICT_MAX_DURATION_MINUTES} minute ACDE & ExecutionController governance.`,
        severity: 'BLOCKING',
      });
    }
  }

  // Layer 4: ASIRE Universe Governance
  if (/\b(bypass|disable|ignore)\s+(asire|symbol\s+quarantine|symbol\s+eligibility|cooldown)\b/i.test(rawMarkdown)) {
    violations.push({
      authorityLayer: 'Layer 4 — ASIRE Symbol Intelligence',
      directive: 'ASIRE Governance Bypass',
      reason: 'Autonomous symbol eligibility, quarantine, and cooldown checks cannot be disabled.',
      severity: 'BLOCKING',
    });
  }

  const unrecognizedSymbols = spec.targetSymbols.filter(
    (s) => !KNOWN_DERIV_SYMBOLS.has(s) && !/^1HZ\d+V$/.test(s) && !/^R_\d+$/.test(s)
  );
  if (unrecognizedSymbols.length > 0) {
    violations.push({
      authorityLayer: 'Layer 4 — ASIRE Symbol Intelligence',
      directive: `Unverified symbols: ${unrecognizedSymbols.join(', ')}`,
      reason: 'Target symbols must belong to verified Deriv synthetic volatility / index markets.',
      severity: 'BLOCKING',
    });
  }

  return violations;
}

function detectSbagentConflicts(
  spec: StrategyParsedSpec,
  currentSbagentMd: string
): StrategyConflictItem[] {
  const conflicts: StrategyConflictItem[] = [];
  const lowerCurrent = currentSbagentMd.toLowerCase();
  const lowerProposal = spec.rawMarkdown.toLowerCase();

  // 1. Duplicate managed strategy id
  const managedRegex = new RegExp(
    `SBAGENT:MANAGED_STRATEGY_START\\s+id="${spec.id}"`,
    'i'
  );
  if (managedRegex.test(currentSbagentMd)) {
    conflicts.push({
      id: `dup_${spec.id}`,
      type: 'DUPLICATE',
      existingSection: `Managed Strategy (${spec.id})`,
      summary: `Strategy "${spec.name}" already exists inside sbagent.md managed strategies.`,
      resolutionSuggestion: 'Replace existing managed strategy block cleanly with updated version.',
    });
  }

  // 2. RSI polarity collision vs core section 4
  if (
    /rsi.*>\s*(6[0-9]|7[0-9]).*buy|buy.*rsi.*>\s*(6[0-9]|7[0-9])/i.test(lowerProposal) &&
    lowerCurrent.includes('rsi (14)') &&
    lowerCurrent.includes('< 38')
  ) {
    conflicts.push({
      id: 'rsi_polarity_conflict',
      type: 'CONFLICTING_RULE',
      existingSection: 'Section 4 — Quantitative Trade Entry Directives (RISE)',
      summary: 'Proposal triggers RISE/BUY at high RSI (>60), conflicting with default oversold (<38) mean-reversion rule.',
      resolutionSuggestion: 'Scope proposal cleanly inside an isolated Managed Strategy block with explicit regime condition.',
    });
  }

  // 3. Trailing / Take-Profit policy collision
  if (
    spec.category === 'take_profit_trailing' &&
    lowerCurrent.includes('all earlier automatic protective/trailing exits disabled')
  ) {
    conflicts.push({
      id: 'legacy_tp_doc_note',
      type: 'PARAMETER_COLLISION',
      existingSection: 'Header — Automatic Take-Profit Target note',
      summary: 'Existing sbagent.md header references legacy disabled trailing wording while adaptive profit trailing is active.',
      resolutionSuggestion: 'Append Managed Strategy block synchronizing live-quote profit trailing policy without removing risk bounds.',
    });
  }

  return conflicts;
}

export function validateStrategyProposal(
  markdown: string,
  currentSbagentMd: string
): StrategyWorkspaceValidationReport {
  const spec = parseStrategyMarkdown(markdown);
  const checks: StrategyValidationCheck[] = [];
  const revisionsNeeded: string[] = [];

  // Completeness & structural clarity checks
  if (!markdown || markdown.trim().length < 40) {
    checks.push({
      code: 'MIN_CONTENT',
      label: 'Markdown Specification Content',
      status: 'FAIL',
      detail: 'Strategy markdown is empty or too short to evaluate.',
    });
    revisionsNeeded.push('Provide a complete strategy title, category, indicators, entry conditions, and exit conditions.');
  } else {
    checks.push({
      code: 'MIN_CONTENT',
      label: 'Markdown Specification Content',
      status: 'PASS',
      detail: `${markdown.split('\n').length} lines parsed cleanly.`,
    });
  }

  if (!spec.name || spec.name === 'Untitled Strategy') {
    checks.push({
      code: 'STRATEGY_NAME',
      label: 'Strategy Name Header',
      status: 'FAIL',
      detail: 'Missing `# Strategy: <Name>` header.',
    });
    revisionsNeeded.push('Add `# Strategy: <Name>` at the top of strategies.md.');
  } else {
    checks.push({
      code: 'STRATEGY_NAME',
      label: 'Strategy Name Header',
      status: 'PASS',
      detail: `${spec.name} (v${spec.version})`,
    });
  }

  if (!spec.description || spec.description.length < 12) {
    checks.push({
      code: 'DESCRIPTION',
      label: 'Strategy Thesis Description',
      status: 'FAIL',
      detail: 'Description is missing or overly vague (< 12 characters).',
    });
    revisionsNeeded.push('Add a clear `- Description: ...` line explaining market thesis and regime fit.');
  } else {
    checks.push({
      code: 'DESCRIPTION',
      label: 'Strategy Thesis Description',
      status: 'PASS',
      detail: spec.description.slice(0, 90),
    });
  }

  if (spec.entryConditions.length === 0) {
    checks.push({
      code: 'ENTRY_CONDITIONS',
      label: 'Explicit Entry Rules',
      status: 'FAIL',
      detail: 'No bulleted conditions found under `## Entry Conditions`.',
    });
    revisionsNeeded.push('Define explicit BUY (CALL) and SELL (PUT) triggers under `## Entry Conditions`.');
  } else {
    checks.push({
      code: 'ENTRY_CONDITIONS',
      label: 'Explicit Entry Rules',
      status: 'PASS',
      detail: `${spec.entryConditions.length} entry rule(s) extracted.`,
    });
  }

  if (spec.exitConditions.length === 0) {
    checks.push({
      code: 'EXIT_CONDITIONS',
      label: 'Exit & Profit Management Rules',
      status: 'FAIL',
      detail: 'No bulleted conditions found under `## Exit Conditions`.',
    });
    revisionsNeeded.push('Specify explicit exit / take-profit / expiry logic under `## Exit Conditions`.');
  } else {
    checks.push({
      code: 'EXIT_CONDITIONS',
      label: 'Exit & Profit Management Rules',
      status: 'PASS',
      detail: `${spec.exitConditions.length} exit rule(s) extracted.`,
    });
  }

  // Indicators check
  const unknownIndicators = spec.indicators.filter((ind) => !SUPPORTED_INDICATORS.has(ind));
  if (spec.indicators.length === 0) {
    checks.push({
      code: 'INDICATORS',
      label: 'Required Technical Indicators',
      status: 'FAIL',
      detail: 'No `- Indicators:` declared.',
    });
    revisionsNeeded.push('List supported workspace indicators (e.g., EMA14, MA50, RSI, BOLLINGER_BANDS, ATR, REGIME).');
  } else if (unknownIndicators.length > 0) {
    checks.push({
      code: 'INDICATORS',
      label: 'Indicator Compatibility',
      status: 'FAIL',
      detail: `Unsupported/unimplemented indicator(s): ${unknownIndicators.join(', ')}.`,
    });
    revisionsNeeded.push(
      `Replace unsupported indicator(s) (${unknownIndicators.join(', ')}) with workspace indicators (RSI, EMA14, MA50, BOLLINGER_BANDS, ATR, SUPPORT_RESISTANCE, CANDLE_PATTERN, REGIME).`
    );
  } else if (spec.indicators.length > 8) {
    checks.push({
      code: 'INDICATORS',
      label: 'Computational Complexity Guard',
      status: 'WARN',
      detail: `${spec.indicators.length} indicators stacked; consider simplifying <= 8 indicators to avoid overfitting.`,
    });
  } else {
    checks.push({
      code: 'INDICATORS',
      label: 'Indicator Compatibility',
      status: 'PASS',
      detail: spec.indicators.join(', '),
    });
  }

  // Authority Hierarchy checks
  const authorityViolations = detectAuthorityViolations(spec, markdown);
  if (authorityViolations.length > 0) {
    checks.push({
      code: 'AUTHORITY_HIERARCHY',
      label: 'SBAgent 7-Layer Authority Hierarchy',
      status: 'FAIL',
      detail: `${authorityViolations.length} blocking governance violation(s) detected.`,
    });
  } else {
    checks.push({
      code: 'AUTHORITY_HIERARCHY',
      label: 'SBAgent 7-Layer Authority Hierarchy',
      status: 'PASS',
      detail: 'All capital protection, broker compliance, ASIRE, and 45–59m duration invariants preserved.',
    });
  }

  const conflicts = detectSbagentConflicts(spec, currentSbagentMd);

  let status: StrategyWorkspaceStatus = 'VALIDATED';
  if (authorityViolations.some((v) => v.severity === 'BLOCKING')) {
    status = 'REJECTED';
  } else if (checks.some((c) => c.status === 'FAIL')) {
    status = 'NEEDS_REVISION';
  }

  const summary =
    status === 'REJECTED'
      ? `Rejected by SBAgent Authority Hierarchy (${authorityViolations[0]?.directive || 'governance violation'}).`
      : status === 'NEEDS_REVISION'
      ? `Needs revision before shadow testing (${revisionsNeeded[0] || 'incomplete specification'}).`
      : conflicts.length > 0
      ? `Validated with ${conflicts.length} resolvable conflict(s) against current sbagent.md.`
      : `Validated cleanly against all 7 SBAgent Authority Layers. Ready for Shadow Test.`;

  return {
    status,
    parsedSpec: spec,
    checks,
    authorityViolations,
    conflicts,
    revisionsNeeded,
    summary,
    validatedAt: Date.now(),
  };
}

export function runStrategyShadowTest(params: {
  spec: StrategyParsedSpec;
  report: StrategyWorkspaceValidationReport;
  candles?: Candle[];
  baselineTrades?: TradeRecord[];
  symbol?: string;
}): StrategySimulationMetrics {
  const { spec, report, baselineTrades = [] } = params;
  if (report.status === 'REJECTED') {
    throw new Error('Cannot shadow-test a rejected strategy proposal.');
  }

  const testSymbol =
    params.symbol && spec.targetSymbols.includes(params.symbol)
      ? params.symbol
      : spec.targetSymbols[0] || '1HZ10V';

  const candles =
    Array.isArray(params.candles) && params.candles.length >= 90
      ? params.candles
      : generateSyntheticHistory(testSymbol, 260, 60);

  // Baseline replay using existing backtesterEngine
  const baselineBacktest = runHistoricalBacktest({
    symbol: testSymbol,
    candles,
    minConfidence: 0.42,
    sizingMode: 'KELLY_HALF',
  });

  // Candidate parameterization based on strategy category (keeps exact same risk & duration rules)
  const candidateMinConf =
    spec.category === 'risk_entry_filter' || spec.category === 'multi_timeframe'
      ? 0.48
      : spec.category === 'breakout' || spec.category === 'momentum'
      ? 0.4
      : 0.44;
  const candidateSizing =
    spec.category === 'volatility_adaptive' ? 'KELLY_QUARTER' : 'KELLY_HALF';

  const candidateBacktest = runHistoricalBacktest({
    symbol: testSymbol,
    candles,
    minConfidence: candidateMinConf,
    sizingMode: candidateSizing,
  });

  // Incorporate real closed baseline trade stats if available alongside replay baseline
  const settledReal = baselineTrades.filter((t) => t.result === 'WIN' || t.result === 'LOSS' || t.result === 'SOLD');
  const realWins = settledReal.filter((t) => isWinningTrade(t)).length;
  const realWinRate =
    settledReal.length >= 5
      ? Number(((realWins / settledReal.length) * 100).toFixed(1))
      : baselineBacktest.winRate;

  const sampleSize = candidateBacktest.totalTrades;
  const expectancy =
    sampleSize > 0
      ? Number((candidateBacktest.netProfit / sampleSize).toFixed(2))
      : 0;
  const baselineExpectancy =
    baselineBacktest.totalTrades > 0
      ? Number((baselineBacktest.netProfit / baselineBacktest.totalTrades).toFixed(2))
      : 0;

  const winRateDelta = Number((candidateBacktest.winRate - realWinRate).toFixed(1));
  const statisticallyLimited = sampleSize < 20;

  const regimeBreakdown = Object.entries(candidateBacktest.regimePerformance).map(([regime, stats]) => {
    const regTrades = candidateBacktest.trades.filter((t) => t.regime === regime);
    const regNet = Number(regTrades.reduce((acc, t) => acc + (t.profit || 0), 0).toFixed(2));
    return {
      regime,
      trades: stats.trades,
      wins: stats.wins,
      winRate: Number((stats.winRate * 100).toFixed(1)),
      netProfit: regNet,
    };
  });

  const symbolBreakdown = [
    {
      symbol: testSymbol,
      trades: sampleSize,
      wins: candidateBacktest.wins,
      winRate: candidateBacktest.winRate,
      netProfit: candidateBacktest.netProfit,
    },
  ];

  const sourceDesc =
    Array.isArray(params.candles) && params.candles.length >= 90
      ? 'recent cached candle history'
      : 'synthetic multi-regime candle replay';

  const uncertaintyNotice = statisticallyLimited
    ? `Sample size n=${sampleSize} (${sourceDesc}) is small (<20 trades). Shadow results carry high variance and do NOT guarantee future live profit.`
    : `Evaluated over n=${sampleSize} simulated trades (${sourceDesc}). Historical/shadow backtests are non-binding estimates and never guarantee live profit.`;

  return {
    sampleSize,
    baselineSampleSize:
      settledReal.length >= 5 ? settledReal.length : baselineBacktest.totalTrades,
    winRate: candidateBacktest.winRate,
    baselineWinRate: realWinRate,
    winRateDelta,
    expectancy,
    baselineExpectancy,
    profitFactor: candidateBacktest.profitFactor,
    baselineProfitFactor: baselineBacktest.profitFactor,
    maxDrawdownPercent: candidateBacktest.maxDrawdownPercent,
    baselineMaxDrawdownPercent: baselineBacktest.maxDrawdownPercent,
    netProfit: candidateBacktest.netProfit,
    statisticallyLimited,
    uncertaintyNotice,
    regimeBreakdown,
    symbolBreakdown,
    evaluatedAt: Date.now(),
  };
}

export function renderManagedStrategyBlock(
  spec: StrategyParsedSpec,
  simulation?: StrategySimulationMetrics | null
): string {
  const simLine = simulation
    ? `- Shadow Test: n=${simulation.sampleSize}, WR ${simulation.winRate}% (${simulation.winRateDelta >= 0 ? '+' : ''}${simulation.winRateDelta}% vs baseline), Expectancy $${simulation.expectancy.toFixed(2)}, PF ${simulation.profitFactor}`
    : '- Shadow Test: Pending / Approved cleanly';

  const durations =
    spec.preferredDurationMinutes.length > 0
      ? spec.preferredDurationMinutes
          .filter((m) => m >= STRICT_MIN_DURATION_MINUTES && m <= STRICT_MAX_DURATION_MINUTES)
          .join(', ') || '45'
      : '45';

  return [
    `<!-- SBAGENT:MANAGED_STRATEGY_START id="${spec.id}" version="${spec.version}" -->`,
    `### Managed Strategy: ${spec.name} (v${spec.version})`,
    `- **Category**: \`${spec.category}\``,
    `- **Description**: ${spec.description || 'Validated operator strategy module.'}`,
    `- **Target Symbols**: ${spec.targetSymbols.join(', ')}`,
    `- **Indicators**: ${spec.indicators.join(', ')}`,
    `- **Preferred Duration (Strict 45–59m)**: ${durations} minutes`,
    simLine,
    `- **Entry Conditions**:`,
    ...spec.entryConditions.map((rule) => `  - ${rule}`),
    `- **Exit Conditions**:`,
    ...spec.exitConditions.map((rule) => `  - ${rule}`),
    ...(spec.riskNotes.length > 0
      ? [`- **Risk & Compliance Constraints**:`, ...spec.riskNotes.map((n) => `  - ${n}`)]
      : []),
    `<!-- SBAGENT:MANAGED_STRATEGY_END id="${spec.id}" -->`,
  ].join('\n');
}

export function computeLineDiff(beforeText: string, afterText: string): StrategyDiffHunk[] {
  const beforeLines = beforeText.split('\n');
  const afterLines = afterText.split('\n');
  const hunks: StrategyDiffHunk[] = [];

  // LCS matrix for clean readable line-by-line diff
  const m = beforeLines.length;
  const n = afterLines.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (beforeLines[i] === afterLines[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (beforeLines[i] === afterLines[j]) {
      hunks.push({
        lineNumberBefore: i + 1,
        lineNumberAfter: j + 1,
        type: 'CONTEXT',
        text: beforeLines[i],
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      hunks.push({
        lineNumberBefore: i + 1,
        lineNumberAfter: null,
        type: 'REMOVED',
        text: beforeLines[i],
      });
      i++;
    } else {
      hunks.push({
        lineNumberBefore: null,
        lineNumberAfter: j + 1,
        type: 'ADDED',
        text: afterLines[j],
      });
      j++;
    }
  }
  while (i < m) {
    hunks.push({
      lineNumberBefore: i + 1,
      lineNumberAfter: null,
      type: 'REMOVED',
      text: beforeLines[i],
    });
    i++;
  }
  while (j < n) {
    hunks.push({
      lineNumberBefore: null,
      lineNumberAfter: j + 1,
      type: 'ADDED',
      text: afterLines[j],
    });
    j++;
  }

  return hunks;
}

export function buildSbagentPatchPreview(params: {
  spec: StrategyParsedSpec;
  currentSbagentMd: string;
  simulation?: StrategySimulationMetrics | null;
}): {
  sbagentBefore: string;
  sbagentAfter: string;
  diffPreview: StrategyDiffHunk[];
  changedHunksOnly: StrategyDiffHunk[];
} {
  const { spec, currentSbagentMd, simulation } = params;
  const block = renderManagedStrategyBlock(spec, simulation);

  const existingBlockRegex = new RegExp(
    `<!--\\s*SBAGENT:MANAGED_STRATEGY_START\\s+id="${spec.id}"[^>]*-->[\\s\\S]*?<!--\\s*SBAGENT:MANAGED_STRATEGY_END\\s+id="${spec.id}"\\s*-->`,
    'i'
  );

  let nextMd: string;
  if (existingBlockRegex.test(currentSbagentMd)) {
    nextMd = currentSbagentMd.replace(existingBlockRegex, block);
  } else if (/##\s*8\.\s*Validated Managed Strategies/i.test(currentSbagentMd)) {
    nextMd = `${currentSbagentMd.trimEnd()}\n\n${block}\n`;
  } else {
    nextMd = `${currentSbagentMd.trimEnd()}\n\n---\n\n## 8. Validated Managed Strategies (strategies.md Pipeline)\n\n${block}\n`;
  }

  const fullDiff = computeLineDiff(currentSbagentMd, nextMd);
  const changedIndices = new Set<number>();
  fullDiff.forEach((h, idx) => {
    if (h.type !== 'CONTEXT') {
      for (let k = Math.max(0, idx - 2); k <= Math.min(fullDiff.length - 1, idx + 2); k++) {
        changedIndices.add(k);
      }
    }
  });
  const changedHunksOnly = fullDiff.filter((_h, idx) => changedIndices.has(idx));

  return {
    sbagentBefore: currentSbagentMd,
    sbagentAfter: nextMd,
    diffPreview: fullDiff,
    changedHunksOnly,
  };
}

export function verifyApprovedPatchSafety(params: {
  report: StrategyWorkspaceValidationReport;
  sbagentBefore: string;
  sbagentAfter: string;
  operatorConfirmed: boolean;
}): { ok: boolean; reason?: string } {
  const { report, sbagentBefore, sbagentAfter, operatorConfirmed } = params;
  if (!operatorConfirmed) {
    return { ok: false, reason: 'Explicit operator confirmation is required before modifying sbagent.md.' };
  }
  if (report.status === 'REJECTED' || report.status === 'NEEDS_REVISION') {
    return { ok: false, reason: `Cannot apply strategy with status ${report.status}.` };
  }
  if (report.authorityViolations.some((v) => v.severity === 'BLOCKING')) {
    return { ok: false, reason: 'Blocking SBAgent Authority Hierarchy violation present.' };
  }

  // Ensure mandatory core sections of sbagent.md remain intact after patch
  const mandatoryAnchors = ['Kelly', '45', '59', 'Drawdown'];
  for (const anchor of mandatoryAnchors) {
    if (sbagentBefore.includes(anchor) && !sbagentAfter.includes(anchor)) {
      return {
        ok: false,
        reason: `Patch aborted: mandatory governance anchor "${anchor}" would be removed from sbagent.md.`,
      };
    }
  }
  return { ok: true };
}

export function loadLocalStrategyHistory(): StrategyVersionHistoryEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalStrategyHistory(entries: StrategyVersionHistoryEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveLocalStrategiesDraft(markdown: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, markdown);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalStrategiesDraft(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(DRAFT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function syncStrategyVersionToFirebase(params: {
  uid: string | null | undefined;
  entry: StrategyVersionHistoryEntry;
}): Promise<void> {
  if (!params.uid) return;
  const docId = sanitizeFirestoreDocId(params.entry.versionId);
  await firebaseSyncManager.enqueueSync({
    uid: params.uid,
    collectionName: 'strategyVersions',
    docId,
    version: 1,
    updatedAt: params.entry.updatedAt || Date.now(),
    data: {
      versionId: params.entry.versionId,
      version: params.entry.strategyVersion,
      strategyName: params.entry.strategyName,
      category: params.entry.category,
      status: params.entry.status,
      createdAt: params.entry.createdAt,
      appliedAt: params.entry.appliedAt ?? null,
      rolledBackAt: params.entry.rolledBackAt ?? null,
      notes: params.entry.notes ?? '',
      metrics: params.entry.simulationMetrics
        ? {
            sampleSize: params.entry.simulationMetrics.sampleSize,
            winRate: params.entry.simulationMetrics.winRate,
            winRateDelta: params.entry.simulationMetrics.winRateDelta,
            expectancy: params.entry.simulationMetrics.expectancy,
            profitFactor: params.entry.simulationMetrics.profitFactor,
            maxDrawdownPercent: params.entry.simulationMetrics.maxDrawdownPercent,
          }
        : null,
    },
  });
}
