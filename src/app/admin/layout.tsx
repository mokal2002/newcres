import { redirect } from "next/navigation";
import { getSsrSessionUser } from "@/lib/ssr-api";
import { AdminShell } from "@/components/admin/admin-shell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSsrSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
    redirect("/dashboard");
  }

  return <AdminShell user={user}>{children}</AdminShell>;
}
