import Link from "next/link";
import { ArrowRight, BookOpen } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function BlogIndexPage() {
  const [user, posts] = await Promise.all([
    getSessionUser(),
    prisma.blogPost
      .findMany({
        where: { isPublished: true },
        orderBy: { createdAt: "desc" },
        include: { category: { select: { name: true } } },
      })
      .catch(() => []),
  ]);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-12 space-y-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Crescent Journal</h1>
          <p className="text-muted-foreground mt-1">
            Guides, home maintenance tips, and marketplace updates.
          </p>
        </div>

        {posts.length === 0 ? (
          <EmptyStateCard
            icon={<BookOpen className="h-6 w-6" />}
            title="No articles published yet"
            description="Check back soon for guides and tips from Crescent specialists."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {posts.map((p) => (
              <Card key={p.id} className="rounded-2xl border-border/80 shadow-xs flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <Badge variant="secondary">{p.category?.name || "Guide"}</Badge>
                    <span className="text-xs text-muted-foreground">{formatDate(p.createdAt)}</span>
                  </div>
                  <CardTitle className="text-lg">{p.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground line-clamp-3">
                    {p.excerpt || p.content.replace(/<[^>]*>/g, " ").slice(0, 140)}
                  </p>
                </CardContent>
                <CardFooter>
                  <Button variant="ghost" size="sm" asChild className="px-0 gap-1">
                    <Link href={`/blog/${p.slug}`}>
                      Read article <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
