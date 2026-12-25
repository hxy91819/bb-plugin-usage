import { useSyncExternalStore } from "react";
import { USAGE_LOCALE_CATALOGS } from "./locales/index.js";

export const EN_USAGE_MESSAGES = {
  // Toolbar & header
  viewUsageLimits: "View usage limits",
  viewLimitsCompact: "View limits",
  allMachines: "All machines",
  usageDurationAria: "Usage duration",
  filterByMachineAria: "Filter usage by machine",
  lastNDays: "Last {days} days",
  usageFiltersAria: "Usage filters",
  syncUsageNow: "Sync usage now",
  lastSyncedAt: "Last synced {time}",

  // Raw token cost & hero chart
  rawTokenCost: "Raw token cost",
  estimatedAtStandardApiRates: "Estimated at standard API rates",
  ifBilledAtStandardApiRates: "If billed at standard API rates",
  usageDataWarningAria: "Usage data warning",
  dailyCostUsage: "Daily cost usage",
  dailyCostShare: "Daily cost share",
  dailyTokenUsage: "Daily token usage",
  dailyTokenShare: "Daily token share",
  dailyCost: "Daily cost",
  chartSeriesAria: "Chart series",
  chartScaleAria: "Chart scale",
  chartValueAria: "Chart value",
  agents: "Agents",
  models: "Models",
  providers: "Providers",
  modelProviders: "Model providers",
  usage: "Usage",
  sharePercent: "Share %",
  cost: "Cost",
  tokens: "Tokens",
  dailyMetricByGroupAria: "Daily {metric} by {group}",
  agentModelUsageSummaryAria: "{name} model usage summary",
  agentModelUsageAria: "{name} model usage",
  tokensUnit: "{count} tokens",
  tokensSuffix: "tokens",
  ofCost: "{percent} of cost",
  ofTokens: "{percent} of tokens",
  costUnknown: "cost unknown",
  cacheHitSuffix: "cache hit",
  unknown: "Unknown",
  unpricedTooltip: "Some usage has no recorded cost or known catalog rate; totals exclude that usage.",
  cacheRateUnknownTitle: "This agent does not report cache usage, or no input tokens were recorded.",
  cacheRateFormulaTitle: "Cache reads divided by cache reads, cache writes, and uncached input",

  // Metric cards
  processedTokens: "Processed tokens",
  perActiveDay: "{count} per active day",
  cachedInput: "Cached input",
  hitRateAndWrites: "{rate} hit rate · {writes} writes",
  output: "Output",
  includesReasoningTokens: "Includes reasoning tokens",
  cacheSavings: "Cache savings",
  timesRawTokenCost: "{multiplier}× the raw token cost",
  priceSheetVersion: "Price sheet {version}",

  // Cache hit rate section
  cacheHitRate: "Cache hit rate",
  cacheHitRateFormula: "Cache reads ÷ total input; cache creation counts as a miss.",
  cacheHitRateGroupingAria: "Cache hit rate grouping",
  agent: "Agent",
  model: "Model",
  hitRate: "Hit rate",
  inputTokens: "Input tokens",
  cachedBadge: "cached",
  inputBadge: "input",
  paginationRange: "{start}–{end} of {total}",
  previousCacheHitRatePageAria: "Previous cache hit rate page",
  nextCacheHitRatePageAria: "Next cache hit rate page",
  previousPage: "Previous page",
  nextPage: "Next page",

  // Trends section
  usageTrendsAria: "Usage trends",
  trends: "Trends",
  trendsSubtitle: "How usage and model choice moved over the last {period} days compared with the {period} days before.",
  trendPeriodAria: "Trend period",
  trendValueAria: "Trend value",
  nDays: "{days} days",
  noTrendCostWindow: "No priced cost in the last {days} days.",
  noTrendUsageWindow: "No usage in the last {days} days.",
  switchTo30DaysHint: "Switch to 30 days to compare older usage.",
  totalCostLastNDays: "Total cost · last {period} days",
  totalTokensLastNDays: "Total tokens · last {period} days",
  trendNew: "New",
  trendFlat: "Flat",
  trendUpSummary: "Up {change} from the {period} days before",
  trendDownSummary: "Down {change} from the {period} days before",
  trendFlatSummary: "About the same as the {period} days before",
  trendNewSummary: "No usage in the {period} days before",
  trendUnknownSummary: "No comparison: some usage in this window has no known price",
  trendNoneSummary: "No usage in either period",
  previouslyValue: "Previously {value}",
  previouslyPrefix: "Previously",
  perDay: "per day",
  previousNDays: "Previous {period} days",
  byAgent: "By agent",
  byModel: "By model",
  lastVsBefore: "Last {period} days vs. the {period} days before",
  noUsageInWindow: "No usage in this window.",
  moreWithLessUsage: "+{count} more with less usage",
  modelPreference: "Model preference",
  modelPreferenceDetailCost: "Share of cost in the last {period} days; the tick marks each model's share in the {period} days before",
  modelPreferenceDetailTokens: "Share of tokens in the last {period} days; the tick marks each model's share in the {period} days before",
  otherWithCount: "Other ({count})",
  otherLabel: "Other",
  wasShareBefore: "Was {share}% in the {period} days before",
  sharePointsDelta: "{sign}{points} pp",
  smallerModelSingular: "{count} smaller model",
  smallerModelPlural: "{count} smaller models",

  // Breakdown section & donut
  dashboardSectionAria: "Dashboard section",
  usageChart: "Usage chart",
  breakdown: "Breakdown",
  usageBreakdownAria: "Usage breakdown",
  breakdownGroupingAria: "Breakdown grouping",
  project: "Project",
  day: "Day",
  projectsLower: "projects",
  modelsLower: "models",
  daysLower: "days",
  allAgents: "All agents",
  allProviders: "All providers",
  sortBy: "Sort by",
  breakdownSortingAria: "Breakdown sorting",
  usageByModelAria: "Usage by model",
  usageByProjectAria: "Usage by project",
  usageByDayAria: "Usage by day",
  sortByMetricAria: "Sort by {metric}, {direction}",
  sortHighestFirst: "Sort highest first",
  sortLowestFirst: "Sort lowest first",
  sortedDirectionSr: "Sorted {direction}",
  ascending: "ascending",
  descending: "descending",
  shareOfPricedCostTitle: "Share of priced cost; usage with unknown pricing is excluded.",
  percentOfTotal: "{percent} of total",
  percentOfTokens: "{percent} of tokens",
  percentOfCost: "{percent} of cost",
  cacheHitCol: "Cache hit",
  moreAgentsSingularAria: "{count} more agent",
  moreAgentsPluralAria: "{count} more agents",
  alsoUsedHere: "Also used here",
  previousBreakdownPageAria: "Previous breakdown page",
  nextBreakdownPageAria: "Next breakdown page",
  donutShareAria: "Share of {metric} by {group}",
  donutCountGroup: "{count} {group}",
  donutUnpricedNote: "{count} {group} include unpriced usage; shares reflect known cost only",

  // Area chart & tooltips
  chartInspectAria: "{label}. Use left and right arrows to inspect daily usage.",
  plusUnpriced: " + unpriced",
  total: "Total",
  profiles: "Profiles",
  sharesExcludeUnpriced: "Shares exclude unpriced usage.",
  noUsage: "No usage",
  seriesModelsHeading: "{name} · Models",
  lastNDaysMetric: "Last {days} days · {metric}",

  // Skeletons & dialog
  loadingProviderLimitsAria: "Loading provider limits",
  loadingProviderLimitsSr: "Loading provider limits…",
  loadingUsageAllMachinesAria: "Loading usage from all machines",
  loadingUsageSr: "Loading usage…",
  close: "Close",

  // Provider limits
  usageLimits: "Usage limits",
  currentPlanWindows: "Current plan windows",
  noUsageLimitsAvailable: "No usage limits are available from connected machines or Account Pooler.",
  accountPooler: "Account Pooler",
  sharedAcrossMachines: "Shared across machines",
  viewErrorDetailsAria: "View error details for {account}",
  details: "Details",
  lastUpdatedAt: "Last updated {time}",
  resetsAvailableSingular: "{count} reset available",
  resetsAvailablePlural: "{count} resets available",
  resetActionAria: "{action} for {provider}, opens the provider’s usage page",
  resetActionWithAccountAria: "{action} for {provider} ({account}), opens the provider’s usage page",
  couldNotRefreshUsageLimits: "Couldn’t refresh usage limits: {error}",
  couldNotRefreshUsageLimitsPeriod: "Couldn’t refresh usage limits.",
  couldNotRefreshLimits: "Couldn’t refresh limits",
  couldNotLoadLimits: "Couldn’t load limits",
  authFailed: "Authentication failed",
  authFailedInAccountPooler: "Authentication failed in Account Pooler",
  authFailedOnTarget: "Authentication failed on {target}",
  accountPoolerCouldNotRefresh: "Account Pooler couldn’t refresh",
  couldNotRefreshTarget: "Couldn’t refresh {target}",
  someSources: "some sources",
  nMachines: "{count} machines",
  someSourcesCouldNotRefresh: "Some sources could not refresh",
  showingValuesFromAge: "Showing values from {age}",
  showingLastReportedValues: "Showing last reported values",
  accountPoolerLastUpdated: "Account Pooler last updated {time}",
  ageJustNow: "just now",
  ageMinutesAgo: "{minutes}m ago",
  ageHoursAgo: "{hours}h ago",
  ageDaysAgo: "{days}d ago",
  statusError: "Error",
  statusLimitReached: "Limit reached",
  statusDisabled: "Disabled",
  statusCooldown: "Cooldown",
  resetDue: "Reset due",
  resetsInMinutes: "Resets in {minutes}m",
  resetsInHours: "Resets in {hours}h",
  resetsInHoursMinutes: "Resets in {hours}h {minutes}m",
  resetsInDays: "Resets in {days}d",
  limitCostOf: "${used} of ${limit}",
  limitPercentUsed: "{percent}% used",
  expiryUnavailable: "Expiry unavailable",
  noExpiry: "No expiry",
  knownResetExpiresIn: "Known reset expires in {duration}",
  nextExpiresIn: "Next expires in {duration}",
  expiresIn: "Expires in {duration}",
  durationMinutes: "{minutes}m",
  durationHours: "{hours}h",
  durationHoursMinutes: "{hours}h {minutes}m",
  durationDays: "{days}d",
  resetUsage: "Reset usage",
  resetOptions: "Reset options",
  poolEmptyApiKey: "Subscription limits aren’t available for API key accounts.",
  poolEmptyNoLimits: "No usage limits reported yet.",
  poolErrorCouldNotLoad: "Account Pooler could not load this account’s limits.",
  window5Hours: "5 hours",
  windowWeekly: "Weekly",
  windowMonthly: "Monthly",
  windowRolling5h: "Rolling (5h)",
  windowCurrentSession: "Current session",
  windowWeeklyLimit: "Weekly limit",
  windowOnDemand: "On-demand",

  // Errors, warnings, empty states & footer
  couldNotLoadUsage: "Could not load usage: {error}",
  usageCouldNotBeCollected: "Usage couldn’t be collected",
  initialMachineScanFailed: "The initial machine scan failed.",
  tryAgain: "Try again",
  usageCouldNotBeRefreshed: "Usage couldn’t be refreshed.",
  showingLastAvailableDataFrom: "Showing the last available data from {time}.",
  showingLastAvailableData: "Showing the last available data.",
  someUsageHistoryUnavailable: "Some usage history is unavailable.",
  machineIsOffline: "{name} is offline",
  machinesAreOffline: "Machines are offline",
  nMachinesAreOffline: "{count} machines are offline",
  oneAgentScanFailed: "1 agent scan failed or was incomplete",
  nAgentScansFailed: "{count} agent scans failed or were incomplete",
  availableRecordsIncluded: "{details}. Available records are included.",
  reconnectMachineSync: "Reconnect this machine, then sync usage to check its local history.",
  reconnectAnyMachineSync: "Reconnect a machine, then sync usage to check its local history.",
  usageScanIncomplete: "Usage scan was incomplete",
  oneAgentScanIncompleteDesc: "1 agent scan failed or returned incomplete data. Try syncing again.",
  nAgentScansIncompleteDesc: "{count} agent scans failed or returned incomplete data. Try syncing again.",
  noUsageInDateRange: "No usage in this date range",
  tryWiderRange: "Try a wider date range or choose another machine.",
  tryWiderRangeOneOffline: "Try a wider date range or choose another machine. 1 machine is currently offline.",
  tryWiderRangeManyOffline: "Try a wider date range or choose another machine. {count} machines are currently offline.",
  noUsageFound: "No usage found",
  noSupportedLogsFound: "Connected machines were checked, but no supported usage logs were found.",
  noSupportedLogsFoundOneOffline: "Connected machines were checked, but no supported usage logs were found. 1 machine could not be checked because it is offline.",
  noSupportedLogsFoundManyOffline: "Connected machines were checked, but no supported usage logs were found. {count} machines could not be checked because they are offline.",
  noUsageDataYet: "No usage data yet",
  syncConnectedMachine: "Sync a connected machine to check for local usage history.",
  noticeBase: "Prompts and message content are never stored.",
  noticeAmp: "Each machine counts only Amp threads started on its own installation. Other-machine and unknown origins are excluded. Moving a thread does not change its initial machine.",
  footerPricingVersion: "Costs use models.dev pricing as of {version}.",
  reportIssueOrRequestFeature: "Report issue or request feature",
} satisfies Record<string, string>;

export type UsageMessages = Readonly<typeof EN_USAGE_MESSAGES>;
export type UsageMessageKey = keyof UsageMessages & string;
export type UsageMessageParams = Readonly<Record<string, string | number>>;
export type UsageTranslate = (key: UsageMessageKey, params?: UsageMessageParams) => string;

const DEFAULT_LOCALE = "en";
const DOCUMENT_LOCALE_EVENT = "bb:locale-change";
const TRADITIONAL_CHINESE_SUBTAGS = new Set(["hant", "tw", "hk", "mo"]);
const PLACEHOLDER_PATTERN = /\{([a-zA-Z0-9_]+)\}/g;

interface HostPluginSdkI18nBridge {
  readonly experimental_useLocale?: () => string;
  readonly experimental_getLocale?: () => string;
}

interface HostPluginRuntimeGlobal {
  __bbPluginRuntime?: {
    pluginSdkApp?: HostPluginSdkI18nBridge;
  };
}

function hostPluginSdkApp(): HostPluginSdkI18nBridge | undefined {
  return (globalThis as HostPluginRuntimeGlobal).__bbPluginRuntime?.pluginSdkApp;
}

function normalizeLocaleKey(raw: string): string {
  return raw.trim().replaceAll("_", "-").toLowerCase();
}

function extractBcp47CoreSubtags(parts: readonly string[]): readonly string[] {
  const core: string[] = [];
  for (let index = 1; index < parts.length; index += 1) {
    const part = parts[index];
    if (!part || part.length === 1) break;
    core.push(part);
  }
  return core;
}

export function buildLocaleLookupChain(rawLocale: string): readonly string[] {
  const normalized = normalizeLocaleKey(rawLocale);
  if (!normalized || normalized === DEFAULT_LOCALE) {
    return [DEFAULT_LOCALE];
  }
  const parts = normalized.split("-").filter(Boolean);
  const primary = parts[0] ?? DEFAULT_LOCALE;
  const candidates: string[] = [];
  const push = (tag: string) => {
    if (tag && !candidates.includes(tag)) candidates.push(tag);
  };

  push(normalized);

  if (primary === "zh") {
    const coreSubtags = extractBcp47CoreSubtags(parts);
    const isTraditional =
      !coreSubtags.includes("hans") &&
      coreSubtags.some((subtag) => TRADITIONAL_CHINESE_SUBTAGS.has(subtag));
    if (isTraditional) {
      push("zh-tw");
      push("zh-hant");
    } else {
      push("zh-cn");
      push("zh-hans");
    }
    push("zh");
  } else {
    for (let length = parts.length - 1; length >= 1; length -= 1) {
      push(parts.slice(0, length).join("-"));
    }
  }

  push(DEFAULT_LOCALE);
  return candidates;
}

function interpolate(template: string, params?: UsageMessageParams): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER_PATTERN, (match, token: string) => {
    const value = params[token];
    return value === undefined ? match : String(value);
  });
}

const catalogMap = new Map<string, Partial<UsageMessages>>([
  [DEFAULT_LOCALE, EN_USAGE_MESSAGES],
  ...Object.entries(USAGE_LOCALE_CATALOGS).map(
    ([localeKey, messages]) => [normalizeLocaleKey(localeKey), messages] as const,
  ),
]);

const chainCache = new Map<string, readonly string[]>();
const translatorCache = new Map<string, UsageTranslate>();

function chainFor(rawLocale: string): readonly string[] {
  const key = normalizeLocaleKey(rawLocale) || DEFAULT_LOCALE;
  let chain = chainCache.get(key);
  if (chain === undefined) {
    chain = buildLocaleLookupChain(key);
    chainCache.set(key, chain);
  }
  return chain;
}

export function tFor(locale: string, key: UsageMessageKey, params?: UsageMessageParams): string {
  for (const candidate of chainFor(locale)) {
    const value = catalogMap.get(candidate)?.[key];
    if (typeof value === "string" && value.length > 0) {
      return interpolate(value, params);
    }
  }
  return interpolate(EN_USAGE_MESSAGES[key], params);
}

function translatorFor(rawLocale: string): UsageTranslate {
  const key = normalizeLocaleKey(rawLocale) || DEFAULT_LOCALE;
  let translator = translatorCache.get(key);
  if (translator === undefined) {
    translator = (messageKey, params) => tFor(key, messageKey, params);
    translatorCache.set(key, translator);
  }
  return translator;
}

function readDocumentLocale(): string {
  if (typeof document !== "undefined") {
    const datasetLocale = document.documentElement.dataset.bbLocale?.trim();
    if (datasetLocale) return datasetLocale;
    const htmlLang = document.documentElement.lang?.trim();
    if (htmlLang) return htmlLang;
  }
  return DEFAULT_LOCALE;
}

function getLocale(): string {
  const hostGetter = hostPluginSdkApp()?.experimental_getLocale;
  if (typeof hostGetter === "function") {
    const value = hostGetter();
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return readDocumentLocale();
}

function subscribeDocumentLocale(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(DOCUMENT_LOCALE_EVENT, listener);
  return () => window.removeEventListener(DOCUMENT_LOCALE_EVENT, listener);
}

function useLocale(): string {
  const hostUseLocale = hostPluginSdkApp()?.experimental_useLocale;
  // Subscribe through the host runtime hook when running in an i18n-capable
  // host (such as aina), or fall back to bb:locale-change / dataset.bbLocale
  // on hosts without experimental_useLocale. The runtime slot is installed
  // once before the plugin bundle mounts, so hook order stays stable.
  if (typeof hostUseLocale === "function") {
    return hostUseLocale();
  }
  return useSyncExternalStore(subscribeDocumentLocale, getLocale, () => DEFAULT_LOCALE);
}

function useT(): UsageTranslate {
  return translatorFor(useLocale());
}

function useI18n(): { readonly locale: string; readonly t: UsageTranslate } {
  const locale = useLocale();
  return { locale, t: translatorFor(locale) };
}

const t: UsageTranslate = (key, params) => tFor(getLocale(), key, params);

export const usageI18n = {
  useLocale,
  getLocale,
  useT,
  useI18n,
  t,
  tFor,
} as const;

const KNOWN_WINDOW_LABEL_KEYS: Readonly<Record<string, UsageMessageKey>> = {
  "5 hours": "window5Hours",
  "weekly": "windowWeekly",
  "monthly": "windowMonthly",
  "rolling (5h)": "windowRolling5h",
  "current session": "windowCurrentSession",
  "weekly limit": "windowWeeklyLimit",
  "on-demand": "windowOnDemand",
};

export function localizeWindowLabel(label: string, locale: string): string {
  const key = KNOWN_WINDOW_LABEL_KEYS[label.trim().toLowerCase()];
  return key ? tFor(locale, key) : label;
}

const KNOWN_POOL_EMPTY_MESSAGE_KEYS: Readonly<Record<string, UsageMessageKey>> = {
  [EN_USAGE_MESSAGES.poolEmptyApiKey]: "poolEmptyApiKey",
  [EN_USAGE_MESSAGES.poolEmptyNoLimits]: "poolEmptyNoLimits",
  [EN_USAGE_MESSAGES.poolErrorCouldNotLoad]: "poolErrorCouldNotLoad",
};

export function localizePoolMessage(message: string, locale: string): string {
  const key = KNOWN_POOL_EMPTY_MESSAGE_KEYS[message];
  return key ? tFor(locale, key) : message;
}

export function localizeServerNotice(notice: string, locale: string): string {
  const trimmed = notice.trim();
  if (trimmed === EN_USAGE_MESSAGES.noticeBase) {
    return tFor(locale, "noticeBase");
  }
  const combined = `${EN_USAGE_MESSAGES.noticeBase} ${EN_USAGE_MESSAGES.noticeAmp}`;
  if (trimmed === combined) {
    return `${tFor(locale, "noticeBase")} ${tFor(locale, "noticeAmp")}`;
  }
  return notice;
}
