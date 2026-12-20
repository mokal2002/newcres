import { notFound } from "next/navigation";
import { CheckCircle2, MapPin, Calendar } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { ServiceCard } from "@/components/service-card";
import { MessageProviderButton } from "@/components/message-provider-button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ProviderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [user, provider] = await Promise.all([
    getSessionUser(),
    prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        businessName: true,
        bio: true,
        avatarUrl: true,
        city: true,
        country: true,
        isVerifiedProvider: true,
        createdAt: true,
        services: {
          where: { status: "PUBLISHED" },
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
        },
      },
    }),
  ]);

  if (!provider) notFound();

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />
      <main className="flex-1 container mx-auto px-4 py-10 space-y-8">
        <Card>
          <CardContent className="p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center gap-6">
            <Avatar className="h-20 w-20">
              <AvatarImage src={provider.avatarUrl || undefined} />
              <AvatarFallback className="bg-primary/10 text-primary text-xl font-bold">
                {provider.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl md:text-3xl font-bold">
                  {provider.businessName || provider.name}
                </h1>
                {provider.isVerifiedProvider && (
                  <Badge className="bg-[#0A67F2] text-white gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Verified Provider
                  </Badge>
                )}
                <MessageProviderButton providerId={provider.id} />
              </div>
              <p className="text-muted-foreground max-w-2xl">
                {provider.bio || "Experienced service professional on Crescent."}
              </p>
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground pt-1">
                {provider.city && (
                  <span className="flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" /> {provider.city}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" /> Member since {formatDate(provider.createdAt)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <section className="space-y-4">
          <h2 className="text-xl font-bold">Services by {provider.businessName || provider.name}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {provider.services.map((service) => (
              <ServiceCard
                key={service.id}
                service={{ ...service, price: Number(service.price) }}
              />
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
