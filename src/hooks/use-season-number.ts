"use client";

import { useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/constants";

// One request per page load, shared by every caller. A failure clears it so the next mount retries.
let request: Promise<number | null> | null = null;

function loadSeason(): Promise<number | null> {
  request ??= fetch(`${BASE_PATH}/api/season`)
    .then(async (res) => {
      const body: unknown = res.ok ? await res.json() : null;
      const season = body && typeof body === "object" && "season" in body ? body.season : null;
      return typeof season === "number" && Number.isInteger(season) && season > 0 ? season : null;
    })
    .catch(() => null)
    .then((season) => {
      if (season === null) request = null;
      return season;
    });
  return request;
}

/** The live MMOLB season number, or null while loading or if the game API is unreachable. */
export function useSeasonNumber(): number | null {
  const [season, setSeason] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadSeason().then((n) => {
      if (!cancelled) setSeason(n);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return season;
}
