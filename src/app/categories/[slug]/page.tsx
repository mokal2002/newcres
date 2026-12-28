import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSsrSessionUser, ssrApiGet, type SsrServiceCardItem } from "@/lib/ssr-api";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";

export const dynamic = "force-dynamic";

export default async function CategoryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [user, catRes] = await Promise.all([
    getSsrSessionUser(),
    ssrApiGet<{
      category: {
        id: string;
        name: string;
        slug: string;
        description: string | null;
        services: SsrServiceCardItem[];
      };
    }>(`/public/categories/${encodeURIComponent(slug)}`),
  ]);
  const category = catRes.data?.category ?? null;

  if (!category) notFound();

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-10">
        <Link
          href="/categories"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-6"
        >
          <ArrowLeft className="h-4 w-4" /> All Categories
        </Link>
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">{category.name}</h1>
          <p className="text-muted-foreground mt-1">
            {category.description || `Explore ${category.services.length} services in ${category.name}`}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {category.services.map((service) => (
            <ServiceCard
              key={service.id}
              service={{ ...service, price: Number(service.price) }}
            />
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
