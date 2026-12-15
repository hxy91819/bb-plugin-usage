export type ChartDimension = "agent" | "model" | "provider";
export type ChartScale = "usage" | "share";
export type ChartMetric = "tokens" | "cost";

type ChartRow = {
  day: string;
  agentId: string;
  agentName: string;
  modelProviderId: string;
  modelProviderName: string;
  model: string;
  processedTokens: number;
  costUsd: number;
  pricingStatus: string;
};

export type ChartDetail = {
  id: string;
  name: string;
  values: number[];
  unknownDays: boolean[];
};

export type ChartSeries = ChartDetail & {
  colorId: string;
  cost: number;
  tokens: number;
  unknown: boolean;
  details: ChartDetail[];
  models: ChartDetail[];
};

export function chartAgent(id: string, name: string) {
  return id === "codex" || id.startsWith("codex-")
    ? { id: "codex", name: "Codex" }
    : { id, name };
}

function chartModel(row: ChartRow) {
  let model = row.model.trim().toLowerCase();
  const prefix = `${row.modelProviderId.toLowerCase()}/`;
  if (model.startsWith(prefix)) model = model.slice(prefix.length);
  if (row.modelProviderId === "openai")
    model = model.replace(/^codex\/(?=gpt-|o\d)/, "");
  if (
    /^(?:gpt-|o\d(?:-|$)|claude-|gemini-)/.test(model) &&
    !model.endsWith("-codex-max")
  ) {
    model = model.replace(/-(?:minimal|low|medium|high|xhigh|ultra|max)$/, "");
  }
  return model || "Unknown";
}

export function chartGroup(row: ChartRow, dimension: ChartDimension) {
  if (dimension === "agent") return chartAgent(row.agentId, row.agentName);
  if (dimension === "provider")
    return { id: row.modelProviderId, name: row.modelProviderName };
  const model = chartModel(row);
  return {
    id: `model:${model}`,
    name: model === "codex-unknown" ? "Unknown" : model,
  };
}

export function buildUsageChart(
  rows: readonly ChartRow[],
  days: readonly string[],
  dimension: ChartDimension,
  metric: ChartMetric,
): ChartSeries[] {
  const dayIndices = new Map(days.map((day, index) => [day, index]));
  const groups = new Map<string, ChartSeries>();
  for (const row of rows) {
    const index = dayIndices.get(row.day);
    if (index === undefined) continue;
    const group = chartGroup(row, dimension);
    let series = groups.get(group.id);
    if (!series) {
      series = {
        ...group,
        colorId: group.id,
        cost: 0,
        tokens: 0,
        unknown: false,
        values: days.map(() => 0),
        unknownDays: days.map(() => false),
        details: [],
        models: [],
      };
      groups.set(group.id, series);
    }
    const value = metric === "cost" ? row.costUsd : row.processedTokens;
    const unknown = metric === "cost" && row.pricingStatus === "unknown";
    series.values[index] += value;
    series.cost += row.costUsd;
    series.tokens += row.processedTokens;
    series.unknown ||= row.pricingStatus === "unknown";
    series.unknownDays[index] ||= unknown;
    const detailGroups = [
      { items: series.details, id: row.agentId, name: row.agentName },
    ];
    if (dimension === "agent")
      detailGroups.push({ items: series.models, ...chartGroup(row, "model") });
    for (const group of detailGroups) {
      let detail = group.items.find((item) => item.id === group.id);
      if (!detail) {
        detail = {
          id: group.id,
          name: group.name,
          values: days.map(() => 0),
          unknownDays: days.map(() => false),
        };
        group.items.push(detail);
      }
      detail.values[index] += value;
      detail.unknownDays[index] ||= unknown;
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.values.reduce((sum, v) => sum + v, 0) -
        a.values.reduce((sum, v) => sum + v, 0) || a.name.localeCompare(b.name),
  );
}

export function chartDateTicks(count: number, width: number) {
  const spacing = 64;
  for (let size = Math.min(count, 7); size >= 2; size--) {
    const ticks = Array.from({ length: size }, (_, i) => {
      const day = Math.round((i * (count - 1)) / (size - 1));
      const center = ((day + 0.5) * width) / count;
      const x = Math.max(spacing / 2, Math.min(width - spacing / 2, center));
      return { day, x };
    });
    if (ticks.every(({ x }, i) => i === 0 || x - ticks[i - 1].x >= spacing))
      return ticks;
  }
  return count ? [{ day: 0, x: width / 2 }] : [];
}

export function chartDayAt(x: number, width: number, count: number) {
  return Math.min(
    Math.max(0, count - 1),
    Math.max(0, Math.floor((x / Math.max(1, width)) * count)),
  );
}

function niceMaximum(value: number) {
  if (value <= 0) return 1;
  const roughStep = value / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalized = roughStep / magnitude;
  const step =
    (normalized <= 1
      ? 1
      : normalized <= 2
        ? 2
        : normalized <= 2.5
          ? 2.5
          : normalized <= 5
            ? 5
            : 10) * magnitude;
  return Math.ceil(value / step) * step;
}

export function buildUsageAreas(
  series: readonly ChartDetail[],
  days: number,
  width: number,
  height: number,
  scale: ChartScale,
) {
  const totals = Array.from({ length: days }, (_, day) =>
    series.reduce((sum, item) => sum + Math.max(0, item.values[day] ?? 0), 0),
  );
  const maximum = scale === "share" ? 100 : niceMaximum(Math.max(0, ...totals));
  const cumulative = totals.map(() => 0);
  const x = (index: number) => ((index + 0.5) * width) / Math.max(1, days);
  const y = (value: number) => height - (value / maximum) * height;
  const edge = (values: number[]) =>
    values.length === 0
      ? []
      : [
          [0, y(values[0])],
          ...values.map((value, index) => [x(index), y(value)]),
          [width, y(values[values.length - 1])],
        ];
  const curve = (points: number[][], start: "M" | "L") =>
    points
      .map(([px, py], index) => {
        if (index === 0) return `${start} ${px} ${py}`;
        const [previousX, previousY] = points[index - 1];
        const bend = (px - previousX) * 0.42;
        return `C ${previousX + bend} ${previousY} ${px - bend} ${py} ${px} ${py}`;
      })
      .join(" ");
  const paths = series.map((item) => {
    const lower = [...cumulative];
    for (let index = 0; index < days; index++) {
      const value = Math.max(0, item.values[index] ?? 0);
      cumulative[index] +=
        scale === "share"
          ? totals[index] > 0
            ? (value / totals[index]) * 100
            : 0
          : value;
    }
    const upper = edge(cumulative);
    const lowerEdge = edge(lower).reverse();
    return {
      id: item.id,
      path: upper.length
        ? `${curve(upper, "M")} ${curve(lowerEdge, "L")} Z`
        : "",
    };
  });
  return { totals, maximum, paths };
}
