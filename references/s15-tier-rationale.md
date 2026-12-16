# S15 attribute-tier rationale (PR-A)

Why each attribute sits in the tier it does for S15, the evidence behind it, and what the
re-tiering does to the rating distribution. Tiers are single-sourced from
`src/data/stat-tiers.json` (consumed by `evaluator-data.ts`, `percentile-builder.ts`, and
`mmolb/sample_eval.py` — no more drift).

**Primary evidence:** `mmolb/reference/s15/S15_regression_results.txt` (78 OLS models,
attribute + pitch-mix → per-outcome z-rates) and its parse `regression_summary.json`;
patch notes (`mmolb` skill `references/s15-patch-notes.md`); community build matrix
(`S15_sheets_screenshot.png`). Synthesis: `S15-PASS2-PROPOSED-DIFF.md`.

## Governing principles (Drake, 2026-08-26)
- **P1 — Tier 1 is PROVEN-ONLY.** A stat reaches T1 only when the REGRESSION confirms it.
  A patch-note buff (direction only) never promotes to T1 on its own; it waits for the stats.
- **P2 — Weigh OUTCOME VALUE, not raw Σ|coef|.** A stat's tier reflects the value of what it
  produces, not just the size of its coefficient on one metric.

## Batter tiers

| Stat | S15 | vs S10 | Outcome it drives (value) | Evidence / note |
|---|---|---|---|---|
| contact | **T1** | — | balls in play (foundational) | strong, stable across BIP models |
| performance | **T1** | — | hits-on-contact, XBH | many significant positive loadings on hit-quality DVs |
| aiming | **T1** | — | **line drives — the highest-value BIP** | held T1 over vision on **P2** (outcome value), not raw Σ |
| discipline | **T1** ⬆ | T2→T1 | lay off out-of-zone → walks/OBP | S15-buffed AND regression-proven (take/chase DVs) → P1 satisfied |
| insight | **T1** ⬆ | T2→T1 | hits-on-contact, +2B/3B | S15-buffed AND regression-positive on hit-quality → P1 satisfied |
| muscle | **T1** | — | home runs | proven on HR DV, though S15-nerfed on 2B/3B — **watch** |
| vision | T2 | — | swing at strikes (contact decision) | strong Σ (e.g. z_take_rate −0.0281, t=−15.8) but lower-value outcome → **P2** keeps it T2 |
| lift | T2 | — | fly balls | proven, mid-value outcome |
| speed | T2 | — | infield hits / baserunning | modest |
| intimidation | T2 ⬇ | T1→T2 | small +take-rate | only a small effect (z_take_rate +0.0040, t=2.8) — demoted off T1 |
| determination | T2 | — | diffuse | kept mid |
| cunning | **T3** ⬇ | T2→T3 | less chase, more HBP → niche OBP | z_rate −0.0183 (t=−9.5): it *reduces* swings; niche tool, not a core driver |
| selflessness | T3 | — | SacFly / situational | negligible |
| wisdom | T3 | — | minor | negligible |

**Net batter moves:** discipline T2→T1, insight T2→T1 (both regression-proven per **P1**);
intimidation T1→T2; cunning T2→T3. aiming holds T1 over vision per **P2**.

## Pitcher tiers — UNCHANGED S10→S15

| Stat | S15 | Note |
|---|---|---|
| velocity, control, rotation, stuff, presence | **T1** | unchanged; the proven pitcher core |
| accuracy | **T2** | **reversed** the proposed accuracy→T1 promotion (**P1**): it rested on a patch-note buff; the regression (Σ≈0.027) does not prove T1. Stays T2 as a "watch." |
| deception, persuasion, guts, stamina | T2 | unchanged |
| intuition, defiance | T3 | unchanged in S15. Intuition's real effect is the multi-pitch all-attribute bonus, invisible to a per-season attribute regression — a **conditional bonus** was deferred to PR-H, not a tier move. defiance ≈ 0. **S17 update below: Intuition is now conditional (T2 at 4+ pitch types, T3 below), via `conditional` in `src/data/stat-tiers.json`; this replaces the deferred PR-H.** |

The only pitcher-side change in PR-A is **reconciling `sample_eval.py` to this (unchanged) set** —
Python had wrongly ended PITCHER_T1 with `deception`, put `presence` in T2, and left `accuracy`
at weight-0. All three surfaces now read the same JSON.

**S17 update (2026-12-02).** Intuition is now conditional: **T2 (counts half) for pitchers with 4 or more pitch types, T3 (counts zero) below 4.** Batters have no Intuition. It is realized through `conditional` in `src/data/stat-tiers.json`, so the single source above still holds. This replaces the deferred PR-H. Basis: the S17 patch notes (2026-11-13) raised Intuition's effect 9900%, and a sweep of 3,908 qualified S17 regular-season pitchers (`plans/intuition-tiers/sweep-s17/REPORT.md`) found that for 4-6 pitch pitchers +1 SD Intuition (86 pts) goes with +0.55 pp K% and -0.12 runs per 27 outs (p < .0001, replicated in both halves), versus no effect at 1-2 pitch types and about half at 3. Run value per 100 pts is 0.11 at 4 pitches, 0.13 at 5 and 0.23 at 6, about the same as velocity or stamina and a third of presence. The S15 text above stays as history.

**S17 run-value update (2026-12-16, owner call).** Four moves, from the S17 run values in the draft-score models
(`mmolb/artifacts/draft-score/`: batters = RE24 runs per 600 PA per +100 points over 3,803 qualified S17 batters,
`batter-sweep/REPORT.md`; pitchers = runs saved per 27 outs per +100 over 3,908 qualified S17 pitchers, the same data
as `plans/intuition-tiers/sweep-s17/`):

| Stat | Was | Now | S17 value per +100 | Why |
|---|---|---|---|---|
| cunning | T3 | **T1** | 5.1 runs/600 PA, 2nd of 16 batting stats (2.9 at the low end, rising to 6.2 past 300) | The S15 regression saw fewer swings; S17 run value shows it is a core driver, and it gains as it climbs |
| velocity | T1 | **T2** | 0.17 runs/27 outs, 6th of 12 | The other T1 stats run 0.23 (control) to 0.38 (presence); velocity sits with accuracy (0.18) and deception (0.16) |
| guts | T2 | **T3** | 0.13 | Lowest of the old T2 set; starters' Stamina+Guts below 350 combined is worth more (draft-score starter rule), not modelled here |
| persuasion | T2 | **T3** | 0.14 | Second-lowest of the old T2 set |

Stamina stays T2 (0.15). Discipline (3.0) stays T1 although its S17 value sits with the T2 batting stats; that was
not part of this change. The rating effect is the intended re-pricing; `parity-expected.json`, the boon golden and the
stat-tier tests were regenerated under the new lists. Intuition keeps its conditional rule and now shows a star in
the Attributes list.

## Distribution impact — measured on the REAL app engine (not Python /0.85)

`src/lib/__tests__/calibration.test.ts` scores two FROZEN live samples
(`references/s15-calibration-sample*.json`, seeds 999 & 12345) through the production engine —
the **live attribute-percentile path**, `percentileToScore(ratio, table)` — under S10 vs S15
batter tiers:

| | STAR | STRONG | ROSTER | FRINGE | MULCH | verdict churn |
|---|---|---|---|---|---|---|
| seed999 S10 | 6.6% | 7.8% | 24.0% | 13.6% | 48.1% | — |
| seed999 **S15** | 6.6% | 8.1% | 24.0% | 12.4% | 48.8% | **14.0%** |
| seed12345 S10 | 7.9% | 11.7% | 18.8% | 12.0% | 49.6% | — |
| seed12345 **S15** | 7.9% | 11.1% | 19.4% | 11.7% | 49.9% | **14.7%** |

**The S15 tier change moves every tier's marginal by ≤1.3pp on both seeds, while reshuffling
~14% of individual players** toward the newly-valued stats (discipline/insight up, intimidation/
cunning down). This is the intended effect with a safe blast radius.

**S17 run-value re-tier (2026-12-16).** The same test now also scores two frozen S18 samples
(`references/s18-calibration-sample*.json`, seeds 999 & 12345, pulled 2026-12-16 with each pitcher's
pitch-type count) under `s17-intuition-4pitch-1` vs `s17-run-values-1`, overall and per role. The S15
pair has no pitch counts and the S15 re-tier left pitchers alone, so it could not measure this change.

| | STAR | STRONG | ROSTER | FRINGE | MULCH | verdict churn |
|---|---|---|---|---|---|---|
| seed999 old, all | 7.6% | 10.1% | 20.4% | 11.3% | 50.6% | — |
| seed999 **new**, all | 6.7% | 10.4% | 19.5% | 13.1% | 50.3% | **36.6%** |
| seed12345 old, all | 7.1% | 10.0% | 19.7% | 13.2% | 50.0% | — |
| seed12345 **new**, all | 6.8% | 10.3% | 19.7% | 14.5% | 48.7% | **34.2%** |

Overall, every verdict's share moves ≤1.8pp, so the thresholds hold by the same ≤2pp gate. Per role:
batters' FRINGE share rises 4.3 / 3.9pp (from ROSTER and MULCH alike; the S15 re-tier moved batter
shares up to 2.3pp), pitchers' shares move ≤2.0pp. Churn is batters 31.7 / 27.7% (S15: 27.7 / 28.9%)
and pitchers 41.5 / 40.6%, the largest because Velocity leaves T1. A random reshuffle at these shares
would churn about 61-72%. The test guards ≤2pp overall, ≤5pp per role and 3-50% churn per role.

### Why thresholds were NOT retuned (deviation from the proposed-diff plan)
`S15-PASS2-PROPOSED-DIFF.md` planned to retune STAR/STRONG/ROSTER/FRINGE to "preserve the shape,"
because a preview measured a large upward shift. **That preview used `pass2_distribution_preview.py`,
which scores attributes on the Python `/0.85` RAW-ratio path.** The production app scores attributes
as a **percentile RANK against a table that is itself regenerated under the new tiers** — a
self-normalizing metric. So the app-path distribution barely moves (above), and the planned retune
would be a fix for a shift that never happens in the app. It would also *perturb* the current shape.
**Decision: RECOMMENDATION_THRESHOLDS stay 65/55/42/35** (and Python `TIERS` unchanged to match).
The calibration test asserts the ≤2pp neutrality on both seeds as a permanent guard.

### Open decision for Drake (Q2 — NOT part of this tier change)
On the current early-S15 sample ~48-50% of players are MULCH and STAR runs ~7%, because most
players have no current-season regular-season stats yet (they score on attr+growth only). If you
want STAR to be rarer (the "top 2-3%" aspiration in the proposed diff) or MULCH less dominant, that
is an **absolute recalibration of generosity** affecting the whole app regardless of tiers — a
separate decision from the S15 re-tiering. Recommend revisiting mid-season when stat coverage is
high, rather than calibrating thresholds against a stats-sparse early-season sample.

## Cross-surface guards shipped with this change
- **Single source:** `src/data/stat-tiers.json` (app + percentile builder + Python CLI).
- **Cross-engine parity:** `cross-engine-parity.test.ts` + `parity-fixture.json`/`parity-expected.json`
  — TS and Python produce identical ratings; re-check Python with
  `python sample_eval.py --from-file mmolb-player-builder-next/references/parity-fixture.json`
  (its default tiers are origin/main's; add `--tiers <checkout>/src/data/stat-tiers.json` to check a branch).
- **BoonAdvisor shift bounded:** `boon-golden.test.ts` + `__fixtures__/boon-scores-s15.json`
  pins the intentional boon-ranking change (discipline/insight boons gain weight; intimidation/
  cunning penalties re-price).
- **Distribution neutrality:** `calibration.test.ts` (±2pp both seeds; S17 arm also per role).
