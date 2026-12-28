import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getSsrSessionUser, ssrApiGet } from "@/lib/ssr-api";
import { sanitizeHtmlContent } from "@/lib/sanitize";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const pageRes = await ssrApiGet<{
    page: {
      title: string;
      seoTitle: string | null;
      seoDescription: string | null;
      content: string;
    };
  }>(`/public/pages/${encodeURIComponent(slug)}`);
  const page = pageRes.data?.page ?? null;
  return {
    title: page?.seoTitle || page?.title || "Page",
    description: page?.seoDescription || undefined,
  };
}

export default async function CmsPublicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [user, pageRes] = await Promise.all([
    getSsrSessionUser(),
    ssrApiGet<{
      page: {
        title: string;
        seoTitle: string | null;
        seoDescription: string | null;
        content: string;
      };
    }>(`/public/pages/${encodeURIComponent(slug)}`),
  ]);
  const page = pageRes.data?.page ?? null;

  if (!page) notFound();

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-12 max-w-4xl">
        <h1 className="text-3xl font-bold tracking-tight mb-6">{page.title}</h1>
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardContent
            className="p-6 sm:p-8 prose prose-sm dark:prose-invert max-w-none"
            dangerouslySetInnerHTML={{ __html: sanitizeHtmlContent(page.content) }}
          />
        </Card>
      </main>
      <Footer />
    </div>
  );
}
