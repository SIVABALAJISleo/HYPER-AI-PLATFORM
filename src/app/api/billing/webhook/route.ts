import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adjustUserCredits } from "@/lib/credits";

function verifyStripeSignature(payload: string, sigHeader: string, secret: string): boolean {
  const parts = Object.fromEntries(
    sigHeader.split(",").map((kv) => {
      const [k, v] = kv.split("=");
      return [k?.trim(), v?.trim()];
    })
  );
  if (!parts.t || !parts.v1) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${payload}`).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}

export async function POST(req: NextRequest) {
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  const rawBody = await req.text();

  if (webhookSecret) {
    const sig = req.headers.get("stripe-signature") || "";
    if (!verifyStripeSignature(rawBody, sig, webhookSecret)) {
      return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 400 });
    }
  }

  const event = JSON.parse(rawBody) as {
    type?: string;
    data?: { object?: { metadata?: { userId?: string; credits?: string; planId?: string } } };
  };

  if (event.type === "checkout.session.completed") {
    const meta = event.data?.object?.metadata;
    const userId = meta?.userId;
    const credits = Number(meta?.credits || 0);
    if (userId && Number.isFinite(credits) && credits > 0) {
      await adjustUserCredits({
        adminUserId: userId,
        targetUserId: userId,
        delta: credits,
        reason: `Stripe checkout (${meta?.planId || "plan"})`,
      });
    }
  }

  return NextResponse.json({ received: true });
}
