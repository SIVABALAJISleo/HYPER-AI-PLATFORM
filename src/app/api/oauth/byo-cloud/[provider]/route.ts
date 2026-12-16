import { NextRequest, NextResponse } from "next/server";

const PROVIDER_ENV_MAP: Record<string, string[]> = {
  github: ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
  cloudflare: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"],
  vercel: ["VERCEL_CLIENT_ID", "VERCEL_CLIENT_SECRET"],
  neon: ["NEON_CLIENT_ID", "NEON_CLIENT_SECRET"],
  supabase: ["SUPABASE_CLIENT_ID", "SUPABASE_CLIENT_SECRET"],
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider } = await context.params;
  const requiredEnv = PROVIDER_ENV_MAP[provider];
  if (!requiredEnv) {
    return NextResponse.json({ ok: false, error: `Unsupported provider: ${provider}` }, { status: 400 });
  }
  const missing = requiredEnv.filter((k) => !(process.env[k] || "").trim());
  if (missing.length > 0) {
    return NextResponse.json({
      ok: false,
      status: "unconfigured",
      provider,
      requiredEnv: missing,
      message: `Configure ${missing.join(", ")} in .env to enable 1-click ${provider} OAuth.`,
    });
  }
  return NextResponse.json({ ok: true, status: "configured", provider });
}
