import { NextResponse } from "next/server";
import { getAppConfigPayload } from "@/lib/local-ai/providers";

// Reports active backend mode and configured providers WITHOUT ever exposing API keys.
export function GET() {
  return NextResponse.json({
    ok: true,
    data: getAppConfigPayload(),
  });
}
