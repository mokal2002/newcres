import Link from "next/link";
import {
  Search,
  MapPin,
  ArrowRight,
  Star,
  CheckCircle2,
  Wrench,
  Car,
  Zap,
  Paintbrush,
  Droplets,
  Home,
  Sparkles,
  Laptop,
  Hammer,
  UserCheck,
  TrendingUp,
  Award,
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
  appliance: <Wrench className="h-7 w-7" />,
  "car-wash": <Car className="h-7 w-7" />,
  carpentry: <Hammer className="h-7 w-7" />,
  cleaning: <Sparkles className="h-7 w-7" />,
  computer: <Laptop className="h-7 w-7" />,
  construction: <Home className="h-7 w-7" />,
  electrical: <Zap className="h-7 w-7" />,
  interior: <Paintbrush className="h-7 w-7" />,
  plumbing: <Droplets className="h-7 w-7" />,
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
        take: 12,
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

  const settingsMap = Object.fromEntries(heroSettings.map((s) => [s.key, s.value as { text?: string }]));
  const heroTitle = settingsMap.heroTitle?.text || "Connect with Nearby Top-rated Professional";
  const heroSubtitle =
    settingsMap.heroSubtitle?.text ||
    "We can connect you to the right Service, first time and every time.";

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b bg-gradient-to-br from-[#F5F3FF] via-background to-[#EFF6FF] dark:from-[#171224] dark:via-background dark:to-[#0f172a] pt-10 pb-0 md:pt-14">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              {/* Left Column */}
              <div className="lg:col-span-7 space-y-6 pb-10 lg:pb-16">
                <h1 className="text-3xl font-bold tracking-tight sm:text-5xl leading-[1.15]">
                  {heroTitle}
                </h1>
                <p className="text-base sm:text-lg text-muted-foreground max-w-xl">
                  {heroSubtitle}
                </p>

                {/* Search Bar */}
                <form
                  action="/services"
                  method="GET"
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-xl border bg-card p-2 shadow-lg max-w-2xl"
                >
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      name="q"
                      placeholder="Search for Service"
                      className="border-0 pl-9 shadow-none focus-visible:ring-0"
                    />
                  </div>
                  <div className="hidden sm:block h-6 w-px bg-border" />
                  <div className="relative sm:w-44">
                    <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      name="location"
                      placeholder="Enter Location"
                      className="border-0 pl-9 shadow-none focus-visible:ring-0"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    className="bg-gradient-to-r from-[#FD2692] to-[#4F46E5] text-white hover:opacity-95 rounded-lg px-6"
                  >
                    Search
                  </Button>
                </form>

                {/* Popular Searches */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-foreground">Popular Searches</span>
                  {["Appliance", "Car Wash", "Carpentry"].map((term) => (
                    <Link
                      key={term}
                      href={`/services?q=${encodeURIComponent(term)}`}
                      className="rounded-md border bg-card px-2.5 py-1 text-muted-foreground hover:border-[#FD2692] hover:text-[#FD2692] transition-colors"
                    >
                      {term}
                    </Link>
                  ))}
                </div>

                {/* Trust Counters */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 max-w-xl">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground">
                      <UserCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-sm">215,292 +</p>
                      <p className="text-xs text-muted-foreground">Verified Providers</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground">
                      <TrendingUp className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-sm">90,000+</p>
                      <p className="text-xs text-muted-foreground">Services Completed</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground">
                      <Award className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-sm">2,390,968</p>
                      <p className="text-xs text-muted-foreground">Reviews Globally</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column Hero Visual */}
              <div className="lg:col-span-5 relative flex justify-center self-end">
                <div className="relative w-full max-w-md">
                  <img
                    src="/images/hero-professionals.jpg"
                    alt="Verified Service Professionals"
                    className="w-full h-auto rounded-t-3xl object-cover"
                  />

                  {/* Floating Rating Badge */}
                  <div className="hidden sm:flex items-center gap-2.5 rounded-xl border bg-card/95 backdrop-blur-sm px-3.5 py-2.5 shadow-lg absolute left-2 top-1/3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-400 text-white">
                      <Star className="h-4 w-4 fill-white" />
                    </div>
                    <div className="text-xs">
                      <p className="font-bold">4.9 / 5</p>
                      <p className="text-muted-foreground">(255 reviews)</p>
                    </div>
                  </div>

                  {/* Floating Completed Badge */}
                  <div className="hidden sm:flex items-center gap-2 rounded-xl border bg-card/95 backdrop-blur-sm px-3 py-2 shadow-lg absolute right-2 top-8 text-xs font-semibold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    <span>300 Booking Completed</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Explore our Categories Section */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="text-center mb-10">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Explore our{" "}
                <span className="bg-gradient-to-r from-[#FD2692] to-[#4F46E5] bg-clip-text text-transparent">
                  Categories
                </span>
              </h2>
            </div>

            {categories.length === 0 ? (
              <Card className="p-8 text-center text-muted-foreground">
                No categories seeded yet.
              </Card>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {categories.map((cat) => (
                  <Link
                    key={cat.id}
                    href={`/categories/${cat.slug}`}
                    className="group relative rounded-xl border bg-card p-5 text-center transition-all hover:border-[#FD2692]/50 hover:shadow-md flex flex-col items-center gap-2.5"
                  >
                    {cat.slug === "plumbing" && (
                      <Badge className="absolute right-2.5 top-2.5 bg-emerald-500 text-white text-[10px] px-1.5 py-0">
                        New
                      </Badge>
                    )}
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted/60 text-foreground group-hover:bg-[#FD2692]/10 group-hover:text-[#FD2692] transition-colors">
                      {categoryIcons[cat.slug] ?? <Sparkles className="h-7 w-7" />}
                    </div>
                    <div>
                      <h3 className="font-semibold text-sm">{cat.name}</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {cat._count.services} Listings
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            <div className="mt-8 text-center">
              <Button
                asChild
                className="bg-slate-900 text-white hover:bg-slate-800 dark:bg-primary dark:hover:bg-primary/90 rounded-lg px-6 gap-1.5"
              >
                <Link href="/categories">
                  View All <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </section>

        {/* Featured Services */}
        <section className="py-14 bg-muted/30 border-y">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  Featured{" "}
                  <span className="bg-gradient-to-r from-[#FD2692] to-[#4F46E5] bg-clip-text text-transparent">
                    Services
                  </span>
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

        {/* How It Works */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="text-center max-w-xl mx-auto mb-12">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                How Crescent Works
              </h2>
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
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#FD2692] to-[#4F46E5] text-white font-bold text-sm">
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
                {providers.map((p, idx) => (
                  <Link key={p.id} href={`/providers/${p.id}`}>
                    <Card className="hover:shadow-md transition-shadow h-full">
                      <CardContent className="p-5 flex items-center gap-4">
                        <Avatar className="h-14 w-14">
                          <AvatarImage
                            src={p.avatarUrl || PROVIDER_AVATARS[idx % PROVIDER_AVATARS.length]}
                          />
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
                          <p className="text-xs font-medium text-[#FD2692] mt-1">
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
                  Grow Your Service Business with Crescent
                </h2>
                <p className="text-slate-300 text-sm md:text-base">
                  List your services, manage staff schedules, accept online bookings, and get paid
                  directly to your wallet.
                </p>
              </div>
              <Button
                size="lg"
                asChild
                className="bg-gradient-to-r from-[#FD2692] to-[#4F46E5] text-white hover:opacity-95 shrink-0"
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
