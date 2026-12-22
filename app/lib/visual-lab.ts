import type { BuildConfig, Part } from "@/app/lib/types";

/** Read-only GPU scenario for the lab: preserves every other category and never mutates a saved build. */
export function simulateLabGpu(source: BuildConfig, gpuId: string | null): BuildConfig {
  return {
    ...source,
    parts: {
      ...source.parts,
      gpu: gpuId ? [gpuId] : [],
    },
  };
}

export function labBuildLabel(source: "current" | "draft"): string {
  return source === "current" ? "Meu PC atual" : "Montagem do Montador";
}

export type RulerAxis = "gpu" | "cooler";

function dimension(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** Compare registered millimetres only. Camera and mesh coordinates are illustrative. */
export function measureClearance(axis: RulerAxis, part?: Part, chassis?: Part) {
  const gpu = axis === "gpu";
  const unsupported = !gpu && part?.specs.coolerType === "AIO";
  const size = unsupported ? null : dimension(part?.specs[gpu ? "length" : "height"]);
  const limit = dimension(chassis?.specs[gpu ? "gpuLength" : "coolerHeight"]);
  const gap = size === null || limit === null ? null : limit - size;
  return { size, limit, gap, unsupported };
}
