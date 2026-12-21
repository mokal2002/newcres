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
        {/* Spacious Premium Hero Section */}
        <section className="py-16 md:py-24 border-b bg-muted/40">
          <div className="container mx-auto px-4">
            <div className="mx-auto max-w-3xl text-center space-y-6">
              <Badge
                variant="secondary"
                className="rounded-full bg-accent text-accent-foreground border-0 px-3.5 py-1 gap-1.5"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Trusted Local Service Marketplace
              </Badge>

              <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold tracking-tight leading-[1.08]">
                {heroTitle}
              </h1>

              <p className="text-base sm:text-lg text-muted-foreground max-w-xl mx-auto">
                {heroSubtitle}
              </p>

              {/* Unified Search Card */}
              <Card className="mx-auto mt-8 max-w-2xl shadow-sm">
                <CardContent className="p-2">
                  <form
                    action="/services"
                    method="GET"
                    className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                  >
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        name="q"
                        placeholder="What service do you need?"
                        className="border-0 pl-9 shadow-none focus-visible:ring-0 bg-transparent"
                      />
                    </div>
                    <Separator orientation="vertical" className="hidden sm:block h-6" />
                    <div className="relative sm:w-44">
                      <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        name="location"
                        placeholder="Location"
                        className="border-0 pl-9 shadow-none focus-visible:ring-0 bg-transparent"
                      />
                    </div>
                    <Button type="submit" size="lg" className="px-7">
                      Search
                    </Button>
                  </form>
                </CardContent>
              </Card>

              {/* Category Filter Pills */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <Button size="sm" asChild className="rounded-full">
                  <Link href="/services">All Services</Link>
                </Button>
                {categories.map((cat) => (
                  <Button
                    key={cat.id}
                    size="sm"
                    variant="outline"
                    asChild
                    className="rounded-full gap-1.5 bg-card hover:bg-secondary hover:text-secondary-foreground"
                  >
                    <Link href={`/categories/${cat.slug}`}>
                      {categoryIcons[cat.slug] ?? <Sparkles className="h-3.5 w-3.5" />}
                      {cat.name}
                    </Link>
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Popular Services Grid */}
        <section className="py-16">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8 gap-4">
              <div>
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

        {/* Contrasting CTA Banner */}
        <section className="pb-16">
          <div className="container mx-auto px-4">
            <Card className="py-0 rounded-2xl bg-primary text-primary-foreground border-0 shadow-md overflow-hidden">
              <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-6 p-8 md:p-10">
                <div className="space-y-2 max-w-xl">
                  <Badge className="bg-accent text-accent-foreground border-0">
                    For Customers &amp; Pros
                  </Badge>
                  <CardTitle className="text-2xl sm:text-3xl">
                    Have a custom job or want to offer your services?
                  </CardTitle>
                  <CardDescription className="text-primary-foreground/85 text-sm sm:text-base">
                    Post a request to get quotes from verified pros, or join Crescent as a
                    provider.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-3 shrink-0">
                  <Button variant="secondary" size="lg" asChild>
                    <Link href="/offers">Post a Request</Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    asChild
                    className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10"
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
