import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { OffersBoard } from "@/components/offers-board";

export const dynamic = "force-dynamic";

export default async function OffersPage() {
  const [user, offers, categories] = await Promise.all([
    getSessionUser(),
    prisma.serviceOffer
      .findMany({
        orderBy: { createdAt: "desc" },
        include: {
          customer: { select: { id: true, name: true } },
          category: { select: { id: true, name: true } },
          quotes: {
            include: {
              provider: { select: { id: true, name: true, businessName: true } },
            },
          },
        },
      })
      .catch(() => []),
    prisma.category
      .findMany({ where: { isActive: true }, select: { id: true, name: true } })
      .catch(() => []),
  ]);

  const serialized = offers.map((o) => ({
    ...o,
    budget: o.budget ? Number(o.budget) : null,
    createdAt: o.createdAt.toISOString(),
    quotes: o.quotes.map((q) => ({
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
