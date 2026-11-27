/**
 * POA scale policy — "it depends on the user's PC".
 *
 * POA never rejects an input because of a hard-coded megabyte/gigabyte cap.
 * The only real limits are the host's CPU, RAM, disk and time — and those are
 * reported as measured observations, not as policy refusals. Operators can
 * override budgets with environment variables; defaults are generous and
 * streaming paths are preferred over whole-file buffering.
 */

import * as os from "node:os";

export interface HostBudget {
  cpuCount: number;
  totalMemBytes: number;
  freeMemBytes: number;
  maxOldSpaceBytes: number;
  overrides: Record<string, string | undefined>;
}

export function hostBudget(): HostBudget {
  return {
    cpuCount: os.cpus().length,
    totalMemBytes: os.totalmem(),
    freeMemBytes: os.freemem(),
    maxOldSpaceBytes: process.memoryUsage().heapTotal,
    overrides: {
      POA_MAX_BUILD_MS: process.env.POA_MAX_BUILD_MS,
      POA_DECOMPILE_MAX_FUNCTIONS: process.env.POA_DECOMPILE_MAX_FUNCTIONS,
      POA_LIFT_TIMEOUT_MS: process.env.POA_LIFT_TIMEOUT_MS,
      POA_VERIFY_TIMEOUT_MS: process.env.POA_VERIFY_TIMEOUT_MS,
      POA_STREAM_THRESHOLD_BYTES: process.env.POA_STREAM_THRESHOLD_BYTES,
    },
  };
}

export function numericOverride(name: keyof HostBudget["overrides"], fallback: number): number {
  const raw = hostBudget().overrides[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Default 4 hours; override with POA_MAX_BUILD_MS. Big games take as long as the PC needs. */
export function buildTimeoutMs(): number {
  return numericOverride("POA_MAX_BUILD_MS", 4 * 60 * 60 * 1000);
}

/** No fixed cap by default; operator may raise the function budget for large games. */
export function decompileMaxFunctions(fallback = 40): number {
  return numericOverride("POA_DECOMPILE_MAX_FUNCTIONS", fallback);
}

/** Files at/above this size are processed with streaming/chunked readers. */
export function streamThresholdBytes(): number {
  return numericOverride("POA_STREAM_THRESHOLD_BYTES", 256 * 1024 * 1024);
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
}

/**
 * Feasibility note for a large input — based on measured host resources,
 * never a refusal. Returned in tool reports so the user knows the machine's
 * actual budget for this port.
 */
export function scaleNote(sizeBytes: number): string {
  const b = hostBudget();
  const ratio = b.totalMemBytes > 0 ? sizeBytes / b.totalMemBytes : 0;
  const strategy = sizeBytes >= streamThresholdBytes() ? "streaming/chunked" : "in-memory";
  return `input ${sizeLabel(sizeBytes)} (${(ratio * 100).toFixed(1)}% of host RAM), ${strategy} path, `
    + `${b.cpuCount} CPU(s), ${sizeLabel(b.freeMemBytes)} free RAM. No POA size cap — host resources decide.`;
}
