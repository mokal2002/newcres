import Link from "next/link";
import { CheckCircle2, MapPin, Briefcase, ArrowRight } from "lucide-react";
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

export function ProviderCard({
  id,
  name,
  businessName,
  bio,
  avatarUrl,
  city,
  isVerifiedProvider,
  serviceCount,
}: {
  id: string;
  name: string;
  businessName?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  city?: string | null;
  isVerifiedProvider?: boolean;
  serviceCount: number;
}) {
  const displayName = businessName || name;

  return (
    <Card className="group py-0 gap-0 rounded-2xl border-border/80 shadow-xs transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md hover:border-primary/30 flex flex-col justify-between">
      <CardHeader className="p-6 pb-3 flex-row items-center gap-4 space-y-0">
        <Avatar className="h-12 w-12 border border-border/60">
          <AvatarImage src={avatarUrl || "/images/avatar-50.jpg"} alt={displayName} />
          <AvatarFallback className="bg-secondary text-secondary-foreground font-semibold">
            {name.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <CardTitle className="text-base truncate group-hover:text-primary transition-colors">
              {displayName}
            </CardTitle>
            {isVerifiedProvider && <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />}
          </div>
          {city && (
            <CardDescription className="flex items-center gap-1 text-xs mt-1">
              <MapPin className="h-3.5 w-3.5 text-primary/80 shrink-0" />
              <span className="truncate">{city}</span>
            </CardDescription>
          )}
        </div>
      </CardHeader>

      <CardContent className="px-6 pb-4">
        <p className="text-sm text-muted-foreground line-clamp-2 leading-relaxed">
          {bio || "Trusted professional delivering high-quality local services."}
        </p>
      </CardContent>

      <CardFooter className="px-6 pb-5 pt-2 flex items-center justify-between gap-2">
        <Badge variant="secondary" className="rounded-full gap-1 font-medium">
          <Briefcase className="h-3 w-3" />
          {serviceCount} {serviceCount === 1 ? "service" : "services"}
        </Badge>
        <Button size="sm" variant="ghost" asChild className="gap-1 text-primary hover:bg-secondary/60 rounded-full">
          <Link href={`/providers/${id}`}>
            View Profile
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
