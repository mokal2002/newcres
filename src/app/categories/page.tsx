import Link from "next/link";
import { Sparkles, ArrowRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const [user, categories] = await Promise.all([
    getSessionUser(),
    prisma.category
      .findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: {
          _count: { select: { services: { where: { status: "PUBLISHED" } } } },
        },
      })
      .catch(() => []),
  ]);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-10">
        <div className="mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Service Categories</h1>
            <p className="text-muted-foreground mt-1">
              Explore all categories of professional services available on Crescent
            </p>
          </div>
          <Button variant="outline" asChild>
            <Link href="/services">View All Services</Link>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {categories.map((cat) => (
            <Card key={cat.id} className="flex flex-col justify-between hover:shadow-md transition-shadow">
              <CardHeader className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-foreground">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <Badge variant="secondary">{cat._count.services} services</Badge>
                </div>
                <CardTitle className="text-lg">{cat.name}</CardTitle>
                <CardDescription className="line-clamp-2">
                  {cat.description || `Browse verified ${cat.name} specialists near you.`}
                </CardDescription>
              </CardHeader>
              <CardFooter className="pt-0">
                <Button variant="ghost" size="sm" asChild className="px-0 gap-1.5">
                  <Link href={`/categories/${cat.slug}`}>
                    Browse {cat.name} <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
