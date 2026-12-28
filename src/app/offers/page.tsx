import { getSsrSessionUser, ssrApiGet } from "@/lib/ssr-api";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { OffersBoard } from "@/components/offers-board";

export const dynamic = "force-dynamic";

export default async function OffersPage() {
  const [user, offersRes, categoriesRes] = await Promise.all([
    getSsrSessionUser(),
    ssrApiGet<{
      offers: Array<{
        id: string;
        title: string;
        description: string;
        budget: number | string | null;
        currency: string;
        location: string | null;
        city: string | null;
        status: string;
        createdAt: string;
        customer: { id: string; name: string };
        category: { id: string; name: string } | null;
        quotes: Array<{
          id: string;
          quotedPrice: number | string;
          message: string;
          status: string;
          provider: { id: string; name: string; businessName: string | null };
        }>;
      }>;
    }>("/offers", { forwardSessionCookie: true }),
    ssrApiGet<{ categories: Array<{ id: string; name: string }> }>("/categories"),
  ]);

  const offers = offersRes.data?.offers ?? [];
  const categories = categoriesRes.data?.categories ?? [];

  const serialized = offers.map((o) => ({
    ...o,
    budget: o.budget !== null && o.budget !== undefined ? Number(o.budget) : null,
    createdAt: typeof o.createdAt === "string" ? o.createdAt : new Date(o.createdAt).toISOString(),
    quotes: (o.quotes ?? []).map((q) => ({
      ...q,
      quotedPrice: Number(q.quotedPrice),
    })),
  }));

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-10">
        <OffersBoard
          initialOffers={serialized}
          categories={categories}
          userRole={user?.role ?? null}
        />
      </main>
      <Footer />
    </div>
  );
}
