import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";

const PLAN_PRICES: Record<string, { name: string; tiers: Record<number, number>; defaultCredits: number; monthlyCents: number }> = {
  pro: {
    name: "HYPER Pro",
    defaultCredits: 20,
    monthlyCents: 500,
    tiers: { 20: 500, 50: 1200, 100: 2400, 200: 4500 },
  },
  business: {
    name: "HYPER Business",
    defaultCredits: 100,
    monthlyCents: 5000,
    tiers: { 100: 5000, 200: 9500, 400: 18000, 800: 34000 },
  },
  enterprise: {
    name: "HYPER Enterprise",
    defaultCredits: 800,
    monthlyCents: 68000,
    tiers: { 800: 68000, 1600: 128000, 3200: 240000 },
  },
  scale: {
    name: "HYPER Scale (1,000 Credits)",
    defaultCredits: 1000,
    monthlyCents: 4900,
    tiers: { 1000: 4900 },
  },
};

export async function POST(req: NextRequest) {
  const auth = await resolveVcaasContext(req, { rateScope: "vcaas-write" });
  if (authFailed(auth)) return auth.response;

  const stripeKey = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!stripeKey) {
    return NextResponse.json(
      { ok: false, error: "STRIPE_SECRET_KEY is not configured yet. Add it in Vercel Environment Variables to enable live checkout." },
      { status: 503 }
    );
  }

  const body = (await req.json().catch(() => null)) as { planId?: string; credits?: number; interval?: string } | null;
  const planId = body?.planId || "";
  const plan = planId ? PLAN_PRICES[planId] : null;
  if (!plan) {
    return NextResponse.json({ ok: false, error: "Invalid planId" }, { status: 400 });
  }

  const credits = typeof body?.credits === "number" && plan.tiers[body.credits] ? body.credits : plan.defaultCredits;
  const baseMonthlyCents = plan.tiers[credits] ?? plan.monthlyCents;
  const isAnnual = body?.interval === "year";
  const amount = isAnnual ? baseMonthlyCents * 10 : baseMonthlyCents;
  const origin = req.nextUrl.origin;

  const form = new URLSearchParams({
    mode: "payment",
    success_url: `${origin}/?checkout=success`,
    cancel_url: `${origin}/pricing?checkout=cancelled`,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][product_data][name]": `${plan.name} (${credits} monthly credits + rollover)`,
    "line_items[0][price_data][unit_amount]": String(amount),
    "line_items[0][quantity]": "1",
    "metadata[userId]": auth.team.userId,
    "metadata[credits]": String(credits),
    "metadata[planId]": planId,
  });

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });

  const data = (await res.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
  if (!res.ok || !data?.url) {
    return NextResponse.json(
      { ok: false, error: data?.error?.message || "Failed to create Stripe checkout session" },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, url: data.url });
}

export async function createCashfreeV3Order(params: {
  orderId: string;
  amountInr: number;
  customerId: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl: string;
}): Promise<
  | { ok: true; order_id: string; payment_session_id: string }
  | { ok: false; status: "unconfigured" | "error"; requiredEnv?: string[]; message: string }
> {
  const clientId = (process.env.CASHFREE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.CASHFREE_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      status: "unconfigured",
      requiredEnv: ["CASHFREE_CLIENT_ID", "CASHFREE_CLIENT_SECRET"],
      message: "Cashfree Hosted Checkout v3 credentials are not configured.",
    };
  }

  const baseUrl =
    process.env.CASHFREE_ENV === "sandbox"
      ? "https://sandbox.cashfree.com/pg/orders"
      : "https://api.cashfree.com/pg/orders";

  const res = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-version": "2025-01-01",
      "x-client-id": clientId,
      "x-client-secret": clientSecret,
    },
    body: JSON.stringify({
      order_id: params.orderId,
      order_amount: params.amountInr,
      order_currency: "INR",
      customer_details: {
        customer_id: params.customerId,
        customer_email: params.customerEmail,
        customer_phone: params.customerPhone,
      },
      order_meta: {
        return_url: params.returnUrl,
      },
      order_tags: {
        checkout_context: "hyper_credits",
      },
    }),
  });

  const data = (await res.json().catch(() => null)) as {
    order_id?: string;
    payment_session_id?: string;
    message?: string;
  } | null;

  if (!res.ok || !data?.payment_session_id) {
    return {
      ok: false,
      status: "error",
      message: data?.message || `Cashfree API returned HTTP ${res.status}`,
    };
  }

  return {
    ok: true,
    order_id: data.order_id || params.orderId,
    payment_session_id: data.payment_session_id,
  };
}
