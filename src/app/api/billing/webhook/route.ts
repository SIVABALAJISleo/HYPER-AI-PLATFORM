import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ensureEnterpriseSchema } from "@/db/ensure-enterprise";
import { adjustUserCredits } from "@/lib/credits";

const MAX_SIGNATURE_AGE_SECONDS = 300;
const processedWebhookKeys = new Set<string>();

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

export function verifyCashfreeSignature(
  rawBody: string,
  signatureHeader: string,
  timestampHeader: string,
  secret: string
): boolean {
  if (!signatureHeader || !timestampHeader || !secret) return false;
  const tsNum = Number(timestampHeader);
  if (!Number.isFinite(tsNum)) return false;
  const tsSeconds = tsNum > 1e12 ? Math.floor(tsNum / 1000) : Math.floor(tsNum);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - tsSeconds) > MAX_SIGNATURE_AGE_SECONDS) {
    return false;
  }

  const expectedBase64 = crypto
    .createHmac("sha256", secret)
    .update(`${timestampHeader}${rawBody}`)
    .digest("base64");
  const expectedBuf = Buffer.from(expectedBase64, "utf8");
  const actualBuf = Buffer.from(signatureHeader.trim(), "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const cashfreeSig = req.headers.get("x-webhook-signature") || "";
  const cashfreeTs = req.headers.get("x-webhook-timestamp") || "";
  const stripeSig = req.headers.get("stripe-signature") || "";

  // Cashfree webhook path
  if (cashfreeSig || cashfreeTs) {
    const cfSecret = (process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_SECRET_KEY || "").trim();
    if (!cfSecret) {
      return NextResponse.json(
        { ok: false, status: "unconfigured", error: "CASHFREE_WEBHOOK_SECRET is not configured." },
        { status: 503 }
      );
    }
    if (!verifyCashfreeSignature(rawBody, cashfreeSig, cashfreeTs, cfSecret)) {
      return NextResponse.json({ ok: false, error: "Invalid Cashfree webhook signature" }, { status: 400 });
    }

    let cfEvent: {
      type?: string;
      event_time?: string;
      data?: {
        order?: {
          order_id?: string;
          order_amount?: number;
          order_tags?: { userId?: string; credits?: string; planId?: string };
        };
        payment?: { cf_payment_id?: string; payment_status?: string };
        refund?: { cf_refund_id?: string; refund_amount?: number; refund_status?: string };
      };
    };
    try {
      cfEvent = JSON.parse(rawBody) as typeof cfEvent;
    } catch {
      return NextResponse.json({ ok: false, error: "Malformed JSON payload" }, { status: 400 });
    }

    const orderId = cfEvent.data?.order?.order_id || "";
    const paymentId = cfEvent.data?.payment?.cf_payment_id || "";
    const tags = cfEvent.data?.order?.order_tags;
    const userId = tags?.userId || "";
    const credits = Number(tags?.credits || 0);
    const idempotencyKey = `cashfree:${cfEvent.type || "event"}:${orderId || paymentId}`;

    if (processedWebhookKeys.has(idempotencyKey)) {
      return NextResponse.json({ received: true, duplicate: true, idempotencyKey });
    }

    if (
      (cfEvent.type === "PAYMENT_SUCCESS_WEBHOOK" || cfEvent.type === "ORDER_PAID") &&
      userId &&
      Number.isFinite(credits) &&
      credits > 0
    ) {
      await ensureEnterpriseSchema().catch(() => {});
      await adjustUserCredits({
        adminUserId: userId,
        targetUserId: userId,
        delta: credits,
        kind: "cashfree_purchase",
        referenceId: idempotencyKey,
        planId: tags?.planId || "pro",
        monthlyCreditsGrant: credits,
        reason: `Cashfree payment (${tags?.planId || "plan"})`,
      });
      processedWebhookKeys.add(idempotencyKey);
    } else if (
      (cfEvent.type === "REFUND_PROCESSED" || cfEvent.type === "REFUND_STATUS_WEBHOOK") &&
      userId &&
      Number.isFinite(credits) &&
      credits > 0
    ) {
      await ensureEnterpriseSchema().catch(() => {});
      await adjustUserCredits({
        adminUserId: userId,
        targetUserId: userId,
        delta: -Math.abs(credits),
        kind: "cashfree_refund_clawback",
        referenceId: idempotencyKey,
        reason: `Cashfree refund clawback (${orderId || paymentId})`,
      });
      processedWebhookKeys.add(idempotencyKey);
    }

    return NextResponse.json({ received: true, idempotencyKey });
  }

  // Stripe webhook path
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
  if (!webhookSecret) {
    return NextResponse.json(
      { ok: false, status: "unconfigured", error: "Stripe webhook secret is not configured." },
      { status: 503 }
    );
  }

  if (!verifyStripeSignature(rawBody, stripeSig, webhookSecret)) {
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

  const refSuffix = event.id || event.data?.object?.id;
  const stripeKey = refSuffix ? `stripe:${refSuffix}` : "";
  if (stripeKey && processedWebhookKeys.has(stripeKey)) {
    return NextResponse.json({ received: true, duplicate: true, idempotencyKey: stripeKey });
  }

  if (event.type === "checkout.session.completed") {
    const obj = event.data?.object;
    const meta = obj?.metadata;
    const userId = meta?.userId;
    const credits = Number(meta?.credits || 0);
    if (userId && Number.isFinite(credits) && credits > 0) {
      await ensureEnterpriseSchema().catch(() => {});
      await adjustUserCredits({
        adminUserId: userId,
        targetUserId: userId,
        delta: credits,
        kind: "stripe_purchase",
        referenceId: stripeKey,
        planId: meta?.planId || "pro",
        monthlyCreditsGrant: credits,
        reason: `Stripe checkout (${meta?.planId || "plan"})`,
      });
      if (refSuffix) processedWebhookKeys.add(stripeKey);
    }
  }

  return NextResponse.json({ received: true });
}
