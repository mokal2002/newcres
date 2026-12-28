import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSsrSessionUser } from "@/lib/ssr-api";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";

export const metadata: Metadata = {
  title: "Dashboard",
};

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getSsrSessionUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 bg-muted/20">
        <Suspense fallback={<div className="container mx-auto p-8">Loading dashboard...</div>}>
          <DashboardShell user={user} />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
