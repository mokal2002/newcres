import Link from "next/link";
import { Search, MapPin, SlidersHorizontal } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function ServicesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const q = params.q?.trim() || "";
  const category = params.category?.trim() || "";
  const location = params.location?.trim() || "";
  const minPrice = params.minPrice ? Number(params.minPrice) : undefined;
  const maxPrice = params.maxPrice ? Number(params.maxPrice) : undefined;
  const sort = params.sort || "newest";
  const page = Math.max(1, Number(params.page || "1"));
  const limit = 12;

  const where: Prisma.ServiceWhereInput = { status: "PUBLISHED" };
  if (q) {
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }
  if (category) {
    where.category = { slug: category };
  }
  if (location) {
    where.AND = [
      {
        OR: [
          { city: { contains: location, mode: "insensitive" } },
          { address: { contains: location, mode: "insensitive" } },
          { country: { contains: location, mode: "insensitive" } },
        ],
      },
    ];
  }
  if (minPrice !== undefined || maxPrice !== undefined) {
    where.price = {};
    if (minPrice !== undefined && !Number.isNaN(minPrice)) where.price.gte = minPrice;
    if (maxPrice !== undefined && !Number.isNaN(maxPrice)) where.price.lte = maxPrice;
  }

  let orderBy: Prisma.ServiceOrderByWithRelationInput = { createdAt: "desc" };
  if (sort === "price_asc") orderBy = { price: "asc" };
  else if (sort === "price_desc") orderBy = { price: "desc" };
  else if (sort === "rating") orderBy = { ratingAvg: "desc" };

  const [user, categories, services, total] = await Promise.all([
    getSessionUser(),
    prisma.category.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }).catch(() => []),
    prisma.service
      .findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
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
    prisma.service.count({ where }).catch(() => 0),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1 container mx-auto px-4 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">Browse Services</h1>
          <p className="text-muted-foreground mt-1">
            {total} verified service{total === 1 ? "" : "s"} available
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          {/* Filters Sidebar */}
          <aside className="lg:col-span-1">
            <Card>
              <CardContent className="p-5">
                <div className="flex items-center justify-between mb-4 pb-3 border-b">
                  <h2 className="font-semibold flex items-center gap-2 text-sm">
                    <SlidersHorizontal className="h-4 w-4 text-primary" />
                    Filters
                  </h2>
                  <Link href="/services" className="text-xs text-primary hover:underline">
                    Reset
                  </Link>
                </div>

                <form method="GET" action="/services" className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Keyword</label>
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        name="q"
                        defaultValue={q}
                        placeholder="Search services..."
                        className="pl-8"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Location</label>
                    <div className="relative">
                      <MapPin className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        name="location"
                        defaultValue={location}
                        placeholder="City or region"
                        className="pl-8"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Category</label>
                    <select
                      name="category"
                      defaultValue={category}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    >
                      <option value="">All Categories</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.slug}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground">Min Price</label>
                      <Input
                        name="minPrice"
                        type="number"
                        defaultValue={params.minPrice}
                        placeholder="0"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground">Max Price</label>
                      <Input
                        name="maxPrice"
                        type="number"
                        defaultValue={params.maxPrice}
                        placeholder="500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Sort By</label>
                    <select
                      name="sort"
                      defaultValue={sort}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                    >
                      <option value="newest">Newest First</option>
                      <option value="rating">Highest Rated</option>
                      <option value="price_asc">Price: Low to High</option>
                      <option value="price_desc">Price: High to Low</option>
                    </select>
                  </div>

                  <Button type="submit" className="w-full">
                    Apply Filters
                  </Button>
                </form>
              </CardContent>
            </Card>
          </aside>

          {/* Results Grid */}
          <div className="lg:col-span-3 space-y-6">
            {services.length === 0 ? (
              <Card className="p-12 text-center space-y-3">
                <p className="text-lg font-semibold">No services match your filters</p>
                <p className="text-sm text-muted-foreground">
                  Try clearing some filters or searching a different keyword.
                </p>
                <Button variant="outline" asChild>
                  <Link href="/services">Clear Filters</Link>
                </Button>
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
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

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-4">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                  const sp = new URLSearchParams();
                  if (q) sp.set("q", q);
                  if (category) sp.set("category", category);
                  if (location) sp.set("location", location);
                  if (sort) sp.set("sort", sort);
                  sp.set("page", String(p));
                  return (
                    <Button
                      key={p}
                      variant={p === page ? "default" : "outline"}
                      size="sm"
                      asChild
                    >
                      <Link href={`/services?${sp.toString()}`}>{p}</Link>
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
