import { NextRequest, NextResponse } from "next/server";
import { fetchSeasonNumber } from "@/lib/mmolb-api";
import { checkRateLimit } from "@/lib/rate-limit";

/** The live season number for the header, read from the game API (cached 30 minutes server-side). */
export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request.headers.get("x-forwarded-for") ?? "unknown");
  if (limited) return limited;

  try {
    const season = await fetchSeasonNumber();
    return NextResponse.json({ season }, {
      headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=600" },
    });
  } catch (error) {
    console.error("Season error:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Failed to load season" }, { status: 500 });
  }
}
