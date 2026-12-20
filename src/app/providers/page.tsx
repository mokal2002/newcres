import Link from "next/link";
import { CheckCircle2, MapPin, Briefcase } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";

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
            <Link key={provider.id} href={`/providers/${provider.id}`}>
              <Card className="hover:shadow-md transition-all h-full">
                <CardContent className="p-6 space-y-4">
                  <div className="flex items-center gap-4">
                    <Avatar className="h-14 w-14">
                      <AvatarImage src={provider.avatarUrl || undefined} />
                      <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                        {provider.name.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="font-semibold text-lg truncate">
                          {provider.businessName || provider.name}
                        </h2>
                        {provider.isVerifiedProvider && (
                          <CheckCircle2 className="h-4 w-4 text-[#0A67F2] shrink-0" />
                        )}
                      </div>
                      {provider.city && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" /> {provider.city}
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground line-clamp-2">
                    {provider.bio || "Trusted professional delivering high-quality local services."}
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t text-xs">
                    <span className="flex items-center gap-1 font-medium">
                      <Briefcase className="h-3.5 w-3.5 text-primary" />
                      {provider._count.services} published services
                    </span>
                    {provider.isVerifiedProvider && (
                      <Badge variant="secondary">Verified</Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
