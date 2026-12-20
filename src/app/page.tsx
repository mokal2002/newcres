import Link from "next/link";
import {
  Search,
  MapPin,
  ShieldCheck,
  CalendarCheck,
  Sparkles,
  ArrowRight,
  Star,
  CheckCircle2,
  Wrench,
  Car,
  Zap,
  Paintbrush,
  Droplets,
  Home,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export const dynamic = "force-dynamic";

const categoryIcons: Record<string, React.ReactNode> = {
  cleaning: <Sparkles className="h-6 w-6" />,
  "car-wash": <Car className="h-6 w-6" />,
  electrical: <Zap className="h-6 w-6" />,
  plumbing: <Droplets className="h-6 w-6" />,
  interior: <Paintbrush className="h-6 w-6" />,
  carpentry: <Wrench className="h-6 w-6" />,
  construction: <Home className="h-6 w-6" />,
};

export default async function HomePage() {
  const user = await getSessionUser();

  const [categories, services, providers] = await Promise.all([
    prisma.category
      .findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        take: 8,
        include: {
          _count: { select: { services: { where: { status: "PUBLISHED" } } } },
        },
      })
      .catch(() => []),
    prisma.service
      .findMany({
        where: { status: "PUBLISHED" },
        orderBy: [{ featured: "desc" }, { ratingAvg: "desc" }, { createdAt: "desc" }],
        take: 8,
        include: {
          category: { select: { name: true, slug: true } },
          provider: {
            select: {
              id: true,
              name: true,
              businessName: true,
              avatarUrl: true,
              isVerifiedProvider: true,
            },
          },
        },
      })
      .catch(() => []),
    prisma.user
      .findMany({
        where: { role: "PROVIDER", isActive: true },
        take: 4,
        orderBy: { isVerifiedProvider: "desc" },
        select: {
          id: true,
          name: true,
          businessName: true,
          avatarUrl: true,
          city: true,
          isVerifiedProvider: true,
          _count: { select: { services: true } },
        },
      })
      .catch(() => []),
  ]);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b bg-gradient-to-b from-accent/40 via-background to-background py-16 md:py-24">
          <div className="container mx-auto px-4">
            <div className="mx-auto max-w-3xl text-center space-y-6">
              <Badge
                variant="secondary"
                className="px-4 py-1.5 text-xs font-semibold border border-primary/20 bg-primary/10 text-primary"
              >
                Trusted On-Demand Service Marketplace
              </Badge>
              <h1 className="text-4xl font-bold tracking-tight sm:text-5xl md:text-6xl leading-[1.1]">
                Find Trusted{" "}
                <span className="bg-gradient-to-r from-[#FD2692] to-[#0A67F2] bg-clip-text text-transparent">
                  Local Professionals
                </span>{" "}
                in Minutes
              </h1>
              <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
                Book verified experts for home cleaning, plumbing, electrical, auto care, and
                more. Transparent pricing, instant booking, and secure payments.
              </p>

              {/* Search Bar */}
              <form
                action="/services"
                method="GET"
                className="mx-auto mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-2xl border bg-card p-2 shadow-lg max-w-2xl"
              >
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    name="q"
                    placeholder="What service do you need?"
                    className="border-0 pl-9 shadow-none focus-visible:ring-0"
                  />
                </div>
                <div className="hidden sm:block h-6 w-px bg-border" />
                <div className="relative sm:w-44">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    name="location"
                    placeholder="City or area"
                    className="border-0 pl-9 shadow-none focus-visible:ring-0"
                  />
                </div>
                <Button
                  type="submit"
                  size="lg"
                  className="bg-gradient-to-r from-[#FD2692] to-[#FF3B50] text-white hover:opacity-95 rounded-xl px-6"
                >
                  Search
                </Button>
              </form>

              <div className="flex flex-wrap items-center justify-center gap-6 pt-4 text-xs sm:text-sm text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                  Verified Providers
                </span>
                <span className="flex items-center gap-1.5">
                  <CalendarCheck className="h-4 w-4 text-[#0A67F2]" />
                  Instant Scheduling
                </span>
                <span className="flex items-center gap-1.5">
                  <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
                  4.9/5 Average Rating
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Categories Section */}
        <section className="py-14 md:py-18">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  Explore Categories
                </h2>
                <p className="text-muted-foreground mt-1 text-sm sm:text-base">
                  Browse services across our most popular categories
                </p>
              </div>
              <Button variant="ghost" asChild className="gap-1">
                <Link href="/categories">
                  All Categories <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            {categories.length === 0 ? (
              <Card className="p-8 text-center text-muted-foreground">
                No categories seeded yet. Run the database seed or WordPress migration script to
                populate categories.
              </Card>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {categories.map((cat) => (
                  <Link
                    key={cat.id}
                    href={`/categories/${cat.slug}`}
                    className="group rounded-2xl border bg-card p-5 transition-all hover:border-primary/40 hover:shadow-md flex items-center gap-4"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white transition-colors">
                      {categoryIcons[cat.slug] ?? <Sparkles className="h-6 w-6" />}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-sm sm:text-base truncate">{cat.name}</h3>
                      <p className="text-xs text-muted-foreground">
                        {cat._count.services} services
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Featured Services */}
        <section className="py-14 bg-muted/30 border-y">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  Featured Services
                </h2>
                <p className="text-muted-foreground mt-1 text-sm sm:text-base">
                  Top-rated services ready for online booking
                </p>
              </div>
              <Button variant="ghost" asChild className="gap-1">
                <Link href="/services">
                  View All <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            {services.length === 0 ? (
              <Card className="p-10 text-center text-muted-foreground">
                No services published yet. Sign in as a Provider to create a service or run the
                migration script.
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {services.map((service) => (
                  <ServiceCard
                    key={service.id}
                    service={{
                      ...service,
                      price: Number(service.price),
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        {/* How It Works */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="text-center max-w-xl mx-auto mb-12">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">How TruelySell Works</h2>
              <p className="text-muted-foreground mt-2 text-sm sm:text-base">
                Book trusted professionals in three simple steps
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  step: "01",
                  title: "Choose a Service",
                  desc: "Search by category, location, price, and verified customer reviews.",
                },
                {
                  step: "02",
                  title: "Pick Your Time Slot",
                  desc: "Select a convenient date and time with instant or provider-approved booking.",
                },
                {
                  step: "03",
                  title: "Relax & Pay Securely",
                  desc: "Track status updates, chat with your provider, and pay securely online.",
                },
              ].map((item) => (
                <Card key={item.step} className="relative overflow-hidden">
                  <CardContent className="p-6 space-y-3">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#FD2692] to-[#0A67F2] text-white font-bold text-sm">
                      {item.step}
                    </span>
                    <h3 className="font-semibold text-lg">{item.title}</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">{item.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Top Providers */}
        {providers.length > 0 && (
          <section className="py-14 bg-muted/30 border-t">
            <div className="container mx-auto px-4">
              <div className="flex items-end justify-between mb-8">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Top Providers</h2>
                  <p className="text-muted-foreground mt-1 text-sm sm:text-base">
                    Experienced professionals trusted by our community
                  </p>
                </div>
                <Button variant="ghost" asChild className="gap-1">
                  <Link href="/providers">
                    All Providers <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {providers.map((p) => (
                  <Link key={p.id} href={`/providers/${p.id}`}>
                    <Card className="hover:shadow-md transition-shadow h-full">
                      <CardContent className="p-5 flex items-center gap-4">
                        <Avatar className="h-14 w-14">
                          <AvatarImage src={p.avatarUrl || undefined} />
                          <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                            {p.name.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-semibold truncate">
                              {p.businessName || p.name}
                            </h3>
                            {p.isVerifiedProvider && (
                              <CheckCircle2 className="h-4 w-4 text-[#0A67F2] shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {p.city || "Available Online & Local"}
                          </p>
                          <p className="text-xs font-medium text-primary mt-1">
                            {p._count.services} services
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* CTA Banner */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="rounded-3xl bg-gradient-to-r from-[#111827] via-[#1e293b] to-[#111827] p-8 md:p-12 text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
              <div className="space-y-2 max-w-xl">
                <h2 className="text-2xl md:text-3xl font-bold">
                  Grow Your Service Business with TruelySell
                </h2>
                <p className="text-slate-300 text-sm md:text-base">
                  List your services, manage staff schedules, accept online bookings, and get paid
                  directly to your wallet.
                </p>
              </div>
              <Button
                size="lg"
                asChild
                className="bg-gradient-to-r from-[#FD2692] to-[#FF3B50] text-white hover:opacity-95 shrink-0"
              >
                <Link href="/register?role=PROVIDER">Become a Provider</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
