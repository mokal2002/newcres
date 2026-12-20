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
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";

export const dynamic = "force-dynamic";

const categoryIcons: Record<string, React.ReactNode> = {
  appliance: <Wrench className="h-3.5 w-3.5" />,
  "car-wash": <Car className="h-3.5 w-3.5" />,
  carpentry: <Hammer className="h-3.5 w-3.5" />,
  cleaning: <Sparkles className="h-3.5 w-3.5" />,
  computer: <Laptop className="h-3.5 w-3.5" />,
  construction: <Home className="h-3.5 w-3.5" />,
  electrical: <Zap className="h-3.5 w-3.5" />,
  interior: <Paintbrush className="h-3.5 w-3.5" />,
  plumbing: <Droplets className="h-3.5 w-3.5" />,
};

export default async function HomePage() {
  const user = await getSessionUser();

  const [categories, services, heroSettings] = await Promise.all([
    prisma.category
      .findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        take: 8,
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
        {/* Minimalist, Airy Obsidian & Indigo Hero */}
        <section className="relative overflow-hidden bg-gradient-to-b from-indigo-50/80 via-background to-background dark:from-indigo-950/30 py-16 md:py-24">
          <div className="container mx-auto px-4">
            <div className="mx-auto max-w-3xl text-center space-y-6">
              <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight leading-[1.08]">
                {heroTitle}
              </h1>
              <p className="text-base sm:text-lg text-muted-foreground max-w-xl mx-auto">
                {heroSubtitle}
              </p>

              {/* Floating Pill Search Bar */}
              <form
                action="/services"
                method="GET"
                className="mx-auto mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-2xl sm:rounded-full border bg-card p-2 shadow-lg max-w-2xl"
              >
                <div className="relative flex-1">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    name="q"
                    placeholder="What service do you need?"
                    className="border-0 pl-10 shadow-none focus-visible:ring-0 bg-transparent"
                  />
                </div>
                <div className="hidden sm:block h-6 w-px bg-border" />
                <div className="relative sm:w-44">
                  <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    name="location"
                    placeholder="Location"
                    className="border-0 pl-9 shadow-none focus-visible:ring-0 bg-transparent"
                  />
                </div>
                <Button
                  type="submit"
                  size="lg"
                  className="rounded-xl sm:rounded-full px-7 shadow-sm"
                >
                  Search
                </Button>
              </form>

              {/* Easy-to-Navigate Category Pills */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-3">
                <Link
                  href="/services"
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 dark:bg-primary text-white px-4 py-1.5 text-xs font-medium shadow-xs"
                >
                  All Services
                </Link>
                {categories.map((cat) => (
                  <Link
                    key={cat.id}
                    href={`/categories/${cat.slug}`}
                    className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                  >
                    {categoryIcons[cat.slug] ?? <Sparkles className="h-3.5 w-3.5" />}
                    {cat.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Clean 4-Column Services Showcase */}
        <section className="pb-16 pt-4">
          <div className="container mx-auto px-4">
            <div className="flex items-center justify-between mb-7">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                Popular services
              </h2>
              <Link
                href="/services"
                className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
              >
                Explore all <ArrowRight className="h-4 w-4" />
              </Link>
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

        {/* Simple, Clean Obsidian & Indigo Dual Action Strip */}
        <section className="pb-16">
          <div className="container mx-auto px-4">
            <div className="rounded-3xl bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-950 px-8 py-10 md:px-12 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-xl">
              <div className="space-y-1.5 max-w-xl">
                <h2 className="text-2xl font-bold tracking-tight">
                  Have a custom job or want to offer your services?
                </h2>
                <p className="text-sm text-slate-300">
                  Post a request to get quotes from verified pros, or join Crescent as a provider.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 shrink-0">
                <Button
                  asChild
                  className="rounded-full bg-white text-slate-900 hover:bg-slate-100 font-semibold px-6"
                >
                  <Link href="/offers">Post a Request</Link>
                </Button>
                <Button
                  variant="outline"
                  asChild
                  className="rounded-full border-white/25 bg-white/5 text-white hover:bg-white/15 px-6"
                >
                  <Link href="/register?role=PROVIDER">Become a Pro</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
