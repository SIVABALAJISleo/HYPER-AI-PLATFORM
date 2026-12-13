import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins/admin";
import { Resend } from "resend";
import { getDb, isDatabaseConfigured } from "@/db";
import { schema } from "@/db/schema";
import { extractClientIp, recordAuditLog } from "@/lib/audit";
import { grantInitialFreeCredits } from "@/lib/credits";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getAdminEmails(): Set<string> {
  const raw = (process.env.ADMIN_EMAILS || "").trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function resolveAppBaseUrl(): string {
  const explicit = (process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercelProd = (process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim();
  if (vercelProd) return `https://${vercelProd.replace(/^https?:\/\//, "")}`;
  const vercelPreview = (process.env.VERCEL_URL || "").trim();
  if (vercelPreview) return `https://${vercelPreview.replace(/^https?:\/\//, "")}`;
  return `http://localhost:${process.env.PORT || "3000"}`;
}

function createAuthInstance() {
  const secret = (process.env.BETTER_AUTH_SECRET || "").trim();
  const baseURL = resolveAppBaseUrl();
  const emailVerificationEnabled = Boolean((process.env.RESEND_API_KEY || "").trim());

  return betterAuth({
    secret: secret || undefined,
    baseURL,
    trustedOrigins: (request) => {
      const reqHost = request?.headers.get("x-forwarded-host") || request?.headers.get("host");
      return [
        baseURL,
        process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim().replace(/^https?:\/\//, "")}`
          : undefined,
        process.env.VERCEL_URL
          ? `https://${process.env.VERCEL_URL.trim().replace(/^https?:\/\//, "")}`
          : undefined,
        reqHost && /^[^/]+\.vercel\.app$/.test(reqHost) ? `https://${reqHost}` : undefined,
      ];
    },
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: emailVerificationEnabled,
    },
    emailVerification: {
      sendOnSignUp: emailVerificationEnabled,
      sendOnSignIn: emailVerificationEnabled,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        if (getAdminEmails().has((user.email || "").toLowerCase())) {
          return;
        }
        const resendKey = (process.env.RESEND_API_KEY || "").trim();
        if (!resendKey) {
          throw new Error("RESEND_API_KEY is not configured.");
        }
        const from = (process.env.EMAIL_FROM || "HYPER STUDIO <onboarding@resend.dev>").trim();
        const resend = new Resend(resendKey);
        const safeUrl = escapeHtml(url);
        const safeName = escapeHtml(user.name || user.email);

        const { error } = await resend.emails.send({
          from,
          to: user.email,
          subject: "Verify your HYPER AI PLATFORM email address",
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; padding: 24px;">
              <h2 style="margin: 0 0 12px; color: #18181b;">Verify your email</h2>
              <p style="margin: 0 0 16px; color: #3f3f46; line-height: 1.5;">
                Hi ${safeName}, confirm your email address to activate your HYPER AI PLATFORM account and receive your starter credits.
              </p>
              <a href="${safeUrl}" style="display: inline-block; background: #18181b; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 8px; font-weight: 500;">
                Verify email
              </a>
              <p style="margin: 18px 0 0; font-size: 12px; color: #71717a; word-break: break-all;">
                Or copy this link: ${safeUrl}
              </p>
            </div>
          `,
        });

        if (error) {
          throw new Error(`Resend failed: ${error.message}`);
        }
      },
      afterEmailVerification: async (verifiedUser, request) => {
        const ip = extractClientIp(request);
        await grantInitialFreeCredits(verifiedUser.id, ip);
        await recordAuditLog({
          actorUserId: verifiedUser.id,
          targetUserId: verifiedUser.id,
          action: "user.email_verified",
          resourceType: "user",
          resourceId: verifiedUser.id,
          ipAddress: ip,
          details: { email: verifiedUser.email },
        });
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (newUser) => {
            const admins = getAdminEmails();
            const isBootstrapAdmin =
              typeof newUser.email === "string" && admins.has(newUser.email.toLowerCase());
            return {
              data: {
                ...newUser,
                role: isBootstrapAdmin ? "admin" : (newUser.role || "user"),
                emailVerified:
                  isBootstrapAdmin || !emailVerificationEnabled
                    ? true
                    : Boolean(newUser.emailVerified),
              },
            };
          },
          after: async (createdUser, ctx) => {
            const ip = extractClientIp(ctx?.request);
            if (createdUser.emailVerified) {
              await grantInitialFreeCredits(createdUser.id, ip);
            }
            await recordAuditLog({
              actorUserId: createdUser.id,
              targetUserId: createdUser.id,
              action: "user.signup",
              resourceType: "user",
              resourceId: createdUser.id,
              ipAddress: ip,
              details: { email: createdUser.email, role: createdUser.role || "user" },
            });
          },
        },
      },
      session: {
        create: {
          after: async (createdSession, ctx) => {
            await recordAuditLog({
              actorUserId: createdSession.userId,
              targetUserId: createdSession.userId,
              action: "user.signin",
              resourceType: "session",
              resourceId: createdSession.id,
              ipAddress: createdSession.ipAddress || extractClientIp(ctx?.request),
            });
          },
        },
      },
    },
    plugins: [admin(), nextCookies()],
  });
}

const GLOBAL_AUTH_KEY = "__creable_better_auth__";
type AuthInstance = ReturnType<typeof createAuthInstance>;

export function getAuth(): AuthInstance {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured.");
  }
  const g = globalThis as unknown as Record<string, AuthInstance | undefined>;
  if (!g[GLOBAL_AUTH_KEY]) {
    g[GLOBAL_AUTH_KEY] = createAuthInstance();
  }
  return g[GLOBAL_AUTH_KEY]!;
}
