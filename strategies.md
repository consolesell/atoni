# SBAtomic 4.1 — Strategy Input Workspace (`strategies.md`)

> Submit candidate strategies below for **SBAgent** to inspect, validate against the **7-layer Authority Hierarchy**, run shadow tests, check for conflicts with `sbagent.md`, and propose safe diff previews for explicit operator confirmation.
>
> **Governance Notice:** SBAgent will never incorporate proposals that bypass capital protection, weaken risk limits, disable Deriv broker compliance, or violate the strict **45–59 whole-minute (`minutes`)** contract duration policy. Shadow tests provide historical/synthetic estimates only and **never guarantee profit**.

---

## Authoring Template

```markdown
# Strategy: Momentum Pullback Continuation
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
- Live-quote Profit Trailing remains ON by default (activates at +15%, trail distance 10%, minimum locked profit 5%).
- Never exit losing or breakeven contracts prematurely via profit trailing; fall back to broker contract expiry if targets are not reached.

## Risk & Compliance Notes
- Respect maximum session drawdown circuit breaker (<= 5%), max daily loss limit, and duplicate order locks.
- Contract duration must remain strictly 45–59 whole minutes.
```

---

## Supported Strategy Categories (`Category`)
1. `trend_following` — EMA/MA trend alignment and directional continuation setups
2. `mean_reversion` — RSI/Bollinger band extremity fades into equilibrium
3. `breakout` — Volatility squeeze expansion and S/R breakout entries
4. `volatility_adaptive` — ATR / realized volatility scaling across regimes
5. `momentum` — Slope & acceleration momentum impulse confirmations
6. `multi_timeframe` — Higher-timeframe alignment + lower-timeframe entry timing
7. `candle_price_action` — Engulfing, hammer, shooting star, pinbar & S/R confluence
8. `regime_specific` — Isolated rules scoped to TRENDING, CONSOLIDATION, or HIGH_VOLATILITY
9. `risk_entry_filter` — Strict pre-trade veto & signal quality gatekeeping rules
10. `take_profit_trailing` — Profit-taking & live-quote trailing sensitivity calibrations (profit-only)
