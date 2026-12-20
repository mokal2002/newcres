import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

const FAQS = [
  {
    q: "How do I book a service on TruelySell?",
    a: "Browse our service categories or search by keyword and location, select a provider, pick your preferred date and time slot, and confirm your booking.",
  },
  {
    q: "What is Instant Booking vs Request Booking?",
    a: "Instant Booking services are immediately approved for payment. Request Booking services are reviewed by the provider before you are asked to pay.",
  },
  {
    q: "How do providers get paid?",
    a: "Providers earn net revenue (booking total minus the platform commission) in their TruelySell Wallet and can request payouts directly from their dashboard.",
  },
  {
    q: "Can I cancel a booking?",
    a: "Yes, customers can cancel pending or upcoming bookings directly from the Bookings tab in their Customer Dashboard.",
  },
];

export default async function FaqPage() {
  const user = await getSessionUser();
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-12 max-w-3xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Frequently Asked Questions</h1>
          <p className="text-muted-foreground mt-1">
            Answers to common questions about booking, payments, and provider accounts.
          </p>
        </div>
        <div className="space-y-4">
          {FAQS.map((item) => (
            <Card key={item.q}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{item.q}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">{item.a}</CardContent>
            </Card>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
