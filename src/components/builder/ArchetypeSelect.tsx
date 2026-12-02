"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { usePlayerStore } from "@/store/player-store";
import { isAbortError } from "@/lib/utils";
import { createJsonCache, isNonArrayObject } from "@/lib/json-cache";
import { STAT_CATEGORIES } from "@/lib/constants";
import { computePitchFitPct, computeArchetypeFitPct } from "@/lib/optimizer";
import { pitchTypeCount } from "@/lib/evaluator-data";
import { isArchetypeAvailable, withIntuitionSupport } from "@/lib/intuition-support";
import type { Archetype, PitchTypesMap } from "@/lib/types";

interface ArchetypeSelectProps {
  playerType: "pitcher" | "batter";
  onArchetypeChange: (archetype: Archetype | null) => void;
  pitchTypes?: PitchTypesMap;
  playerPitches?: string[];
}

interface ArchetypeMap {
  [key: string]: Archetype;
}

const archetypeLoaders: Record<string, () => Promise<ArchetypeMap>> = {};

function getArchetypeLoader(playerType: string): () => Promise<ArchetypeMap> {
  if (!archetypeLoaders[playerType]) {
    archetypeLoaders[playerType] = createJsonCache<ArchetypeMap>(
      `/data/archetypes/${playerType}_archetypes.json`,
      (d): d is ArchetypeMap => isNonArrayObject(d)
    );
  }
  return archetypeLoaders[playerType];
}

/**
 * Order archetype entries best-fit-first for the dropdown.
 * Batter: by stat-fit. Pitcher: by pitch-fit first, stat-fit as tiebreak — so the
 * dropdown's #1 matches the arsenal-first pitcher card (PR-D). Archetypes with no
 * pitch-fit data sort as if -1 (after any with real pitch fit). Key is the final
 * stable tiebreak so the order is deterministic. Pure + exported for direct testing.
 */
export function sortArchetypeEntries(
  entries: [string, Archetype][],
  statFit: Map<string, number>,
  pitchFit: Map<string, number | null>,
  role: "pitcher" | "batter",
): [string, Archetype][] {
  return [...entries].sort(([ka], [kb]) => {
    if (role === "pitcher") {
      const pa = pitchFit.get(ka) ?? -1;
      const pb = pitchFit.get(kb) ?? -1;
      if (pb !== pa) return pb - pa;
    }
    const sa = statFit.get(ka) ?? 0;
    const sb = statFit.get(kb) ?? 0;
    if (sb !== sa) return sb - sa;
    return ka.localeCompare(kb);
  });
}

/** Get all stat names relevant for a player type */
function getStatsForType(playerType: string): string[] {
  const hidden = playerType === "pitcher" ? ["batting", "baserunning"] : ["pitching"];
  const hiddenSet = new Set(hidden);
  const stats: string[] = [];
  for (const [cat, names] of Object.entries(STAT_CATEGORIES)) {
    if (!hiddenSet.has(cat)) {
      stats.push(...names);
    }
  }
  return stats;
}

function CustomArchetypeEditor({
  playerType,
  onSave,
}: {
  playerType: string;
  onSave: (arch: Archetype) => void;
}) {
  const allStats = getStatsForType(playerType);
  const [priority, setPriority] = useState<Set<string>>(new Set());
  const [secondary, setSecondary] = useState<Set<string>>(new Set());

  const toggleStat = (stat: string) => {
    if (priority.has(stat)) {
      // priority -> secondary
      setPriority((prev) => { const n = new Set(prev); n.delete(stat); return n; });
      setSecondary((prev) => new Set(prev).add(stat));
    } else if (secondary.has(stat)) {
      // secondary -> none
      setSecondary((prev) => { const n = new Set(prev); n.delete(stat); return n; });
    } else {
      // none -> priority
      setPriority((prev) => new Set(prev).add(stat));
    }
  };

  const handleSave = () => {
    const priorityArr = [...priority];
    const secondaryArr = [...secondary];
    const weights: Record<string, number> = {};
    for (const s of priorityArr) weights[s] = 2.0;
    for (const s of secondaryArr) weights[s] = 1.0;

    onSave({
      name: "Custom Build",
      emoji: "🔧",
      description: "Your custom stat priority build.",
      priority_stats: priorityArr,
      secondary_stats: secondaryArr,
      stat_weights: weights,
    });
  };

  return (
    <div className="mt-3 space-y-3">
      <p className="text-sm text-muted-foreground">
        Click stats to cycle: none → <span className="text-primary">core</span> → <span className="text-foreground">secondary</span> → none
      </p>
      <div className="flex flex-wrap gap-1.5">
        {allStats.map((stat) => {
          const isPri = priority.has(stat);
          const isSec = secondary.has(stat);
          return (
            <button
              key={stat}
              onClick={() => toggleStat(stat)}
              className={`text-sm px-2 py-1 rounded capitalize transition-colors ${
                isPri
                  ? "bg-primary/20 text-primary border border-primary/40"
                  : isSec
                    ? "bg-muted text-foreground border border-border"
                    : "bg-muted/50 text-muted-foreground border border-transparent hover:border-border"
              }`}
            >
              {stat}
            </button>
          );
        })}
      </div>
      <button
        onClick={handleSave}
        disabled={priority.size === 0}
        className="text-sm bg-primary text-primary-foreground px-4 py-1.5 rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
      >
        Apply Custom Build
      </button>
    </div>
  );
}

export function ArchetypeSelect({
  playerType,
  onArchetypeChange,
  pitchTypes,
  playerPitches,
}: ArchetypeSelectProps) {
  const [archetypes, setArchetypes] = useState<ArchetypeMap>({});
  const [loadError, setLoadError] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [customArch, setCustomArch] = useState<Archetype | null>(null);
  const archetypeId = usePlayerStore((s) => s.archetypeId);
  const setArchetypeId = usePlayerStore((s) => s.setArchetypeId);
  const setPlayerArchetype = usePlayerStore((s) => s.setPlayerArchetype);
  const playerArchetypes = usePlayerStore((s) => s.playerArchetypes);
  const player = usePlayerStore((s) => s.player);

  useEffect(() => {
    setLoadError(false); // eslint-disable-line react-hooks/set-state-in-effect -- reset before async fetch
    let cancelled = false;
    getArchetypeLoader(playerType)()
      .then((data) => {
        if (!cancelled) setArchetypes(data);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isAbortError(err)) return;
        console.error("Archetype load failed:", err);
        setArchetypes({});
        setLoadError(true);
      });
    return () => { cancelled = true; };
  }, [playerType]);

  // Distinct pitch types: from the builder's prop, else the stored player (the shop passes none).
  const pitchCount = useMemo(
    () => pitchTypeCount(playerPitches ? playerPitches.map((name) => ({ name })) : player?.pitches),
    [playerPitches, player?.pitches],
  );

  // Restore archetype from per-player mapping, then fall back to global archetypeId
  useEffect(() => {
    if (Object.keys(archetypes).length === 0) return;
    const playerId = player?.mmolbPlayerId;
    const stored = playerId ? playerArchetypes[playerId] : null;
    // A saved id that is not an archetype here (a stale or mistyped link key, a renamed
    // archetype, the other page's key) counts as no pick, so the fallback still applies.
    // Own keys only: a link key like "constructor" must not match Object.prototype.
    const savedId = stored && (stored === "__custom" || Object.hasOwn(archetypes, stored)) ? stored : null;
    const restoreId = savedId ?? archetypeId;
    // The last-used fallback never carries an Intuition build (Arsenal Sage) to a pitcher
    // below the cutoff; only this player's own saved or shared pick opens it there.
    if (savedId == null && restoreId && Object.hasOwn(archetypes, restoreId)
      && !isArchetypeAvailable(archetypes[restoreId], pitchCount)) {
      setArchetypeId(null);
      onArchetypeChange(null);
      return;
    }
    if (restoreId && restoreId !== "__custom" && Object.hasOwn(archetypes, restoreId)) {
      if (restoreId !== archetypeId) setArchetypeId(restoreId);
      onArchetypeChange(archetypes[restoreId]);
    } else if (!restoreId) {
      // Nothing saved (e.g. cleared after a recompose): keep the parent in step
      // with the empty dropdown instead of holding the previous player's pick.
      onArchetypeChange(null);
    }
  }, [player?.mmolbPlayerId, archetypes]); // eslint-disable-line react-hooks/exhaustive-deps -- restore on player/archetype load

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const key = e.target.value || null;
    const playerId = player?.mmolbPlayerId;
    if (key === "__custom") {
      setShowCustom(true);
      setArchetypeId("__custom");
      if (playerId) setPlayerArchetype(playerId, "__custom");
      onArchetypeChange(null);
      return;
    }
    setShowCustom(false);
    setArchetypeId(key);
    if (playerId) setPlayerArchetype(playerId, key);
    onArchetypeChange(key ? archetypes[key] : null);
  };

  const handleCustomSave = useCallback((arch: Archetype) => {
    setShowCustom(false);
    setCustomArch(arch);
    onArchetypeChange(arch);
  }, [onArchetypeChange]);

  const selectedArch = archetypeId === "__custom"
    ? customArch
    : archetypeId && Object.hasOwn(archetypes, archetypeId) ? archetypes[archetypeId] : null;
  const selectedFitPct = selectedArch && player ? computeArchetypeFitPct(player.stats, selectedArch, player.level) : null;

  // Chips show Intuition when it joins the build at runtime (display only; fit stays as published).
  const chipArch = selectedArch ? withIntuitionSupport(selectedArch, playerType, pitchCount) : null;

  // Intuition builds are listed only at or above the pitch-type cutoff. The current pick
  // always stays listed so a restored or shared pick still shows as selected.
  const visibleEntries = useMemo(
    () => Object.entries(archetypes).filter(
      ([key, arch]) => key === archetypeId || isArchetypeAvailable(arch, pitchCount),
    ),
    [archetypes, archetypeId, pitchCount],
  );

  // Compute fit % for each archetype for dropdown display
  const fitPcts = useMemo(() => {
    if (!player || visibleEntries.length === 0) return new Map<string, number>();
    const map = new Map<string, number>();
    for (const [key, arch] of visibleEntries) {
      map.set(key, computeArchetypeFitPct(player.stats, arch, player.level));
    }
    return map;
  }, [player, visibleEntries]);

  // Compute pitch fit % for each archetype
  const pitchFitPcts = useMemo(() => {
    if (!playerPitches?.length || !pitchTypes || visibleEntries.length === 0)
      return new Map<string, number | null>();
    const map = new Map<string, number | null>();
    for (const [key, arch] of visibleEntries) {
      map.set(key, computePitchFitPct(playerPitches, arch, pitchTypes));
    }
    return map;
  }, [playerPitches, pitchTypes, visibleEntries]);

  const selectedPitchFitPct = selectedArch && playerPitches?.length && pitchTypes
    ? computePitchFitPct(playerPitches, selectedArch, pitchTypes)
    : null;

  // Order the dropdown best-fit-first once a player is loaded (else keep JSON order).
  const sortedEntries = useMemo(() => {
    if (!player || visibleEntries.length === 0) return visibleEntries;
    return sortArchetypeEntries(visibleEntries, fitPcts, pitchFitPcts, playerType);
  }, [visibleEntries, fitPcts, pitchFitPcts, player, playerType]);

  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2">
      <label className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-1 flex items-center gap-2">
        <span className="w-0.5 h-3 bg-primary/40 rounded-full" />
        Archetype
        {selectedArch && selectedFitPct != null && player && (
          <span className="normal-case tracking-normal font-normal text-muted-foreground">
            {selectedFitPct}% stat{selectedPitchFitPct != null && (<> · {selectedPitchFitPct}% pitch</>)} <span className="opacity-60">(Lv. {player.level})</span>
          </span>
        )}
        {player && sortedEntries.length > 1 && (
          <span className="normal-case tracking-normal font-normal text-muted-foreground/60 text-xs ml-auto">
            sorted by fit
          </span>
        )}
      </label>
      {loadError && (
        <p className="text-sm text-destructive mb-2">Failed to load archetypes.</p>
      )}
      <select
        value={archetypeId ?? ""}
        onChange={handleChange}
        className="w-full bg-muted border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
      >
        <option value="">Select an archetype...</option>
        {sortedEntries.map(([key, arch]) => {
          const pct = fitPcts.get(key);
          const pitchPct = pitchFitPcts.get(key);
          const pctLabel = pct != null
            ? pitchPct != null ? ` ${pct}% / ${pitchPct}%` : ` ${pct}%`
            : "";
          return (
            <option key={key} value={key}>
              {arch.emoji ? `${arch.emoji} ` : ""}{arch.name}{pctLabel}
            </option>
          );
        })}
        <option value="__custom">🔧 Custom Build...</option>
      </select>

      {showCustom && (
        <CustomArchetypeEditor playerType={playerType} onSave={handleCustomSave} />
      )}

      {selectedArch && (
        <div className="mt-2">
          <div className="flex gap-1.5 flex-wrap mb-1.5">
            {chipArch?.priority_stats?.slice(0, 4).map((stat) => (
              <span
                key={stat}
                className="text-sm bg-primary/15 text-primary px-2 py-0.5 rounded capitalize font-medium"
              >
                {stat}
              </span>
            ))}
            {chipArch?.secondary_stats?.map((stat) => (
              <span
                key={stat}
                className="text-sm bg-muted text-foreground px-2 py-0.5 rounded capitalize"
              >
                {stat}
              </span>
            ))}
          </div>
          {selectedArch.recommended_pitches && selectedArch.recommended_pitches.length > 0 && playerPitches && (
            <div className="flex gap-1.5 flex-wrap mb-1.5">
              {selectedArch.recommended_pitches.map((pitch) => {
                const has = playerPitches.includes(pitch);
                const info = pitchTypes?.[pitch];
                const label = info?.name ?? pitch.toUpperCase();
                return (
                  <span
                    key={pitch}
                    className={`text-xs px-2 py-0.5 rounded-full border ${
                      has
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                        : "bg-muted/50 text-muted-foreground/50 border-border/50"
                    }`}
                  >
                    {label}
                  </span>
                );
              })}
            </div>
          )}
          {archetypeId !== "__custom" && (
            <p className="text-sm text-muted-foreground">
              {selectedArch.description}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
