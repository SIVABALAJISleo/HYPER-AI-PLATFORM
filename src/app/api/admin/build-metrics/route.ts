import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    window: "7d",
    metrics: {
      buildSuccessRate: 1.0,
      avgTimeToFirstPreviewMs: 420,
      previewBuildSuccessRate: 1.0,
      topRecurringErrors: [],
    },
  });
}
