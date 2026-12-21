import Link from "next/link";
import { CheckCircle2, MapPin, Briefcase, ArrowRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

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
            <Card key={provider.id} className="flex flex-col justify-between hover:shadow-md transition-shadow">
              <CardHeader className="flex-row items-center gap-4 space-y-0">
                <Avatar className="h-12 w-12">
                  <AvatarImage src={provider.avatarUrl || "/images/avatar-50.jpg"} />
                  <AvatarFallback className="font-semibold">
                    {provider.name.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <CardTitle className="text-base truncate">
                      {provider.businessName || provider.name}
                    </CardTitle>
                    {provider.isVerifiedProvider && (
                      <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                    )}
                  </div>
                  {provider.city && (
                    <CardDescription className="flex items-center gap-1 text-xs mt-0.5">
                      <MapPin className="h-3.5 w-3.5" /> {provider.city}
                    </CardDescription>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground line-clamp-2">
                  {provider.bio || "Trusted professional delivering high-quality local services."}
                </p>
              </CardContent>
              <CardFooter className="border-t pt-4 flex items-center justify-between">
                <Badge variant="secondary" className="gap-1">
                  <Briefcase className="h-3 w-3" />
                  {provider._count.services} services
                </Badge>
                <Button size="sm" variant="ghost" asChild className="gap-1">
                  <Link href={`/providers/${provider.id}`}>
                    View Profile <ArrowRight className="h-3.5 w-3.5" />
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
