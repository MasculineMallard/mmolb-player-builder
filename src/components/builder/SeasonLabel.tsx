"use client";

import { useSeasonNumber } from "@/hooks/use-season-number";

/** "Season N" from the live game; nothing until it loads. */
export function SeasonLabel() {
  const season = useSeasonNumber();
  if (season === null) return null;
  return <span className="text-sm text-muted-foreground">Season {season}</span>;
}
