import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSsrSessionUser, ssrApiGet } from "@/lib/ssr-api";
import { sanitizeHtmlContent } from "@/lib/sanitize";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function BlogDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [user, postRes] = await Promise.all([
    getSsrSessionUser(),
    ssrApiGet<{
      post: {
        id: string;
        slug: string;
        title: string;
        content: string;
        createdAt: string;
        category: { name: string } | null;
      };
    }>(`/public/blog/${encodeURIComponent(slug)}`),
  ]);
  const post = postRes.data?.post ?? null;

  if (!post) notFound();

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-12 max-w-3xl space-y-6">
        <Link href="/blog" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to Journal
        </Link>
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{post.category?.name || "Guide"}</Badge>
            <span className="text-xs text-muted-foreground">{formatDate(post.createdAt)}</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">{post.title}</h1>
        </div>
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardContent
            className="p-6 sm:p-8 prose prose-sm dark:prose-invert max-w-none"
            dangerouslySetInnerHTML={{ __html: sanitizeHtmlContent(post.content) }}
          />
        </Card>
      </main>
      <Footer />
    </div>
  );
}
