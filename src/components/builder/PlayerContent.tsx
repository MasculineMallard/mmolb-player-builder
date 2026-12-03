"use client";

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { NextAction } from "./NextAction";
import { ArchetypeSelect } from "./ArchetypeSelect";
import { BatterBaseStatsNote } from "./BatterBaseStatsNote";
import { ArsenalArchetypes } from "../pitcher/ArsenalArchetypes";
import { PlayerHeader } from "./PlayerHeader";
import { StatGridInteractive } from "./StatGridInteractive";

import { ProgressionPath } from "./ProgressionPath";
import { FoodRecommendation } from "./FoodRecommendation";
import { BoonAdvisor } from "./BoonAdvisor";
import { PitchArsenal } from "@/components/pitcher/PitchArsenal";
import { ExportShare } from "./ExportShare";
import { useBoonEmojis } from "@/hooks/use-boon-emojis";
import { useModifierLookup } from "@/hooks/use-modifier-lookup";
import { recommendStatPriorities, recommendBoonsByLevel, scoreBoons } from "@/lib/advisor";
import { computeEquippedStats } from "@/lib/equipped-stats";
import { calculateProgress, generateMilestones } from "@/lib/planner-utils";
import { optimizePitchArsenal, computePitchFitPct, computeArchetypeFitPct, computePitchChips } from "@/lib/optimizer";
import { S11, calculateDefenseTarget } from "@/lib/mechanics";
import { EMPTY_ARCHETYPE, STAT_CATEGORIES } from "@/lib/constants";
import { usePitchTypes } from "@/hooks/use-pitch-types";
import { usePlayerStore } from "@/store/player-store";
import { loadPositionDefense, pitchTypeCount } from "@/lib/evaluator-data";
import { withIntuitionSupport } from "@/lib/intuition-support";
import type { Archetype, PlayerData } from "@/lib/types";

interface PlayerContentProps {
  player: PlayerData;
  playerType: "pitcher" | "batter";
  onChangePlayer?: () => void;
  searchOpen?: boolean;
}

const EMPTY_OVERRIDES: Record<string, number> = {};

export function PlayerContent({ player: rawPlayer, playerType, onChangePlayer, searchOpen }: PlayerContentProps) {
  const [archetype, setArchetype] = useState<Archetype | null>(null);
  const prevPlayerType = useRef(playerType);
  const boonEmojis = useBoonEmojis();
  const archetypeId = usePlayerStore((s) => s.archetypeId);
  const playerTargetOverrides = usePlayerStore((s) => s.playerTargetOverrides);
  const setTargetOverrideStore = usePlayerStore((s) => s.setTargetOverride);
  const clearTargetOverridesStore = usePlayerStore((s) => s.clearTargetOverrides);
  const [positionOverride, setPositionOverride] = useState<string | null>(null);

  // Apply position override for batters
  const player = positionOverride && playerType === "batter"
    ? { ...rawPlayer, position: positionOverride }
    : rawPlayer;

  // Reset position override when player changes
  useEffect(() => {
    setPositionOverride(null); // eslint-disable-line react-hooks/set-state-in-effect -- reset on player change
  }, [rawPlayer.mmolbPlayerId]);

  useEffect(() => {
    if (prevPlayerType.current !== playerType) {
      setArchetype(null); // eslint-disable-line react-hooks/set-state-in-effect -- reset on type switch
      usePlayerStore.getState().setArchetypeId(null);
      prevPlayerType.current = playerType;
    }
  }, [playerType]);

  const isPitcher = playerType === "pitcher";
  const { pitchTypes, pitchTypesError } = usePitchTypes(isPitcher);

  // Canonical effect values refresh at their next validity boundary. Local boon
  // metadata remains available if the dynamic modifier endpoint is unreachable.
  const { lookup: boonLookup, boonList, sourceStatus: modifierSourceStatus } = useModifierLookup();

  // Per-stat totals with items, boons, and modifiers folded in (display-only; drives
  // the stat grid's Base / With-all-effects toggle, never the planning math).
  const equippedStats = useMemo(
    () => computeEquippedStats(player, boonLookup),
    [player, boonLookup],
  );

  // Load position defense weights for defense stat highlighting + targets
  const [posDefenseWeights, setPosDefenseWeights] = useState<Record<string, number>>({});
  useEffect(() => {
    let cancelled = false;
    loadPositionDefense()
      .then((data) => {
        if (cancelled) return;
        const pos = player.position?.replace(/\d+$/, "");
        if (pos && data[pos]?.stat_weights) {
          setPosDefenseWeights(data[pos].stat_weights);
        } else {
          setPosDefenseWeights({});
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [player.position]);
  const posDefenseStats = Object.keys(posDefenseWeights);

  const handleArchetypeChange = useCallback((arch: Archetype | null) => {
    setArchetype(arch);
  }, []);

  // Arsenal-first card click: drive the SAME end-state as a dropdown pick — set the
  // store archetypeId (so the dropdown value + fit% follow) AND the local archetype
  // (so NextAction and the other archetype-gated panels react). Mirrors ArchetypeSelect's
  // selection path rather than a raw setArchetypeId (review #6/#16).
  const handleArsenalSelect = useCallback((key: string, arch: Archetype) => {
    const store = usePlayerStore.getState();
    store.setArchetypeId(key);
    if (player.mmolbPlayerId) store.setPlayerArchetype(player.mmolbPlayerId, key);
    setArchetype(arch);
  }, [player.mmolbPlayerId]);

  // Distinct pitch types: drives the conditional Intuition tier in boon scoring
  // and Intuition as a runtime supporting stat
  const pitchCount = useMemo(() => pitchTypeCount(player.pitches), [player.pitches]);
  // Every planning panel reads the archetype through here, so dropdown picks, Arsenal-first
  // picks, custom builds and refreshes all get Intuition support at or above the pitch-type cutoff.
  const activeArchetype = useMemo(
    () => archetype ? withIntuitionSupport(archetype, playerType, pitchCount) : EMPTY_ARCHETYPE,
    [archetype, playerType, pitchCount],
  );
  const hasArchetype = archetype !== null;

  // Custom target overrides are saved per player + archetype in the store, so a
  // tweaked build persists and reloads when you revisit that player/archetype.
  const overrideKey = hasArchetype && archetypeId ? `${player.mmolbPlayerId}::${archetypeId}` : null;
  const targetOverrides = overrideKey ? (playerTargetOverrides[overrideKey] ?? EMPTY_OVERRIDES) : EMPTY_OVERRIDES;

  const effectiveArchetype = useMemo(() => {
    if (Object.keys(targetOverrides).length === 0) return activeArchetype;
    return {
      ...activeArchetype,
      stat_targets: { ...(activeArchetype.stat_targets ?? {}), ...targetOverrides },
    };
  }, [activeArchetype, targetOverrides]);

  const handleTargetOverride = useCallback((statName: string, target: number) => {
    if (hasArchetype && archetypeId) {
      setTargetOverrideStore(player.mmolbPlayerId, archetypeId, statName, target);
    }
  }, [hasArchetype, archetypeId, player.mmolbPlayerId, setTargetOverrideStore]);

  const handleResetTargets = useCallback(() => {
    if (hasArchetype && archetypeId) {
      clearTargetOverridesStore(player.mmolbPlayerId, archetypeId);
    }
  }, [hasArchetype, archetypeId, player.mmolbPlayerId, clearTargetOverridesStore]);

  const offenseRecommendations = useMemo(
    () => recommendStatPriorities(player.stats, effectiveArchetype, 10),
    [player.stats, effectiveArchetype]
  );
  // Defense stat recommendations from position weights
  const defenseRecommendations = useMemo(() => {
    if (Object.keys(posDefenseWeights).length === 0) return [];
    const pastDefenseLevels = player.level >= 25;
    return Object.entries(posDefenseWeights)
      .map(([statName, weight]) => {
        const current = player.stats[statName] ?? 0;
        const target = calculateDefenseTarget(weight);
        const gap = Math.max(target - current, 0);
        // After level 25, suppress defense food unless stat is critically zero
        if (pastDefenseLevels && current > 0) return null;
        const reasoning = pastDefenseLevels
          ? "Position defense stat (no defense levels remain)"
          : "Position defense stat";
        return { statName, current, target, gap, weight, priorityScore: gap * weight, reasoning };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [posDefenseWeights, player.stats, player.level]);
  const recommendations = useMemo(
    () => [...offenseRecommendations, ...defenseRecommendations],
    [offenseRecommendations, defenseRecommendations]
  );
  // For food recommendations, filter out defense+luck stats past level 25
  // (no more defense bonus levels, so defense food is wasted)
  const foodRecommendations = useMemo(() => {
    if (player.level < 25) return recommendations;
    const noFoodStats = new Set<string>([...STAT_CATEGORIES.defense, ...STAT_CATEGORIES.luck]);
    return recommendations.filter(r => !noFoodStats.has(r.statName));
  }, [recommendations, player.level]);
  const boonTimeline = useMemo(
    () => recommendBoonsByLevel(
      player.level, effectiveArchetype,
      { lesser: player.lesserBoons, greater: player.greaterBoons }
    ),
    [player.level, effectiveArchetype, player.lesserBoons, player.greaterBoons]
  );
  // Score all boons for the boon advisor (based on actual stats, not archetype)
  const allScoredBoons = useMemo(
    () => boonList.length > 0
      ? scoreBoons(player.stats, playerType, [], boonList, pitchCount)
      : [],
    [player.stats, playerType, boonList, pitchCount]
  );
  // Score the player's current boons (re-score without excluding them)
  const currentBoonScores = useMemo(() => {
    if (boonList.length === 0 || player.lesserBoons.length === 0) return [];
    const allScored = scoreBoons(player.stats, playerType, [], boonList, pitchCount);
    const takenSet = new Set(player.lesserBoons.map(b => b.toLowerCase()));
    return allScored.filter(s => takenSet.has(s.boonName.toLowerCase()));
  }, [player.stats, playerType, player.lesserBoons, boonList, pitchCount]);

  const progress = useMemo(
    () => calculateProgress(player.stats, effectiveArchetype, player.level),
    [player.stats, effectiveArchetype, player.level]
  );

  // Level-normalized archetype fit % (shared with the evaluator + ArchetypeSelect)
  const archetypeFitPct = useMemo(
    () => computeArchetypeFitPct(player.stats, effectiveArchetype, player.level),
    [player.stats, player.level, effectiveArchetype],
  );
  const pitchFitPct = useMemo(
    () => isPitcher && hasArchetype && Object.keys(pitchTypes).length > 0
      ? computePitchFitPct(player.pitches.map((p) => p.name), effectiveArchetype, pitchTypes)
      : null,
    [isPitcher, hasArchetype, pitchTypes, player.pitches, effectiveArchetype]
  );
  const milestones = useMemo(() => generateMilestones(player.level), [player.level]);
  const pitchAdvice = useMemo(
    () =>
      isPitcher && hasArchetype && Object.keys(pitchTypes).length > 0
        ? optimizePitchArsenal(
            player.stats, player.pitches.map((p) => p.name),
            effectiveArchetype, pitchTypes
          )
        : null,
    [isPitcher, hasArchetype, pitchTypes, player.stats, player.pitches, effectiveArchetype]
  );
  const priorityStatsList = useMemo(
    () => hasArchetype ? (effectiveArchetype.priority_stats ?? []) : [],
    [hasArchetype, effectiveArchetype]
  );
  const highlightStats = useMemo(
    () => {
      const stats = hasArchetype
        ? [...(effectiveArchetype.priority_stats ?? []), ...(effectiveArchetype.secondary_stats ?? [])]
        : [];
      // Add position-relevant defense stats
      if (posDefenseStats.length > 0) {
        for (const s of posDefenseStats) {
          if (!stats.includes(s)) stats.push(s);
        }
      }
      return stats;
    },
    [hasArchetype, effectiveArchetype, posDefenseStats]
  );
  const levelMechanics = useMemo(() => {
    const boonLevelsReached = (S11.boonLevels as readonly number[]).filter(l => player.level >= l).length;
    const hasPendingBoon = player.lesserBoons.length < boonLevelsReached;
    return {
      level: player.level,
      maxLevel: S11.maxLevel,
      pointsPerLevel: S11.pointsPerLevel,
      defenseBonusAmount: S11.defenseBonusAmount,
      isBoonLevel: (S11.boonLevels as readonly number[]).includes(player.level + 1),
      isDefenseLevel: (S11.defenseBonusLevels as readonly number[]).includes(player.level + 1),
      hasPendingBoon,
    };
  }, [player.level, player.lesserBoons.length]);

  const showPitchArsenal = isPitcher && player.pitches.length > 0;

  // Per-stat pitch chips: each thrown pitch's differentiating (2nd) priority stat.
  // Pitcher-only; empty for batters and until pitch-type data is loaded.
  const pitchChips = useMemo(
    () => (isPitcher && player.pitches.length > 0 && Object.keys(pitchTypes).length > 0
      ? computePitchChips(player.pitches.map((p) => p.name), pitchTypes)
      : {}),
    [isPitcher, player.pitches, pitchTypes],
  );

  return (
    <>
    {/* Share buttons portal into nav header */}
    <ExportShare player={player} archetype={hasArchetype ? activeArchetype : null} />

    {(player.modifications?.length ?? 0) > 0 && modifierSourceStatus === "unavailable" && (
      <div className="mb-2 rounded-lg border border-yellow-500/35 bg-yellow-500/10 px-3 py-2 text-sm text-yellow-500" role="status">
        Current player-modifier values are temporarily unavailable. The effects view still includes equipment and boons, but leaves those modifiers out instead of guessing.
      </div>
    )}

    <div data-player-content className="lg:grid lg:grid-cols-[420px_1fr] lg:gap-2 space-y-2 lg:space-y-0">

      {/* LEFT PANEL: Player info + Planning/Action */}
      <div className="space-y-2 min-w-0 flex flex-col">
        <PlayerHeader
          player={player}
          isPitcher={isPitcher}
          boonEmojis={boonEmojis}
          positionValue={player.position ?? ""}
          onPositionChange={(v) => setPositionOverride(v)}
          onChangePlayer={onChangePlayer}
          searchOpen={searchOpen}
        />

        <ArchetypeSelect
          playerType={playerType}
          onArchetypeChange={handleArchetypeChange}
          pitchTypes={isPitcher ? pitchTypes : undefined}
          playerPitches={isPitcher ? player.pitches.map((p) => p.name) : undefined}
        />

        <BatterBaseStatsNote isPitcher={isPitcher} />

        {isPitcher && player.pitches.length > 0 && (
          <ArsenalArchetypes
            playerStats={player.stats}
            playerPitches={player.pitches.map((p) => p.name)}
            pitchTypes={pitchTypes}
            level={player.level}
            selectedKey={archetypeId}
            onSelect={handleArsenalSelect}
          />
        )}

        {hasArchetype && (
          <NextAction
            mechanics={levelMechanics}
            statRecommendations={recommendations}
            boonTimeline={boonTimeline}
            progressPercent={archetypeFitPct}
            archetype={activeArchetype}
            topScoredBoons={allScoredBoons.length > 0 ? allScoredBoons.slice(0, 3) : undefined}
          />
        )}

        <BoonAdvisor
          scoredBoons={allScoredBoons}
          takenBoons={player.lesserBoons}
          boonEmojis={boonEmojis}
          currentBoonScores={currentBoonScores}
        />

      </div>

      {/* RIGHT PANEL: Stat Bars + Progression */}
      <div className="space-y-2 min-w-0 flex flex-col">
        <StatGridInteractive
          stats={player.stats}
          equippedStats={equippedStats}
          highlightStats={highlightStats}
          priorityStats={priorityStatsList}
          pitchChips={pitchChips}
          level={player.level}
          isPitcher={isPitcher}
          recommendations={hasArchetype ? recommendations : undefined}
          onTargetOverride={hasArchetype ? handleTargetOverride : undefined}
          onResetTargets={hasArchetype ? handleResetTargets : undefined}
          // Only overrides on stats in the current build count (a saved Intuition target is
          // left over, not applied, once the arsenal drops below the pitch-type cutoff).
          hasOverrides={Object.keys(targetOverrides).some((stat) => highlightStats.includes(stat))}
          extraColumn={
            showPitchArsenal ? (
              <PitchArsenal pitches={player.pitches} advice={pitchAdvice} inline />
            ) : undefined
          }
        />
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
          {hasArchetype && (
            <FoodRecommendation recommendations={foodRecommendations} />
          )}
          <div className="h-full">
            <ProgressionPath milestones={milestones} currentLevel={player.level} />
          </div>
        </div>
        {isPitcher && pitchTypesError && (
          <div className="bg-card border border-destructive/50 rounded-lg px-3 py-2">
            <p className="text-sm text-destructive">Failed to load pitch type data.</p>
          </div>
        )}
      </div>
    </div>
    </>
  );
}
