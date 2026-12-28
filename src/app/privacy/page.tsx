import { getSsrSessionUser } from "@/lib/ssr-api";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";

export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const user = await getSsrSessionUser();
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-12 max-w-3xl space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
        <div className="space-y-4 text-sm text-muted-foreground leading-relaxed">
          <p>
            Your privacy is important to us. This Privacy Policy explains how Crescent collects,
            uses, and protects your personal information.
          </p>
          <h2 className="text-lg font-semibold text-foreground">1. Information We Collect</h2>
          <p>
            We collect account details (name, email, phone), booking records, and payment metadata
            necessary to facilitate service bookings and provider payouts.
          </p>
          <h2 className="text-lg font-semibold text-foreground">2. Security</h2>
          <p>
            Passwords are encrypted using bcrypt, sessions use HTTP-only signed tokens, and payment
            card details are handled exclusively by PCI-compliant payment processors.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
