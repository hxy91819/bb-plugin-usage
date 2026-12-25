import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Icon } from "./ui/icon";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";
import { ProviderLimitsSkeleton } from "./usage-dashboard-skeleton";
import { ProviderLogo } from "./provider-logo";
import { clampPercent, formatLimitReset, formatLimitValue, maskEmailAddresses, type UnifiedProviderLimit } from "../lib/provider-limits";
import { providerResetAction, resetCreditExpiry } from "../lib/provider-resets";
import { limitAccountLabel, limitCardNotice, limitStatusTag, type LimitCardNotice } from "../lib/limit-card";
import { DEFAULT_LIMIT_FILTERS, filterLimits, limitDisplayName, limitHint, suggestedLimit, suggestedAlternative, unusedWindowSummary, type QuotaHistory, type LimitHint } from "../lib/limit-guidance";
import { localizePoolMessage, localizeWindowLabel, usageI18n } from "../lib/i18n";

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
      <div className="flex items-start gap-2">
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

const HINT_ICONS: Record<LimitHint["kind"], { name: ComponentProps<typeof Icon>["name"]; tone: string }> = {
  low: { name: "AlertCircle", tone: "text-amber-500" },
  unused: { name: "Zap", tone: "text-emerald-500" },
  steady: { name: "CircleCheck", tone: "text-emerald-500" },
  reset: { name: "Clock", tone: "text-muted-foreground" },
  unknown: { name: "ArrowReloadHorizontal", tone: "text-muted-foreground" },
};

function LimitGuidance({ hint, suggested }: { hint: LimitHint; suggested: boolean }) {
  const t = usageI18n.useT();
  const icon = HINT_ICONS[hint.kind];
  return (
    <div className="flex items-start gap-2 text-xs leading-4">
      <Icon name={icon.name} className={`mt-px size-3.5 shrink-0 ${icon.tone}`} aria-hidden="true" />
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="font-medium text-foreground/90">{suggested && hint.kind === "unused" ? t("useThisFirst") : hint.title}</span>
        {hint.note && <span className="text-muted-foreground"> · {hint.note}</span>}
      </p>
    </div>
  );
}

export function ProviderLimits({
  limits,
  contentWidth,
  loading,
  error,
  stale,
  onResetOpen,
  history,
  providerColor,
  onManagePool,
}: {
  limits: UnifiedProviderLimit[];
  contentWidth: number;
  loading: boolean;
  error: string | null;
  stale: boolean;
  onResetOpen: (limit: UnifiedProviderLimit) => void;
  history: QuotaHistory;
  providerColor: (id: string) => string;
  onManagePool?: () => void;
}) {
  const { locale, t } = usageI18n.useI18n();
  const [now, setNow] = useState(Date.now);
  const [filters, setFilters] = useState(DEFAULT_LIMIT_FILTERS);
  useEffect(() => setNow(Date.now()), [limits]);
  const compactFilters = contentWidth < 640;
  const providers = Array.from(new Map(limits.map((limit) => [limit.providerId, limit.providerName])));
  // Filters only help once there are more than two accounts to sort through.
  // Below that, ignore any left over so no card stays hidden without a control to clear it.
  const showFilters = limits.length > 2;
  const activeFilters = showFilters ? filters : DEFAULT_LIMIT_FILTERS;
  const filtered = filterLimits(limits, activeFilters, history, now, stale);
  const suggestion = suggestedLimit(filtered, history, now, stale);
  const alternative = suggestion && suggestedAlternative(suggestion, filtered, history, now);
  // Recommend an account only when there is a real choice between two.
  const recommendation = suggestion && alternative ? unusedWindowSummary(suggestion, now, locale) : null;
  const hasFilters = Object.keys(DEFAULT_LIMIT_FILTERS).some((key) => activeFilters[key as keyof typeof filters] !== DEFAULT_LIMIT_FILTERS[key as keyof typeof filters]);
  const filterSelect = (key: "provider" | "source" | "status", label: string, options: string[][]) => (
    <Select value={filters[key]} onValueChange={(value) => setFilters((previous) => ({ ...previous, [key]: value }))}>
      <SelectTrigger aria-label={label} className={`h-8 min-w-0 gap-2 border-border/50 bg-muted/20 px-2.5 text-xs focus-visible:ring-2 focus-visible:ring-ring ${compactFilters ? "w-full" : "w-auto max-w-[180px]"} ${filters[key] !== "all" ? "border-foreground/20 bg-muted/60 text-foreground" : "text-muted-foreground"}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{options.map(([value, name]) => <SelectItem key={value} value={value!}>{name}</SelectItem>)}</SelectContent>
    </Select>
  );
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const filterControls = showFilters && <>
    {filterSelect("provider", t("filterProviderAria"), [["all", t("allProviders")], ...providers])}
    {filterSelect("source", t("filterAccountSourceAria"), [["all", t("allAccounts")], ["pool", t("accountPooler")], ["machine", t("machineAccounts")]])}
    {filterSelect("status", t("filterUsageStatusAria"), [["all", t("anyStatus")], ["unused", t("goodToUseNow")], ["available", t("hasRoom")], ["low", t("runningLow")], ["attention", t("needsAttention")]])}
    <div className={`relative min-w-0 ${compactFilters ? "" : "w-[168px]"}`}>
      <Icon name="Search" className="pointer-events-none absolute left-2.5 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input aria-label={t("searchAccountsAria")} placeholder={t("findAccountPlaceholder")} value={filters.query} onChange={(event) => setFilters((previous) => ({ ...previous, query: event.target.value }))} className="h-8 border-border/50 bg-muted/20 pl-7 text-xs" />
    </div>
    {hasFilters && <Button variant="ghost" size="sm" className={`h-8 gap-1 px-2 text-xs text-muted-foreground ${compactFilters ? "col-span-2 justify-self-end" : ""}`} onClick={() => setFilters(DEFAULT_LIMIT_FILTERS)}><Icon name="X" className="size-3" aria-hidden="true" />{t("clear")}</Button>}
  </>;
  // Between the compact and wide layouts, an icon keeps the button on the filter row.
  const manageLabel = compactFilters || contentWidth >= 960;
  const manageButton = onManagePool && <Button size="sm" variant="ghost" className={`h-8 gap-1.5 text-xs text-muted-foreground ${manageLabel ? "px-2" : "w-8 px-0"}`}
    aria-label={t("manageAccountPoolerAria")} onClick={onManagePool}>
    <Icon name="SlidersHorizontal" className="size-3.5" aria-hidden="true" />{manageLabel && t("manageAccounts")}
  </Button>;
  const managePool = manageButton && !manageLabel ? (
    <TooltipProvider>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>{manageButton}</TooltipTrigger>
        <TooltipContent side="top">{t("manageAccounts")}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ) : manageButton;
  const showMachineTags = limits.some((limit) => limit.machines.length > 1)
    || new Set(limits.flatMap((limit) => limit.machines.map((machine) => machine.machineId))).size > 1;
  const availableColumns = contentWidth >= 1120 ? 3 : contentWidth >= 760 ? 2 : 1;
  const columnCount = availableColumns;

  return (
    <section className="min-w-0" aria-labelledby="provider-limits-title">
      {/* Title and filters share one row; the filters wrap below only when the row is too narrow. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="mr-auto flex items-baseline gap-2">
          <h2 id="provider-limits-title" className="text-sm font-medium">{t("subscriptionsAndLimits")}</h2>
          <span className="text-xs tabular-nums text-muted-foreground" role="status">
            {hasFilters ? t("accountsFilteredCount", { filtered: filtered.length, total: limits.length }) : t("accountsCount", { count: filtered.length })}
          </span>
        </div>
        {!compactFilters && filterControls && <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("subscriptionFiltersAria")}>{filterControls}</div>}
        {managePool}
      </div>
      {compactFilters && filterControls && <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label={t("subscriptionFiltersAria")}>{filterControls}</div>}
      {recommendation && suggestion && <div className="mt-3 flex items-start gap-2 rounded-lg border border-border/50 bg-muted/20 px-3 py-2.5 text-xs leading-5">
        <Icon name="Zap" className="mt-1 size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
        <p className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]"><span className="font-medium text-foreground">{t("useAccountFirstPrefix", { name: limitDisplayName(suggestion) })}</span> {t("soonestResetWithRoom", { summary: recommendation })}</p>
      </div>}
      {error && (
        <p className="mt-2 text-xs text-destructive [overflow-wrap:anywhere]" role="alert">{maskEmailAddresses(error)}</p>
      )}
      {loading && limits.length === 0 ? (
        <ProviderLimitsSkeleton columns={availableColumns} />
      ) : limits.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">{t("noUsageLimitsAvailable")}</p>
      ) : filtered.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-border p-6 text-center">
          <p className="text-sm text-muted-foreground">{t("noAccountsMatchFilters")}</p>
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => setFilters(DEFAULT_LIMIT_FILTERS)}>{t("clearFilters")}</Button>
        </div>
      ) : (
        <div
          className="mt-3 grid items-stretch gap-3"
          style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}
        >
          {filtered.map((limit) => {
            const hint = limitHint(limit, history, now, stale, locale);
            const accountLabel = limitAccountLabel(limit);
            const notice = limitCardNotice(limit, now, stale, locale);
            const statusTag = limitStatusTag(limit, locale);
            const machineTags = !limit.poolAccount || showMachineTags ? limit.machines : [];
            const resetOffer = !stale && limit.status === "ok" && !limit.error && limit.resetCredits ? resetCreditExpiry(limit.resetCredits, now, locale) : null;
            const resetAction = stale ? null : providerResetAction(limit, now, locale);
            const noticeAccount = accountLabel || maskEmailAddresses(limit.machines.map((machine) => machine.machineName).join(", "));
            return (
              <div
                key={limit.id}
                className={`row-span-3 grid min-w-0 grid-rows-subgrid gap-0 rounded-lg border bg-muted/20 p-4 ${recommendation && suggestion?.id === limit.id ? "border-primary/30" : "border-border/60"}`}
                data-limit-card={limit.id}
              >
                <div className="min-w-0">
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
                {(hint || notice || resetOffer || resetAction) && (
                  <div className="pt-4">
                    <div className="space-y-3 border-t border-border/50 pt-3">
                      {hint && <LimitGuidance hint={hint} suggested={Boolean(recommendation) && suggestion?.id === limit.id} />}
                      {notice && <LimitNotice notice={notice} account={`${limit.providerName}${noticeAccount ? ` · ${noticeAccount}` : ""}`} />}
                      {((resetOffer && hint?.kind !== "reset") || resetAction) && (
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs leading-4">
                          {resetOffer && hint?.kind !== "reset" && (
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
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
