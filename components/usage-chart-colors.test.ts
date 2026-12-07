import { describe, expect, it } from "vitest";
import { usageSeriesColor } from "./usage-chart-colors";

describe("usage chart brand colors", () => {
  it("keeps the familiar Agent colors", () => {
    expect(usageSeriesColor("codex")).toBe("#10a37f");
    expect(usageSeriesColor("claude")).toBe("#d97757");
    expect(usageSeriesColor("antigravity")).toBe("#3186ff");
    expect(usageSeriesColor("dsh")).toBe("#4d6bfe");
  });
  it("uses each model family's brand instead of unrelated hashed hues", () => {
    expect(usageSeriesColor("model:gpt-6.1-sol")).toContain("#10a37f");
    expect(usageSeriesColor("model:claude-opus-4.7")).toContain("#d97757");
    expect(usageSeriesColor("model:google/gemini-3-pro")).toContain("#4285f4");
    expect(usageSeriesColor("model:grok-4.7")).toContain("#6e7cf6");
    expect(usageSeriesColor("model:deepseek-v4")).toContain("#4d6bfe");
  });
});
