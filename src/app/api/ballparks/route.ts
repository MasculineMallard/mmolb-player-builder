import { NextRequest, NextResponse } from "next/server";
import { getBallparks } from "@/lib/ballpark-data";
import { checkRateLimit } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request.headers.get("x-forwarded-for") ?? "unknown");
  if (limited) return limited;

  try {
    const data = await getBallparks();
    return NextResponse.json(data, {
      headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=600" },
    });
  } catch (error) {
    console.error("Ballparks error:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Failed to load ballparks" }, { status: 500 });
  }
}
