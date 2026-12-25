import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { AmpUsageScanResult } from "./amp-usage-collector";
import { getSourceIssueMessage } from "./usage-view-state";

vi.mock("@get-bb/plugin-sdk", () => ({
  defineRpcContract: <T>(contract: T) => contract,
  defineCli: <T>(cli: T) => cli,
  cliCommand: <T>(command: T) => command,
}));
import plugin, { rpcContract, syncAmp } from "../server";
import type { z } from "zod";

const databases: Database.Database[] = [];
afterEach(() => { for (const db of databases.splice(0)) db.close(); });

async function setup() {
  const db = new Database(":memory:");
  databases.push(db);
  const machines = [
    { id: "a-collector", name: "Collecting machine", status: "connected" },
    { id: "z-origin", name: "Initial machine", status: "offline" },
  ];
  let dashboard!: () => Promise<z.infer<typeof rpcContract.dashboard.output>>;
  const bb = {
    settings: { define: vi.fn() },
    cli: { register: vi.fn() },
    storage: {
      database: () => db,
      migrate: (_db: unknown, statements: string[]) => { for (const sql of statements) db.exec(sql); },
    },
    sdk: { hosts: { list: async () => machines } },
    rpc: { register: (_contract: unknown, handlers: { dashboard: typeof dashboard }) => { dashboard = handlers.dashboard; } },
    background: { service: vi.fn() },
    log: { info: vi.fn(), warn: vi.fn() },
  } as unknown as BbPluginApi;
  await plugin(bb);
  db.prepare("INSERT OR REPLACE INTO tracked_agents (agent_id, enabled) VALUES ('amp', 1)").run();
  async function scan(machineIndex: number, localInstallationId: string | null, origins: Array<string | null>, failureCount = 0) {
    const result: AmpUsageScanResult = {
      agentId: "amp", localInstallationId, threadCount: origins.length, changedThreadCount: origins.length,
      reusedThreadCount: 0, failureCount, error: failureCount ? "Export failed" : null,
      threads: origins.map((initialInstallationId, i) => ({
        threadId: `T-origin-${i}`, updated: new Date().toISOString(), initialInstallationId,
        rows: [{
          threadId: `T-origin-${i}`, day: new Date().toISOString().slice(0, 10),
          modelProviderId: "amp", model: "gpt-6-astra", project: "project", loggedCostUsd: null,
          uncachedInputTokens: 13 + i, cachedInputTokens: 7, cacheWriteTokens: 3, outputTokens: 2,
        }],
      })),
    };
    await syncAmp(bb, db as unknown as ReturnType<BbPluginApi["storage"]["database"]>, machines[machineIndex]!,
      "/home/test", new AbortController().signal, async () =>
        `__BB_AMP_USAGE_SCAN_BEGIN__\n${gzipSync(JSON.stringify(result)).toString("base64")}\n__BB_AMP_USAGE_SCAN_END__\n`);
    expect(bb.log.warn).not.toHaveBeenCalled();
  }
  return { db, dashboard, scan };
}

describe("Amp initial-machine attribution", () => {
  // BB locks each migration index to the SQL hash it first recorded. Every
  // installation lineage must keep its own order and only receive the
  // statements it has not applied, appended after that order.
  it.each([
    ["fresh", []],
    ["amp", ["amp"]],
    ["codex", ["codex"]],
    ["codex-with-amp-tables", ["codex"]],
    ["fork", ["codex", "amp-if-not-exists", "freebuff", "scan-revision"]],
    ["fork-v03", ["freebuff", "scan-revision", "codex", "amp-if-not-exists"]],
    ["upstream-v03", ["freebuff", "scan-revision"]],
  ] as const)("preserves %s migration history through upgrade and restart", async (lineage, previousTail) => {
    const db = new Database(":memory:");
    databases.push(db);
    let statements: string[] = [];
    const capture = new Error("capture migration statements");
    const migrate = vi.fn((_db: unknown, sql: string[]): void => { statements = sql; throw capture; });
    const bb = {
      settings: { define: vi.fn() },
      cli: { register: vi.fn() },
      storage: { database: () => db, migrate },
      rpc: { register: vi.fn() },
      background: { service: vi.fn() },
      log: { info: vi.fn() },
    } as unknown as BbPluginApi;
    await expect(plugin(bb)).rejects.toBe(capture);
    const hash = (sql: string) => createHash("sha256").update(sql).digest("hex");
    // Pin the already-shipped statements, not just the current implementation:
    // a fresh database follows upstream's order (9..17) and appends the fork's
    // attribution statements (18, 19) plus forkTrackedAgentsMigration (20).
    const shipped = {
      freebuff: statements[9]!,
      "scan-revision": statements[10]!,
      codex: statements[18]!,
      "amp-if-not-exists": statements[19]!,
      amp: statements[19]!.replaceAll("CREATE TABLE IF NOT EXISTS ", "CREATE TABLE "),
    };
    expect(hash(shipped.freebuff)).toBe("916d9d1360850fc27223c1a13efb1539b1dcc5b4f046942096397078a8a598bc");
    expect(hash(shipped["scan-revision"])).toBe("94146ad4db6eb0a31d092c26cc15b43a89fc975738c6ceee0707dacf7bb7fa72");
    expect(hash(shipped.codex)).toBe("db06d4e6c53132f704d8cc0cb65c38a29564324d52942f15bb464977c617176d");
    expect(hash(shipped.amp)).toBe("613d0227ce7cf7eeb4deadf4560dadab9f0ac903e063258e12a791eae8d1365d");
    expect(hash(shipped["amp-if-not-exists"])).toBe("9a4899f0345486075e03adb274c6a4e66d8601f43c113d9ab0aeebc5f4053013");
    const applied = new Map<number, string>();
    if (lineage !== "fresh") {
      const previous = [...statements.slice(0, 9), ...previousTail.map((name) => shipped[name])];
      previous.forEach((sql, index) => { db.exec(sql); applied.set(index, hash(sql)); });
      db.prepare("INSERT INTO usage_metadata VALUES ('last_completed_sync_at', '2026-09-28T12:34:56Z')").run();
      if (lineage === "fork") db.prepare("INSERT INTO usage_metadata VALUES ('fork_attribution_first_migration', '1')").run();
      if (lineage === "codex-with-amp-tables") db.exec(shipped.amp);
      if (lineage === "amp" || lineage === "codex-with-amp-tables") db.exec("INSERT INTO amp_installations VALUES ('known-installation', 'original-host')");
    }
    const before = new Map(applied);
    migrate.mockImplementation((_db, sql) => {
      // BB validates exact SQL hashes at each positional index before applying.
      sql.forEach((statement, index) => {
        if (applied.has(index)) expect(hash(statement)).toBe(applied.get(index));
      });
      db.transaction(() => {
        sql.forEach((statement, index) => {
          if (!applied.has(index)) { db.exec(statement); applied.set(index, hash(statement)); }
        });
      })();
    });
    await plugin(bb);
    await plugin(bb);
    expect(applied.size).toBe(21);
    for (const [index, digest] of before) expect(applied.get(index)).toBe(digest);
    for (const column of ["attribution", "scan_revision"]) {
      expect(db.prepare("SELECT name FROM pragma_table_info('usage_sources') WHERE name=?").get(column)).toBeTruthy();
    }
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='amp_thread_origins'").get()).toBeTruthy();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='tracked_agents'").get()).toBeTruthy();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='custom_usage_sources'").get()).toBeTruthy();
    if (lineage !== "fresh") expect(db.prepare("SELECT value FROM usage_metadata WHERE key='last_completed_sync_at'").get())
      .toEqual({ value: "2026-09-28T12:34:56Z" });
    if (lineage === "amp" || lineage === "codex-with-amp-tables") expect(db.prepare("SELECT * FROM amp_installations").all())
      .toEqual([{ installation_id: "known-installation", machine_id: "original-host" }]);
  });

  it("counts only each collecting machine's own threads and sums enrolled machines without duplicates", async () => {
    const { db, dashboard, scan } = await setup();
    await scan(0, "collector-install", ["origin-install", "collector-install", null]);
    let data = await dashboard();
    expect(data.records.map(r => [r.machineId, r.processedTokens])).toEqual([["a-collector", 26]]);
    expect(data.sources).toContainEqual(expect.objectContaining({ machineId: "a-collector", recordCount: 1 }));
    expect(data.machines.some(m => m.id === "amp-other")).toBe(false);
    expect(getSourceIssueMessage(data.machines.filter(m => m.id !== "z-origin"), data.sources)).toBeNull();
    expect(data.notice).toContain("initial machine");

    // Merely registering B must not count B's account history collected by A.
    await scan(1, "origin-install", []);
    expect((await dashboard()).records).toEqual(data.records);
    await scan(1, "origin-install", ["origin-install", "collector-install", null]);
    data = await dashboard();
    expect(data.records.map(r => [r.machineId, r.processedTokens])).toEqual(expect.arrayContaining([
      ["z-origin", 25], ["a-collector", 26],
    ]));
    expect(data.records).toHaveLength(2);
    expect(data.records.reduce((sum, r) => sum + r.processedTokens, 0)).toBe(51);
    expect(data.sources.every(s => s.recordCount === 1)).toBe(true);
    expect(data.records.find(r => r.machineId === "z-origin")?.machineName).toBe("Initial machine");
    expect(db.prepare("SELECT COUNT(*) n FROM usage_event_sources").get()).toEqual({ n: 6 });

    // Source cleanup remains scoped to the collecting machine, not attribution.
    await scan(0, "collector-install", []);
    expect((await dashboard()).records).toEqual([expect.objectContaining({ machineId: "z-origin", processedTokens: 25 })]);
    expect(db.prepare("SELECT COUNT(*) n FROM usage_event_sources").get()).toEqual({ n: 3 });
  });

  it("keeps legacy and missing identities out of the collecting machine even during partial refresh", async () => {
    const { db, dashboard, scan } = await setup();
    await scan(0, "collector-install", ["collector-install"]);
    // An upgraded database has usage sources but no initial-environment metadata.
    db.exec("DELETE FROM amp_thread_origins");
    expect((await dashboard()).records).toEqual([]);
    await scan(0, null, [], 1);
    expect((await dashboard()).records).toEqual([]);
    await scan(0, "collector-install", ["collector-install"]);
    expect((await dashboard()).records[0]).toMatchObject({ machineId: "a-collector", processedTokens: 25 });
    expect((await dashboard()).machines.some(m => m.id === "amp-other")).toBe(false);
  });

  it("needs no configuration, excludes unreadable local identity, and retains verified history on partial scans", async () => {
    const { dashboard, scan } = await setup();
    await scan(0, null, ["collector-install", null]);
    let data = await dashboard();
    expect(data.records).toEqual([]);
    expect(data.sources[0]).toMatchObject({ recordCount: 0, status: "no-data" });
    expect(data.notice).toContain("unknown origins are excluded");
    await scan(0, "collector-install", ["collector-install", null]);
    const known = (await dashboard()).records;
    expect(known).toHaveLength(1);
    await scan(0, null, [], 1);
    expect((await dashboard()).records).toEqual(known);
  });

  it("leaves non-Amp records visible without installation metadata", async () => {
    const { db, dashboard, scan } = await setup();
    await scan(0, null, [null]);
    db.exec("UPDATE usage_events SET provider_id='codex', provider_name='Codex'; UPDATE usage_sources SET provider_id='codex'");
    expect((await dashboard()).records).toEqual([
      expect.objectContaining({ agentId: "codex", machineId: "a-collector", processedTokens: 25 }),
    ]);
  });

  it("retains historical installation matches after reinstall and rejects ambiguous cloned identities", async () => {
    const { dashboard, scan } = await setup();
    await scan(0, "old-install", ["old-install"]);
    await scan(0, "new-install", ["old-install"]);
    expect((await dashboard()).records[0]).toMatchObject({ machineId: "a-collector", processedTokens: 25 });
    await scan(1, "old-install", ["old-install"]);
    expect((await dashboard()).records).toEqual([]);
  });

  it("does not let a duplicate source erase or override another source's initial identity", async () => {
    const { dashboard, scan } = await setup();
    await scan(0, "collector-install", ["collector-install"]);
    await scan(1, "origin-install", [null]);
    expect((await dashboard()).records[0]).toMatchObject({ machineId: "a-collector", processedTokens: 25 });
    await scan(1, "origin-install", ["origin-install"]);
    expect((await dashboard()).records).toEqual([]);
    await scan(0, "collector-install", ["collector-install"]);
    expect((await dashboard()).records).toEqual([]);
    await scan(1, "origin-install", []);
    expect((await dashboard()).records[0]).toMatchObject({ machineId: "a-collector", processedTokens: 25 });
  });
});
