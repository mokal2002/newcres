import { getSsrSessionUser, ssrApiGet } from "@/lib/ssr-api";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

const DEFAULT_FAQS = [
  {
    id: "f1",
    question: "How do I book a service on Crescent?",
    answer:
      "Browse our service categories or search by keyword and location, select a provider, pick your preferred date and time slot, and confirm your booking.",
    category: "Bookings",
  },
  {
    id: "f2",
    question: "What is Instant Booking vs Request Booking?",
    answer:
      "Instant Booking services are immediately approved for payment. Request Booking services are reviewed by the provider before you are asked to pay.",
    category: "Bookings",
  },
  {
    id: "f3",
    question: "How do providers get paid?",
    answer:
      "Providers earn net revenue (booking total minus the platform commission) in their Crescent Wallet and can request payouts directly from their dashboard.",
    category: "Providers",
  },
  {
    id: "f4",
    question: "Can I cancel or reschedule a booking?",
    answer:
      "Yes, customers can reschedule or cancel upcoming bookings directly from the Bookings tab in their Customer Dashboard.",
    category: "Bookings",
  },
];

export default async function FaqPage() {
  const [user, faqRes] = await Promise.all([
    getSsrSessionUser(),
    ssrApiGet<{
      faqs: Array<{
        id: string;
        question: string;
        answer: string;
        category: string | null;
      }>;
    }>("/public/faqs"),
  ]);
  const dbFaqs = faqRes.data?.faqs ?? [];

  const faqs = dbFaqs.length > 0 ? dbFaqs : DEFAULT_FAQS;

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
          {faqs.map((item) => (
            <Card key={item.id} className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-base">{item.question}</CardTitle>
                <Badge variant="secondary" className="text-[10px] shrink-0">
                  {item.category}
                </Badge>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">{item.answer}</CardContent>
            </Card>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
