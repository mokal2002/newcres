import Link from "next/link";
import {
  Search,
  ArrowRight,
  Star,
  Users,
  ShieldCheck,
  Sparkles,
  Wrench,
  Car,
  Hammer,
  Laptop,
  Home,
  Zap,
  Paintbrush,
  Droplets,
  CheckCircle2,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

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
        take: 9,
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
  const heroTitle = settingsMap.heroTitle?.text || "Home services at your doorstep";
  const heroSubtitle =
    settingsMap.heroSubtitle?.text ||
    "Choose a category or search for trusted professionals ready to help today.";

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1">
        {/* Urban Company-Inspired Split Hero */}
        <section className="py-10 md:py-14 border-b bg-background">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              {/* Left Column: Headline + Category Tile Picker Box + Stats */}
              <div className="lg:col-span-5 space-y-6">
                <div className="space-y-2">
                  <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-[1.15]">
                    {heroTitle}
                  </h1>
                  <p className="text-sm text-muted-foreground">{heroSubtitle}</p>
                </div>

                {/* Urban Company Signature White Category Picker Box */}
                <div className="rounded-2xl border bg-card p-5 shadow-sm space-y-4">
                  <p className="font-semibold text-sm text-foreground">
                    What are you looking for?
                  </p>

                  <div className="grid grid-cols-3 gap-3">
                    {categories.map((cat) => (
                      <Link
                        key={cat.id}
                        href={`/categories/${cat.slug}`}
                        className="group flex flex-col items-center text-center gap-2 rounded-xl border border-transparent bg-muted/50 hover:bg-[#004958]/10 hover:border-[#004958]/30 p-3 transition-all"
                      >
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-card text-[#004958] dark:text-[#7ddce8] shadow-xs group-hover:bg-[#004958] group-hover:text-white transition-colors">
                          {categoryIcons[cat.slug] ?? <Sparkles className="h-5 w-5" />}
                        </div>
                        <span className="text-xs font-medium leading-tight line-clamp-2">
                          {cat.name}
                        </span>
                      </Link>
                    ))}
                  </div>

                  <form action="/services" method="GET" className="flex gap-2 pt-1">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        name="q"
                        placeholder="Search cleaning, plumbing, repair..."
                        className="pl-9 h-10 bg-muted/40"
                      />
                    </div>
                    <Button
                      type="submit"
                      className="h-10 bg-[#004958] hover:bg-[#003945] text-white px-5"
                    >
                      Search
                    </Button>
                  </form>
                </div>

                {/* Trust Strip */}
                <div className="grid grid-cols-2 gap-4 pt-1">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#004958]/10 text-[#004958] dark:text-[#7ddce8]">
                      <Star className="h-5 w-5 fill-current" />
                    </div>
                    <div>
                      <p className="font-bold text-base leading-none">4.8</p>
                      <p className="text-xs text-muted-foreground mt-1">Service Rating</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#004958]/10 text-[#004958] dark:text-[#7ddce8]">
                      <Users className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-base leading-none">12M+</p>
                      <p className="text-xs text-muted-foreground mt-1">Customers Globally</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Urban Company 2x2 Photo Collage */}
              <div className="lg:col-span-7 grid grid-cols-2 gap-3.5">
                <div className="space-y-3.5">
                  <Link
                    href="/categories/cleaning"
                    className="group relative block overflow-hidden rounded-2xl aspect-[4/3] bg-muted shadow-sm"
                  >
                    <img
                      src="/images/services/cleaning.jpg"
                      alt="Home Cleaning"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#002229]/80 via-transparent to-transparent" />
                    <span className="absolute bottom-3 left-3 text-white font-semibold text-sm">
                      Home Cleaning &amp; Care
                    </span>
                  </Link>
                  <Link
                    href="/categories/appliance"
                    className="group relative block overflow-hidden rounded-2xl aspect-[4/4.3] bg-muted shadow-sm"
                  >
                    <img
                      src="/images/services/appliance.jpg"
                      alt="Appliance Repair"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#002229]/80 via-transparent to-transparent" />
                    <span className="absolute bottom-3 left-3 text-white font-semibold text-sm">
                      Appliance &amp; Tech Repair
                    </span>
                  </Link>
                </div>

                <div className="space-y-3.5 pt-6 sm:pt-8">
                  <Link
                    href="/categories/carpentry"
                    className="group relative block overflow-hidden rounded-2xl aspect-[4/4.3] bg-muted shadow-sm"
                  >
                    <img
                      src="/images/services/carpentry.jpg"
                      alt="Carpentry & Interior"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#002229]/80 via-transparent to-transparent" />
                    <span className="absolute bottom-3 left-3 text-white font-semibold text-sm">
                      Carpentry &amp; Interiors
                    </span>
                  </Link>
                  <Link
                    href="/categories/plumbing"
                    className="group relative block overflow-hidden rounded-2xl aspect-[4/3] bg-muted shadow-sm"
                  >
                    <img
                      src="/images/services/plumbing.jpg"
                      alt="Plumbing & Electrical"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#002229]/80 via-transparent to-transparent" />
                    <span className="absolute bottom-3 left-3 text-white font-semibold text-sm">
                      Plumbing &amp; Electrical
                    </span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Most Booked Services */}
        <section className="py-14">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  Most booked services
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Transparent pricing with instant slot scheduling
                </p>
              </div>
              <Button variant="outline" size="sm" asChild className="gap-1">
                <Link href="/services">
                  See all <ArrowRight className="h-4 w-4" />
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

        {/* #004958 Crescent Promise Banner */}
        <section className="py-6">
          <div className="container mx-auto px-4">
            <div className="rounded-3xl bg-gradient-to-r from-[#004958] to-[#002b34] p-8 md:p-12 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-lg">
              <div className="space-y-3 max-w-2xl">
                <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  Crescent Quality Assurance
                </div>
                <h2 className="text-2xl md:text-3xl font-bold">
                  Need a custom quote for a bigger job?
                </h2>
                <p className="text-sm md:text-base text-teal-100/90">
                  Post your service request with your budget and receive competitive proposals from
                  verified local professionals.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 shrink-0">
                <Button
                  size="lg"
                  asChild
                  className="bg-white text-[#004958] hover:bg-teal-50 font-semibold"
                >
                  <Link href="/offers">Post a Request</Link>
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  asChild
                  className="border-white/30 bg-transparent text-white hover:bg-white/10"
                >
                  <Link href="/register?role=PROVIDER">Become a Pro</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>

        {/* Top Rated Professionals */}
        {providers.length > 0 && (
          <section className="py-14">
            <div className="container mx-auto px-4">
              <div className="flex items-end justify-between mb-8">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight">Top professionals</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    Verified experts ready for booking
                  </p>
                </div>
                <Button variant="ghost" size="sm" asChild className="gap-1">
                  <Link href="/providers">
                    View all <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
              <div
                className={`grid gap-5 ${
                  providers.length === 1
                    ? "grid-cols-1 max-w-md"
                    : providers.length === 2
                      ? "grid-cols-1 sm:grid-cols-2 max-w-2xl"
                      : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
                }`}
              >
                {providers.map((p, idx) => (
                  <Link key={p.id} href={`/providers/${p.id}`}>
                    <Card className="hover:border-[#004958]/40 hover:shadow-md transition-all h-full rounded-2xl">
                      <CardContent className="p-5 flex items-center gap-4">
                        <Avatar className="h-12 w-12">
                          <AvatarImage
                            src={p.avatarUrl || PROVIDER_AVATARS[idx % PROVIDER_AVATARS.length]}
                          />
                          <AvatarFallback className="bg-[#004958] text-white font-semibold">
                            {p.name.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-semibold text-sm truncate">
                              {p.businessName || p.name}
                            </h3>
                            {p.isVerifiedProvider && (
                              <CheckCircle2 className="h-4 w-4 text-[#004958] dark:text-[#1491a8] shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {p.city || "Local & Remote"}
                          </p>
                          <p className="text-xs font-medium text-[#004958] dark:text-[#7ddce8] mt-1">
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
