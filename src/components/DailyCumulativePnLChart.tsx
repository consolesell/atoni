import React, { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import {
  TrendingUp,
  TrendingDown,
  BarChart3,
  Award,
} from 'lucide-react';
import { TradeRecord } from '../types/trading';
import { isLosingTrade, isWinningTrade } from '../lib/contractLifecycle';
import { useTheme } from '../context/ThemeContext';
import { formatMoney, formatSignedMoney, getCurrencySymbol } from '../lib/currency';
import { EmptyState } from './ui/EmptyState';
import { triggerHaptic } from '../lib/haptics';

interface DailyCumulativePnLChartProps {
  closedTrades: TradeRecord[];
  currency?: string;
  currentBalance?: number;
}

interface DailyAggregation {
  dateStr: string;
  dateObj: Date;
  tradesCount: number;
  wins: number;
  losses: number;
  dailyPnL: number;
  cumulativePnL: number;
  winRate: number;
  trades: TradeRecord[];
}

export const DailyCumulativePnLChart: React.FC<DailyCumulativePnLChartProps> = ({
  closedTrades,
  currency = 'USD',
}) => {
  const { theme, accentColor } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [timeframe, setTimeframe] = useState<'7d' | '14d' | '30d' | 'all'>('30d');
  const [viewMode, setViewMode] = useState<'combo' | 'cumulative' | 'daily'>('combo');
  const [containerWidth, setContainerWidth] = useState<number>(700);
  const [hoveredPoint, setHoveredPoint] = useState<DailyAggregation | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

  const activeTrades = closedTrades || [];

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 120) setContainerWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dailyData: DailyAggregation[] = useMemo(() => {
    if (!activeTrades || activeTrades.length === 0) return [];

    const groups: { [key: string]: TradeRecord[] } = {};

    activeTrades.forEach((trade) => {
      const d = new Date(trade.timestamp);
      if (isNaN(d.getTime())) return;
      const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(trade);
    });

    const sortedDates = Object.keys(groups).sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

    let filteredDates = sortedDates;
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    if (timeframe === '7d') {
      const cutoff = now - 7 * dayMs;
      filteredDates = sortedDates.filter((d) => new Date(d).getTime() >= cutoff);
    } else if (timeframe === '14d') {
      const cutoff = now - 14 * dayMs;
      filteredDates = sortedDates.filter((d) => new Date(d).getTime() >= cutoff);
    } else if (timeframe === '30d') {
      const cutoff = now - 30 * dayMs;
      filteredDates = sortedDates.filter((d) => new Date(d).getTime() >= cutoff);
    }

    let runningCumulative = 0;
    const result: DailyAggregation[] = [];

    filteredDates.forEach((dateStr) => {
      const dayTrades = groups[dateStr];
      const wins = dayTrades.filter((t) => isWinningTrade(t)).length;
      const losses = dayTrades.filter((t) => isLosingTrade(t)).length;
      const dailyPnL = dayTrades.reduce((acc, t) => acc + (typeof t.profit === 'number' ? t.profit : 0), 0);
      runningCumulative += dailyPnL;

      result.push({
        dateStr,
        dateObj: new Date(dateStr + 'T00:00:00'),
        tradesCount: dayTrades.length,
        wins,
        losses,
        dailyPnL: Number(dailyPnL.toFixed(2)),
        cumulativePnL: Number(runningCumulative.toFixed(2)),
        winRate: dayTrades.length > 0 ? (wins / dayTrades.length) * 100 : 0,
        trades: dayTrades,
      });
    });

    return result;
  }, [activeTrades, timeframe]);

  const stats = useMemo(() => {
    if (dailyData.length === 0) {
      return {
        totalCumulativePnL: 0,
        totalTrades: 0,
        winRate: null as number | null,
        bestDay: null as { date: string; pnl: number } | null,
        worstDay: null as { date: string; pnl: number } | null,
        profitFactor: null as number | null,
        profitableDays: 0,
      };
    }

    const totalCumulativePnL = dailyData[dailyData.length - 1]?.cumulativePnL || 0;
    const totalTrades = dailyData.reduce((acc, d) => acc + d.tradesCount, 0);
    const totalWins = dailyData.reduce((acc, d) => acc + d.wins, 0);
    const profitableDays = dailyData.filter((d) => d.dailyPnL > 0).length;

    let bestDay = { date: dailyData[0].dateStr, pnl: dailyData[0].dailyPnL };
    let worstDay = { date: dailyData[0].dateStr, pnl: dailyData[0].dailyPnL };
    let grossWins = 0;
    let grossLosses = 0;

    dailyData.forEach((d) => {
      if (d.dailyPnL > bestDay.pnl) bestDay = { date: d.dateStr, pnl: d.dailyPnL };
      if (d.dailyPnL < worstDay.pnl) worstDay = { date: d.dateStr, pnl: d.dailyPnL };
      if (d.dailyPnL > 0) grossWins += d.dailyPnL;
      else grossLosses += Math.abs(d.dailyPnL);
    });

    const profitFactor =
      grossLosses > 0
        ? Number((grossWins / grossLosses).toFixed(2))
        : grossWins > 0
        ? 99.9
        : null;
    const winRate = totalTrades > 0 ? Number(((totalWins / totalTrades) * 100).toFixed(1)) : null;

    return {
      totalCumulativePnL,
      totalTrades,
      winRate,
      bestDay,
      worstDay,
      profitFactor,
      profitableDays,
    };
  }, [dailyData]);

  // D3 Chart Drawing via SVG synced with active ThemeContext
  useEffect(() => {
    if (!svgRef.current || !containerRef.current || dailyData.length === 0) return;

    const width = Math.max(300, containerWidth);
    const height = 290;
    const margin = { top: 20, right: 20, bottom: 38, left: 62 };
    const innerWidth = Math.max(100, width - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%').attr('height', height);

    const defs = svg.append('defs');
    const emeraldGrad = defs
      .append('linearGradient')
      .attr('id', 'cumulative-emerald-grad')
      .attr('x1', '0')
      .attr('y1', '0')
      .attr('x2', '0')
      .attr('y2', '1');
    emeraldGrad.append('stop').attr('offset', '0%').attr('stop-color', '#10b981').attr('stop-opacity', theme.isDark ? 0.35 : 0.25);
    emeraldGrad.append('stop').attr('offset', '100%').attr('stop-color', '#10b981').attr('stop-opacity', 0.0);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const xScale = d3
      .scaleBand<string>()
      .domain(dailyData.map((d) => d.dateStr))
      .range([0, innerWidth])
      .padding(0.35);

    const minDaily = d3.min(dailyData, (d) => Math.min(d.dailyPnL, d.cumulativePnL)) || 0;
    const maxDaily = d3.max(dailyData, (d) => Math.max(d.dailyPnL, d.cumulativePnL)) || 0;

    const yMin = Math.min(0, minDaily) * 1.2;
    const yMax = Math.max(0, maxDaily) * 1.2 || 10;

    const yScale = d3.scaleLinear().domain([yMin, yMax]).range([innerHeight, 0]).nice();

    const gridColor = theme.borderColor;
    const axisTextColor = theme.textSecondary;
    const curveColor = accentColor || '#38bdf8';
    const currSymbol = getCurrencySymbol(currency);

    const yTicks = yScale.ticks(5);
    g.append('g')
      .attr('class', 'grid')
      .selectAll('line')
      .data(yTicks)
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', gridColor)
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '3,3');

    const zeroY = yScale(0);
    g.append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', zeroY)
      .attr('y2', zeroY)
      .attr('stroke', axisTextColor)
      .attr('stroke-opacity', 0.55)
      .attr('stroke-width', 1.25)
      .attr('stroke-dasharray', '5,4');

    g.append('text')
      .attr('x', innerWidth - 6)
      .attr('y', zeroY - 6)
      .attr('text-anchor', 'end')
      .attr('fill', axisTextColor)
      .attr('font-size', '10px')
      .attr('font-family', 'ui-monospace, monospace')
      .text(`${currSymbol}0.00 Base`);

    if (viewMode === 'combo' || viewMode === 'daily') {
      g.selectAll('.pnl-bar')
        .data(dailyData)
        .enter()
        .append('rect')
        .attr('class', 'pnl-bar')
        .attr('x', (d) => xScale(d.dateStr) || 0)
        .attr('width', xScale.bandwidth())
        .attr('y', (d) => (d.dailyPnL >= 0 ? yScale(d.dailyPnL) : zeroY))
        .attr('height', (d) => Math.max(2, Math.abs(yScale(d.dailyPnL) - zeroY)))
        .attr('rx', 3)
        .attr('fill', (d) => (d.dailyPnL >= 0 ? '#10b981' : '#f43f5e'))
        .attr('opacity', viewMode === 'combo' ? 0.6 : 0.88)
        .attr('stroke', (d) => (d.dailyPnL >= 0 ? '#059669' : '#e11d48'))
        .attr('stroke-width', 1);
    }

    if (viewMode === 'combo' || viewMode === 'cumulative') {
      const getX = (d: DailyAggregation) => (xScale(d.dateStr) || 0) + xScale.bandwidth() / 2;

      const areaGen = d3
        .area<DailyAggregation>()
        .curve(d3.curveMonotoneX)
        .x(getX)
        .y0(zeroY)
        .y1((d) => yScale(d.cumulativePnL));

      g.append('path')
        .datum(dailyData)
        .attr('class', 'cumulative-area')
        .attr('d', areaGen)
        .attr('fill', 'url(#cumulative-emerald-grad)');

      const lineGen = d3
        .line<DailyAggregation>()
        .curve(d3.curveMonotoneX)
        .x(getX)
        .y((d) => yScale(d.cumulativePnL));

      g.append('path')
        .datum(dailyData)
        .attr('class', 'cumulative-line')
        .attr('d', lineGen)
        .attr('fill', 'none')
        .attr('stroke', curveColor)
        .attr('stroke-width', 2.5);

      g.selectAll('.cumul-dot')
        .data(dailyData)
        .enter()
        .append('circle')
        .attr('class', 'cumul-dot')
        .attr('cx', getX)
        .attr('cy', (d) => yScale(d.cumulativePnL))
        .attr('r', 3.5)
        .attr('fill', curveColor)
        .attr('stroke', theme.bgCard)
        .attr('stroke-width', 1.5);
    }

    const xAxis = d3
      .axisBottom(xScale)
      .tickValues(
        xScale.domain().filter((_, i) => {
          const step = Math.max(1, Math.ceil(dailyData.length / 7));
          return i % step === 0 || i === dailyData.length - 1;
        })
      )
      .tickFormat((d) => {
        const parts = d.split('-');
        return parts.length === 3 ? `${parts[1]}/${parts[2]}` : d;
      });

    g.append('g')
      .attr('transform', `translate(0, ${innerHeight})`)
      .call(xAxis)
      .attr('color', axisTextColor)
      .selectAll('text')
      .attr('font-family', 'ui-monospace, monospace')
      .attr('font-size', '10px')
      .attr('dy', '1em');

    const yAxis = d3
      .axisLeft(yScale)
      .ticks(5)
      .tickFormat((d) => {
        const val = Number(d);
        const sign = val > 0 ? '+' : val < 0 ? '-' : '';
        return `${sign}${currSymbol}${Math.abs(val).toFixed(0)}`;
      });

    g.append('g')
      .call(yAxis)
      .attr('color', axisTextColor)
      .selectAll('text')
      .attr('font-family', 'ui-monospace, monospace')
      .attr('font-size', '10px');

    const bisectDate = (mouseX: number) => {
      let closest: DailyAggregation = dailyData[0];
      let minDiff = Infinity;
      dailyData.forEach((d) => {
        const pointX = (xScale(d.dateStr) || 0) + xScale.bandwidth() / 2;
        const diff = Math.abs(pointX - mouseX);
        if (diff < minDiff) {
          minDiff = diff;
          closest = d;
        }
      });
      return closest;
    };

    const overlay = g
      .append('rect')
      .attr('class', 'overlay')
      .attr('width', innerWidth)
      .attr('height', innerHeight)
      .attr('fill', 'transparent')
      .attr('cursor', 'crosshair');

    const hoverLine = g
      .append('line')
      .attr('y1', 0)
      .attr('y2', innerHeight)
      .attr('stroke', curveColor)
      .attr('stroke-width', 1)
      .attr('stroke-dasharray', '2,2')
      .style('opacity', 0);

    const hoverCircle = g
      .append('circle')
      .attr('r', 5)
      .attr('fill', curveColor)
      .attr('stroke', theme.bgCard)
      .attr('stroke-width', 2)
      .style('opacity', 0);

    overlay
      .on('mousemove', function (event) {
        const [mX] = d3.pointer(event, this);
        const item = bisectDate(mX);
        if (!item) return;

        const posX = (xScale(item.dateStr) || 0) + xScale.bandwidth() / 2;
        const posY = yScale(item.cumulativePnL);

        hoverLine.attr('x1', posX).attr('x2', posX).style('opacity', 1);
        hoverCircle.attr('cx', posX).attr('cy', posY).style('opacity', 1);

        setHoveredPoint(item);
        setHoverPos({ x: posX + margin.left, y: posY + margin.top });
      })
      .on('mouseleave', () => {
        hoverLine.style('opacity', 0);
        hoverCircle.style('opacity', 0);
        setHoveredPoint(null);
        setHoverPos(null);
      });
  }, [dailyData, viewMode, containerWidth, theme, accentColor, currency]);

  return (
    <div
      id="daily-cumulative-pnl-d3"
      className="surface-card border border-theme rounded-2xl p-4 sm:p-5 shadow-xl flex flex-col gap-4 font-sans relative overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-theme">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-theme-primary tracking-tight">
              Daily Cumulative P&amp;L History
            </h3>
            <p className="text-xs text-theme-secondary font-sans">
              Day-by-day settled ledger &amp; running trajectory in {currency}
            </p>
          </div>
        </div>

        {/* View Mode & Timeframe Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center surface-muted p-1 rounded-xl border border-theme text-xs font-mono">
            {(['combo', 'cumulative', 'daily'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setViewMode(mode);
                }}
                className={`px-2.5 py-1 rounded-lg capitalize transition-colors ${
                  viewMode === mode
                    ? 'bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/40'
                    : 'text-theme-secondary hover:text-theme-primary'
                }`}
              >
                {mode === 'cumulative' ? 'Curve' : mode === 'daily' ? 'Bars' : 'Combo'}
              </button>
            ))}
          </div>

          <div className="flex items-center surface-muted p-1 rounded-xl border border-theme text-xs font-mono">
            {(['7d', '14d', '30d', 'all'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setTimeframe(tf);
                }}
                className={`px-2 py-1 rounded-lg uppercase transition-colors ${
                  timeframe === tf
                    ? 'bg-blue-600/25 text-blue-300 font-bold border border-blue-500/40'
                    : 'text-theme-secondary hover:text-theme-primary'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Stats Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono tabular-nums">
        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-[10px] text-theme-muted font-bold uppercase">Net Cumulative P&amp;L</span>
          <div className="flex items-center gap-1.5">
            {stats.totalCumulativePnL >= 0 ? (
              <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span
              className={`text-sm sm:text-base font-black ${
                stats.totalTrades === 0
                  ? 'text-theme-muted'
                  : stats.totalCumulativePnL >= 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {stats.totalTrades > 0
                ? formatSignedMoney(stats.totalCumulativePnL, currency)
                : formatMoney(0, currency)}
            </span>
          </div>
        </div>

        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-[10px] text-theme-muted font-bold uppercase">Win Rate</span>
          <div className="flex items-center gap-1.5">
            <Award className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className={`text-sm sm:text-base font-black ${stats.winRate != null ? 'text-cyan-400' : 'text-theme-muted'}`}>
              {stats.winRate != null ? `${stats.winRate}%` : '--'}
            </span>
          </div>
        </div>

        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-[10px] text-theme-muted font-bold uppercase">Profit Factor</span>
          <span className="text-sm sm:text-base font-black text-theme-primary">
            {stats.profitFactor != null ? `${stats.profitFactor.toFixed(2)}x` : '--'}
          </span>
        </div>

        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-[10px] text-theme-muted font-bold uppercase">Best Day</span>
          <div className="flex flex-col">
            <span className="text-sm font-bold text-emerald-400">
              {stats.bestDay ? formatSignedMoney(stats.bestDay.pnl, currency) : '--'}
            </span>
            <span className="text-[10px] text-theme-muted truncate">{stats.bestDay?.date || 'No data'}</span>
          </div>
        </div>

        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-[10px] text-theme-muted font-bold uppercase">Worst Day</span>
          <div className="flex flex-col">
            <span className="text-sm font-bold text-rose-400">
              {stats.worstDay ? formatSignedMoney(stats.worstDay.pnl, currency) : '--'}
            </span>
            <span className="text-[10px] text-theme-muted truncate">{stats.worstDay?.date || 'No data'}</span>
          </div>
        </div>

        <div className="p-3 surface-muted border border-theme rounded-xl flex flex-col gap-1">
          <span className="text-[10px] text-theme-muted font-bold uppercase">Trades Logged</span>
          <div className="flex items-center justify-between">
            <span className="text-sm sm:text-base font-black text-theme-primary">{stats.totalTrades}</span>
            <span className="text-[10px] text-theme-secondary">
              {stats.profitableDays}/{dailyData.length} green
            </span>
          </div>
        </div>
      </div>

      {/* D3 Canvas Container */}
      <div ref={containerRef} className="relative w-full surface-muted rounded-xl border border-theme p-2 overflow-hidden">
        {dailyData.length === 0 ? (
          <EmptyState
            compact
            icon={BarChart3}
            title="No settled trades for this timeframe"
            description="Execute and settle contracts on your Deriv Demo or Real account to populate your daily cumulative P&L curve."
          />
        ) : (
          <svg ref={svgRef} className="w-full select-none" />
        )}

        {/* Interactive Hover Tooltip */}
        {hoveredPoint && hoverPos && (
          <div
            className="absolute z-20 pointer-events-none p-3 surface-elevated border border-cyan-500/50 rounded-xl shadow-2xl text-xs font-mono tabular-nums flex flex-col gap-1.5"
            style={{
              left: Math.min(hoverPos.x + 12, Math.max(20, (containerRef.current?.clientWidth || 500) - 195)),
              top: Math.max(10, Math.min(hoverPos.y - 40, 190)),
            }}
          >
            <div className="flex items-center justify-between gap-4 border-b border-theme pb-1">
              <span className="font-bold text-theme-primary">{hoveredPoint.dateStr}</span>
              <span className="text-[10px] text-theme-secondary">{hoveredPoint.tradesCount} trades</span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-theme-secondary">Daily P&amp;L</span>
              <span
                className={`font-black ${
                  hoveredPoint.dailyPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatSignedMoney(hoveredPoint.dailyPnL, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-theme-secondary">Cumulative</span>
              <span
                className={`font-black ${
                  hoveredPoint.cumulativePnL >= 0 ? 'text-cyan-400' : 'text-rose-400'
                }`}
              >
                {formatSignedMoney(hoveredPoint.cumulativePnL, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 text-[10px] text-theme-secondary pt-0.5">
              <span>Breakdown</span>
              <span className="font-bold text-theme-primary">
                {hoveredPoint.wins}W - {hoveredPoint.losses}L ({hoveredPoint.winRate.toFixed(0)}%)
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Footer Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-theme-secondary font-mono pt-1">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-emerald-500 opacity-75" />
            <span>Profitable Day</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-rose-500 opacity-75" />
            <span>Drawdown Day</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-4 h-0.5" style={{ backgroundColor: accentColor || '#38bdf8' }} />
            <span>Cumulative Running P&amp;L</span>
          </div>
        </div>

        <div className="text-[11px] text-theme-muted">
          Updated on contract settlement · Hover bars for daily breakdown
        </div>
      </div>
    </div>
  );
};

