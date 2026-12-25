import { localizePoolMessage, tFor } from "./i18n";
import { maskEmailAddresses, type UnifiedProviderLimit } from "./provider-limits";

export type LimitCardNotice = {
  // One short line; the card already names the provider.
  title: string;
  // Visible with the details closed so cached values never pass as fresh.
  stale: { label: string; at: string | null; partial?: true } | null;
  // Full masked diagnostics, one entry per failing source.
  details: string[];
};

export type LimitStatusTag = { label: string; tone: "danger" | "muted" };

const AUTH_ERROR = /\b(?:401|403)\b|unauthori[sz]ed|forbidden|invalid_grant|refresh_token|not (?:signed|logged) in|sign in again|log in again/i;

function relativeAge(at: string, now: number, locale: string) {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (!Number.isFinite(minutes)) return null;
  if (minutes < 1) return tFor(locale, "ageJustNow");
  if (minutes < 60) return tFor(locale, "ageMinutesAgo", { minutes });
  if (minutes < 1440) return tFor(locale, "ageHoursAgo", { hours: Math.floor(minutes / 60) });
  return tFor(locale, "ageDaysAgo", { days: Math.floor(minutes / 1440) });
}

export function limitAccountLabel(limit: UnifiedProviderLimit) {
  const email = limit.accountEmail?.trim() ?? "";
  const label = limit.poolAccount?.label.trim() ?? "";
  if (!email) return maskEmailAddresses(label);
  if (!label || label.toLowerCase() === email.toLowerCase()) return maskEmailAddresses(email);
  // Default pool labels can already contain the email plus a machine name.
  if (label.toLowerCase().includes(email.toLowerCase())) return maskEmailAddresses(label);
  return `${maskEmailAddresses(email)} · ${maskEmailAddresses(label)}`;
}

export function limitCardNotice(limit: UnifiedProviderLimit, now = Date.now(), requestFailed = false, locale = "en"): LimitCardNotice | null {
  const rawError = limit.error ?? (requestFailed ? tFor(locale, "couldNotRefreshUsageLimitsPeriod") : null);
  if (!rawError) return null;
  const error = localizePoolMessage(rawError, locale);
  const failedMachines = limit.poolAccount
    ? []
    : limit.machines.filter((machine) => machine.status === "error" || machine.error);
  const partial = !requestFailed && limit.status === "ok";
  const details = failedMachines.length > 1 || (partial && failedMachines.length > 0)
    ? failedMachines.map((machine) => `${machine.machineName}: ${machine.error ?? error}`)
    : [error];
  // Names stay in the details so the summary is one line however many fail.
  const machines = !partial || failedMachines.length === 0 ? null
    : failedMachines.length === 1 ? failedMachines[0]!.machineName : tFor(locale, "nMachines", { count: failedMachines.length });
  const title = requestFailed ? tFor(locale, "couldNotRefreshLimits") : AUTH_ERROR.test(rawError)
    ? limit.poolAccount
      ? tFor(locale, "authFailedInAccountPooler")
      : machines
        ? tFor(locale, "authFailedOnTarget", { target: machines })
        : tFor(locale, "authFailed")
    : limit.poolAccount
      ? tFor(locale, "accountPoolerCouldNotRefresh")
      : partial
        ? tFor(locale, "couldNotRefreshTarget", { target: machines ?? tFor(locale, "someSources") })
        : limit.windows.length > 0 ? tFor(locale, "couldNotRefreshLimits") : tFor(locale, "couldNotLoadLimits");
  const updatedAt = limit.lastUpdatedAt && Number.isFinite(Date.parse(limit.lastUpdatedAt)) ? limit.lastUpdatedAt : null;
  const age = updatedAt ? relativeAge(updatedAt, now, locale) : null;
  const hasLocalValues = !requestFailed && Boolean(limit.poolAccount) && limit.machines.some((machine) => machine.status === "ok" && machine.windows.length > 0);
  const stale = (requestFailed || limit.status === "error") && limit.windows.length > 0
    ? hasLocalValues
      ? { label: tFor(locale, "someSourcesCouldNotRefresh"), at: null, partial: true as const }
      : { label: age ? tFor(locale, "showingValuesFromAge", { age }) : tFor(locale, "showingLastReportedValues"), at: updatedAt }
    : null;
  if (hasLocalValues && updatedAt) {
    details.push(tFor(locale, "accountPoolerLastUpdated", { time: new Date(updatedAt).toLocaleString(locale) }));
  }
  return { title: maskEmailAddresses(title), stale, details: details.map(maskEmailAddresses) };
}

export function limitStatusTag(limit: UnifiedProviderLimit, locale = "en"): LimitStatusTag | null {
  const status = limit.poolAccount?.status;
  if (!status || status === "ready") return null;
  // The error notice already says this; a second "Error" tag is noise.
  if (status === "error") return limit.error ? null : { label: tFor(locale, "statusError"), tone: "danger" };
  if (status === "exhausted") return { label: tFor(locale, "statusLimitReached"), tone: "danger" };
  if (status === "disabled") return { label: tFor(locale, "statusDisabled"), tone: "muted" };
  if (status === "cooldown") return { label: tFor(locale, "statusCooldown"), tone: "muted" };
  return { label: status.charAt(0).toUpperCase() + status.slice(1), tone: "muted" };
}
