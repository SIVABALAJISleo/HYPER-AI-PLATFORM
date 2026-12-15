import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { adjustUserCredits } from "@/lib/credits";

const MAX_SIGNATURE_AGE_SECONDS = 300;

function verifyStripeSignature(payload: string, sigHeader: string, secret: string): boolean {
  const parts = Object.fromEntries(
    sigHeader.split(",").map((kv) => {
      const idx = kv.indexOf("=");
      if (idx === -1) return [kv.trim(), ""];
      return [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()];
    })
  );
  if (!parts.t || !parts.v1 || !/^\d+$/.test(parts.t) || !/^[0-9a-f]+$/i.test(parts.v1)) {
    return false;
  }
  const timestamp = Number(parts.t);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > MAX_SIGNATURE_AGE_SECONDS) {
    return false;
  }
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${payload}`).digest();
  const actual = Buffer.from(parts.v1, "hex");
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export async function POST(req: NextRequest) {
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  if (!webhookSecret) {
    return NextResponse.json(
      { ok: false, error: "Stripe webhook secret is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const sig = req.headers.get("stripe-signature") || "";
  if (!verifyStripeSignature(rawBody, sig, webhookSecret)) {
    return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 400 });
  }

  let event: {
    id?: string;
    type?: string;
    data?: {
      object?: {
        id?: string;
        metadata?: { userId?: string; credits?: string; planId?: string };
      };
    };
  };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ ok: false, error: "Malformed JSON payload" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const obj = event.data?.object;
    const meta = obj?.metadata;
    const userId = meta?.userId;
    const credits = Number(meta?.credits || 0);
    if (userId && Number.isFinite(credits) && credits > 0) {
      await ensureEnterpriseSchema().catch(() => {});
      const refSuffix = event.id || obj?.id;
      await adjustUserCredits({
        adminUserId: userId,
        targetUserId: userId,
        delta: credits,
        kind: "stripe_purchase",
        referenceId: refSuffix ? `stripe:${refSuffix}` : undefined,
        planId: meta?.planId || "pro",
        monthlyCreditsGrant: credits,
        reason: `Stripe checkout (${meta?.planId || "plan"})`,
      });
    }
  }

  return NextResponse.json({ received: true });
}
