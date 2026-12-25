import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProviderLogo, ProviderLogoCatalog, resolveHostProvider, type HostProviderRecord } from "./provider-logo";

function render(id: string, name: string, logoUrl?: string) {
  return renderToStaticMarkup(<ProviderLogoCatalog.Provider value={[{ id, name, logoUrl }]}>
    <ProviderLogo id={id} name={name} />
  </ProviderLogoCatalog.Provider>);
}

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

  it("renders fallback SVG artwork for CodeBuddy, Amp, Devin, and Pi when host providers are absent", () => {
    expect(render("codebuddy", "CodeBuddy")).toContain("<svg");
    expect(render("amp", "Amp")).toContain("<svg");
    expect(render("devin", "Devin")).toContain("<svg");
    expect(render("pi", "Pi")).toContain("<svg");
  });
});

describe("custom agent branding", () => {
  it("matches exact custom names and slugs to bundled agent logos", () => {
    const cursor = render("cursor", "Cursor");
    expect(render("custom-cursor", "Work agent")).toBe(cursor);
    expect(render("custom-work", "Cursor")).toBe(cursor);
    expect(render("custom-work", "Claude Code")).toBe(render("claude", "Claude"));
  });
  it("gives unknown or similarly named products an initial, not another product's logo", () => {
    expect(render("custom-mystery", "Mystery Agent")).toContain(">M</span>");
    expect(render("custom-cursor-clone", "Cursor Clone")).toContain(">C</span>");
    expect(render("custom-constructor", "Constructor")).toContain(">C</span>");
    expect(render("custom-private", "私のエージェント")).toContain(">私</span>");
  });
  it("uses a registered HTTPS image without injecting markup or a referrer", () => {
    const html = render("custom-example", "Example", "https://agent.example/logo.svg");
    expect(html).toContain('<img src="https://agent.example/logo.svg"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain('alt=""');
  });
  it("ignores invalid persisted URLs and falls back to bundled marks or initials", () => {
    expect(render("custom-cursor", "Cursor", "javascript:alert(1)")).toBe(render("cursor", "Cursor"));
    expect(render("custom-example", "Example", "file:///tmp/logo.svg")).toContain(">E</span>");
  });
  it("preserves built-in account logo resolution", () => {
    expect(render("codex-work", "Codex (work)")).toBe(render("codex", "Codex"));
    expect(render("unknown-provider", "Unknown")).toBe("");
  });
});
