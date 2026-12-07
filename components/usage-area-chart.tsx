import { useEffect, useId, useRef, useState } from "react";
import {
  buildUsageAreas,
  chartDayAt,
  type ChartScale,
  type ChartSeries,
} from "@/lib/usage-chart";

function dayLabel(day: string, full = false) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    ...(full ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

export function UsageAreaChart({
  series,
  days,
  scale,
  compactView = false,
  formatValue,
  formatAxisValue,
  colorFor,
  label,
}: {
  series: ChartSeries[];
  days: string[];
  scale: ChartScale;
  compactView?: boolean;
  formatValue: (value: number) => string;
  formatAxisValue: (value: number) => string;
  colorFor: (id: string) => string;
  label: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const [selectedSeries, setSelectedSeries] = useState<string | null>(null);
  const clip = useId();
  const height = compactView ? 260 : 322;
  const inset = { left: 64, top: 12, right: 8, bottom: 30 };
  const plotWidth = Math.max(1, width - inset.left - inset.right);
  const plotHeight = height - inset.top - inset.bottom;
  const layout = buildUsageAreas(
    series,
    days.length,
    plotWidth,
    plotHeight,
    scale,
  );
  const index = hover === null || hover >= days.length ? null : hover;
  const total = index === null ? 0 : layout.totals[index];
  const hoverX =
    index === null
      ? 0
      : inset.left + ((index + 0.5) * plotWidth) / Math.max(1, days.length);
  const tooltipWidth = Math.min(300, Math.max(160, width - 24));
  const tooltipLeft = Math.max(
    8,
    Math.min(
      width - tooltipWidth - 8,
      hoverX > width / 2 ? hoverX - tooltipWidth - 12 : hoverX + 12,
    ),
  );
  const valueLabel = (value: number, unknown: boolean) =>
    `${formatValue(value)}${unknown ? " + unpriced" : ""}`;
  const share = (value: number) =>
    `${(total > 0 ? (value / total) * 100 : 0).toFixed(1)}%`;

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => setWidth(Math.max(200, element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pinned) return;
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        container.current?.contains(event.target)
      )
        return;
      setHover(null);
      setSelectedSeries(null);
      setPinned(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [pinned]);

  const selectSeries = (target: EventTarget | null) =>
    setSelectedSeries(
      target instanceof Element
        ? target.getAttribute("data-usage-series")
        : null,
    );

  const point = (clientX: number) => {
    const rect = container.current
      ?.querySelector("svg")
      ?.getBoundingClientRect();
    if (!rect || !days.length) return;
    setHover(
      chartDayAt(
        ((clientX - rect.left) * width) / Math.max(1, rect.width) - inset.left,
        plotWidth,
        days.length,
      ),
    );
  };

  return (
    <div
      ref={container}
      className="relative min-w-0"
      onPointerLeave={(event) => {
        if (event.pointerType !== "touch" && !pinned) {
          setHover(null);
          setSelectedSeries(null);
        }
      }}
    >
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block touch-pan-y"
        role="img"
        aria-label={`${label}. Use left and right arrows to inspect daily usage.`}
        tabIndex={0}
        onFocus={() =>
          setHover((current) => current ?? Math.max(0, days.length - 1))
        }
        onBlur={() => {
          if (!pinned) {
            setHover(null);
            setSelectedSeries(null);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setHover(null);
            setSelectedSeries(null);
            setPinned(false);
            return;
          }
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          setHover((current) =>
            Math.min(
              days.length - 1,
              Math.max(
                0,
                (current ?? days.length - 1) +
                  (event.key === "ArrowLeft" ? -1 : 1),
              ),
            ),
          );
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== "touch") {
            setPinned(false);
            selectSeries(event.target);
            point(event.clientX);
          }
        }}
        onPointerDown={(event) => {
          selectSeries(event.target);
          if (event.pointerType === "touch")
            touchStart.current = { x: event.clientX, y: event.clientY };
          else point(event.clientX);
        }}
        onPointerUp={(event) => {
          const start = touchStart.current;
          touchStart.current = null;
          if (
            event.pointerType === "touch" &&
            start &&
            Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 8
          ) {
            selectSeries(event.target);
            point(event.clientX);
            setPinned(true);
          }
        }}
        onPointerCancel={() => {
          touchStart.current = null;
        }}
      >
        <defs>
          {series.map((item, index) => (
            <linearGradient
              key={item.id}
              id={`${clip}-fill-${index}`}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2="0"
              y2={plotHeight}
            >
              <stop
                offset="0%"
                stopColor={colorFor(item.colorId)}
                stopOpacity="0.9"
              />
              <stop
                offset="100%"
                stopColor={colorFor(item.colorId)}
                stopOpacity="0.72"
              />
            </linearGradient>
          ))}
          <clipPath id={clip}>
            <rect
              x={inset.left}
              y={inset.top}
              width={plotWidth}
              height={plotHeight}
            />
          </clipPath>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((step) => {
          const value = layout.maximum * step;
          const y = inset.top + plotHeight * (1 - step);
          return (
            <g key={step}>
              <line
                x1={inset.left}
                x2={inset.left + plotWidth}
                y1={y}
                y2={y}
                className="stroke-border/70"
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={inset.left - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-muted-foreground text-xs tabular-nums"
              >
                {scale === "share"
                  ? `${Math.round(value)}%`
                  : formatAxisValue(value)}
              </text>
            </g>
          );
        })}
        <g clipPath={`url(#${clip})`}>
          <g transform={`translate(${inset.left},${inset.top})`}>
            {layout.paths.map((area, areaIndex) => (
              <path
                key={area.id}
                data-usage-series={area.id}
                d={area.path}
                fill={`url(#${clip}-fill-${areaIndex})`}
              />
            ))}
          </g>
          {index !== null && (
            <line
              x1={hoverX}
              x2={hoverX}
              y1={inset.top}
              y2={inset.top + plotHeight}
              className="stroke-foreground/70"
              strokeDasharray="4 4"
              pointerEvents="none"
            />
          )}
        </g>
        {[...new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])]
          .filter((day) => day >= 0)
          .map((day) => (
            <text
              key={days[day]}
              x={
                day === 0
                  ? inset.left
                  : day === days.length - 1
                    ? inset.left + plotWidth
                    : inset.left + ((day + 0.5) * plotWidth) / days.length
              }
              y={height - 7}
              textAnchor={
                day === 0 ? "start" : day === days.length - 1 ? "end" : "middle"
              }
              className="fill-muted-foreground text-xs tabular-nums"
            >
              {dayLabel(days[day])}
            </text>
          ))}
      </svg>
      {index !== null && days[index] && (
        <div
          role="tooltip"
          className="absolute top-2 z-10 max-h-64 overflow-y-auto rounded-lg border border-border/70 bg-popover p-3 text-xs shadow-md"
          style={{ left: tooltipLeft, width: tooltipWidth }}
        >
          <div className="font-medium">{dayLabel(days[index], true)}</div>
          <div className="mt-2 flex justify-between gap-3 border-b border-border/60 pb-2 font-medium">
            <span>Total</span>
            <span className="tabular-nums">
              {valueLabel(
                total,
                series.some((item) => item.unknownDays[index]),
              )}
            </span>
          </div>
          {series
            .filter((item) => item.values[index] > 0 || item.unknownDays[index])
            .map((item) => (
              <div key={item.id} className="mt-2">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: colorFor(item.colorId) }}
                    />
                    <span className="break-all">{item.name}</span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    {valueLabel(item.values[index], item.unknownDays[index])}
                    <span className="ml-1.5 text-muted-foreground">
                      {item.values[index] > 0 ? share(item.values[index]) : ""}
                    </span>
                  </span>
                </div>
                {item.models.length > 0 &&
                  (selectedSeries === null || selectedSeries === item.id) && (
                    <div className="mt-2 pl-3.5">
                      <div className="mb-1 text-muted-foreground">Models</div>
                      {item.models
                        .filter(
                          (model) =>
                            model.values[index] > 0 || model.unknownDays[index],
                        )
                        .sort((a, b) => b.values[index] - a.values[index])
                        .map((model) => (
                          <div
                            key={model.id}
                            className="mt-1 flex items-start justify-between gap-3"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className="size-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: colorFor(model.id) }}
                              />
                              <span className="break-all">{model.name}</span>
                            </span>
                            <span className="shrink-0 tabular-nums">
                              {valueLabel(
                                model.values[index],
                                model.unknownDays[index],
                              )}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                {item.details.length > 1 && (
                  <div className="mt-2 pl-3.5 text-muted-foreground">
                    {item.models.length ? "Profiles" : "Agents"}
                  </div>
                )}
                {item.details.length > 1 &&
                  item.details
                    .filter(
                      (detail) =>
                        detail.values[index] > 0 || detail.unknownDays[index],
                    )
                    .map((detail) => (
                      <div
                        key={detail.id}
                        className="mt-1 flex justify-between gap-3 pl-3.5 text-muted-foreground"
                      >
                        <span className="min-w-0 break-all">{detail.name}</span>
                        <span className="shrink-0 tabular-nums">
                          {valueLabel(
                            detail.values[index],
                            detail.unknownDays[index],
                          )}
                        </span>
                      </div>
                    ))}
              </div>
            ))}
          {series.some((item) => item.unknownDays[index]) && (
            <div className="mt-2 text-muted-foreground">
              Shares exclude unpriced usage.
            </div>
          )}
          {total === 0 && !series.some((item) => item.unknownDays[index]) && (
            <div className="mt-2 text-muted-foreground">No usage</div>
          )}
        </div>
      )}
    </div>
  );
}
