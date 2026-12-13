import { NextRequest, NextResponse } from "next/server";
import { authFailed, resolveVcaasContext } from "@/app/api/vcaas/_shared";

const PLAN_PRICES: Record<string, { name: string; monthlyCents: number; annualCents: number; credits: number }> = {
  pro: { name: "HYPER Pro (200 Credits)", monthlyCents: 1900, annualCents: 18000, credits: 200 },
  scale: { name: "HYPER Scale (1,000 Credits)", monthlyCents: 4900, annualCents: 46800, credits: 1000 },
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

  const body = (await req.json().catch(() => null)) as { planId?: string; interval?: string } | null;
  const plan = body?.planId ? PLAN_PRICES[body.planId] : null;
  if (!plan) {
    return NextResponse.json({ ok: false, error: "Invalid planId" }, { status: 400 });
  }

  const isAnnual = body?.interval === "year";
  const amount = isAnnual ? plan.annualCents : plan.monthlyCents;
  const origin = req.nextUrl.origin;

  const form = new URLSearchParams({
    mode: "payment",
    success_url: `${origin}/?checkout=success`,
    cancel_url: `${origin}/pricing?checkout=cancelled`,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][product_data][name]": plan.name,
    "line_items[0][price_data][unit_amount]": String(amount),
    "line_items[0][quantity]": "1",
    "metadata[userId]": auth.team.userId,
    "metadata[credits]": String(plan.credits),
    "metadata[planId]": body!.planId!,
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
