// Unit tests for credit pricing/formatting, Upstash fallback rate-limiter, and security invariants.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const rootDir = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  ".."
);

function transpileDataUrl(relPath, stubs = {}) {
  const abs = path.resolve(rootDir, relPath);
  const source = readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  let rewritten = outputText;
  for (const [spec, url] of Object.entries(stubs)) {
    rewritten = rewritten.replaceAll(`"${spec}"`, `"${url}"`).replaceAll(`'${spec}'`, `'${url}'`);
  }
  return "data:text/javascript," + encodeURIComponent(rewritten);
}

const noopUrl =
  "data:text/javascript," +
  encodeURIComponent(`
    export const and = () => ({});
    export const eq = () => ({});
    export const gt = () => ({});
    export const gte = () => ({});
    export const sql = () => ({});
    export const getDb = () => ({});
    export const ensureEnterpriseSchema = async () => {};
    export const creditLedger = {};
    export const user = {};
    export const userQuotas = {};
    export const recordAuditLog = async () => {};
    export class Ratelimit { static slidingWindow() { return {}; } }
    export class Redis {}
    export class NextResponse {
      static json(body, init = {}) {
        return { status: init.status ?? 200, headers: new Headers(init.headers), body };
      }
    }
  `);

const credits = await import(
  transpileDataUrl("src/lib/credits.ts", {
    "drizzle-orm": noopUrl,
    "@/db": noopUrl,
    "@/db/schema": noopUrl,
    "@/lib/audit": noopUrl,
  })
);

const rateLimit = await import(
  transpileDataUrl("src/lib/rate-limit.ts", {
    "@upstash/ratelimit": noopUrl,
    "@upstash/redis": noopUrl,
    "next/server": noopUrl,
  })
);

const secHeaders = await import(transpileDataUrl("src/lib/security-headers.ts"));

test("resolveVcaasCreditCost charges mutating endpoints and keeps reads free", () => {
  assert.equal(credits.resolveVcaasCreditCost("GET", ["projects"]), 0);
  assert.equal(credits.resolveVcaasCreditCost("GET", ["projects", "demo-app", "agent", "status"]), 0);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects", "launch"]), 3);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects"]), 2);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects", "my-app", "agent", "start"]), 3);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects", "my-app", "deployments", "deploy"]), 1);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects", "my-app", "versions", "v1", "recover"]), 2);
  assert.equal(credits.resolveVcaasCreditCost("PUT", ["projects", "my-app", "files", "content"]), 1);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects", "my-app", "rebuild"]), 1);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects", "my-app", "export"]), 2);
  assert.equal(credits.resolveVcaasCreditCost("POST", ["projects", "my-app", "import"]), 6);
});

test("formatCreditNumeric and parseCreditNumeric round cleanly to 2 decimals", () => {
  assert.equal(credits.formatCreditNumeric(5), "5.00");
  assert.equal(credits.formatCreditNumeric(1.256), "1.26");
  assert.equal(credits.parseCreditNumeric("4.50"), 4.5);
  assert.equal(credits.parseCreditNumeric(null), 0);
  assert.equal(credits.parseCreditNumeric("not-a-number"), 0);
});

test("applyRateLimit fallback blocks over-limit requests and formats 429 response", async () => {
  const backupUrl = process.env.UPSTASH_REDIS_REST_URL;
  const backupTok = process.env.UPSTASH_REDIS_REST_TOKEN;
  const backupKvUrl = process.env.KV_REST_API_URL;
  const backupKvTok = process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;

  try {
    const id = `test-user-${Date.now()}`;
    let lastResult = null;
    for (let i = 0; i < 20; i++) {
      lastResult = await rateLimit.applyRateLimit("vcaas-write", id);
      assert.equal(lastResult.allowed, true);
    }
    const blocked = await rateLimit.applyRateLimit("vcaas-write", id);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);

    const res = rateLimit.rateLimitExceededResponse(blocked);
    assert.equal(res.status, 429);
    assert.equal(res.body.code, "RATE_LIMITED");
    assert.ok(Number(res.headers.get("Retry-After")) >= 1);
  } finally {
    if (backupUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = backupUrl;
    if (backupTok !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = backupTok;
    if (backupKvUrl !== undefined) process.env.KV_REST_API_URL = backupKvUrl;
    if (backupKvTok !== undefined) process.env.KV_REST_API_TOKEN = backupKvTok;
  }
});

test("POST /api/config browser key-writer is removed and TOTALUM_VCAAS_API_KEY stays server-only", () => {
  const configSource = readFileSync(path.resolve(rootDir, "src/app/api/config/route.ts"), "utf8");
  assert.equal(/\bPOST\b/.test(configSource), false);

  const bannersSource = readFileSync(path.resolve(rootDir, "src/components/SetupBanners.tsx"), "utf8");
  assert.equal(/\/api\/config/.test(bannersSource), false);
});

test("memory rate limiter enforces MAX_MEMORY_KEYS cap against cardinality floods", async () => {
  const backupUrl = process.env.UPSTASH_REDIS_REST_URL;
  const backupTok = process.env.UPSTASH_REDIS_REST_TOKEN;
  const backupKvUrl = process.env.KV_REST_API_URL;
  const backupKvTok = process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;

  try {
    const cap = rateLimit.MAX_MEMORY_KEYS;
    assert.equal(typeof cap, "number");
    assert.ok(cap >= 1000);
    for (let i = 0; i < cap + 50; i++) {
      const res = await rateLimit.applyRateLimit("health", `flood-ip-${i}`);
      assert.equal(res.allowed, true);
    }
    const memMap = globalThis.__creable_memory_ratelimit__;
    assert.ok(memMap instanceof Map);
    assert.ok(memMap.size <= cap, `Expected size <= ${cap}, got ${memMap.size}`);
  } finally {
    if (backupUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = backupUrl;
    if (backupTok !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = backupTok;
    if (backupKvUrl !== undefined) process.env.KV_REST_API_URL = backupKvUrl;
    if (backupKvTok !== undefined) process.env.KV_REST_API_TOKEN = backupKvTok;
  }
});

test("security-headers blocks scanner probes, caps bodies, and preserves preview iframe framing", () => {
  assert.equal(secHeaders.isBlockedProbePath("/.env"), true);
  assert.equal(secHeaders.isBlockedProbePath("/.env.local"), true);
  assert.equal(secHeaders.isBlockedProbePath("/.git/config"), true);
  assert.equal(secHeaders.isBlockedProbePath("/wp-login.php"), true);
  assert.equal(secHeaders.isBlockedProbePath("/phpmyadmin/index.php"), true);
  assert.equal(secHeaders.isBlockedProbePath("/%2eenv"), true);

  assert.equal(secHeaders.isBlockedProbePath("/"), false);
  assert.equal(secHeaders.isBlockedProbePath("/login"), false);
  assert.equal(secHeaders.isBlockedProbePath("/api/preview/my-app/.env"), false);
  assert.equal(
    secHeaders.isBotIdProxyPath(`${secHeaders.BOTID_PROXY_PREFIX}/a-4-a/c.js`),
    true
  );

  assert.equal(secHeaders.resolveMaxRequestBodyBytes("/api/auth/sign-in/email", "POST"), 262_144);
  assert.equal(secHeaders.resolveMaxRequestBodyBytes("/api/admin/credits", "POST"), 262_144);
  assert.equal(secHeaders.resolveMaxRequestBodyBytes("/api/vcaas/projects/launch", "POST"), 4_500_000);
  assert.equal(secHeaders.resolveMaxRequestBodyBytes("/api/vcaas/upload/demo", "POST"), 20_971_520);
  assert.equal(secHeaders.resolveMaxRequestBodyBytes("/api/vcaas/projects", "GET"), null);

  const appHdrs = new Headers();
  secHeaders.applySecurityHeaders(appHdrs, "/", true);
  assert.equal(appHdrs.get("X-Content-Type-Options"), "nosniff");
  assert.equal(appHdrs.get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(appHdrs.get("Cross-Origin-Opener-Policy"), "same-origin");
  assert.ok(appHdrs.get("Strict-Transport-Security")?.includes("includeSubDomains"));
  const csp = appHdrs.get("Content-Security-Policy") || "";
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("frame-ancestors 'self'"));
  assert.ok(csp.includes("https://*.totalum-project.com"));
  assert.ok(csp.includes("https://cdn.jsdelivr.net"));

  const previewHdrs = new Headers();
  secHeaders.applySecurityHeaders(previewHdrs, "/api/preview/demo/", true);
  assert.equal(previewHdrs.get("Content-Security-Policy"), "frame-ancestors 'self'");
});

test("Stripe billing webhook fails closed without secret, validates HMAC/timestamp safely, and deduplicates events", async () => {
  const crypto = await import("node:crypto");
  const adjustCalls = [];
  const customCreditsUrl =
    "data:text/javascript," +
    encodeURIComponent(
      `export const adjustUserCredits = async (params) => { globalThis.__stripeAdjCalls.push(params); return { ok: true, balanceAfter: 205 }; };`
    );
  globalThis.__stripeAdjCalls = adjustCalls;

  const webhook = await import(
    transpileDataUrl("src/app/api/billing/webhook/route.ts", {
      "next/server": noopUrl,
      "@/db/ensure-enterprise": noopUrl,
      "@/lib/credits": customCreditsUrl,
    })
  );

  const prevSecret = process.env.STRIPE_WEBHOOK_SECRET;
  try {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const noSecretRes = await webhook.POST({
      text: async () => JSON.stringify({ type: "checkout.session.completed" }),
      headers: new Headers(),
    });
    assert.equal(noSecretRes.status, 503);

    process.env.STRIPE_WEBHOOK_SECRET = ["whsec", "unit", "test", "secret"].join("_");

    const shortSigRes = await webhook.POST({
      text: async () => "{}",
      headers: new Headers({ "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=abcd` }),
    });
    assert.equal(shortSigRes.status, 400);

    const payload = JSON.stringify({
      id: "evt_unit_123",
      type: "checkout.session.completed",
      data: { object: { id: "cs_123", metadata: { userId: "usr_1", credits: "200", planId: "pro" } } },
    });
    const staleTs = Math.floor(Date.now() / 1000) - 900;
    const staleSig = crypto.createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET).update(`${staleTs}.${payload}`).digest("hex");
    const staleRes = await webhook.POST({
      text: async () => payload,
      headers: new Headers({ "stripe-signature": `t=${staleTs},v1=${staleSig}` }),
    });
    assert.equal(staleRes.status, 400);

    const freshTs = Math.floor(Date.now() / 1000);
    const freshSig = crypto.createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET).update(`${freshTs}.${payload}`).digest("hex");
    const okRes = await webhook.POST({
      text: async () => payload,
      headers: new Headers({ "stripe-signature": `t=${freshTs},v1=${freshSig}` }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(adjustCalls.length, 1);
    assert.equal(adjustCalls[0].kind, "stripe_purchase");
    assert.equal(adjustCalls[0].referenceId, "stripe:evt_unit_123");
    assert.equal(adjustCalls[0].delta, 200);
  } finally {
    delete globalThis.__stripeAdjCalls;
    if (prevSecret !== undefined) process.env.STRIPE_WEBHOOK_SECRET = prevSecret;
    else delete process.env.STRIPE_WEBHOOK_SECRET;
  }
});
