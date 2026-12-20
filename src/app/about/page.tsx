import { ShieldCheck, Users, Award, Sparkles } from "lucide-react";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function AboutPage() {
  const user = await getSessionUser();

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-12 space-y-12">
        <div className="max-w-3xl mx-auto text-center space-y-4">
          <h1 className="text-4xl font-bold tracking-tight">About TruelySell</h1>
          <p className="text-lg text-muted-foreground">
            We simplify service management by connecting customers with trusted local professionals
            quickly, transparently, and securely.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              icon: <ShieldCheck className="h-6 w-6 text-primary" />,
              title: "Verified Professionals",
              desc: "Every service provider goes through identity and quality verification before listing.",
            },
            {
              icon: <Users className="h-6 w-6 text-[#0A67F2]" />,
              title: "Built for Teams & Solo Pros",
              desc: "Providers can manage staff schedules, track commissions, and receive automated payouts.",
            },
            {
              icon: <Award className="h-6 w-6 text-emerald-500" />,
              title: "Transparent Pricing",
              desc: "Clear upfront rates, instant booking options, and protected online payments.",
            },
          ].map((item) => (
            <Card key={item.title}>
              <CardContent className="p-6 space-y-3">
                <div className="h-12 w-12 rounded-xl bg-muted flex items-center justify-center">
                  {item.icon}
                </div>
                <h2 className="font-semibold text-lg">{item.title}</h2>
                <p className="text-sm text-muted-foreground">{item.desc}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
