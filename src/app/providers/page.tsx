import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ProviderCard } from "@/components/cards/provider-card";

export const dynamic = "force-dynamic";

export default async function ProvidersPage() {
  const [user, providers] = await Promise.all([
    getSessionUser(),
    prisma.user
      .findMany({
        where: { role: "PROVIDER", isActive: true },
        orderBy: [{ isVerifiedProvider: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          name: true,
          businessName: true,
          bio: true,
          avatarUrl: true,
          city: true,
          country: true,
          isVerifiedProvider: true,
          _count: { select: { services: { where: { status: "PUBLISHED" } } } },
        },
      })
      .catch(() => []),
  ]);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">Service Providers</h1>
          <p className="text-muted-foreground mt-1">
            Connect with verified independent professionals and service businesses
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {providers.map((provider) => (
            <ProviderCard
              key={provider.id}
              id={provider.id}
              name={provider.name}
              businessName={provider.businessName}
              bio={provider.bio}
              avatarUrl={provider.avatarUrl}
              city={provider.city}
              isVerifiedProvider={provider.isVerifiedProvider}
              serviceCount={provider._count.services}
            />
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
