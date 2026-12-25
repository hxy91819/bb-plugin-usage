import { tFor } from "./i18n";

export type UsageMachineState = {
  id: string;
  name: string;
  status?: string;
};

export type UsageSourceState = {
  machineId: string;
  status: string;
};

export type EmptyUsageView = {
  kind: "offline" | "error" | "filtered" | "no-data" | "initial";
  title: string;
  description: string;
};

function offlineMachines(machines: UsageMachineState[], sources: UsageSourceState[]) {
  const sourceOfflineIds = new Set(sources.filter((source) => source.status === "offline").map((source) => source.machineId));
  return machines.filter((machine) => (machine.status && machine.status !== "connected") || sourceOfflineIds.has(machine.id));
}

export function getSourceIssueMessage(machines: UsageMachineState[], sources: UsageSourceState[], locale = "en") {
  const offline = offlineMachines(machines, sources);
  const failedScans = sources.filter((source) => ["partial", "unavailable"].includes(source.status)).length;
  if (offline.length === 0 && failedScans === 0) return null;

  const details: string[] = [];
  if (offline.length === 1) details.push(tFor(locale, "machineIsOffline", { name: offline[0]!.name }));
  else if (offline.length > 1) details.push(tFor(locale, "nMachinesAreOffline", { count: offline.length }));
  if (failedScans === 1) details.push(tFor(locale, "oneAgentScanFailed"));
  else if (failedScans > 1) details.push(tFor(locale, "nAgentScansFailed", { count: failedScans }));

  return tFor(locale, "availableRecordsIncluded", { details: details.join("; ") });
}

export function getEmptyUsageView({
  machines,
  sources,
  hasRecordsOutsideView,
  locale = "en",
}: {
  machines: UsageMachineState[];
  sources: UsageSourceState[];
  hasRecordsOutsideView: boolean;
  locale?: string;
}): EmptyUsageView {
  const offline = offlineMachines(machines, sources);
  const allMachinesOffline = machines.length > 0 && offline.length === machines.length;
  const failedScans = sources.filter((source) => ["partial", "unavailable"].includes(source.status));

  if (allMachinesOffline) {
    const oneMachine = machines.length === 1 ? machines[0] : null;
    return {
      kind: "offline",
      title: oneMachine ? tFor(locale, "machineIsOffline", { name: oneMachine.name }) : tFor(locale, "machinesAreOffline"),
      description: oneMachine
        ? tFor(locale, "reconnectMachineSync")
        : tFor(locale, "reconnectAnyMachineSync"),
    };
  }

  if (failedScans.length > 0) {
    return {
      kind: "error",
      title: failedScans.some((source) => source.status === "partial")
        ? tFor(locale, "usageScanIncomplete")
        : tFor(locale, "usageCouldNotBeCollected"),
      description: failedScans.length === 1
        ? tFor(locale, "oneAgentScanIncompleteDesc")
        : tFor(locale, "nAgentScansIncompleteDesc", { count: failedScans.length }),
    };
  }

  if (hasRecordsOutsideView) {
    return {
      kind: "filtered",
      title: tFor(locale, "noUsageInDateRange"),
      description: offline.length === 0
        ? tFor(locale, "tryWiderRange")
        : offline.length === 1
          ? tFor(locale, "tryWiderRangeOneOffline")
          : tFor(locale, "tryWiderRangeManyOffline", { count: offline.length }),
    };
  }

  const connectedMachines = Math.max(0, machines.length - offline.length);
  if (sources.some((source) => source.status === "no-data") || connectedMachines > 0) {
    return {
      kind: "no-data",
      title: tFor(locale, "noUsageFound"),
      description: offline.length === 0
        ? tFor(locale, "noSupportedLogsFound")
        : offline.length === 1
          ? tFor(locale, "noSupportedLogsFoundOneOffline")
          : tFor(locale, "noSupportedLogsFoundManyOffline", { count: offline.length }),
    };
  }

  return {
    kind: "initial",
    title: tFor(locale, "noUsageDataYet"),
    description: tFor(locale, "syncConnectedMachine"),
  };
}
