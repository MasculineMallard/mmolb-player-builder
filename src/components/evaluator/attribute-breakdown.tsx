"use client";

import { useId, useState } from "react";
import { conditionalTierNote, getStatTiers, ROLE_STATS } from "@/lib/evaluator-data";
import { STAT_DISPLAY_MAX } from "@/lib/utils";
import type { PlayerRole } from "@/lib/evaluator-types";

function tierLabel(stat: string, tiers: ReturnType<typeof getStatTiers>): { tier: string; color: string } {
  if (tiers.T1.includes(stat)) return { tier: "T1", color: "var(--chart-1)" };
  if (tiers.T2.includes(stat)) return { tier: "T2", color: "var(--muted-foreground)" };
  return { tier: "T3", color: "var(--muted-foreground)" };
}

function barColor(value: number, tier: string): string {
  if (tier === "T1") {
    if (value >= STAT_DISPLAY_MAX) return "var(--chart-3)"; // green — elite
    if (value >= STAT_DISPLAY_MAX * 0.4) return "var(--chart-1)"; // blue — good
    if (value > 0) return "var(--scale-poor)"; // gold — developing
    return "var(--chart-4)"; // red — missing
  }
  return "var(--muted-foreground)"; // gray for T2/T3
}

/** Star after a stat whose tier depends on pitch count. A button so tap, click or
 *  keyboard shows the rule under the row; screen readers get it as the description. */
function TierRuleStar({ stat, note, ruleId, open, onToggle }: {
  stat: string; note: string; ruleId: string; open: boolean; onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="text-xs text-yellow-400 leading-none rounded-sm focus-visible:outline focus-visible:outline-1 focus-visible:outline-yellow-400"
      title={`Tier depends on pitch types: ${note}`}
      aria-label={`${stat} tier rule`}
      aria-describedby={ruleId}
      aria-expanded={open}
      aria-controls={ruleId}
      onClick={onToggle}
    >
      ★
    </button>
  );
}

export function AttributeBreakdown({
  stats,
  role,
  pitchCount = 0,
}: {
  stats: Record<string, number>;
  role: PlayerRole;
  pitchCount?: number;
}) {
  const roleStats = ROLE_STATS[role];
  const tiers = getStatTiers(role, pitchCount);
  const idBase = useId();
  const [openRule, setOpenRule] = useState<string | null>(null);

  // Sort: T1 first, then T2, then T3. Within tier, sort by value descending.
  const sorted = [...roleStats].sort((a, b) => {
    const ta = tierLabel(a, tiers);
    const tb = tierLabel(b, tiers);
    const tierOrder = { T1: 0, T2: 1, T3: 2 };
    const ao = tierOrder[ta.tier as keyof typeof tierOrder] ?? 3;
    const bo = tierOrder[tb.tier as keyof typeof tierOrder] ?? 3;
    if (ao !== bo) return ao - bo;
    return (stats[b] ?? 0) - (stats[a] ?? 0);
  });

  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2">
      <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-2">
        <span className="w-0.5 h-3 bg-primary/40 rounded-full" />
        Attributes
      </h3>
      <div className="space-y-1">
        {sorted.map((stat) => {
          const value = stats[stat] ?? 0;
          const { tier, color } = tierLabel(stat, tiers);
          const pct = Math.min(100, (value / STAT_DISPLAY_MAX) * 100);
          const isT3 = tier === "T3";
          const note = conditionalTierNote(role, stat);
          const ruleId = `${idBase}-${stat}-rule`;
          const ruleOpen = openRule === stat;

          return (
            <div key={stat}>
              <div className={isT3 ? "opacity-40" : ""}>
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-[11px] font-bold w-5 text-center"
                      style={{ color }}
                    >
                      {tier}
                    </span>
                    <span className="capitalize">{stat}</span>
                    {note && (
                      <TierRuleStar stat={stat} note={note} ruleId={ruleId} open={ruleOpen}
                        onToggle={() => setOpenRule(ruleOpen ? null : stat)} />
                    )}
                  </div>
                  <span className="font-mono text-muted-foreground">{value}</span>
                </div>
                <div className="h-[11px] bg-muted/80 rounded-full overflow-hidden mt-0.5">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: barColor(value, tier),
                    }}
                  />
                </div>
              </div>
              {note && (
                <p id={ruleId} hidden={!ruleOpen} className="text-xs text-muted-foreground mt-0.5 pl-6">
                  Tier depends on pitch types: {note}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
