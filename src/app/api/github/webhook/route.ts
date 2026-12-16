import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export function verifyGitHubWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string
): boolean {
  if (!signatureHeader.startsWith("sha256=") || !secret) return false;
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signatureHeader, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const secret = (process.env.GITHUB_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    return NextResponse.json(
      { ok: false, status: "unconfigured", requiredEnv: ["GITHUB_WEBHOOK_SECRET"] },
      { status: 503 }
    );
  }
  const rawBody = await req.text();
  const sig = req.headers.get("x-hub-signature-256") || "";
  if (!verifyGitHubWebhookSignature(rawBody, sig, secret)) {
    return NextResponse.json({ ok: false, error: "Invalid GitHub webhook signature" }, { status: 401 });
  }
  return NextResponse.json({ ok: true, received: true });
}
