"use client";

import { useSyncExternalStore } from "react";
import { BASE_PATH } from "@/lib/constants";

// One season value for the whole page. Every label subscribes to it, so whichever mount's request
// succeeds updates them all. A failed request is forgotten, so the next label to mount asks again.
let season: number | null = null;
let request: Promise<void> | null = null;
const listeners = new Set<() => void>();

function parseSeason(body: unknown): number | null {
  const value = body && typeof body === "object" && "season" in body ? body.season : null;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function load() {
  request ??= fetch(`${BASE_PATH}/api/season`)
    .then(async (res) => (res.ok ? parseSeason(await res.json()) : null))
    .catch(() => null)
    .then((loaded) => {
      request = null;
      if (loaded === null) return;
      season = loaded;
      for (const listener of listeners) listener();
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (season === null) load();
  return () => {
    listeners.delete(listener);
  };
}

/** The live MMOLB season number, or null while loading or if the game API is unreachable. */
export function useSeasonNumber(): number | null {
  return useSyncExternalStore(subscribe, () => season, () => null);
}
