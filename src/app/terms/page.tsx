import { getSsrSessionUser } from "@/lib/ssr-api";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";

export const dynamic = "force-dynamic";

export default async function TermsPage() {
  const user = await getSsrSessionUser();
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-12 max-w-3xl space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">Terms &amp; Conditions</h1>
        <div className="space-y-4 text-sm text-muted-foreground leading-relaxed">
          <p>
            Welcome to Crescent. By accessing or using our service marketplace platform, you
            agree to comply with these Terms and Conditions.
          </p>
          <h2 className="text-lg font-semibold text-foreground">1. Marketplace Role</h2>
          <p>
            Crescent connects customers with independent service providers. Providers are
            responsible for the quality, safety, and fulfillment of their listed services.
          </p>
          <h2 className="text-lg font-semibold text-foreground">2. Bookings &amp; Payments</h2>
          <p>
            Payments are processed securely. Platform commissions are deducted according to the
            active platform commission rate before provider payouts are disbursed.
          </p>
          <h2 className="text-lg font-semibold text-foreground">3. Cancellations &amp; Reviews</h2>
          <p>
            Reviews must reflect genuine completed experiences. Abusive or fraudulent content may
            be moderated or removed by platform administrators.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
