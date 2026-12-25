import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildLocaleLookupChain,
  EN_USAGE_MESSAGES,
  localizeAgentDescription,
  localizePoolMessage,
  localizeServerNotice,
  localizeWindowLabel,
  tFor,
} from "./i18n";
import { USAGE_LOCALE_CATALOGS } from "./locales/index";
import { limitCardNotice, limitStatusTag } from "./limit-card";
import { limitHint, unusedWindowSummary } from "./limit-guidance";
import { formatLimitReset, formatLimitValue, type UnifiedProviderLimit } from "./provider-limits";
import { providerResetAction, resetCreditExpiry } from "./provider-resets";
import { getEmptyUsageView, getSourceIssueMessage } from "./usage-view-state";
import { agentStatusText, type SettingsAgent } from "../components/agents-settings";

const ALLOWED_SIDECAR_SECTIONS = new Set([
  "manifest",
  "themes",
  "commands",
  "settings",
  "navPanels",
  "sidebarFooter",
]);
const MAX_SIDECAR_BYTES = 128 * 1024;

function extractPlaceholders(text: string): string[] {
  const tokens = new Set<string>();
  for (const match of text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)) {
    tokens.add(match[1]!);
  }
  return [...tokens].sort();
}

function collectLeafKeys(obj: unknown, prefix = ""): Map<string, string> {
  const result = new Map<string, string>();
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return result;
  for (const [key, value] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      result.set(next, value);
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [nestedKey, nestedValue] of collectLeafKeys(value, next)) {
        result.set(nestedKey, nestedValue);
      }
    }
  }
  return result;
}

describe("usage plugin L3 i18n catalogs", () => {
  const enKeys = Object.keys(EN_USAGE_MESSAGES).sort();

  it("keeps non-empty English default messages", () => {
    for (const [key, value] of Object.entries(EN_USAGE_MESSAGES)) {
      expect(value.trim().length, `EN_USAGE_MESSAGES.${key} must not be empty`).toBeGreaterThan(0);
    }
  });

  it("maintains full key, non-empty, and placeholder parity for zh-CN and zh-TW", () => {
    for (const locale of ["zh-CN", "zh-TW"] as const) {
      const catalog = USAGE_LOCALE_CATALOGS[locale];
      expect(catalog, `missing catalog for ${locale}`).toBeDefined();
      const targetKeys = Object.keys(catalog).sort();
      expect(targetKeys, `${locale} keys must match EN_USAGE_MESSAGES`).toEqual(enKeys);

      for (const key of enKeys) {
        const enValue = EN_USAGE_MESSAGES[key as keyof typeof EN_USAGE_MESSAGES];
        const localized = catalog[key as keyof typeof EN_USAGE_MESSAGES];
        expect(typeof localized, `${locale}.${key} must be a string`).toBe("string");
        expect(localized!.trim().length, `${locale}.${key} must not be empty`).toBeGreaterThan(0);
        expect(
          extractPlaceholders(localized!),
          `${locale}.${key} placeholders must match en`,
        ).toEqual(extractPlaceholders(enValue));
      }
    }
  });

  it("resolves BCP-47 fallback chains consistently with aina", () => {
    expect(buildLocaleLookupChain("zh-CN")).toEqual(["zh-cn", "zh-hans", "zh", "en"]);
    expect(buildLocaleLookupChain("zh-SG")).toEqual(["zh-sg", "zh-cn", "zh-hans", "zh", "en"]);
    expect(buildLocaleLookupChain("zh-HK")).toEqual(["zh-hk", "zh-tw", "zh-hant", "zh", "en"]);
    expect(buildLocaleLookupChain("zh-Hans-TW")).toEqual(["zh-hans-tw", "zh-cn", "zh-hans", "zh", "en"]);
    expect(buildLocaleLookupChain("ja-JP")).toEqual(["ja-jp", "ja", "en"]);
    expect(tFor("zh-HK", "rawTokenCost")).toBe("原始 Token 費用");
    expect(tFor("zh-SG", "rawTokenCost")).toBe("原始 Token 费用");
    expect(tFor("ja", "rawTokenCost")).toBe("Raw token cost");
  });
});

describe("usage plugin L1/L2 sidecar locales", () => {
  const localesDir = join(process.cwd(), "locales");

  it("ships valid zh-CN and zh-TW sidecar catalogs with full parity", () => {
    const files = readdirSync(localesDir).filter((name) => name.endsWith(".json")).sort();
    expect(files).toEqual(["zh-CN.json", "zh-TW.json"]);

    const leafMaps = new Map<string, Map<string, string>>();
    for (const fileName of files) {
      const fullPath = join(localesDir, fileName);
      expect(statSync(fullPath).size).toBeLessThanOrEqual(MAX_SIDECAR_BYTES);
      const parsed = JSON.parse(readFileSync(fullPath, "utf8")) as Record<string, unknown>;
      for (const section of Object.keys(parsed)) {
        expect(ALLOWED_SIDECAR_SECTIONS.has(section), `${fileName} unknown section ${section}`).toBe(true);
      }
      const leaves = collectLeafKeys(parsed);
      expect(leaves.get("navPanels.usage.title")).toBeTruthy();
      expect(leaves.get("manifest.name")).toBeTruthy();
      expect(leaves.get("manifest.description")).toBeTruthy();
      for (const settingKey of [
        "codexHomes",
        "piSessionRoots",
        "primeSessionRoots",
        "extraUsageRoots",
        "codexProfileHomes",
        "discoverCodexSiblings",
      ]) {
        expect(leaves.get(`settings.${settingKey}.label`)).toBeTruthy();
        expect(leaves.get(`settings.${settingKey}.description`)).toBeTruthy();
      }
      for (const [key, value] of leaves) {
        expect(value.trim().length, `${fileName}:${key} must not be empty`).toBeGreaterThan(0);
      }
      leafMaps.set(fileName, leaves);
    }

    expect([...leafMaps.get("zh-CN.json")!.keys()].sort()).toEqual(
      [...leafMaps.get("zh-TW.json")!.keys()].sort(),
    );
  });
});

describe("localized helper outputs", () => {
  const sampleLimit: UnifiedProviderLimit = {
    id: "codex\0acct",
    providerId: "codex",
    providerName: "Codex",
    accountEmail: "dev@example.com",
    planLabel: "Pro",
    windows: [{ label: "5 hours", usedPercent: 88, resetsAt: "2026-12-25T15:30:00.000Z" }],
    status: "ok",
    error: null,
    lastUpdatedAt: "2026-12-25T12:00:00.000Z",
    machines: [],
    poolAccount: {
      id: "acct-1",
      label: "dev@example.com",
      status: "exhausted",
      emptyMessage: "No usage limits reported yet.",
    },
  };

  it("localizes view states, limit cards, resets, and server notices", () => {
    const now = Date.parse("2026-12-25T12:00:00.000Z");

    expect(
      getSourceIssueMessage([{ id: "m1", name: "MacBook", status: "offline" }], [], "zh-CN"),
    ).toBe("MacBook 已离线。已包含可用记录。");

    expect(
      getEmptyUsageView({
        machines: [{ id: "m1", name: "MacBook", status: "offline" }],
        sources: [],
        hasRecordsOutsideView: false,
        locale: "zh-TW",
      }),
    ).toEqual({
      kind: "offline",
      title: "MacBook 已離線",
      description: "請重新連線此電腦，再同步用量以檢查本機歷程。",
    });

    expect(formatLimitReset("2026-12-25T13:30:00.000Z", now, "zh-CN")).toBe("1 小时 30 分钟后重置");
    expect(formatLimitValue(sampleLimit.windows[0]!, "zh-CN")).toBe("已用 88%");
    expect(limitStatusTag(sampleLimit, "zh-CN")).toEqual({ label: "已达上限", tone: "danger" });
    expect(providerResetAction(sampleLimit, now, "zh-CN")?.label).toBe("重置选项");
    expect(
      resetCreditExpiry({ availableCount: 1, credits: [{ expiresAt: "2026-12-25T14:00:00.000Z" }] }, now, "zh-CN")?.label,
    ).toBe("2 小时后过期");

    const notice = limitCardNotice(
      { ...sampleLimit, status: "error", error: "401 Unauthorized" },
      now + 5 * 60_000,
      false,
      "zh-CN",
    );
    expect(notice?.title).toBe("账号池认证失败");
    expect(notice?.stale?.label).toBe("当前显示 5 分钟前的数值");

    expect(localizeWindowLabel("Weekly", "zh-CN")).toBe("每周");
    expect(localizeWindowLabel("Weekly", "zh-TW")).toBe("每週");
    expect(localizePoolMessage("No usage limits reported yet.", "zh-CN")).toBe("暂未上报用量限制。");
    expect(localizeServerNotice("Prompts and message content are never stored.", "zh-CN")).toBe(
      "提示词与消息内容绝不会被存储。",
    );

    expect(localizeAgentDescription({ id: "codex", kind: "builtin", description: "OpenAI's coding agent" }, "zh-CN")).toBe("OpenAI 编程智能体");
    expect(localizeAgentDescription({ id: "custom-goose", kind: "custom", description: "Custom · 2 machines" }, "zh-TW")).toBe("自訂 · 2 台電腦");

    const lowHint = limitHint({
      ...sampleLimit,
      poolAccount: { ...sampleLimit.poolAccount!, status: "ready" },
    }, {}, now, false, "zh-CN");
    expect(lowHint?.title).toBe("余量偏低");
    expect(lowHint?.note).toContain("剩余 12%");

    const unusedSummary = unusedWindowSummary({
      ...sampleLimit,
      windows: [{ label: "5 hours", usedPercent: 20, resetsAt: "2026-12-25T14:00:00.000Z" }],
    }, now, "zh-TW");
    expect(unusedSummary).toBe("剩餘 80%，2 小時後重設");

    const sampleAgent: SettingsAgent = {
      id: "amp", name: "Amp", kind: "builtin", primary: false, description: "Amp CLI thread token usage",
      source: "Amp CLI threads", enabled: true, tokens30d: 0, lastUsedDay: null, status: "cli-missing",
      error: null, failedMachines: [], foundOn: [], missingOn: [], suggestStop: false, machines: [],
      newMachines: [], refreshing: false, refreshError: null, offlineOn: [],
    };
    expect(agentStatusText(sampleAgent, "zh-CN").label).toBe("缺少 Amp CLI");
    expect(agentStatusText(sampleAgent, "zh-TW").label).toBe("缺少 Amp CLI");
  });
});
