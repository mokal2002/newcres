import Link from "next/link";
import {
  Search,
  MapPin,
  ArrowRight,
  Sparkles,
  Wrench,
  Car,
  Hammer,
  Laptop,
  Home,
  Zap,
  Paintbrush,
  Droplets,
  ShieldCheck,
  Star,
  CalendarCheck,
  CheckCircle2,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

export const dynamic = "force-dynamic";

const categoryIcons: Record<string, React.ReactNode> = {
  appliance: <Wrench className="h-5 w-5" />,
  "car-wash": <Car className="h-5 w-5" />,
  carpentry: <Hammer className="h-5 w-5" />,
  cleaning: <Sparkles className="h-5 w-5" />,
  computer: <Laptop className="h-5 w-5" />,
  construction: <Home className="h-5 w-5" />,
  electrical: <Zap className="h-5 w-5" />,
  interior: <Paintbrush className="h-5 w-5" />,
  plumbing: <Droplets className="h-5 w-5" />,
};

const categoryIconTones = [
  "bg-pink-500/10 text-pink-600 dark:text-pink-400",
  "bg-purple-500/10 text-purple-600 dark:text-purple-400",
  "bg-blue-500/10 text-blue-600 dark:text-blue-400",
];

export default async function HomePage() {
  const user = await getSessionUser();

  const [categories, services, heroSettings] = await Promise.all([
    prisma.category
      .findMany({
        where: { isActive: true, parentId: null },
        orderBy: { sortOrder: "asc" },
        take: 8,
        include: {
          _count: {
            select: { services: { where: { status: "PUBLISHED" } } },
          },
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
    prisma.platformSetting
      .findMany({
        where: { key: { in: ["heroTitle", "heroSubtitle"] } },
      })
      .catch(() => []),
  ]);

  const settingsMap = Object.fromEntries(
    heroSettings.map((s) => [s.key, s.value as { text?: string }])
  );
  const heroTitle = settingsMap.heroTitle?.text || "Book trusted local pros, effortlessly";
  const heroSubtitle =
    settingsMap.heroSubtitle?.text ||
    "Upfront pricing, verified specialists, and instant booking in one clean place.";

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1">
        {/* TruelySell-Inspired Split Hero with White + Pink/Purple/Blue Accents */}
        <section className="relative overflow-hidden border-b bg-background py-14 md:py-20">
          {/* Subtle Ambient Pink / Purple / Blue Glow */}
          <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-pink-500/10 blur-3xl" />
          <div className="pointer-events-none absolute top-10 right-1/3 h-72 w-72 rounded-full bg-purple-500/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl" />

          <div className="container relative mx-auto px-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12">
              <div className="lg:col-span-7 space-y-6 text-center lg:text-left">
                <Badge
                  variant="secondary"
                  className="rounded-full bg-accent text-accent-foreground border border-pink-200/70 dark:border-pink-500/20 px-3.5 py-1 gap-1.5"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-pink-600 dark:text-pink-400" />
                  Trusted Local Service Marketplace
                </Badge>

                <h1 className="text-4xl sm:text-5xl xl:text-6xl font-bold tracking-tight leading-[1.08]">
                  {heroTitle === "Book trusted local pros, effortlessly" ? (
                    <>
                      Book trusted local{" "}
                      <span className="bg-gradient-to-r from-pink-600 via-purple-600 to-blue-600 bg-clip-text text-transparent">
                        pros, effortlessly
                      </span>
                    </>
                  ) : (
                    heroTitle
                  )}
                </h1>

                <p className="text-base sm:text-lg text-muted-foreground max-w-xl mx-auto lg:mx-0">
                  {heroSubtitle}
                </p>

                {/* Unified Search Card */}
                <Card className="mx-auto lg:mx-0 max-w-2xl rounded-2xl border-border/80 shadow-md">
                  <CardContent className="p-2">
                    <form
                      action="/services"
                      method="GET"
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                    >
                      <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-purple-600 dark:text-purple-400" />
                        <Input
                          name="q"
                          placeholder="What service do you need?"
                          className="border-0 pl-9 shadow-none focus-visible:ring-0 bg-transparent"
                        />
                      </div>
                      <Separator orientation="vertical" className="hidden sm:block h-6" />
                      <div className="relative sm:w-44">
                        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-blue-600 dark:text-blue-400" />
                        <Input
                          name="location"
                          placeholder="Location"
                          className="border-0 pl-9 shadow-none focus-visible:ring-0 bg-transparent"
                        />
                      </div>
                      <Button
                        type="submit"
                        size="lg"
                        className="rounded-xl px-7 bg-gradient-to-r from-pink-600 via-purple-600 to-blue-600 text-white hover:opacity-95 border-0 shadow-sm"
                      >
                        Search
                      </Button>
                    </form>
                  </CardContent>
                </Card>

                {/* Popular Quick Pills */}
                <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 pt-1">
                  <span className="text-xs font-medium text-muted-foreground mr-1">Popular:</span>
                  {categories.slice(0, 5).map((cat) => (
                    <Link
                      key={cat.id}
                      href={`/categories/${cat.slug}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 py-1 text-xs font-medium text-muted-foreground hover:border-purple-400/50 hover:bg-secondary hover:text-secondary-foreground transition-colors"
                    >
                      {cat.name}
                    </Link>
                  ))}
                </div>
              </div>

              {/* Right Column: TruelySell-Style Hero Visual Showcase */}
              <div className="lg:col-span-5 relative hidden sm:block">
                <div className="relative rounded-3xl p-2 bg-gradient-to-br from-pink-500/20 via-purple-500/20 to-blue-500/20 border border-border/60 shadow-xl">
                  <div className="aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
                    <img
                      src="/images/hero-professionals.jpg"
                      alt="Verified Crescent service professionals"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2.5 px-1 pb-1">
                    <div className="flex items-center gap-2.5 rounded-xl bg-card/95 p-3 border border-border/60 shadow-xs">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-pink-500/10 text-pink-600 dark:text-pink-400 shrink-0">
                        <Star className="h-4 w-4 fill-current" />
                      </div>
                      <div>
                        <p className="text-xs font-bold leading-none">4.9 / 5 Rating</p>
                        <p className="text-[11px] text-muted-foreground mt-1">Verified reviews</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 rounded-xl bg-card/95 p-3 border border-border/60 shadow-xs">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
                        <CalendarCheck className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-bold leading-none">Instant Slots</p>
                        <p className="text-[11px] text-muted-foreground mt-1">Transparent pricing</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* TruelySell-Style Featured Categories Grid */}
        {categories.length > 0 && (
          <section className="py-14 bg-muted/40 border-b">
            <div className="container mx-auto px-4">
              <div className="flex items-end justify-between mb-8 gap-4">
                <div>
                  <Badge variant="outline" className="mb-2 rounded-full border-purple-300/60 text-purple-700 dark:text-purple-300">
                    Explore Categories
                  </Badge>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                    Browse by category
                  </h2>
                </div>
                <Button variant="ghost" size="sm" asChild className="gap-1 shrink-0">
                  <Link href="/categories">
                    View all <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {categories.map((cat, idx) => (
                  <Link
                    key={cat.id}
                    href={`/categories/${cat.slug}`}
                    className="group rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-purple-400/50 flex flex-col sm:flex-row items-center text-center sm:text-left gap-3 sm:gap-4"
                  >
                    <div
                      className={`flex h-12 w-12 items-center justify-center rounded-xl shrink-0 transition-transform group-hover:scale-105 ${
                        categoryIconTones[idx % categoryIconTones.length]
                      }`}
                    >
                      {categoryIcons[cat.slug] ?? <Sparkles className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0 w-full">
                      <p className="font-semibold text-sm leading-snug sm:truncate group-hover:text-primary transition-colors">
                        {cat.name}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {cat._count.services} {cat._count.services === 1 ? "service" : "services"}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Popular Services Grid */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8 gap-4">
              <div>
                <Badge variant="outline" className="mb-2 rounded-full border-pink-300/60 text-pink-700 dark:text-pink-300">
                  Top Rated
                </Badge>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Popular services</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Verified professionals with transparent pricing
                </p>
              </div>
              <Button variant="ghost" size="sm" asChild className="gap-1 shrink-0">
                <Link href="/services">
                  Explore all <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            {services.length === 0 ? (
              <EmptyStateCard
                icon={<Sparkles className="h-6 w-6" />}
                title="No services published yet"
                description="Check back soon as verified local professionals join Crescent."
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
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

        {/* How Crescent Works (3-Step TruelySell Section) */}
        <section className="py-14 bg-muted/40 border-y">
          <div className="container mx-auto px-4">
            <div className="text-center max-w-xl mx-auto mb-10">
              <Badge variant="outline" className="mb-2 rounded-full border-blue-300/60 text-blue-700 dark:text-blue-300">
                Simple Process
              </Badge>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">How Crescent works</h2>
              <p className="text-sm text-muted-foreground mt-1.5">
                Book reliable professionals in three straightforward steps
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <Card className="rounded-2xl border-border/80 bg-card shadow-xs">
                <CardHeader>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-pink-500/10 text-pink-600 dark:text-pink-400 mb-2">
                    <Search className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-lg">1. Choose a Service</CardTitle>
                  <CardDescription>
                    Browse categories, compare verified pros, and check transparent upfront pricing.
                  </CardDescription>
                </CardHeader>
              </Card>

              <Card className="rounded-2xl border-border/80 bg-card shadow-xs">
                <CardHeader>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 mb-2">
                    <CalendarCheck className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-lg">2. Pick Date &amp; Book</CardTitle>
                  <CardDescription>
                    Select an open time slot, message your provider directly, and pay securely.
                  </CardDescription>
                </CardHeader>
              </Card>

              <Card className="rounded-2xl border-border/80 bg-card shadow-xs">
                <CardHeader>
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 mb-2">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-lg">3. Job Completed</CardTitle>
                  <CardDescription>
                    Track progress in your dashboard and leave a verified review once complete.
                  </CardDescription>
                </CardHeader>
              </Card>
            </div>
          </div>
        </section>

        {/* Vibrant Pink-Purple-Blue CTA Banner */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <Card className="py-0 rounded-3xl bg-gradient-to-r from-pink-600 via-purple-600 to-blue-600 text-white border-0 shadow-lg overflow-hidden">
              <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-6 p-8 md:p-10">
                <div className="space-y-2 max-w-xl">
                  <Badge className="bg-white/20 text-white border-0 backdrop-blur-xs">
                    For Customers &amp; Pros
                  </Badge>
                  <CardTitle className="text-2xl sm:text-3xl text-white">
                    Have a custom job or want to offer your services?
                  </CardTitle>
                  <CardDescription className="text-white/90 text-sm sm:text-base">
                    Post a request to get quotes from verified pros, or join Crescent as a
                    provider.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-3 shrink-0">
                  <Button variant="secondary" size="lg" asChild className="bg-white text-purple-700 hover:bg-white/90 font-semibold">
                    <Link href="/offers">Post a Request</Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    asChild
                    className="border-white/40 bg-white/10 text-white hover:bg-white/20"
                  >
                    <Link href="/register?role=PROVIDER">Become a Pro</Link>
                  </Button>
                </div>
              </CardHeader>
            </Card>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
