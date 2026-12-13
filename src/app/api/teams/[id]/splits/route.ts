import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { getTeamSplits } from "@/lib/team-splits-data";
import { validateId } from "@/lib/validation";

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
    return NextResponse.json(await getTeamSplits(id), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Team splits unavailable" }, { status: 503 });
  }
}
