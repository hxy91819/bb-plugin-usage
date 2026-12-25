import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { definePluginApp, useRealtime, useRealtimeConnectionState, useRpc } from "@bb/plugin-sdk/app";
import type { rpcContract } from "./server";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ToggleGroup } from "@/components/ui/toggle-group";
import { useMediaQuery } from "@/components/ui/hooks/use-media-query";
import { ProviderLimitsSkeleton, UsageDashboardSkeleton } from "@/components/usage-dashboard-skeleton";
import { ProviderLogo, modelLogoId } from "@/components/provider-logo";
import { BreakdownDonut } from "@/components/breakdown-donut";
import { UsageAreaChart } from "@/components/usage-area-chart";
import { AgentModelTooltip } from "@/components/agent-model-tooltip";
import { usageSeriesColor as providerColor, USAGE_SERIES_COLORS as FALLBACK_PROVIDER_COLORS } from "@/components/usage-chart-colors";
import { buildUsageChart, chartAgent, type ChartDimension, type ChartScale, type ChartSeries } from "@/lib/usage-chart";
import { paginateItems } from "@/lib/pagination";
import { buildBreakdownDonut } from "@/lib/breakdown-donut";
import { compareUsage, nextUsageSort, type MetricMode, type UsageSort } from "@/lib/usage-sort";
import { cacheHitRateGroups, type CacheHitRateGroup } from "@/lib/cache-hit-rate";
import type { UsageSyncSnapshot } from "@/lib/sync-coordinator";
import { isUsageSyncInProgress, shouldPollUsage, shouldShowInitialUsageLoading, usageRefreshError } from "@/lib/usage-sync-state";
import { getEmptyUsageView, getSourceIssueMessage } from "@/lib/usage-view-state";
import { clampPercent, formatLimitReset, formatLimitValue, isLimitVisibleOnMachine, maskEmailAddresses, type UnifiedProviderLimit } from "@/lib/provider-limits";
import { formatLocalMoney, localCurrency, usdToLocalRate } from "@/lib/local-currency";
import { providerResetAction, resetCreditExpiry } from "@/lib/provider-resets";
import { limitAccountLabel, limitCardNotice, limitStatusTag, type LimitCardNotice } from "@/lib/limit-card";
import { buildUsageTrends, hasTrendUsage, isUnknownValue, MIX_OTHER_KEY, type TrendDirection, type TrendMetric, type TrendMixShift, type TrendPeriod, type TrendSeries } from "@/lib/usage-trends";
import { localizePoolMessage, localizeServerNotice, localizeWindowLabel, usageI18n, type UsageTranslate } from "@/lib/i18n";

const usageRanges = [7, 14, 30, 90] as const;
type Range = (typeof usageRanges)[number];
type BreakdownMode = "model" | "project" | "day";
type DimensionMode = ChartDimension;
type CacheHitRateMode = "agent" | "model";

const BREAKDOWN_PAGE_SIZE = 10;
const SHOW_USAGE_LIMITS_STORAGE_KEY = "bb-plugin-usage:show-usage-limits";

type UsageToolbarState = {
  range: Range;
  machine: string;
  showUsageLimits: boolean;
  machines: DashboardData["machines"];
  lastSyncedAt: string | null;
  syncing: boolean;
};

let usageToolbarState: UsageToolbarState = {
  range: 7,
  machine: "all",
  showUsageLimits: false,
  machines: [],
  lastSyncedAt: null,
  syncing: false,
};
let usageToolbarSync: (() => void) | null = null;
const usageToolbarListeners = new Set<() => void>();

function updateUsageToolbar(next: Partial<UsageToolbarState>) {
  usageToolbarState = { ...usageToolbarState, ...next };
  usageToolbarListeners.forEach((listener) => listener());
}

function useUsageToolbar() {
  return useSyncExternalStore(
    (listener) => {
      usageToolbarListeners.add(listener);
      return () => usageToolbarListeners.delete(listener);
    },
    () => usageToolbarState,
    () => usageToolbarState,
  );
}

function rememberShowUsageLimits(checked: boolean) {
  updateUsageToolbar({ showUsageLimits: checked });
  try {
    window.localStorage.setItem(SHOW_USAGE_LIMITS_STORAGE_KEY, checked ? "true" : "false");
  } catch {
    // The preference remains active for this session when storage is unavailable.
  }
}

type UsageRecord = {
  day: string;
  agentId: string;
  agentName: string;
  modelProviderId: string;
  modelProviderName: string;
  machineId: string;
  machineName: string;
  model: string;
  project: string;
  costUsd: number;
  loggedCostUsd: number | null;
  pricingStatus: string;
  unknownPricedTokens: number;
  cacheSavingsUsd: number;
  processedTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  uncachedInputTokens: number;
  outputTokens: number;
};

type ProviderLimitData = UnifiedProviderLimit[];

type DashboardData = {
  mode: "live";
  generatedAt: string;
  lastSyncedAt: string | null;
  pricingVersion: string;
  machines: Array<{ id: string; name: string; status?: string }>;
  agents: Array<{ id: string; name: string; status?: string }>;
  modelProviders: Array<{ id: string; name: string; status?: string }>;
  records: UsageRecord[];
  sources: Array<{
    machineId: string;
    agentId: string;
    status: string;
    lastAttemptAt: string | null;
    lastSuccessAt: string | null;
    recordCount: number;
    error: string | null;
  }>;
  sync: UsageSyncSnapshot;
  notice: string;
};

function money(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function compact(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function chartMoney(value: number) {
  return value >= 1000 ? `$${compact(value)}` : money(value);
}

function percentage(value: number, total: number) {
  return total > 0 ? `${((value / total) * 100).toFixed(1)}%` : "0.0%";
}

// Renders a USD cost with a hover tooltip showing the equivalent in the
// browser's local currency. Falls back to plain USD when no rate is available.
function CostValue({ value, className }: { value: number; className?: string }) {
  const [localLabel, setLocalLabel] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLocalLabel(null);
    void (async () => {
      const info = localCurrency();
      const rate = await usdToLocalRate(info.currency);
      if (!cancelled && rate !== null) setLocalLabel(formatLocalMoney(value, info, rate));
    })();
    return () => {
      cancelled = true;
    };
  }, [value]);

  if (!localLabel) return <span className={className}>{money(value)}</span>;
  return (
    <TooltipProvider>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <span className={className}>{money(value)}</span>
        </TooltipTrigger>
        <TooltipContent side="top">
          ≈ {localLabel} ({localCurrency().currency})
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// A row whose priced cost is zero but has unpriced usage shows "Unknown"; a
// partially priced row gets a "+" marker since its share understates usage.
function PricedCost({ cost, unknown }: { cost: number; unknown?: boolean }) {
  const t = usageI18n.useT();
  return (
    <span title={unknown ? t("unpricedTooltip") : undefined}>
      {unknown && cost === 0 ? t("unknown") : <><CostValue value={cost} />{unknown ? "+" : ""}</>}
    </span>
  );
}

function UsageSortButton({ metric, sort, onSort }: {
  metric: MetricMode;
  sort: UsageSort;
  onSort: (metric: MetricMode) => void;
}) {
  const t = usageI18n.useT();
  const active = sort.metric === metric;
  const next = nextUsageSort(sort, metric);
  const metricText = metric === "tokens" ? t("tokens") : t("cost");
  const nextDirectionText = next.direction === "descending" ? t("descending") : t("ascending");
  const activeDirectionText = sort.direction === "descending" ? t("descending") : t("ascending");
  return (
    <button
      type="button"
      onClick={() => onSort(metric)}
      aria-label={t("sortByMetricAria", { metric: metricText, direction: nextDirectionText })}
      title={next.direction === "descending" ? t("sortHighestFirst") : t("sortLowestFirst")}
      className={`inline-flex min-h-8 items-center justify-end gap-1.5 rounded px-1 text-xs font-medium outline-none transition-colors duration-150 hover:bg-muted/50 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring active:scale-[0.97] [@media(pointer:coarse)]:min-h-11 ${active ? "text-foreground" : "text-muted-foreground"}`}
    >
      {metricText}
      <Icon name={active ? sort.direction === "descending" ? "ArrowDown" : "ArrowUp" : "ArrowUpDown"} className="size-3.5" aria-hidden="true" />
      {active && <span className="sr-only">{t("sortedDirectionSr", { direction: activeDirectionText })}</span>}
    </button>
  );
}

function BreakdownValue({ metric, row, totals, compactView = false }: {
  metric: MetricMode;
  row: { cost: number; tokens: number; unknown?: boolean };
  totals: { cost: number; processed: number; unknownTokens: number };
  compactView?: boolean;
}) {
  const t = usageI18n.useT();
  const unknownCost = row.unknown && row.cost === 0;
  const shareText = percentage(metric === "tokens" ? row.tokens : row.cost, metric === "tokens" ? totals.processed : totals.cost);
  return (
    <div className={`min-w-0 tabular-nums ${compactView ? "" : "whitespace-nowrap"}`}>
      {compactView && (
        <div className="mb-1 text-[11px] text-muted-foreground">
          {metric === "tokens" ? t("tokens") : t("cost")}
        </div>
      )}
      <div className="break-words text-sm font-medium">
        {metric === "tokens" ? compact(row.tokens) : <PricedCost cost={row.cost} unknown={row.unknown} />}
      </div>
      {(metric === "tokens" || !unknownCost) && (
        <div
          className="mt-0.5 text-[11px] font-normal text-muted-foreground"
          title={metric === "cost" && totals.unknownTokens > 0 ? t("shareOfPricedCostTitle") : undefined}
        >
          {compactView
            ? t("percentOfTotal", { percent: shareText })
            : metric === "tokens"
              ? t("percentOfTokens", { percent: shareText })
              : t("percentOfCost", { percent: shareText })}
        </div>
      )}
    </div>
  );
}

function parseDay(day: string) {
  return new Date(`${day}T00:00:00Z`);
}

function formatDay(day: string, includeYear = false, locale = "en") {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(includeYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(parseDay(day));
}

function rangeDays(range: Range) {
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Array.from({ length: range }, (_, index) => {
    const day = new Date(end);
    day.setDate(end.getDate() - range + index + 1);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  });
}

function smoothPath(points: Array<{ x: number; y: number }>, top: number, bottom: number) {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  const clampY = (value: number) => Math.max(top, Math.min(bottom, value));
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const previous = points[Math.max(0, index - 1)];
    const current = points[index];
    const next = points[index + 1];
    const following = points[Math.min(points.length - 1, index + 2)];
    const control1X = current.x + (next.x - previous.x) / 6;
    const control1Y = clampY(current.y + (next.y - previous.y) / 6);
    const control2X = next.x - (following.x - current.x) / 6;
    const control2Y = clampY(next.y - (following.y - current.y) / 6);
    path += ` C ${control1X} ${control1Y}, ${control2X} ${control2Y}, ${next.x} ${next.y}`;
  }
  return path;
}

function MachineFilter({
  value,
  onChange,
  options,
  fill = false,
  width = 180,
  contentWidth,
  ariaLabel,
  triggerLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  fill?: boolean;
  width?: number;
  contentWidth?: number;
  ariaLabel?: string;
  triggerLabel?: string;
}) {
  const t = usageI18n.useT();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={ariaLabel ?? t("filterByMachineAria")}
        className="h-8 border-border/70 bg-muted/20 px-2.5 py-0 text-xs font-medium shadow-none hover:bg-muted/40 data-[state=open]:bg-muted/40 [&>svg]:size-3.5 [&>svg]:opacity-60"
        style={{ width: fill ? "100%" : width }}
      >
        <SelectValue>{triggerLabel}</SelectValue>
      </SelectTrigger>
      <SelectContent
        align="end"
        sideOffset={4}
        className="[&_[role=option]>span:last-child]:truncate"
        style={{
          width: contentWidth ?? "var(--radix-select-trigger-width)",
          minWidth: contentWidth ?? "var(--radix-select-trigger-width)",
        }}
      >
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} className="whitespace-nowrap text-xs">
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const width = 100;
  const height = 32;
  const gradientId = useRef(`spark-${Math.random().toString(36).slice(2)}`);
  const maximum = Math.max(1e-9, ...values);
  const points = values.map((value, index) => ({
    x: values.length > 1 ? (index / (values.length - 1)) * width : width / 2,
    y: height - (value / maximum) * (height - 3) - 1.5,
  }));
  const line = smoothPath(points, 1.5, height - 1.5);
  const area = points.length > 0 ? `${line} L ${width} ${height} L 0 ${height} Z` : "";
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-8 w-full overflow-visible"
      role="presentation"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId.current} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {area && <path d={area} fill={`url(#${gradientId.current})`} />}
      {line && (
        <path
          d={line}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}

function StatCard({
  label,
  value,
  detail,
  values,
  color,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  values: number[];
  color: string;
}) {
  return (
    <div className={`flex min-w-[172px] flex-1 shrink-0 snap-start flex-col justify-between gap-3 p-4 sm:min-w-0 sm:p-5 ${CARD_CLASSES}`}>
      <div className="min-w-0">
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        <div className="mt-1.5 truncate text-2xl font-semibold leading-8 tracking-tight tabular-nums">{value}</div>
        {detail && <div className="mt-1 truncate text-xs text-muted-foreground">{detail}</div>}
      </div>
      <Sparkline values={values} color={color} />
    </div>
  );
}

// Two-period sparkline: the previous period is drawn dashed behind the current
// one so a glance shows whether the recent shape sits above or below it.
function TrendSparkline({ current, previous, color, className = "h-8" }: {
  current: number[];
  previous: number[];
  color: string;
  className?: string;
}) {
  const width = 100;
  const height = 32;
  const gradientId = useRef(`trend-${Math.random().toString(36).slice(2)}`);
  const maximum = Math.max(1e-9, ...current, ...previous);
  const toPoints = (values: number[]) => values.map((value, index) => ({
    x: values.length > 1 ? (index / (values.length - 1)) * width : width / 2,
    y: height - (value / maximum) * (height - 3) - 1.5,
  }));
  const currentLine = smoothPath(toPoints(current), 1.5, height - 1.5);
  const previousLine = smoothPath(toPoints(previous), 1.5, height - 1.5);
  const area = currentLine ? `${currentLine} L ${width} ${height} L 0 ${height} Z` : "";
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={`w-full overflow-visible ${className}`}
      role="presentation"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId.current} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {area && <path d={area} fill={`url(#${gradientId.current})`} />}
      {previousLine && (
        <path
          d={previousLine}
          fill="none"
          className="stroke-muted-foreground/50"
          strokeWidth="1.5"
          strokeDasharray="3 3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {currentLine && (
        <path
          d={currentLine}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}

function formatChangeMagnitude(change: number) {
  const magnitude = Math.abs(change) * 100;
  return `${magnitude >= 10 ? magnitude.toFixed(0) : magnitude.toFixed(1)}%`;
}

function formatChange(change: number) {
  return `${change < 0 ? "−" : "+"}${formatChangeMagnitude(change)}`;
}

function formatSharePoints(deltaShare: number, t: UsageTranslate) {
  return t("sharePointsDelta", {
    sign: deltaShare < 0 ? "−" : "+",
    points: (Math.abs(deltaShare) * 100).toFixed(1),
  });
}

function TrendBadge({ direction, label, title }: { direction: TrendDirection; label: string; title?: string }) {
  const t = usageI18n.useT();
  if (direction === "none") return null;
  const icon = direction === "up" ? "ArrowUp" : direction === "down" ? "ArrowDown" : direction === "flat" ? "ArrowRight" : null;
  return (
    <span
      title={direction === "unknown" ? t("unpricedTooltip") : title}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium leading-4 tabular-nums ${direction === "up" || direction === "down" ? "text-foreground" : "text-muted-foreground"}`}
    >
      {icon && <Icon name={icon} className="size-3" aria-hidden="true" />}
      {label}
    </span>
  );
}

function trendBadgeLabel(series: Pick<TrendSeries, "direction" | "change">, t: UsageTranslate) {
  if (series.direction === "new") return t("trendNew");
  if (series.direction === "flat") return t("trendFlat");
  if (series.direction === "unknown") return t("unknown");
  return series.change === null ? "" : formatChange(series.change);
}

function TrendAmount({ series, metric }: { series: Pick<TrendSeries, "current" | "currentUnknown">; metric: TrendMetric }) {
  return metric === "cost" ? <PricedCost cost={series.current} unknown={series.currentUnknown} /> : <>{compact(series.current)}</>;
}

function trendSummary(series: TrendSeries, period: TrendPeriod, t: UsageTranslate) {
  switch (series.direction) {
    case "up": return t("trendUpSummary", { change: formatChangeMagnitude(series.change ?? 0), period });
    case "down": return t("trendDownSummary", { change: formatChangeMagnitude(series.change ?? 0), period });
    case "flat": return t("trendFlatSummary", { period });
    case "new": return t("trendNewSummary", { period });
    case "unknown": return t("trendUnknownSummary");
    default: return t("trendNoneSummary");
  }
}

function TrendPreviousAmount({ series, metric }: { series: Pick<TrendSeries, "previous" | "previousUnknown">; metric: TrendMetric }) {
  const t = usageI18n.useT();
  if (metric === "tokens") return <>{t("previouslyValue", { value: compact(series.previous) })}</>;
  return <>{t("previouslyPrefix")} <PricedCost cost={series.previous} unknown={series.previousUnknown} /></>;
}

function TrendCard({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col p-4 sm:p-5 ${CARD_CLASSES}`}>
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {detail && <div className="mt-0.5 text-[11px] text-muted-foreground/80">{detail}</div>}
      {children}
    </div>
  );
}

// Reserves the logo footprint even when no brand mark exists so row text stays aligned.
function TrendLogo({ id, name }: { id: string | null; name: string }) {
  return (
    <span className="flex size-[15px] shrink-0 items-center justify-center">
      <ProviderLogo id={id} name={name} size="sm" />
    </span>
  );
}

function lowerBoundTitle(series: Pick<TrendSeries, "currentUnknown" | "previousUnknown">, t: UsageTranslate) {
  return series.currentUnknown || series.previousUnknown ? t("unpricedTooltip") : undefined;
}

function TrendOverview({ series, period, metric }: { series: TrendSeries; period: TrendPeriod; metric: TrendMetric }) {
  const t = usageI18n.useT();
  return (
    <TrendCard title={metric === "cost" ? t("totalCostLastNDays", { period }) : t("totalTokensLastNDays", { period })}>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <div className="truncate text-2xl font-semibold leading-8 tracking-tight tabular-nums">
          <TrendAmount series={series} metric={metric} />
        </div>
        <TrendBadge direction={series.direction} label={trendBadgeLabel(series, t)} title={lowerBoundTitle(series, t)} />
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{trendSummary(series, period, t)}</div>
      <div className="mt-4 flex min-h-12 flex-1 flex-col justify-end">
        <TrendSparkline current={series.currentDaily} previous={series.previousDaily} color={FALLBACK_PROVIDER_COLORS[0]} className="h-full min-h-12" />
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-[11px] text-muted-foreground">
        <span className="tabular-nums">
          {metric === "cost" ? <PricedCost cost={series.dailyAverage} unknown={series.currentUnknown} /> : compact(series.dailyAverage)} {t("perDay")} · <TrendPreviousAmount series={series} metric={metric} />
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2 border-dashed border-muted-foreground/60" aria-hidden="true" />
          {t("previousNDays", { period })}
        </span>
      </div>
    </TrendCard>
  );
}

const TREND_LIST_ROWS = 5;

function TrendList({ title, items, metric, period, logoFor, bylineFor, compactView }: {
  title: string;
  items: TrendSeries[];
  metric: TrendMetric;
  period: TrendPeriod;
  logoFor: (series: TrendSeries) => string | null;
  bylineFor: (series: TrendSeries) => ReactNode;
  compactView: boolean;
}) {
  const t = usageI18n.useT();
  const visible = items.slice(0, TREND_LIST_ROWS);
  const hidden = items.length - visible.length;
  return (
    <TrendCard title={title} detail={t("lastVsBefore", { period })}>
      {visible.length === 0 ? (
        <div className="mt-3 text-sm text-muted-foreground">{t("noUsageInWindow")}</div>
      ) : (
        <ul className="mt-2">
          {visible.map((series) => {
            const logoId = logoFor(series);
            return (
              <li key={series.key} className="flex items-center gap-3 border-t border-border/60 py-2.5 first:border-t-0">
                <TrendLogo id={logoId} name={series.label} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium" title={series.label}>{series.label}</div>
                  <div className="truncate text-[11px] text-muted-foreground">{bylineFor(series)}</div>
                </div>
                {!compactView && series.current + series.previous > 0 && (
                  <div className="w-16 shrink-0">
                    <TrendSparkline current={series.currentDaily} previous={series.previousDaily} color={providerColor(logoId ?? series.key)} className="h-6" />
                  </div>
                )}
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="text-sm font-medium tabular-nums"><TrendAmount series={series} metric={metric} /></span>
                  <TrendBadge direction={series.direction} label={trendBadgeLabel(series, t)} title={lowerBoundTitle(series, t)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {hidden > 0 && <div className="mt-1 text-[11px] text-muted-foreground">{t("moreWithLessUsage", { count: hidden })}</div>}
    </TrendCard>
  );
}

function mixBadgeLabel(item: TrendMixShift, t: UsageTranslate) {
  if (item.direction === "new") return t("trendNew");
  if (item.direction === "flat") return t("trendFlat");
  if (item.direction === "unknown") return t("unknown");
  return formatSharePoints(item.deltaShare, t);
}

function TrendMix({ items, period, metric }: { items: TrendMixShift[]; period: TrendPeriod; metric: TrendMetric }) {
  const t = usageI18n.useT();
  return (
    <TrendCard
      title={t("modelPreference")}
      detail={metric === "cost" ? t("modelPreferenceDetailCost", { period }) : t("modelPreferenceDetailTokens", { period })}
    >
      {items.length === 0 ? (
        <div className="mt-3 text-sm text-muted-foreground">{t("noUsageInWindow")}</div>
      ) : (
        <ul className="mt-2">
          {items.map((item) => {
            const other = item.key === MIX_OTHER_KEY;
            const logoId = other ? null : modelLogoId(item.label) ?? item.providerId;
            const currentUnknown = isUnknownValue(item.current, item.currentUnknown);
            const smallerModelsLabel = item.otherCount === 1
              ? t("smallerModelSingular", { count: item.otherCount })
              : t("smallerModelPlural", { count: item.otherCount });
            return (
              <li key={item.key} className="border-t border-border/60 py-2.5 first:border-t-0">
                <div className="flex items-center gap-2.5">
                  <TrendLogo id={logoId} name={item.label} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium" title={other ? t("otherWithCount", { count: item.otherCount }) : item.label}>
                    {other ? t("otherWithCount", { count: item.otherCount }) : item.label}
                  </span>
                  <span className="shrink-0 text-sm tabular-nums" title={item.currentUnknown ? t("unpricedTooltip") : undefined}>
                    {currentUnknown ? t("unknown") : `${(item.currentShare * 100).toFixed(1)}%${item.currentUnknown ? "+" : ""}`}
                  </span>
                  <TrendBadge
                    direction={item.direction}
                    label={mixBadgeLabel(item, t)}
                    title={item.direction === "new" || item.direction === "unknown" ? undefined : t("wasShareBefore", { share: (item.previousShare * 100).toFixed(1), period })}
                  />
                </div>
                <div className="relative mt-2 h-1.5 overflow-visible rounded-full bg-muted">
                  <div
                    className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
                    style={{
                      width: `${item.currentShare * 100}%`,
                      minWidth: item.currentShare > 0 ? 3 : 0,
                      backgroundColor: other ? "var(--muted-foreground)" : providerColor(logoId ?? item.key),
                      opacity: other ? 0.5 : 1,
                    }}
                  />
                  {item.previousShare > 0 && (
                    <span
                      className="absolute -top-0.5 h-2.5 w-0.5 rounded-full bg-foreground/60"
                      style={{ left: `calc(${item.previousShare * 100}% - 1px)` }}
                      aria-hidden="true"
                    />
                  )}
                </div>
                <div className="mt-1.5 truncate text-[11px] text-muted-foreground">
                  {other
                    ? `${smallerModelsLabel} · ${item.agents.join(", ")}`
                    : [item.providerName, item.agents.join(", ")].filter(Boolean).join(" · ")}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </TrendCard>
  );
}

function UsageTrendsSection({ records, compactView, stackedView }: {
  records: UsageRecord[];
  compactView: boolean;
  stackedView: boolean;
}) {
  const t = usageI18n.useT();
  const [period, setPeriod] = useState<TrendPeriod>(7);
  const [metric, setMetric] = useState<TrendMetric>("tokens");
  const available = useMemo(() => hasTrendUsage(records), [records]);
  const trends = useMemo(() => buildUsageTrends(records, { period, metric }), [records, period, metric]);
  if (!available) return null;
  return (
    <section aria-label={t("usageTrendsAria")} className="min-w-0">
      <div className={compactView ? "space-y-2" : "flex flex-wrap items-center justify-between gap-x-4 gap-y-2"}>
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-semibold">{t("trends")}</h2>
          <p className="text-xs text-muted-foreground">{t("trendsSubtitle", { period })}</p>
        </div>
        <div className={`flex items-center gap-2 ${compactView ? "w-full" : "flex-wrap"}`}>
          <ToggleGroup
            value={period}
            onChange={setPeriod}
            label={t("trendPeriodAria")}
            fill={compactView}
            options={[{ value: 7, label: t("nDays", { days: 7 }) }, { value: 30, label: t("nDays", { days: 30 }) }]}
          />
          <ToggleGroup
            value={metric}
            onChange={setMetric}
            label={t("trendValueAria")}
            fill={compactView}
            options={[{ value: "tokens", label: t("tokens") }, { value: "cost", label: t("cost") }]}
          />
        </div>
      </div>
      {trends.total.direction === "none" ? (
        <div className={`mt-3 p-4 text-sm text-muted-foreground sm:p-5 ${CARD_CLASSES}`}>
          {metric === "cost"
            ? t("noTrendCostWindow", { days: period * 2 })
            : t("noTrendUsageWindow", { days: period * 2 })}
          {period === 7 ? ` ${t("switchTo30DaysHint")}` : ""}
        </div>
      ) : (
      <div className={`mt-3 grid gap-3 sm:gap-4 ${stackedView ? "" : "grid-cols-2"}`}>
        <TrendOverview series={trends.total} period={period} metric={metric} />
        <TrendMix items={trends.mix} period={period} metric={metric} />
        <TrendList
          title={t("byAgent")}
          items={trends.agents}
          metric={metric}
          period={period}
          compactView={compactView}
          logoFor={(series) => series.agentId}
          bylineFor={(series) => <TrendPreviousAmount series={series} metric={metric} />}
        />
        <TrendList
          title={t("byModel")}
          items={trends.models}
          metric={metric}
          period={period}
          compactView={compactView}
          logoFor={(series) => modelLogoId(series.label) ?? series.providerId}
          bylineFor={(series) => [series.providerName, series.agents.join(", ")].filter(Boolean).join(" · ")}
        />
      </div>
      )}
    </section>
  );
}

function ProviderShareRow({
  item,
  mode,
  total,
  range,
}: {
  item: ChartSeries & { cacheRate?: CacheHitRateGroup };
  mode: MetricMode;
  total: number;
  range: Range;
}) {
  const t = usageI18n.useT();
  const value = mode === "cost" ? item.cost : item.tokens;
  const share = total > 0 ? (value / total) * 100 : 0;
  const identity = <><ProviderLogo id={item.id.startsWith("model:") ? modelLogoId(item.name) : item.id} name={item.name} size="md" /><span className="truncate">{item.name}</span></>;
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-4 text-sm">
        {item.models.length ? <AgentModelTooltip series={item} metric={mode} periodDays={range} formatValue={mode === "cost" ? money : compact}>
          <button type="button" className="flex min-w-0 items-center gap-2.5 rounded text-left font-medium outline-none focus-visible:ring-1 focus-visible:ring-ring" aria-label={t("agentModelUsageSummaryAria", { name: item.name })}>
            {identity}
          </button>
        </AgentModelTooltip> : <span className="flex min-w-0 items-center gap-2.5 font-medium">{identity}</span>}
        <span className="shrink-0 tabular-nums">
          {mode === "cost"
            ? <PricedCost cost={item.cost} unknown={item.unknown} />
            : <>{compact(item.tokens)}<span className="font-normal text-muted-foreground"> {t("tokensSuffix")}</span></>}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{
            width: `${share}%`,
            minWidth: value > 0 ? 3 : 0,
            backgroundColor: providerColor(item.id),
          }}
        />
      </div>
      <div className="mt-2 text-xs text-muted-foreground">
        {mode === "cost"
          ? <>{t("ofCost", { percent: percentage(item.cost, total) })} · {t("tokensUnit", { count: compact(item.tokens) })}{item.cacheRate && <> · <CacheRateValue item={item.cacheRate} /> {t("cacheHitSuffix")}</>}</>
          : item.unknown && item.cost === 0
            ? <>{t("ofTokens", { percent: percentage(item.tokens, total) })} · <span title={t("unpricedTooltip")}>{t("costUnknown")}</span>{item.cacheRate && <> · <CacheRateValue item={item.cacheRate} /> {t("cacheHitSuffix")}</>}</>
            : <>{t("ofTokens", { percent: percentage(item.tokens, total) })} · <PricedCost cost={item.cost} unknown={item.unknown} />{item.cacheRate && <> · <CacheRateValue item={item.cacheRate} /> {t("cacheHitSuffix")}</>}</>}
      </div>
    </div>
  );
}

function CacheRateValue({ item }: { item: CacheHitRateGroup }) {
  const t = usageI18n.useT();
  return (
    <span
      className="font-medium tabular-nums"
      title={item.rate === null ? t("cacheRateUnknownTitle") : t("cacheRateFormulaTitle")}
    >
      {item.rate === null ? t("unknown") : `${(item.rate * 100).toFixed(1)}%`}
    </span>
  );
}

function RowBadge({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">{children}</span>;
}

function ChartLegend({ providers, mode, range }: { providers: ChartSeries[]; mode: MetricMode; range: Range }) {
  const t = usageI18n.useT();
  if (providers.length === 0) return null;
  return <div aria-label={t("chartSeriesAria")} className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
    {providers.map(item => {
      const label = <>{item.id.startsWith("model:") ? <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: providerColor(item.id) }} /> : <ProviderLogo id={item.id} name={item.name} size="sm" />}{item.name}</>;
      if (!item.models.length) return <span key={item.id} className="flex items-center gap-1.5 whitespace-nowrap">{label}</span>;
      return <AgentModelTooltip key={item.id} series={item} metric={mode} periodDays={range} formatValue={mode === "cost" ? money : compact}>
        <button type="button" className="flex items-center gap-1.5 whitespace-nowrap rounded px-1 py-0.5 outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring" aria-label={t("agentModelUsageAria", { name: item.name })}>{label}</button>
      </AgentModelTooltip>;
    })}
  </div>;
}

const CARD_CLASSES = "rounded-xl border border-border/70 bg-muted/[0.08]";

// A project row names its dominant agent by the active metric and folds the
// rest into `+N`, which lists them with their own value on hover or focus.
function AgentCell({
  agentId,
  agent,
  others,
  mode,
  showLogo = true,
}: {
  agentId: string;
  agent: string;
  others?: Array<{ id: string; name: string; cost: number; tokens: number; unknown?: boolean }>;
  mode: MetricMode;
  showLogo?: boolean;
}) {
  const t = usageI18n.useT();
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-2 text-muted-foreground">
      {showLogo && <ProviderLogo id={agentId} name={agent} size="sm" />}
      <span className="truncate">{agent}</span>
      {others && others.length > 0 && (
        <TooltipProvider>
          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={others.length === 1
                  ? t("moreAgentsSingularAria", { count: others.length })
                  : t("moreAgentsPluralAria", { count: others.length })}
                className="shrink-0 rounded border border-border/60 bg-muted/40 px-1 py-0.5 text-[10px] font-medium leading-none tabular-nums text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                +{others.length}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <div className="font-medium text-foreground/90">{t("alsoUsedHere")}</div>
              <div className="mt-1 space-y-0.5">
                {others.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <ProviderLogo id={item.id} name={item.name} size="sm" />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{mode === "cost" ? <PricedCost cost={item.cost} unknown={item.unknown} /> : t("tokensUnit", { count: compact(item.tokens) })}</span>
                  </div>
                ))}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </span>
  );
}

function LimitBadge({ children, title, tone = "muted", dot = false }: {
  children: ReactNode;
  title?: string;
  tone?: "muted" | "danger";
  dot?: boolean;
}) {
  return (
    <span
      className={`inline-flex h-5 min-w-0 max-w-full items-center gap-1 rounded-md border px-1.5 text-[11px] leading-none ${tone === "danger"
        ? "border-destructive/30 bg-destructive/10 text-destructive"
        : "border-border/50 bg-muted/40 text-muted-foreground"}`}
      title={title}
    >
      {dot && <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true" />}
      <span className="truncate">{children}</span>
    </span>
  );
}

function LimitNotice({ notice, account }: { notice: LimitCardNotice; account: string }) {
  const { locale, t } = usageI18n.useI18n();
  return (
    <Dialog>
      <div className="mt-3 flex items-start gap-2 border-t border-border/50 pt-3">
        <Icon name="AlertCircle" className="mt-1 size-3.5 shrink-0 text-destructive" aria-hidden="true" />
        <div className="min-w-0 flex-1 py-0.5 text-xs leading-4">
          <p className="text-foreground/80 [overflow-wrap:anywhere]">{notice.title}</p>
          {notice.stale && <p className="mt-0.5 text-muted-foreground">{notice.stale.label}</p>}
        </div>
        <DialogTrigger asChild>
          <button type="button" className="-mr-1 shrink-0 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t("viewErrorDetailsAria", { account })}>
            {t("details")}
          </button>
        </DialogTrigger>
      </div>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{notice.title}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{account}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm leading-5 text-muted-foreground">
          {notice.details.map((line, index) => (
            <p key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{line}</p>
          ))}
          {notice.stale?.at && <p>{t("lastUpdatedAt", { time: new Date(notice.stale.at).toLocaleString(locale) })}</p>}
        </div>
        <div className="flex justify-end">
          <DialogClose asChild><Button size="sm" variant="outline">{t("close")}</Button></DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ProviderLimits({
  limits,
  contentWidth,
  loading,
  error,
  stale,
  onResetOpen,
}: {
  limits: ProviderLimitData;
  contentWidth: number;
  loading: boolean;
  error: string | null;
  stale: boolean;
  onResetOpen: (limit: UnifiedProviderLimit) => void;
}) {
  const { locale, t } = usageI18n.useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const showMachineTags = limits.some((limit) => limit.machines.length > 1)
    || new Set(limits.flatMap((limit) => limit.machines.map((machine) => machine.machineId))).size > 1;
  const availableColumns = contentWidth >= 1120 ? 3 : contentWidth >= 760 ? 2 : 1;
  const columnCount = Math.max(1, Math.min(availableColumns, limits.length || 1));

  return (
    <section className="min-w-0" aria-labelledby="provider-limits-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="provider-limits-title" className="text-sm font-medium">{t("usageLimits")}</h2>
        <span className="text-xs text-muted-foreground">{t("currentPlanWindows")}</span>
      </div>
      {error && (
        <p className="mt-2 text-xs text-destructive [overflow-wrap:anywhere]" role="alert">{maskEmailAddresses(error)}</p>
      )}
      {loading && limits.length === 0 ? (
        <ProviderLimitsSkeleton columns={availableColumns} />
      ) : limits.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">{t("noUsageLimitsAvailable")}</p>
      ) : (
        <div
          className="mt-3 grid items-start gap-3"
          style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 480px))` }}
        >
          {limits.map((limit) => {
            const accountLabel = limitAccountLabel(limit);
            const notice = limitCardNotice(limit, now, stale, locale);
            const statusTag = limitStatusTag(limit, locale);
            const machineTags = showMachineTags ? limit.machines : [];
            const resetOffer = !stale && limit.resetCredits ? resetCreditExpiry(limit.resetCredits, now, locale) : null;
            const resetAction = stale ? null : providerResetAction(limit, now, locale);
            const noticeAccount = accountLabel || maskEmailAddresses(limit.machines.map((machine) => machine.machineName).join(", "));
            return (
              <div
                key={limit.id}
                className="min-w-0 rounded-lg border border-border/60 bg-muted/20 p-4"
                data-limit-card={limit.id}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <ProviderLogo id={limit.providerId} name={limit.providerName} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{limit.providerName}</span>
                  {limit.planLabel && (
                    <span className="flex max-w-[45%] shrink-0">
                      <LimitBadge title={maskEmailAddresses(limit.planLabel)}>{maskEmailAddresses(limit.planLabel)}</LimitBadge>
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  {accountLabel ? (
                    <p className="pt-1 text-xs leading-4 text-muted-foreground [overflow-wrap:anywhere]">{accountLabel}</p>
                  ) : null}
                </div>
                <div className="min-w-0">
                  {(limit.poolAccount || machineTags.length > 0 || statusTag) && (
                    <div className="flex flex-wrap gap-1 pt-2">
                      {limit.poolAccount && <LimitBadge title={t("sharedAcrossMachines")}>{t("accountPooler")}</LimitBadge>}
                      {machineTags.map((machine) => (
                        <LimitBadge
                          key={machine.machineId}
                          dot={machine.status === "error" || Boolean(machine.error)}
                          title={maskEmailAddresses(machine.error ? `${machine.machineName}: ${machine.error}` : machine.machineName)}
                        >
                          {maskEmailAddresses(machine.machineName)}
                        </LimitBadge>
                      ))}
                      {statusTag && <LimitBadge tone={statusTag.tone}>{statusTag.label}</LimitBadge>}
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  {limit.windows.length > 0 && (
                    <div className={`space-y-3 pt-4 ${limit.poolAccount?.status === "disabled" || (notice?.stale && !notice.stale.partial) ? "opacity-60" : ""}`}>
                      {limit.windows.map((window, index) => {
                        const windowLabel = localizeWindowLabel(window.label, locale);
                        const reset = formatLimitReset(window.resetsAt, now, locale);
                        const usedPercent = clampPercent(window.usedPercent);
                        return (
                          <div key={`${window.label}:${index}`}>
                            <div className="flex items-center justify-between gap-3 text-xs leading-4">
                              <span className="truncate text-muted-foreground" title={window.resetsAt ? new Date(window.resetsAt).toLocaleString(locale) : undefined}>{windowLabel}{reset ? ` · ${reset}` : ""}</span>
                              <span className="shrink-0 tabular-nums text-foreground/80">{formatLimitValue(window, locale)}</span>
                            </div>
                            <div
                              className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
                              role="progressbar"
                              aria-label={maskEmailAddresses(`${limit.providerName} ${accountLabel || limit.planLabel || limit.machines.map((machine) => machine.machineName).join(", ")} ${windowLabel}`)}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.round(usedPercent)}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${usedPercent}%`,
                                  backgroundColor: usedPercent >= 90 ? "var(--destructive)" : providerColor(limit.providerId),
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {limit.windows.length === 0 && limit.poolAccount && !limit.error && (
                    <p className="pt-4 text-xs leading-4 text-muted-foreground">{localizePoolMessage(limit.poolAccount.emptyMessage, locale)}</p>
                  )}
                </div>
                {notice && <LimitNotice notice={notice} account={`${limit.providerName}${noticeAccount ? ` · ${noticeAccount}` : ""}`} />}
                <div className="min-w-0">
                  {(resetOffer || resetAction) && (
                    <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs leading-4 ${notice ? "mt-3" : "mt-4 border-t border-border/50 pt-3"}`}>
                      {resetOffer && (
                        <span className="min-w-0">
                          <span className="text-foreground/90">
                            {resetOffer.count === 1
                              ? t("resetsAvailableSingular", { count: resetOffer.count })
                              : t("resetsAvailablePlural", { count: resetOffer.count })}
                          </span>
                          <span className="text-muted-foreground" title={resetOffer.expiresAt ? new Date(resetOffer.expiresAt).toLocaleString(locale) : undefined}>
                            {" · "}{resetOffer.label}
                          </span>
                        </span>
                      )}
                      {resetAction && (
                        <Button asChild size="sm" variant="outline" className="ml-auto h-8 shrink-0 gap-1.5 px-2.5 text-xs">
                          <a href={resetAction.href} target="_blank" rel="noopener noreferrer" onClick={() => onResetOpen(limit)}
                            aria-label={accountLabel
                              ? t("resetActionWithAccountAria", { action: resetAction.label, provider: limit.providerName, account: accountLabel })
                              : t("resetActionAria", { action: resetAction.label, provider: limit.providerName })}>
                            {resetAction.label}<Icon name="ExternalLink" className="size-3" aria-hidden="true" />
                          </a>
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
function UsageLimitsToggle({ compact = false }: { compact?: boolean }) {
  const t = usageI18n.useT();
  const toolbar = useUsageToolbar();

  return (
    <label className="inline-flex h-8 cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-1.5 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/40 hover:text-foreground">
      <Checkbox
        checked={toolbar.showUsageLimits}
        onCheckedChange={(checked) => rememberShowUsageLimits(checked === true)}
        aria-label={t("viewUsageLimits")}
      />
      <span>{compact ? t("viewLimitsCompact") : t("viewUsageLimits")}</span>
    </label>
  );
}

function UsageToolbarControls({ placement }: { placement: "header" | "body" }) {
  const t = usageI18n.useT();
  const toolbar = useUsageToolbar();
  const inBody = placement === "body";
  const selectedMachineLabel = toolbar.machine === "all"
    ? t("allMachines")
    : toolbar.machines.find((item) => item.id === toolbar.machine)?.name;

  const rangeSelect = (
    <div className={`min-w-0 ${inBody ? "w-full" : "w-[132px]"}`}>
      <MachineFilter
        value={String(toolbar.range)}
        onChange={(value) => updateUsageToolbar({ range: Number(value) as Range })}
        ariaLabel={t("usageDurationAria")}
        contentWidth={148}
        fill
        triggerLabel={t("lastNDays", { days: toolbar.range })}
        options={usageRanges.map((value) => ({ value: String(value), label: t("lastNDays", { days: value }) }))}
      />
    </div>
  );
  const machineSelect = (
    <div className={`min-w-0 ${inBody ? "w-full" : "w-[200px]"}`}>
      <MachineFilter
        value={toolbar.machine}
        onChange={(machine) => updateUsageToolbar({ machine })}
        ariaLabel={t("filterByMachineAria")}
        contentWidth={240}
        fill
        triggerLabel={selectedMachineLabel}
        options={[{ value: "all", label: t("allMachines") }, ...toolbar.machines.map((item) => ({ value: item.id, label: item.name }))]}
      />
    </div>
  );
  if (!inBody) {
    return (
      <div className="flex min-w-0 flex-nowrap items-center gap-2">
        <div className="shrink-0"><UsageLimitsToggle /></div>
        <div className="shrink-0">{rangeSelect}</div>
        <div className="shrink-0">{machineSelect}</div>
        <div className="shrink-0"><UsageSyncButton /></div>
      </div>
    );
  }
  return (
    <section aria-label={t("usageFiltersAria")} className="min-w-0">
      <div className="grid min-w-0 grid-cols-[minmax(112px,0.72fr)_minmax(0,1.28fr)] gap-2">
        {rangeSelect}
        {machineSelect}
      </div>
    </section>
  );
}

function UsageSyncButton() {
  const { locale, t } = usageI18n.useI18n();
  const toolbar = useUsageToolbar();

  return (
    <button
      type="button"
      onClick={() => usageToolbarSync?.()}
      disabled={toolbar.syncing || !usageToolbarSync}
      aria-label={t("syncUsageNow")}
      title={toolbar.lastSyncedAt ? t("lastSyncedAt", { time: new Date(toolbar.lastSyncedAt).toLocaleString(locale) }) : t("syncUsageNow")}
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border/70 text-muted-foreground transition-[background-color,color,transform] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-[0.96] disabled:cursor-wait disabled:opacity-50"
    >
      <Icon name="RotateCcw" className={`size-4 ${toolbar.syncing ? "animate-spin" : ""}`} aria-hidden="true" />
    </button>
  );
}

function UsageHeaderControls() {
  const compactHeader = useMediaQuery("(max-width: 1023px)");

  useEffect(() => {
    try {
      updateUsageToolbar({ showUsageLimits: window.localStorage.getItem(SHOW_USAGE_LIMITS_STORAGE_KEY) === "true" });
    } catch {
      // Keep the default unchecked state when storage is unavailable.
    }
  }, []);

  if (compactHeader) {
    return (
      <div className="flex items-center gap-1">
        <UsageLimitsToggle compact />
        <UsageSyncButton />
      </div>
    );
  }
  return <UsageToolbarControls placement="header" />;
}

function UsageResponsiveControls() {
  const compactHeader = useMediaQuery("(max-width: 1023px)");
  if (!compactHeader) return null;
  return <UsageToolbarControls placement="body" />;
}

function UsageDashboard() {
  const { locale, t } = usageI18n.useI18n();
  const rpc = useRpc<typeof rpcContract>();
  const realtimeState = useRealtimeConnectionState();
  const hasConnected = useRef(false);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [providerLimits, setProviderLimits] = useState<ProviderLimitData>([]);
  const [providerLimitsError, setProviderLimitsError] = useState<string | null>(null);
  const [providerLimitsLoading, setProviderLimitsLoading] = useState(false);
  const [providerLimitsStale, setProviderLimitsStale] = useState(false);
  const providerLimitsRequestId = useRef(0);
  // Set when a reset page opens; null pool id means only local limits apply.
  const refreshAfterReset = useRef<{ poolAccountId: string | null } | null>(null);
  const { range, machine, showUsageLimits } = useUsageToolbar();
  const [chartGroup, setChartGroup] = useState<DimensionMode>("agent");
  const [chartScale, setChartScale] = useState<ChartScale>("usage");
  const [chartMode, setChartMode] = useState<MetricMode>("tokens");
  const [breakdownSort, setBreakdownSort] = useState<UsageSort>({ metric: "tokens", direction: "descending" });
  const [breakdownMode, setBreakdownMode] = useState<BreakdownMode>("model");
  const [cacheHitRateMode, setCacheHitRateMode] = useState<CacheHitRateMode>("agent");
  const [mobileSection, setMobileSection] = useState<"chart" | "breakdown">("chart");
  const [cacheHitRatePage, setCacheHitRatePage] = useState(1);
  const [breakdownPage, setBreakdownPage] = useState(1);
  const [breakdownHover, setBreakdownHover] = useState<string | null>(null);
  const [syncRequested, setSyncRequested] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const [contentWidth, setContentWidth] = useState(0);
  const compactView = contentWidth < 640;
  const stackedView = contentWidth < 900;
  const syncing = syncRequested || (data ? isUsageSyncInProgress(data.sync) : false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const nextData = await rpc.call("dashboard");
      setData(nextData);
      if (!isUsageSyncInProgress(nextData.sync)) setSyncRequested(false);
    } catch (reason) {
      setSyncRequested(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [rpc]);

  const loadProviderLimits = useCallback(async (refreshPoolAccountId?: string | null) => {
    const requestId = ++providerLimitsRequestId.current;
    setProviderLimitsLoading(true);
    setProviderLimitsError(null);
    try {
      const nextLimits = await rpc.call("providerLimits", refreshPoolAccountId ? { refreshPoolAccountId } : null);
      if (providerLimitsRequestId.current !== requestId) return;
      setProviderLimits(nextLimits.limits);
      setProviderLimitsStale(false);
      // An unconfirmed pool refresh comes back as an error card; try again on the next return.
      if (refreshPoolAccountId && !refreshAfterReset.current && nextLimits.limits.some((limit) =>
        limit.poolAccount?.id === refreshPoolAccountId && limit.status === "error")) {
        refreshAfterReset.current = { poolAccountId: refreshPoolAccountId };
      }
      setProviderLimitsError(nextLimits.accountPoolError);
    } catch (reason) {
      if (providerLimitsRequestId.current !== requestId) return;
      setProviderLimitsStale(true);
      // Retry the reset refresh on the next return unless another reset replaced it.
      if (refreshPoolAccountId && !refreshAfterReset.current) refreshAfterReset.current = { poolAccountId: refreshPoolAccountId };
      setProviderLimitsError(usageI18n.t("couldNotRefreshUsageLimits", { error: reason instanceof Error ? reason.message : String(reason) }));
    } finally {
      if (providerLimitsRequestId.current === requestId) setProviderLimitsLoading(false);
    }
  }, [rpc]);

  useEffect(() => {
    const refresh = () => {
      const target = refreshAfterReset.current;
      if (!showUsageLimits || !target || document.visibilityState !== "visible") return;
      refreshAfterReset.current = null;
      void loadProviderLimits(target.poolAccountId);
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [loadProviderLimits, showUsageLimits]);

  const sync = useCallback(() => {
    setSyncRequested(true);
    setError(null);
    void rpc.call("sync")
      .then(() => load())
      .catch((reason) => {
        setSyncRequested(false);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
  }, [load, rpc]);

  useEffect(() => {
    usageToolbarSync = sync;
    return () => {
      if (usageToolbarSync === sync) usageToolbarSync = null;
    };
  }, [sync]);

  useEffect(() => {
    updateUsageToolbar({
      machines: data?.machines ?? [],
      lastSyncedAt: data?.lastSyncedAt ?? null,
      syncing,
    });
  }, [data, syncing]);

  useEffect(() => {
    if (machine !== "all" && data && !data.machines.some((item) => item.id === machine)) {
      updateUsageToolbar({ machine: "all" });
    }
  }, [data, machine]);

  useEffect(() => {
    if (!showUsageLimits) {
      providerLimitsRequestId.current += 1;
      setProviderLimitsLoading(false);
      return;
    }
    void loadProviderLimits();
  }, [loadProviderLimits, showUsageLimits]);

  useEffect(() => { void load(); }, [load]);
  useRealtime("usage-updated", () => {
    void load();
    if (showUsageLimits) void loadProviderLimits();
  });
  useEffect(() => {
    if (realtimeState !== "connected") return;
    if (hasConnected.current) {
      void load();
      if (showUsageLimits) void loadProviderLimits();
    } else hasConnected.current = true;
  }, [load, loadProviderLimits, realtimeState, showUsageLimits]);

  useEffect(() => {
    if (!data || !shouldPollUsage(data.sync)) return;
    const timer = window.setTimeout(() => { void load(); }, 750);
    return () => window.clearTimeout(timer);
  }, [data, load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const days = rangeDays(range);
    // Bound both ends. Rows are bucketed in each host's local timezone, so a
    // host ahead of the viewer can emit a day beyond today; without the upper
    // bound those rows land in the headline totals while the chart -- which
    // only has buckets for `days` -- silently drops them.
    const [cutoffDay, latestDay] = [days[0], days[days.length - 1]];
    return data.records.filter((row) =>
      row.day >= cutoffDay && row.day <= latestDay
      && (machine === "all" || row.machineId === machine));
  }, [data, machine, range]);

  // Trends compare two equal windows ending today, so they read the full
  // retained history rather than the range-bounded rows.
  const trendRecords = useMemo(() => {
    if (!data) return [];
    return machine === "all" ? data.records : data.records.filter((row) => row.machineId === machine);
  }, [data, machine]);

  const totals = useMemo(() => rows.reduce((sum, row) => ({
    cost: sum.cost + row.costUsd,
    unknownTokens: sum.unknownTokens + row.unknownPricedTokens,
    processed: sum.processed + row.processedTokens,
    cached: sum.cached + row.cachedInputTokens,
    cacheWrites: sum.cacheWrites + row.cacheWriteTokens,
    cacheSavings: sum.cacheSavings + row.cacheSavingsUsd,
    uncached: sum.uncached + row.uncachedInputTokens,
    output: sum.output + row.outputTokens,
  }), { cost: 0, unknownTokens: 0, processed: 0, cached: 0, cacheWrites: 0, cacheSavings: 0, uncached: 0, output: 0 }), [rows]);

  const dailySeries = useMemo(() => {
    const days = rangeDays(range);
    const empty = () => new Map(days.map((day) => [day, 0]));
    const buckets = { cost: empty(), processed: empty(), cached: empty(), output: empty(), cacheSavings: empty() };
    for (const row of rows) {
      if (!buckets.cost.has(row.day)) continue;
      buckets.cost.set(row.day, buckets.cost.get(row.day)! + row.costUsd);
      buckets.processed.set(row.day, buckets.processed.get(row.day)! + row.processedTokens);
      buckets.cached.set(row.day, buckets.cached.get(row.day)! + row.cachedInputTokens);
      buckets.output.set(row.day, buckets.output.get(row.day)! + row.outputTokens);
      buckets.cacheSavings.set(row.day, buckets.cacheSavings.get(row.day)! + row.cacheSavingsUsd);
    }
    const toArray = (map: Map<string, number>) => days.map((day) => map.get(day) ?? 0);
    return {
      cost: toArray(buckets.cost),
      processed: toArray(buckets.processed),
      cached: toArray(buckets.cached),
      output: toArray(buckets.output),
      cacheSavings: toArray(buckets.cacheSavings),
    };
  }, [rows, range]);

  const modelCacheHitRates = useMemo(() => new Map(
    cacheHitRateGroups(rows, "model").map((item) => [`${item.agentId}\0${item.modelProviderId}\0${item.model}`, item]),
  ), [rows]);

  type BreakdownRow = {
    key: string; label: string; agent: string; agentId: string; provider: string; providerId: string;
    cost: number; tokens: number; unknown?: boolean; cacheRate?: CacheHitRateGroup;
    // Only project rows fold several agents into one badge; the folded ones are
    // listed here so the `+N` suffix can name them on hover.
    otherAgents?: Array<{ id: string; name: string; cost: number; tokens: number; unknown?: boolean }>;
  };
  // Chart share rows follow the chart metric; table sorting is independent.
  const byChartMetric = useCallback(
    (a: { cost: number; tokens: number }, b: { cost: number; tokens: number }) =>
      chartMode === "cost" ? b.cost - a.cost || b.tokens - a.tokens : b.tokens - a.tokens || b.cost - a.cost,
    [chartMode],
  );
  const byBreakdownMetric = useCallback(
    (a: { cost: number; tokens: number; unknown?: boolean }, b: { cost: number; tokens: number; unknown?: boolean }) =>
      compareUsage(a, b, { metric: breakdownSort.metric, direction: "descending" }),
    [breakdownSort.metric],
  );
  const sortBreakdown = (metric: MetricMode) => {
    setBreakdownSort((current) => nextUsageSort(current, metric));
    setBreakdownPage(1);
  };
  const modelBreakdown = useMemo(() => {
    const map = new Map<string, BreakdownRow>();
    for (const row of rows) {
      const key = `${row.agentId}:${row.modelProviderId}:${row.model}`;
      const current: BreakdownRow = map.get(key) ?? {
        key, label: row.model === "codex-unknown" ? t("unknown") : row.model,
        agent: row.agentName, agentId: row.agentId, provider: row.modelProviderName,
        providerId: row.modelProviderId, cost: 0, tokens: 0,
        cacheRate: modelCacheHitRates.get(`${row.agentId}\0${row.modelProviderId}\0${row.model}`),
      };
      current.unknown = current.unknown || row.pricingStatus === "unknown";
      current.cost += row.costUsd;
      current.tokens += row.processedTokens;
      map.set(key, current);
    }
    return [...map.values()];
  }, [rows, modelCacheHitRates, t]);

  // Projects can be worked on from several agents and providers, so a row keeps
  // the dominant one by the active metric for its badge instead of claiming a
  // single owner.
  const projectBreakdown = useMemo(() => {
    const map = new Map<string, BreakdownRow & { byAgent: Map<string, { name: string; cost: number; tokens: number; unknown?: boolean }> }>();
    for (const row of rows) {
      const current: BreakdownRow & { byAgent: Map<string, { name: string; cost: number; tokens: number; unknown?: boolean }> } = map.get(row.project) ?? {
        key: row.project, label: row.project, agent: row.agentName, agentId: row.agentId,
        provider: row.modelProviderName, providerId: row.modelProviderId, cost: 0, tokens: 0,
        byAgent: new Map<string, { name: string; cost: number; tokens: number; unknown?: boolean }>(),
      };
      current.unknown = current.unknown || row.pricingStatus === "unknown";
      current.cost += row.costUsd;
      current.tokens += row.processedTokens;
      const agent = current.byAgent.get(row.agentId) ?? { name: row.agentName, cost: 0, tokens: 0, unknown: false };
      agent.cost += row.costUsd;
      agent.tokens += row.processedTokens;
      agent.unknown = agent.unknown || row.pricingStatus === "unknown";
      current.byAgent.set(row.agentId, agent);
      map.set(row.project, current);
    }
    return [...map.values()].map((item) => {
      const ranked = [...item.byAgent.entries()]
        .map(([id, value]) => ({ id, ...value }))
        .sort(byBreakdownMetric);
      const [dominant, ...others] = ranked;
      return {
        ...item,
        agentId: dominant?.id ?? item.agentId,
        agent: dominant?.name ?? item.agent,
        otherAgents: others,
      };
    });
  }, [rows, byBreakdownMetric]);

  const dayBreakdown = useMemo(() => {
    const map = new Map<string, BreakdownRow>();
    for (const row of rows) {
      const current: BreakdownRow = map.get(row.day) ?? { key: row.day, label: formatDay(row.day, true, locale), agent: t("allAgents"), agentId: "all", provider: t("allProviders"), providerId: "all", cost: 0, tokens: 0 };
      current.unknown = current.unknown || row.pricingStatus === "unknown";
      current.cost += row.costUsd;
      current.tokens += row.processedTokens;
      map.set(row.day, current);
    }
    return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
  }, [rows, locale, t]);

  const days = useMemo(() => rangeDays(range), [range]);

  // Hooks must run before the early returns below, so the donut memo lives
  // here even though `breakdown` is only consumed after them.
  const breakdownRows = breakdownMode === "model" ? modelBreakdown
    : breakdownMode === "project" ? projectBreakdown
    : dayBreakdown;
  const breakdown = useMemo(
    () => [...breakdownRows].sort((a, b) => compareUsage(a, b, breakdownSort)),
    [breakdownRows, breakdownSort],
  );
  const breakdownDonut = useMemo(() => buildBreakdownDonut(breakdown, breakdownSort.metric), [breakdown, breakdownSort.metric]);
  const cacheHitRates = useMemo(() => cacheHitRateGroups(rows, cacheHitRateMode), [rows, cacheHitRateMode]);

  useEffect(() => setCacheHitRatePage(1), [cacheHitRateMode, machine, range]);
  useEffect(() => setBreakdownPage(1), [breakdownMode, machine, range]);

  useEffect(() => {
    const element = mainRef.current;
    if (!element || !data) return;
    const updateWidth = () => setContentWidth(element.clientWidth);
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, [data]);

  if (error && !data) {
    return <div className="flex h-full items-center justify-center p-8 text-sm text-destructive">{t("couldNotLoadUsage", { error })}</div>;
  }
  if (!data || shouldShowInitialUsageLoading(data.sync)) {
    return <UsageDashboardSkeleton />;
  }
  if (data.sync.phase === "error" && data.sync.completedAt === null) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md">
          <div className="text-sm font-medium">{t("usageCouldNotBeCollected")}</div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{data.sync.error ?? t("initialMachineScanFailed")}</p>
          <button
            type="button"
            onClick={sync}
            disabled={syncing}
            className="mt-4 inline-flex h-8 items-center justify-center gap-2 rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
          >
            <Icon name="RotateCcw" className={`size-4 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
            {t("tryAgain")}
          </button>
        </div>
      </div>
    );
  }

  const chartSeries = buildUsageChart(rows, days, chartGroup, chartMode);
  const activeProviders = chartSeries;
  const mergedCacheRates = new Map(cacheHitRateGroups(rows.map(row => {
    const group = chartAgent(row.agentId, row.agentName);
    return { ...row, agentId: group.id, agentName: group.name };
  }), "agent").map(item => [item.agentId, item]));
  const providerTotals = chartSeries.map(item => ({
    ...item,
    cacheRate: chartGroup === "agent" ? mergedCacheRates.get(item.id) : undefined,
  })).sort(byChartMetric);
  const metricTotal = chartMode === "cost" ? totals.cost : totals.processed;
  const visibleMachines = data.machines.filter((item) => machine === "all" || item.id === machine);
  const visibleSources = data.sources.filter((source) => machine === "all" || source.machineId === machine);
  const sourceIssueMessage = getSourceIssueMessage(visibleMachines, visibleSources, locale);
  const refreshError = usageRefreshError(data.sync, error);
  const dataWarning =
    refreshError
      ? {
          title: t("usageCouldNotBeRefreshed"),
          detail: `${data.lastSyncedAt ? t("showingLastAvailableDataFrom", { time: new Date(data.lastSyncedAt).toLocaleString(locale) }) : t("showingLastAvailableData")} ${refreshError}${sourceIssueMessage && rows.length > 0 ? ` ${sourceIssueMessage}` : ""}`,
        }
      : sourceIssueMessage && rows.length > 0
        ? { title: t("someUsageHistoryUnavailable"), detail: sourceIssueMessage }
        : null;
  const emptyView = getEmptyUsageView({
    machines: visibleMachines,
    sources: visibleSources,
    hasRecordsOutsideView: data.records.some((record) => machine === "all" || record.machineId === machine),
    locale,
  });
  const paginatedCacheHitRates = paginateItems(cacheHitRates, cacheHitRatePage, BREAKDOWN_PAGE_SIZE);
  const paginatedBreakdown = paginateItems(breakdown, breakdownPage, BREAKDOWN_PAGE_SIZE);
  const breakdownGroupLabel = breakdownMode === "model" ? t("modelsLower") : breakdownMode === "project" ? t("projectsLower") : t("daysLower");
  const donutBesideTable = contentWidth >= 1060;
  const activeDays = new Set(rows.map((row) => row.day)).size;
  const visibleProviderLimits = providerLimits.filter((limit) => isLimitVisibleOnMachine(limit, machine));
  const dailyChartHeading = chartMode === "cost"
    ? chartScale === "share" ? t("dailyCostShare") : t("dailyCostUsage")
    : chartScale === "share" ? t("dailyTokenShare") : t("dailyTokenUsage");
  const chartGroupAriaLabel = chartGroup === "agent" ? t("agents") : chartGroup === "model" ? t("models") : t("providers");
  const dailyChartAriaLabel = t("dailyMetricByGroupAria", {
    metric: chartMode === "cost" ? t("cost") : t("tokens"),
    group: chartGroupAriaLabel,
  });

  const metrics = [
    { key: "processed", label: t("processedTokens"), value: compact(totals.processed), detail: t("perActiveDay", { count: compact(totals.processed / Math.max(1, activeDays)) }), values: dailySeries.processed, color: FALLBACK_PROVIDER_COLORS[0] },
    { key: "cached", label: t("cachedInput"), value: compact(totals.cached), detail: t("hitRateAndWrites", { rate: percentage(totals.cached, totals.cached + totals.uncached + totals.cacheWrites), writes: compact(totals.cacheWrites) }), values: dailySeries.cached, color: FALLBACK_PROVIDER_COLORS[1] },
    { key: "output", label: t("output"), value: compact(totals.output), detail: t("includesReasoningTokens"), values: dailySeries.output, color: FALLBACK_PROVIDER_COLORS[2] },
    { key: "savings", label: t("cacheSavings"), value: money(totals.cacheSavings), detail: totals.cost > 0 ? t("timesRawTokenCost", { multiplier: (totals.cacheSavings / totals.cost).toFixed(1) }) : t("priceSheetVersion", { version: data.pricingVersion }), cost: totals.cacheSavings, values: dailySeries.cacheSavings, color: FALLBACK_PROVIDER_COLORS[3] },
  ];

  return (
    <div className="h-full overflow-y-auto bg-background">
      <main
        ref={mainRef}
        className="mx-auto flex min-h-full w-full max-w-[1440px] flex-col gap-4 px-4 py-3 sm:gap-5 sm:px-5 sm:py-5 md:px-6 lg:gap-8"
      >
        <UsageResponsiveControls />

        {showUsageLimits && (
          <ProviderLimits
            limits={visibleProviderLimits}
            contentWidth={contentWidth}
            loading={providerLimitsLoading}
            error={providerLimitsError}
            stale={providerLimitsStale}
            onResetOpen={(limit) => { refreshAfterReset.current = { poolAccountId: limit.poolAccount?.id ?? null }; }}
          />
        )}

        {rows.length === 0 ? (
          <>
          <div
            className="flex flex-1 flex-col items-center justify-center text-center"
            style={{ minHeight: 280, padding: "clamp(52px, 10vh, 80px) 24px" }}
          >
            <div className={`flex size-10 items-center justify-center rounded-full ${emptyView.kind === "error" ? "bg-destructive/10 text-destructive" : emptyView.kind === "offline" ? "bg-amber-500/10 text-amber-500" : "bg-muted text-muted-foreground"}`}>
              <Icon
                name={emptyView.kind === "offline" ? "Laptop" : emptyView.kind === "error" ? "AlertCircle" : emptyView.kind === "filtered" ? "Calendar" : "File"}
                className="size-5"
                aria-hidden="true"
              />
            </div>
            <div className="mt-4 text-sm font-medium">{emptyView.title}</div>
            <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">{emptyView.description}</p>
          </div>
          <UsageTrendsSection records={trendRecords} compactView={compactView} stackedView={stackedView} />
          </>
        ) : (
          <>
            {stackedView && (
              <div className={compactView ? "" : "flex flex-wrap items-center justify-between gap-3"}>
                <ToggleGroup
                  value={mobileSection}
                  onChange={setMobileSection}
                  label={t("dashboardSectionAria")}
                  fill={compactView}
                  options={[{ value: "chart", label: t("usageChart") }, { value: "breakdown", label: t("breakdown") }]}
                />
                {!compactView && mobileSection === "breakdown" && (
                  <div className="flex items-center gap-2">
                    <ToggleGroup
                      value={breakdownMode}
                      onChange={setBreakdownMode}
                      label={t("breakdownGroupingAria")}
                      options={[{ value: "model", label: t("model") }, { value: "project", label: t("project") }, { value: "day", label: t("day") }]}
                    />
                  </div>
                )}
              </div>
            )}

            {(!stackedView || mobileSection === "chart") && (
            <>
            <section
              className={`grid items-stretch ${stackedView ? "gap-4 sm:gap-5" : "gap-6 lg:gap-8"}`}
              style={stackedView ? undefined : { gridTemplateColumns: "minmax(330px, 0.92fr) minmax(0, 1.65fr)" }}
            >
              <div className={stackedView ? `flex min-w-0 flex-col p-4 sm:p-5 ${CARD_CLASSES}` : "relative flex min-w-0 flex-col"}>
                <div className={stackedView ? "flex min-w-0 flex-col" : "absolute inset-0 flex min-w-0 flex-col"}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">{t("rawTokenCost")}</span>
                    {dataWarning && (
                      <TooltipProvider>
                        <Tooltip delayDuration={150}>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label={t("usageDataWarningAria")}
                              className="inline-flex size-5 -my-1 items-center justify-center rounded text-amber-500/90 transition-[background-color,color,transform] duration-150 ease-out hover:bg-muted/50 hover:text-amber-500 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              <Icon name="Info" className="size-3.5" aria-hidden="true" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>
                            <div className="font-medium text-foreground/90">{dataWarning.title}</div>
                            <div className="mt-0.5 text-muted-foreground">{dataWarning.detail}</div>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </div>
                </div>
                <div
                  className="mt-2 font-semibold tracking-tight tabular-nums"
                  style={{
                    fontSize: compactView ? 36 : 42,
                    lineHeight: compactView ? "40px" : "46px",
                    letterSpacing: "-0.025em",
                  }}
                >
                  <CostValue value={totals.cost} />
                  *
                </div>
                <div className="mt-1 text-sm text-muted-foreground">{t("estimatedAtStandardApiRates")}</div>
                {!stackedView && (
                  <div className="mt-7 min-h-0 flex-1 space-y-6 overflow-y-auto pr-3">
                    {providerTotals.map((item) => (
                      <ProviderShareRow key={item.id} item={item} mode={chartMode} total={metricTotal} range={range} />
                    ))}
                  </div>
                )}

                {stackedView && (
                  <div className="mt-5 min-w-0 border-t border-border/60 pt-4">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                      <h2 className="mr-auto text-sm font-semibold">{dailyChartHeading}</h2>
                      <ToggleGroup value={chartGroup} onChange={setChartGroup} label={t("chartSeriesAria")} options={[{ value: "agent", label: t("agents") }, { value: "model", label: t("models") }, { value: "provider", label: t("providers") }]} />
                      <ToggleGroup value={chartScale} onChange={setChartScale} label={t("chartScaleAria")} options={[{ value: "usage", label: t("usage") }, { value: "share", label: t("sharePercent") }]} />
                      <ToggleGroup
                        value={chartMode}
                        onChange={setChartMode}
                        label={t("chartValueAria")}
                        options={[{ value: "cost", label: t("cost") }, { value: "tokens", label: t("tokens") }]}
                      />
                    </div>
                    <div className="mt-3">
                      <UsageAreaChart series={chartSeries} days={days} scale={chartScale} formatValue={chartMode === "cost" ? money : compact} formatAxisValue={chartMode === "cost" ? chartMoney : compact} colorFor={providerColor} label={dailyChartAriaLabel} compactView={compactView} />
                    </div>
                    <div className="mt-2">
                      <ChartLegend providers={activeProviders} mode={chartMode} range={range} />
                    </div>
                  </div>
                  )}
                </div>
              </div>

              {!stackedView && (
                <div className="flex min-w-0 flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <h2 className="mr-auto text-sm font-semibold">{dailyChartHeading}</h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <ToggleGroup
                        value={chartGroup}
                        onChange={setChartGroup}
                        label={t("chartSeriesAria")}
                        options={[{ value: "agent", label: t("agents") }, { value: "model", label: t("models") }, { value: "provider", label: t("providers") }]}
                      />
                      <ToggleGroup value={chartScale} onChange={setChartScale} label={t("chartScaleAria")} options={[{ value: "usage", label: t("usage") }, { value: "share", label: t("sharePercent") }]} />
                      <ToggleGroup
                        value={chartMode}
                        onChange={setChartMode}
                        label={t("chartValueAria")}
                        options={[{ value: "cost", label: t("cost") }, { value: "tokens", label: t("tokens") }]}
                      />
                    </div>
                  </div>
                  <div className="mt-4">
                    <UsageAreaChart series={chartSeries} days={days} scale={chartScale} formatValue={chartMode === "cost" ? money : compact} formatAxisValue={chartMode === "cost" ? chartMoney : compact} colorFor={providerColor} label={dailyChartAriaLabel} />
                  </div>
                  <div className="mt-2">
                    <ChartLegend providers={activeProviders} mode={chartMode} range={range} />
                  </div>
                </div>
              )}

              {stackedView && providerTotals.length > 0 && (
                <div>
                  <h2 className="mb-2.5 text-sm font-medium text-muted-foreground">{chartGroup === "agent" ? t("agents") : chartGroup === "model" ? t("models") : t("modelProviders")}</h2>
                  <div className={`overflow-hidden ${CARD_CLASSES}`}>
                    {providerTotals.map((item) => (
                      <div key={item.id} className="border-t border-border/60 px-4 py-3.5 first:border-t-0">
                        <ProviderShareRow item={item} mode={chartMode} total={metricTotal} range={range} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section>
              <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:snap-none sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0" style={{ gridTemplateColumns: `repeat(${metrics.length}, minmax(0, 1fr))` }}>
                {metrics.map((metric) => (
                  <StatCard
                    key={metric.key}
                    label={metric.label}
                    value={"cost" in metric && typeof metric.cost === "number" ? <CostValue value={metric.cost} /> : metric.value}
                    detail={metric.detail}
                    values={metric.values}
                    color={metric.color}
                  />
                ))}
              </div>
            </section>

            <section>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div>
                  <h2 className="text-sm font-semibold">{t("cacheHitRate")}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{t("cacheHitRateFormula")}</p>
                </div>
                <ToggleGroup
                  value={cacheHitRateMode}
                  onChange={setCacheHitRateMode}
                  label={t("cacheHitRateGroupingAria")}
                  options={[{ value: "agent", label: t("agent") }, { value: "model", label: t("model") }]}
                />
              </div>
              {compactView ? (
                <div className={`mt-3 overflow-hidden ${CARD_CLASSES}`}>
                  {paginatedCacheHitRates.items.map((item) => (
                    <div key={item.key} className="border-t border-border/60 px-3.5 py-3 first:border-t-0">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                          <ProviderLogo id={item.model ? modelLogoId(item.model) : item.agentId} name={item.model ? undefined : item.agentName} size="sm" />
                          <span className="truncate">{item.model ?? item.agentName}</span>
                        </span>
                        <CacheRateValue item={item} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {item.model && <RowBadge><ProviderLogo id={item.agentId} name={item.agentName} size="sm" />{item.agentName}</RowBadge>}
                        {item.model && item.modelProviderName && <RowBadge>{item.modelProviderName}</RowBadge>}
                        <RowBadge><span className="tabular-nums text-foreground/80">{compact(item.cachedInputTokens)}</span> {t("cachedBadge")}</RowBadge>
                        <RowBadge><span className="tabular-nums text-foreground/80">{compact(item.totalInputTokens)}</span> {t("inputBadge")}</RowBadge>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={`mt-3 overflow-x-auto ${CARD_CLASSES}`}>
                  <table className="w-full border-collapse text-sm" style={{ minWidth: cacheHitRateMode === "model" ? 680 : 560 }}>
                    <thead>
                      <tr className="border-b border-border bg-muted/20 text-xs text-muted-foreground">
                        <th className="px-4 py-2.5 text-left font-medium">{cacheHitRateMode === "model" ? t("model") : t("agent")}</th>
                        {cacheHitRateMode === "model" && <th className="px-4 py-2.5 text-left font-medium">{t("agent")}</th>}
                        <th className="px-4 py-2.5 text-right font-medium">{t("hitRate")}</th>
                        <th className="px-4 py-2.5 text-right font-medium">{t("cachedInput")}</th>
                        <th className="px-4 py-2.5 text-right font-medium">{t("inputTokens")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedCacheHitRates.items.map((item) => (
                        <tr key={item.key} className="border-b border-border/60 transition-colors duration-150 hover:bg-muted/20 last:border-0">
                          <td className="px-4 py-3 font-medium">
                            <span className="inline-flex min-w-0 items-center gap-2">
                              <ProviderLogo id={item.model ? modelLogoId(item.model) : item.agentId} name={item.model ? undefined : item.agentName} size="sm" />
                              <span className="truncate">{item.model ?? item.agentName}</span>
                            </span>
                          </td>
                          {cacheHitRateMode === "model" && (
                            <td className="px-4 py-3">
                              <AgentCell agentId={item.agentId} agent={item.agentName} mode="tokens" />
                              {item.modelProviderName && <div className="mt-0.5 text-xs text-muted-foreground">{item.modelProviderName}</div>}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right"><CacheRateValue item={item} /></td>
                          <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{compact(item.cachedInputTokens)}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{compact(item.totalInputTokens)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {cacheHitRates.length > BREAKDOWN_PAGE_SIZE && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs tabular-nums text-muted-foreground sm:justify-end">
                  <span>{t("paginationRange", { start: paginatedCacheHitRates.rangeStart, end: paginatedCacheHitRates.rangeEnd, total: paginatedCacheHitRates.totalItems })}</span>
                  <button type="button" aria-label={t("previousCacheHitRatePageAria")} title={t("previousPage")} disabled={!paginatedCacheHitRates.canPrevious} onClick={() => setCacheHitRatePage(paginatedCacheHitRates.page - 1)} className="inline-flex size-7 items-center justify-center rounded-md border border-border/70 transition-[background-color,color,transform] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40">
                    <Icon name="ChevronLeft" className="size-3.5" aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={t("nextCacheHitRatePageAria")} title={t("nextPage")} disabled={!paginatedCacheHitRates.canNext} onClick={() => setCacheHitRatePage(paginatedCacheHitRates.page + 1)} className="inline-flex size-7 items-center justify-center rounded-md border border-border/70 transition-[background-color,color,transform] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40">
                    <Icon name="ChevronRight" className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </section>

            <UsageTrendsSection records={trendRecords} compactView={compactView} stackedView={stackedView} />
            </>
            )}

            {(!stackedView || mobileSection === "breakdown") && (
            <section aria-label={t("usageBreakdownAria")}>
              {(!stackedView || compactView) && (
                <ToggleGroup
                  value={breakdownMode}
                  onChange={setBreakdownMode}
                  label={t("breakdownGroupingAria")}
                  fill={compactView}
                  options={[{ value: "model", label: t("model") }, { value: "project", label: t("project") }, { value: "day", label: t("day") }]}
                />
              )}

              {compactView ? (
                <div className="mt-2">
                  <div className={`mb-2 flex justify-center px-3.5 py-4 ${CARD_CLASSES}`}>
                    <BreakdownDonut donut={breakdownDonut} rows={breakdown} mode={breakdownSort.metric} groupLabel={breakdownGroupLabel} hoveredKey={breakdownHover} onHoverKey={setBreakdownHover} formatValue={breakdownSort.metric === "cost" ? (value) => <CostValue value={value} /> : (value) => compact(value)} />
                  </div>
                  <div className="mb-2 flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{t("sortBy")}</span>
                    <div className="flex items-center gap-3" role="group" aria-label={t("breakdownSortingAria")}>
                      <UsageSortButton metric="tokens" sort={breakdownSort} onSort={sortBreakdown} />
                      <UsageSortButton metric="cost" sort={breakdownSort} onSort={sortBreakdown} />
                    </div>
                  </div>
                  <ul className="space-y-2" aria-label={breakdownMode === "model" ? t("usageByModelAria") : breakdownMode === "project" ? t("usageByProjectAria") : t("usageByDayAria")}>
                    {paginatedBreakdown.items.map((row) => (
                      <li key={row.key} className={`min-w-0 px-3 py-3 transition-colors ${CARD_CLASSES} ${breakdownHover === row.key ? "bg-muted/30" : ""}`} onMouseEnter={() => setBreakdownHover(row.key)} onMouseLeave={() => setBreakdownHover(null)}>
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ backgroundColor: breakdownDonut.colorByKey.get(row.key) }} />
                          {breakdownMode === "model" && (
                            <span className="mt-0.5 shrink-0">
                              <ProviderLogo id={modelLogoId(row.label)} size="sm" />
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="break-words text-sm font-medium leading-5 [overflow-wrap:anywhere]" title={row.label}>
                              {row.label}
                            </div>
                            {breakdownMode !== "day" && (
                              <div className="mt-0.5 flex min-w-0 text-[11px] leading-4">
                                <AgentCell
                                  agentId={row.agentId}
                                  agent={row.agent}
                                  others={row.otherAgents}
                                  mode={breakdownSort.metric}
                                  showLogo={breakdownMode !== "model"}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                        {breakdownMode === "model" && row.cacheRate && (
                          <div className="mt-1.5 text-[11px] leading-4 text-muted-foreground"><CacheRateValue item={row.cacheRate} /> {t("cacheHitSuffix")}</div>
                        )}
                        <div className="mt-2.5 grid grid-cols-2 gap-3 border-t border-border/40 pt-2.5">
                          <BreakdownValue metric="tokens" row={row} totals={totals} compactView />
                          <div className="min-w-0 border-l border-border/40 pl-3 text-right">
                            <BreakdownValue metric="cost" row={row} totals={totals} compactView />
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className={`${stackedView ? "" : "mt-3"} ${CARD_CLASSES} ${donutBesideTable ? "flex items-stretch" : ""}`}>
                  <div className={`flex shrink-0 items-center justify-center px-5 py-4 ${donutBesideTable ? "border-r border-border/60" : "border-b border-border/60"}`}>
                    <BreakdownDonut donut={breakdownDonut} rows={breakdown} mode={breakdownSort.metric} groupLabel={breakdownGroupLabel} hoveredKey={breakdownHover} onHoverKey={setBreakdownHover} formatValue={breakdownSort.metric === "cost" ? (value) => <CostValue value={value} /> : (value) => compact(value)} />
                  </div>
                  <div className="min-w-0 flex-1 overflow-x-auto">
                  <table
                    className={`w-full border-collapse text-sm ${stackedView ? "table-fixed" : ""}`}
                    aria-label={t("usageBreakdownAria")}
                    style={stackedView ? undefined : { minWidth: breakdownMode === "day" ? 440 : breakdownMode === "model" ? 700 : 600 }}
                  >
                    {stackedView && (
                      <colgroup>
                        <col style={{ width: breakdownMode === "day" ? "40%" : breakdownMode === "model" ? "30%" : "35%" }} />
                        {breakdownMode !== "day" && <col style={{ width: breakdownMode === "model" ? "22%" : "25%" }} />}
                        {breakdownMode === "model" && <col style={{ width: "16%" }} />}
                        <col style={{ width: breakdownMode === "day" ? "30%" : breakdownMode === "model" ? "16%" : "20%" }} />
                        <col style={{ width: breakdownMode === "day" ? "30%" : breakdownMode === "model" ? "16%" : "20%" }} />
                      </colgroup>
                    )}
                    <thead>
                      <tr className="border-b border-border bg-muted/20 text-xs text-muted-foreground">
                        <th scope="col" className="px-4 py-2.5 text-left font-medium">
                          {breakdownMode === "model" ? t("model") : breakdownMode === "project" ? t("project") : t("day")}
                        </th>
                        {breakdownMode !== "day" && (
                          <th scope="col" className="px-4 py-2.5 text-left font-medium">{t("agent")}</th>
                        )}
                        {breakdownMode === "model" && (
                          <th scope="col" className="px-4 py-2.5 text-right font-medium">{t("cacheHitCol")}</th>
                        )}
                        {(["tokens", "cost"] as const).map((metric) => (
                          <th key={metric} scope="col" aria-sort={breakdownSort.metric === metric ? breakdownSort.direction : undefined} className="px-3 py-1 text-right font-medium">
                            <UsageSortButton metric={metric} sort={breakdownSort} onSort={sortBreakdown} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedBreakdown.items.map((row) => (
                        <tr key={row.key} className={`border-b border-border/60 transition-colors duration-150 hover:bg-muted/20 last:border-0 ${breakdownHover === row.key ? "bg-muted/20" : ""}`} onMouseEnter={() => setBreakdownHover(row.key)} onMouseLeave={() => setBreakdownHover(null)}>
                          <td className="px-4 py-3 font-medium">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: breakdownDonut.colorByKey.get(row.key) }} />
                              {breakdownMode === "model" ? (
                                <>
                                  <ProviderLogo id={modelLogoId(row.label)} size="sm" />
                                  <span className="truncate" title={`${row.label} · ${row.provider}`}>{row.label}</span>
                                </>
                              ) : (
                                <span className="truncate" title={row.label}>{row.label}</span>
                              )}
                            </span>
                          </td>
                          {breakdownMode !== "day" && (
                            <td className="px-4 py-3">
                              <AgentCell agentId={row.agentId} agent={row.agent} others={row.otherAgents} mode={breakdownSort.metric} />
                            </td>
                          )}
                          {breakdownMode === "model" && (
                            <td className="px-4 py-3 text-right">{row.cacheRate && <CacheRateValue item={row.cacheRate} />}</td>
                          )}
                          <td className="px-4 py-3 align-top text-right">
                            <BreakdownValue metric="tokens" row={row} totals={totals} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <BreakdownValue metric="cost" row={row} totals={totals} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}

               {breakdown.length > BREAKDOWN_PAGE_SIZE && (
                 <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs tabular-nums text-muted-foreground sm:justify-end">
                   <span>{t("paginationRange", { start: paginatedBreakdown.rangeStart, end: paginatedBreakdown.rangeEnd, total: paginatedBreakdown.totalItems })}</span>
                   <button
                     type="button"
                     aria-label={t("previousBreakdownPageAria")}
                     title={t("previousPage")}
                     disabled={!paginatedBreakdown.canPrevious}
                     onClick={() => setBreakdownPage(paginatedBreakdown.page - 1)}
                     className="inline-flex size-7 items-center justify-center rounded-md border border-border/70 transition-[background-color,color,transform] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40"
                   >
                     <Icon name="ChevronLeft" className="size-3.5" aria-hidden="true" />
                   </button>
                   <button
                     type="button"
                     aria-label={t("nextBreakdownPageAria")}
                     title={t("nextPage")}
                     disabled={!paginatedBreakdown.canNext}
                     onClick={() => setBreakdownPage(paginatedBreakdown.page + 1)}
                     className="inline-flex size-7 items-center justify-center rounded-md border border-border/70 transition-[background-color,color,transform] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40"
                   >
                     <Icon name="ChevronRight" className="size-3.5" aria-hidden="true" />
                   </button>
                 </div>
               )}
             </section>
             )}
           </>
         )}

        <footer className={`flex flex-col gap-2 pb-1 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4 ${rows.length > 0 ? "border-t border-border/70 pt-4" : "pt-2"}`}>
          {rows.length > 0 && <span className="min-w-0 flex-1 leading-5 sm:max-w-[60%]">{localizeServerNotice(data.notice, locale)} {t("footerPricingVersion", { version: data.pricingVersion })}</span>}
          <a
            href="https://github.com/MayankBansal12/bb-plugin-usage/issues"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1.5 font-medium transition-[background-color,color,transform] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-[0.97] sm:ml-auto sm:self-auto"
          >
            {t("reportIssueOrRequestFeature")}
            <Icon name="ExternalLink" className="size-3.5" aria-hidden="true" />
          </a>
        </footer>
      </main>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "usage",
    title: "Usage",
    icon: "ChartColumn",
    path: "usage",
    component: UsageDashboard,
    headerContent: UsageHeaderControls,
  });
});
