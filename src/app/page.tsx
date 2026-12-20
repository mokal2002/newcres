import Link from "next/link";
import {
  Search,
  MapPin,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  CalendarCheck,
  MessageSquare,
  Sparkles,
  Wrench,
  Car,
  Hammer,
  Laptop,
  Home,
  Zap,
  Paintbrush,
  Droplets,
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
  appliance: <Wrench className="h-4 w-4" />,
  "car-wash": <Car className="h-4 w-4" />,
  carpentry: <Hammer className="h-4 w-4" />,
  cleaning: <Sparkles className="h-4 w-4" />,
  computer: <Laptop className="h-4 w-4" />,
  construction: <Home className="h-4 w-4" />,
  electrical: <Zap className="h-4 w-4" />,
  interior: <Paintbrush className="h-4 w-4" />,
  plumbing: <Droplets className="h-4 w-4" />,
};

const PROVIDER_AVATARS = [
  "/images/avatar-50.jpg",
  "/images/avatar-51.jpg",
  "/images/avatar-52.jpg",
  "/images/provider-40.jpg",
];

export default async function HomePage() {
  const user = await getSessionUser();

  const [categories, services, providers, heroSettings] = await Promise.all([
    prisma.category
      .findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        take: 10,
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
    prisma.platformSetting
      .findMany({
        where: { key: { in: ["heroTitle", "heroSubtitle"] } },
      })
      .catch(() => []),
  ]);

  const settingsMap = Object.fromEntries(
    heroSettings.map((s) => [s.key, s.value as { text?: string }])
  );
  const heroTitle = settingsMap.heroTitle?.text || "Book Verified Specialists, On Your Schedule";
  const heroSubtitle =
    settingsMap.heroSubtitle?.text ||
    "Transparent pricing, instant slot booking, and direct messaging with vetted local professionals.";

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1">
        {/* Centered Modern Editorial Hero */}
        <section className="relative overflow-hidden border-b bg-gradient-to-b from-emerald-50/70 via-background to-background dark:from-emerald-950/20 dark:via-background dark:to-background py-16 md:py-24">
          <div className="container mx-auto px-4">
            <div className="mx-auto max-w-3xl text-center space-y-6">
              <Badge
                variant="secondary"
                className="rounded-full px-4 py-1 text-xs font-medium border border-primary/20 bg-primary/10 text-primary"
              >
                Crescent Service Network
              </Badge>

              <h1 className="text-4xl font-bold tracking-tight sm:text-5xl md:text-6xl leading-[1.08]">
                {heroTitle}
              </h1>

              <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
                {heroSubtitle}
              </p>

              {/* Integrated Search Pill */}
              <form
                action="/services"
                method="GET"
                className="mx-auto mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-2xl border bg-card p-2 shadow-xl max-w-2xl"
              >
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    name="q"
                    placeholder="What service do you need?"
                    className="border-0 pl-10 shadow-none focus-visible:ring-0"
                  />
                </div>
                <div className="hidden sm:block h-6 w-px bg-border" />
                <div className="relative sm:w-44">
                  <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    name="location"
                    placeholder="City or region"
                    className="border-0 pl-10 shadow-none focus-visible:ring-0"
                  />
                </div>
                <Button type="submit" size="lg" className="rounded-xl px-7">
                  Search
                </Button>
              </form>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-xs">
                <span className="text-muted-foreground">Trending:</span>
                {["Cleaning", "Plumbing", "Electrical", "Car Wash", "Carpentry"].map((term) => (
                  <Link
                    key={term}
                    href={`/services?q=${encodeURIComponent(term)}`}
                    className="rounded-full border bg-card px-3 py-1 text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                  >
                    {term}
                  </Link>
                ))}
              </div>
            </div>

            {/* 3-Card Bento Value Strip */}
            <div className="mx-auto mt-14 grid max-w-5xl grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl border bg-card p-5 flex items-start gap-4 shadow-xs">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-sm">Vetted Professionals</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Verified providers with transparent ratings and service histories.
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border bg-card p-5 flex items-start gap-4 shadow-xs">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <CalendarCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-sm">Live Slot Scheduling</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Conflict-free date &amp; time booking with instant confirmation options.
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border bg-card p-5 flex items-start gap-4 shadow-xs">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-sm">Direct Messaging &amp; Quotes</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Chat directly with providers or post custom service requests for quotes.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Category Pills Grid */}
        <section className="py-14">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-6">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Browse by Category</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Jump directly into specialized local services
                </p>
              </div>
              <Button variant="ghost" size="sm" asChild className="gap-1">
                <Link href="/categories">
                  All Categories <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/categories/${cat.slug}`}
                  className="group flex items-center justify-between rounded-xl border bg-card px-4 py-3.5 hover:border-primary/50 hover:shadow-sm transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                      {categoryIcons[cat.slug] ?? <Sparkles className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{cat.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {cat._count.services} services
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Featured Services */}
        <section className="py-14 bg-muted/30 border-y">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  Curated Services
                </h2>
                <p className="text-muted-foreground mt-1 text-sm sm:text-base">
                  Popular services ready for immediate online booking
                </p>
              </div>
              <Button variant="outline" size="sm" asChild className="gap-1 rounded-full">
                <Link href="/services">
                  Explore All <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            {services.length === 0 ? (
              <Card className="p-10 text-center text-muted-foreground">
                No services published yet.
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

        {/* Dual-Audience Split Bento */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-3xl border bg-card p-8 md:p-10 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <Badge variant="secondary" className="rounded-full">
                    For Customers
                  </Badge>
                  <h2 className="text-2xl font-bold tracking-tight">
                    Need something specific? Post a custom request.
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Describe your project, set your target budget, and compare quotes directly from
                    verified Crescent professionals.
                  </p>
                </div>
                <div>
                  <Button asChild className="rounded-full px-6">
                    <Link href="/offers">Post a Service Request</Link>
                  </Button>
                </div>
              </div>

              <div className="rounded-3xl bg-slate-900 text-white p-8 md:p-10 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/30 rounded-full">
                    For Service Providers
                  </Badge>
                  <h2 className="text-2xl font-bold tracking-tight">
                    Run your entire service business on Crescent.
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Publish services, assign jobs to your staff team, track earnings in your
                    wallet, and request payouts from one dashboard.
                  </p>
                </div>
                <div>
                  <Button
                    asChild
                    className="rounded-full px-6 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold"
                  >
                    <Link href="/register?role=PROVIDER">Join as a Provider</Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Top Professionals */}
        {providers.length > 0 && (
          <section className="py-14 bg-muted/30 border-t">
            <div className="container mx-auto px-4">
              <div className="flex items-end justify-between mb-8">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight">Top Professionals</h2>
                  <p className="text-muted-foreground mt-1 text-sm">
                    Trusted independent experts and service teams
                  </p>
                </div>
                <Button variant="ghost" size="sm" asChild className="gap-1">
                  <Link href="/providers">
                    All Professionals <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {providers.map((p, idx) => (
                  <Link key={p.id} href={`/providers/${p.id}`}>
                    <Card className="hover:border-primary/40 hover:shadow-md transition-all h-full rounded-2xl">
                      <CardContent className="p-5 flex items-center gap-4">
                        <Avatar className="h-12 w-12">
                          <AvatarImage
                            src={p.avatarUrl || PROVIDER_AVATARS[idx % PROVIDER_AVATARS.length]}
                          />
                          <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                            {p.name.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-semibold text-sm truncate">
                              {p.businessName || p.name}
                            </h3>
                            {p.isVerifiedProvider && (
                              <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {p.city || "Local & Remote"}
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
      </main>

      <Footer />
    </div>
  );
}
