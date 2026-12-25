import type { ReactElement } from "react";
import { usageI18n } from "@/lib/i18n";
import type { ChartSeries, ChartMetric } from "../lib/usage-chart";
import { usageSeriesColor } from "./usage-chart-colors";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./ui/tooltip";

export function AgentModelTooltip({
  series,
  metric,
  periodDays,
  formatValue,
  children,
}: {
  series: Pick<ChartSeries, "name" | "models">;
  metric: ChartMetric;
  periodDays: number;
  formatValue: (value: number) => string;
  children: ReactElement;
}) {
  const t = usageI18n.useT();
  if (!series.models.length) return children;
  const models = series.models
    .map((model) => ({
      ...model,
      value: model.values.reduce((sum, value) => sum + value, 0),
    }))
    .filter((model) => model.value > 0 || model.unknownDays.some(Boolean))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent className="max-h-64 overflow-y-auto">
          <div className="font-medium text-foreground">
            {t("seriesModelsHeading", { name: series.name })}
          </div>
          <div className="mb-2 text-muted-foreground">
            {t("lastNDaysMetric", {
              days: periodDays,
              metric: metric === "cost" ? t("cost") : t("tokens"),
            })}
          </div>
          {models.map((model) => (
            <div
              key={model.id}
              className="mt-1 flex items-start justify-between gap-4"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: usageSeriesColor(model.id) }}
                />
                <span className="break-all">{model.name}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {formatValue(model.value)}
                {model.unknownDays.some(Boolean) ? t("plusUnpriced") : ""}
              </span>
            </div>
          ))}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
