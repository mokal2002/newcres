import Link from "next/link";
import {
  MapPin,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  Clock,
  Sparkles,
  Wrench,
  Car,
  Hammer,
  Laptop,
  Home,
  Zap,
  Paintbrush,
  Droplets,
  Star,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/format";

export const dynamic = "force-dynamic";

const categoryIcons: Record<string, React.ReactNode> = {
  appliance: <Wrench className="h-6 w-6" />,
  "car-wash": <Car className="h-6 w-6" />,
  carpentry: <Hammer className="h-6 w-6" />,
  cleaning: <Sparkles className="h-6 w-6" />,
  computer: <Laptop className="h-6 w-6" />,
  construction: <Home className="h-6 w-6" />,
  electrical: <Zap className="h-6 w-6" />,
  interior: <Paintbrush className="h-6 w-6" />,
  plumbing: <Droplets className="h-6 w-6" />,
};

export default async function HomePage() {
  const user = await getSessionUser();

  const [categories, services, heroSettings] = await Promise.all([
    prisma.category
      .findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        take: 6,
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
    prisma.platformSetting
      .findMany({
        where: { key: { in: ["heroTitle", "heroSubtitle"] } },
      })
      .catch(() => []),
  ]);

  const settingsMap = Object.fromEntries(
    heroSettings.map((s) => [s.key, s.value as { text?: string }])
  );
  const heroTitle = settingsMap.heroTitle?.text || "Book any local service with Crescent";
  const heroSubtitle =
    settingsMap.heroSubtitle?.text ||
    "Request a vetted specialist, see upfront pricing, and track every step from arrival to completion.";

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1">
        {/* Uber-Inspired High-Contrast Split Hero */}
        <section className="border-b bg-background py-14 md:py-20">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              {/* Left: Bold Headline + Stacked Uber-style Booking Search Form */}
              <div className="lg:col-span-6 space-y-7">
                <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-tight leading-[1.06] text-foreground">
                  {heroTitle}
                </h1>
                <p className="text-base sm:text-lg text-muted-foreground max-w-lg">
                  {heroSubtitle}
                </p>

                <form action="/services" method="GET" className="space-y-3 max-w-md">
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full bg-[#004958] dark:bg-[#1491a8]" />
                    <Input
                      name="q"
                      placeholder="What service do you need?"
                      className="h-12 rounded-xl bg-muted/70 border-0 pl-10 text-sm font-medium focus-visible:ring-2 focus-visible:ring-[#004958]"
                    />
                  </div>
                  <div className="relative">
                    <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      name="location"
                      placeholder="Enter your city or area"
                      className="h-12 rounded-xl bg-muted/70 border-0 pl-10 text-sm font-medium focus-visible:ring-2 focus-visible:ring-[#004958]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 pt-2">
                    <Button
                      type="submit"
                      size="lg"
                      className="h-12 rounded-xl bg-[#004958] hover:bg-[#003945] text-white px-7 font-semibold"
                    >
                      See prices &amp; pros
                    </Button>
                    {!user && (
                      <Link
                        href="/login"
                        className="text-sm font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
                      >
                        Log in to view recent activity
                      </Link>
                    )}
                  </div>
                </form>
              </div>

              {/* Right: Architectural #004958 Live Service Dispatch Preview Card */}
              <div className="lg:col-span-6">
                <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#004958] via-[#003540] to-[#001d24] p-7 sm:p-9 text-white shadow-2xl">
                  <div className="flex items-center justify-between border-b border-white/15 pb-5">
                    <div>
                      <p className="text-xs uppercase tracking-widest text-white/60 font-semibold">
                        Live Marketplace
                      </p>
                      <p className="text-xl font-bold mt-1">Instant Pro Dispatch</p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      Available now
                    </span>
                  </div>

                  <div className="mt-6 space-y-3">
                    {services.slice(0, 3).map((srv) => (
                      <Link
                        key={srv.id}
                        href={`/services/${srv.slug}`}
                        className="flex items-center justify-between rounded-2xl bg-white/10 hover:bg-white/15 transition-colors p-4 backdrop-blur-sm"
                      >
                        <div className="min-w-0 pr-4">
                          <p className="font-semibold text-sm truncate">{srv.title}</p>
                          <p className="text-xs text-white/65 mt-0.5">
                            {srv.category.name} • {srv.city || "On-demand"}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold text-sm">{formatCurrency(Number(srv.price))}</p>
                          <p className="text-[11px] text-white/70 flex items-center justify-end gap-1">
                            <Star className="h-3 w-3 fill-white text-white" />
                            {srv.ratingAvg > 0 ? srv.ratingAvg.toFixed(1) : "4.9"}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>

                  <div className="mt-6 pt-5 border-t border-white/15 flex items-center justify-between text-xs text-white/75">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-emerald-300" /> Verified Professionals
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-emerald-300" /> Upfront Pricing
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Uber-Style "Suggestions" Category Cards */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Suggestions</h2>
              <Link
                href="/categories"
                className="text-sm font-semibold text-foreground hover:underline inline-flex items-center gap-1"
              >
                All categories <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/categories/${cat.slug}`}
                  className="group rounded-2xl bg-muted/70 hover:bg-muted p-6 flex items-center justify-between gap-4 transition-colors"
                >
                  <div className="space-y-2.5">
                    <h3 className="font-bold text-lg">{cat.name}</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {cat._count.services} verified listings ready for booking
                    </p>
                    <span className="inline-block rounded-full bg-card px-4 py-1.5 text-xs font-semibold shadow-xs group-hover:bg-[#004958] group-hover:text-white transition-colors">
                      Details
                    </span>
                  </div>
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-card text-[#004958] dark:text-[#1491a8] shadow-xs">
                    {categoryIcons[cat.slug] ?? <Sparkles className="h-6 w-6" />}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Curated Services Grid */}
        <section className="py-16 bg-muted/40 border-y">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Popular services</h2>
                <p className="text-muted-foreground mt-1 text-sm">
                  Book trusted specialists near you with transparent pricing
                </p>
              </div>
              <Button variant="outline" asChild className="rounded-full">
                <Link href="/services">Explore all</Link>
              </Button>
            </div>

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
          </div>
        </section>

        {/* Uber-Style 50/50 Split Provider Section */}
        <section className="py-20">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div className="rounded-3xl bg-[#004958] p-10 text-white space-y-6">
                <p className="text-xs uppercase tracking-widest text-white/65 font-semibold">
                  Crescent for Pros
                </p>
                <div className="space-y-4">
                  {[
                    "Accept instant bookings or approve custom requests",
                    "Assign jobs directly to your staff team",
                    "Track commissions and request wallet payouts",
                  ].map((point) => (
                    <div key={point} className="flex items-center gap-3 text-sm">
                      <CheckCircle2 className="h-5 w-5 text-emerald-300 shrink-0" />
                      <span>{point}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-5">
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
                  Grow your service business when you want, how you want
                </h2>
                <p className="text-muted-foreground leading-relaxed">
                  Join Crescent as a verified provider to list your services, manage your team,
                  and get paid securely for every completed job.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <Button
                    size="lg"
                    asChild
                    className="h-12 rounded-xl bg-[#004958] hover:bg-[#003945] text-white px-7 font-semibold"
                  >
                    <Link href="/register?role=PROVIDER">Get started</Link>
                  </Button>
                  <Link
                    href="/offers"
                    className="text-sm font-medium underline underline-offset-4 text-muted-foreground hover:text-foreground"
                  >
                    Browse open customer requests
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
