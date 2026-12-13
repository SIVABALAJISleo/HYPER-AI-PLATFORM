import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isDatabaseConfigured } from "@/db";
import { getAuth } from "@/lib/auth";
import { AdminDashboard } from "@/components/admin/AdminDashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!isDatabaseConfigured()) {
    redirect("/login");
  }

  const session = await getAuth().api.getSession({
    headers: await headers(),
  });

  const user = session?.user as
    | { id?: string; emailVerified?: boolean; role?: string | null; banned?: boolean | null }
    | undefined;

  if (!user?.id) {
    redirect("/login?redirect=/admin");
  }
  if (user.banned) {
    redirect("/login?error=suspended");
  }
  if (!user.emailVerified) {
    redirect("/verify-email");
  }
  if ((user.role || "user") !== "admin") {
    redirect("/");
  }

  return <AdminDashboard />;
}
