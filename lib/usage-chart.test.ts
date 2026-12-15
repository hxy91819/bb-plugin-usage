import { describe, expect, it } from "vitest";
import { buildUsageAreas, buildUsageChart, chartDateTicks, chartDayAt } from "./usage-chart";

const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
const row = (
  overrides: Partial<Parameters<typeof buildUsageChart>[0][number]> = {},
) => ({
  day: days[0],
  agentId: "codex",
  agentName: "Codex",
  modelProviderId: "openai",
  modelProviderName: "OpenAI",
  model: "gpt-6.1-sol",
  processedTokens: 10,
  costUsd: 1,
  pricingStatus: "priced",
  ...overrides,
});

describe("usage chart grouping", () => {
  it("folds Codex profiles across machines without losing daily totals or profile detail", () => {
    const rows = [
      row(),
      row({
        agentId: "codex-work",
        agentName: "Codex Work",
        processedTokens: 30,
      }),
      row({
        agentId: "codex-work",
        agentName: "Codex Work",
        processedTokens: 20,
      }),
      row({
        day: days[1],
        agentId: "codex-m",
        agentName: "Codex M",
        processedTokens: 70,
      }),
      row({
        agentId: "acp-codex",
        agentName: "Custom ACP",
        processedTokens: 4,
      }),
      row({ day: "2025-01-01", processedTokens: 999 }),
    ];
    const series = buildUsageChart(rows, days, "agent", "tokens");
    expect(series.map((item) => [item.id, item.values])).toEqual([
      ["codex", [60, 70, 0]],
      ["acp-codex", [4, 0, 0]],
    ]);
    expect(series[0].details.map((item) => [item.name, item.values])).toEqual([
      ["Codex", [10, 0, 0]],
      ["Codex Work", [50, 0, 0]],
      ["Codex M", [0, 70, 0]],
    ]);
    expect(series[0].cost).toBe(4);
  });

  it("combines a model across agents and reasoning effort while preserving genuine model names", () => {
    const rows = [
      row({ model: "gpt-6.1-sol-high" }),
      row({
        agentId: "codex-work",
        model: "codex/gpt-6.1-sol-xhigh",
        processedTokens: 40,
      }),
      row({ agentId: "claude", model: "gpt-6.1-sol", processedTokens: 20 }),
      row({ model: "qwen3.8-max" }),
      row({ model: "qwen3.8" }),
      row({ modelProviderId: "group", model: "codex/gpt-6.1-sol-high" }),
    ];
    const series = buildUsageChart(rows, days, "model", "tokens");
    expect(series.find((item) => item.name === "gpt-6.1-sol")?.values).toEqual([
      70, 0, 0,
    ]);
    expect(series.map((item) => item.name).sort()).toEqual([
      "codex/gpt-6.1-sol-high",
      "gpt-6.1-sol",
      "qwen3.8",
      "qwen3.8-max",
    ]);
    expect(series.reduce((sum, item) => sum + item.tokens, 0)).toBe(100);
  });

  it("keeps Codex Max distinct from Codex while folding reasoning effort", () => {
    const series = buildUsageChart(
      [
        row({ model: "gpt-5.1-codex" }),
        row({ model: "gpt-5.1-codex-max", processedTokens: 20 }),
        row({ model: "gpt-5.1-codex-max-high", processedTokens: 30 }),
      ],
      days,
      "model",
      "tokens",
    );
    expect(series.map((item) => [item.name, item.values])).toEqual([
      ["gpt-5.1-codex-max", [50, 0, 0]],
      ["gpt-5.1-codex", [10, 0, 0]],
    ]);
  });

  it("folds provider-qualified reasoning variants into their base model", () => {
    const series = buildUsageChart(
      [
        row({ model: "openai/o3-mini-high" }),
        row({ model: "o3-mini" }),
        row({
          modelProviderId: "anthropic",
          model: "anthropic/claude-opus-4.7-high",
        }),
        row({ modelProviderId: "anthropic", model: "claude-opus-4.7" }),
        row({ modelProviderId: "google", model: "google/gemini-3-pro-high" }),
        row({ modelProviderId: "google", model: "gemini-3-pro" }),
      ],
      days,
      "model",
      "tokens",
    );
    expect(series.map((item) => [item.name, item.tokens])).toEqual([
      ["claude-opus-4.7", 20],
      ["gemini-3-pro", 20],
      ["o3-mini", 20],
    ]);
  });

  it("shows an Agent's model mix across profiles without splitting effort", () => {
    const rows = [
      row({ model: "gpt-6.1-sol-high" }),
      row({
        agentId: "codex-work",
        agentName: "Codex Work",
        model: "gpt-6.1-sol-xhigh",
        processedTokens: 30,
      }),
      row({
        agentId: "codex-work",
        agentName: "Codex Work",
        model: "claude-opus-4.7",
        modelProviderId: "anthropic",
        processedTokens: 20,
      }),
      row({ day: days[1], model: "gpt-6.1-sol", processedTokens: 70 }),
      row({
        day: days[1],
        model: "unknown-model",
        pricingStatus: "unknown",
        costUsd: 0,
        processedTokens: 4,
      }),
    ];
    const [agent] = buildUsageChart(rows, days, "agent", "tokens");
    expect(agent.models.map((item) => [item.name, item.values])).toEqual([
      ["gpt-6.1-sol", [40, 70, 0]],
      ["claude-opus-4.7", [20, 0, 0]],
      ["unknown-model", [0, 4, 0]],
    ]);
    expect(agent.details.map((item) => [item.name, item.values])).toEqual([
      ["Codex", [10, 74, 0]],
      ["Codex Work", [50, 0, 0]],
    ]);
    const [costs] = buildUsageChart(rows, days, "agent", "cost");
    expect(
      costs.models.find((item) => item.name === "unknown-model")?.unknownDays,
    ).toEqual([false, true, false]);
    expect(
      buildUsageChart(rows, days, "model", "tokens").every(
        (item) => item.models.length === 0,
      ),
    ).toBe(true);
  });

  it("retains provider grouping and unpriced usage without mislabeling tokens", () => {
    const rows = [
      row(),
      row({ pricingStatus: "unknown", costUsd: 0, processedTokens: 30 }),
      row({ modelProviderId: "xai", modelProviderName: "xAI", costUsd: 2 }),
    ];
    const costs = buildUsageChart(rows, days, "provider", "cost");
    expect(
      costs.map((item) => [item.name, item.values, item.unknownDays]),
    ).toEqual([
      ["xAI", [2, 0, 0], [false, false, false]],
      ["OpenAI", [1, 0, 0], [true, false, false]],
    ]);
    const tokens = buildUsageChart(rows, days, "agent", "tokens");
    expect(tokens[0].values).toEqual([50, 0, 0]);
    expect(tokens[0].unknownDays).toEqual([false, false, false]);
  });
});

function vertices(path: string) {
  return [...path.matchAll(/[MLC] ([^MLCZ]+)/g)].map((match) =>
    match[1].trim().split(/\s+/).slice(-2).map(Number),
  );
}

describe("stacked usage area geometry", () => {
  const series = [
    { id: "a", name: "A", values: [3, 0, 1], unknownDays: [] },
    { id: "b", name: "B", values: [1, 0, 7], unknownDays: [] },
  ];
  it("normalizes each nonempty day to 100%, leaves empty days at zero, and shares exact stack boundaries", () => {
    const result = buildUsageAreas(series, 3, 90, 100, "share");
    expect(result.totals).toEqual([4, 0, 8]);
    expect(result.maximum).toBe(100);
    const a = vertices(result.paths[0].path);
    const b = vertices(result.paths[1].path);
    expect(a.slice(1, 4)).toEqual([
      [15, 25],
      [45, 100],
      [75, 87.5],
    ]);
    expect(b.slice(1, 4)).toEqual([
      [15, 0],
      [45, 100],
      [75, 0],
    ]);
    expect(b.slice(5).reverse()).toEqual(a.slice(0, 5));
  });
  it("eases into daily points without overshooting a band's observations", () => {
    const result = buildUsageAreas(series, 3, 90, 100, "share");
    for (const area of result.paths) {
      let previous: number[] = [];
      for (const match of area.path.matchAll(/([MLC]) ([^MLCZ]+)/g)) {
        const values = match[2].trim().split(/\s+/).map(Number);
        const end = values.slice(-2);
        if (previous.length && match[1] !== "M" && previous[0] !== end[0]) {
          const firstY =
            match[1] === "C"
              ? values[1]
              : previous[1] + (end[1] - previous[1]) / 3;
          const secondY =
            match[1] === "C"
              ? values[3]
              : previous[1] + ((end[1] - previous[1]) * 2) / 3;
          expect(firstY).toBe(previous[1]);
          expect(secondY).toBe(end[1]);
          for (const t of [0.25, 0.5, 0.75]) {
            const value =
              (1 - t) ** 3 * previous[1] +
              3 * (1 - t) ** 2 * t * firstY +
              3 * (1 - t) * t ** 2 * secondY +
              t ** 3 * end[1];
            expect(value).toBeGreaterThanOrEqual(Math.min(previous[1], end[1]));
            expect(value).toBeLessThanOrEqual(Math.max(previous[1], end[1]));
          }
        }
        previous = end;
      }
    }
  });
  it("keeps absolute totals visible and supports a single day and an empty range", () => {
    const result = buildUsageAreas(series, 3, 90, 100, "usage");
    expect(result.maximum).toBe(8);
    expect(vertices(result.paths[0].path).slice(1, 4)).toEqual([
      [15, 62.5],
      [45, 100],
      [75, 87.5],
    ]);
    const single = buildUsageAreas(series, 1, 90, 100, "usage");
    expect(vertices(single.paths[1].path).slice(0, 3)).toEqual([
      [0, 0],
      [45, 0],
      [90, 0],
    ]);
    expect(buildUsageAreas([], 0, 90, 100, "share")).toEqual({
      totals: [],
      maximum: 100,
      paths: [],
    });
    expect([
      chartDayAt(-40, 90, 3),
      chartDayAt(45, 90, 3),
      chartDayAt(200, 90, 3),
    ]).toEqual([0, 1, 2]);
  });
});

describe("usage date axis", () => {
  it("aligns each date with its daily value on wide weekly charts", () => {
    expect(chartDateTicks(7, 700)).toEqual(
      Array.from({ length: 7 }, (_, day) => ({ day, x: day * 100 + 50 })),
    );
  });

  it.each([7, 14, 30, 90])("keeps both ends of %i days visible as space shrinks", (count) => {
    expect(chartDateTicks(count, 600)).toHaveLength(7);
    for (const width of [128, 230, 320, 450, 600]) {
      const ticks = chartDateTicks(count, width);
      expect(ticks[0].day).toBe(0);
      expect(ticks.at(-1)?.day).toBe(count - 1);
      if (width <= 320) expect(ticks.length).toBeLessThan(7);
      for (const [i, tick] of ticks.entries()) {
        expect(tick.x).toBeGreaterThanOrEqual(30);
        expect(tick.x).toBeLessThanOrEqual(width - 30);
        if (i) expect(tick.x - ticks[i - 1].x).toBeGreaterThanOrEqual(60);
      }
    }
  });
});
