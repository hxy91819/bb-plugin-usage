import { describe, expect, it } from "vitest";
import { ProviderLogo, resolveHostProvider, type HostProviderRecord } from "./provider-logo";

const SAMPLE_PROVIDERS: readonly HostProviderRecord[] = [
  { id: "pi", displayName: "Pi", logoUrl: "/api/v1/system/providers/pi/logo" },
  { id: "claude-code", displayName: "Claude Code", logoUrl: "/api/v1/system/providers/claude-code/logo" },
  { id: "acp-agy", displayName: "Antigravity", logoUrl: "/api/v1/system/providers/acp-agy/logo" },
  { id: "acp-cursor-sdk", displayName: "Cursor (SDK)", logoUrl: "/api/v1/system/providers/acp-cursor-sdk/logo" },
  { id: "codex", displayName: "Codex", logoUrl: "/api/v1/system/providers/codex/logo" },
  { id: "codex-b", displayName: "Codex · B", logoUrl: "/api/v1/system/providers/codex-b/logo" },
  { id: "acp-codebuddy", displayName: "CodeBuddy Code", logoUrl: null, icon: { glyph: "Code" } },
  { id: "acp-copilot", displayName: "GitHub Copilot", logoUrl: null, icon: { glyph: "Bot" } },
];

describe("resolveHostProvider", () => {
  it("maps usage agent IDs to live BB providers", () => {
    expect(resolveHostProvider("pi", SAMPLE_PROVIDERS)?.id).toBe("pi");
    expect(resolveHostProvider("claude", SAMPLE_PROVIDERS)?.id).toBe("claude-code");
    expect(resolveHostProvider("antigravity", SAMPLE_PROVIDERS)?.id).toBe("acp-agy");
    expect(resolveHostProvider("cursor", SAMPLE_PROVIDERS)?.id).toBe("acp-cursor-sdk");
    expect(resolveHostProvider("codebuddy", SAMPLE_PROVIDERS)?.id).toBe("acp-codebuddy");
    expect(resolveHostProvider("copilot", SAMPLE_PROVIDERS)?.id).toBe("acp-copilot");
  });

  it("matches exact named profile IDs and falls back to base provider for unconfigured profiles", () => {
    expect(resolveHostProvider("codex-b", SAMPLE_PROVIDERS)?.id).toBe("codex-b");
    expect(resolveHostProvider("codex-codexm", SAMPLE_PROVIDERS)?.id).toBe("codex");
    expect(resolveHostProvider("dsh", SAMPLE_PROVIDERS)).toBeNull();
  });
});

describe("ProviderLogo fallback artwork", () => {
  it("renders fallback SVG artwork for CodeBuddy and Devin when host providers are absent", () => {
    const codebuddyEl = ProviderLogo({ id: "codebuddy", size: "sm" });
    expect(codebuddyEl).not.toBeNull();
    const devinEl = ProviderLogo({ id: "devin", size: "sm" });
    expect(devinEl).not.toBeNull();
    const piEl = ProviderLogo({ id: "pi", size: "sm" });
    expect(piEl).not.toBeNull();
  });
});
