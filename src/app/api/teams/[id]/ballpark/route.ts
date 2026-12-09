import { NextRequest, NextResponse } from "next/server";
import type { LiveBallpark } from "@/lib/ballpark";
import { fetchTeamBallpark, MmolbApiNotFoundError } from "@/lib/mmolb-api";
import { checkRateLimit } from "@/lib/rate-limit";
import { validateId } from "@/lib/validation";

/** One team's park straight from the game API (MMOLDB lags about a day). */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const limited = checkRateLimit(request.headers.get("x-forwarded-for") ?? "unknown");
  if (limited) return limited;

  const { id } = await params;
  const invalid = validateId(id);
  if (invalid) return invalid;

  try {
    const team = await fetchTeamBallpark(id);
    const c = team.BallparkConfig;
    const body: LiveBallpark = {
      id: team._id,
      leagueId: team.League ?? "",
      location: team.Location ?? "",
      name: team.Name ?? "",
      emoji: team.Emoji ?? "",
      color: team.Color ?? "",
      ballparkName: team.BallparkName ?? null,
      config: c
        ? {
            surface: c.PlayingSurface,
            leftField: c.LeftFieldDepth,
            centerField: c.CenterFieldDepth,
            rightField: c.RightFieldDepth,
            wallHeight: c.WallHeight,
            basepathLength: c.BasepathLength,
            foulTerritoryLine: c.FoulTerritoryLine,
            lighting: c.Lighting,
          }
        : null,
      relics: Array.isArray(team.BallparkRelics) ? team.BallparkRelics : [],
    };
    return NextResponse.json(body, {
      headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=60" },
    });
  } catch (error) {
    if (error instanceof MmolbApiNotFoundError) {
      return NextResponse.json({ error: "Team not found" }, { status: 404 });
    }
    console.error("Team ballpark error:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Failed to fetch ballpark" }, { status: 500 });
  }
}
