"use client";

import Link from "next/link";
import { useState } from "react";
import { Heart, MapPin, Star, Zap, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

export interface ServiceCardItem {
  id: string;
  title: string;
  slug: string;
  price: number | string;
  priceType?: string;
  ratingAvg: number;
  ratingCount: number;
  city?: string | null;
  instantBooking?: boolean;
  featured?: boolean;
  gallery?: string[];
  category: { name: string; slug: string };
  provider: {
    id: string;
    name: string;
    businessName?: string | null;
    avatarUrl?: string | null;
    isVerifiedProvider?: boolean;
  };
}

export function ServiceCard({
  service,
  initialFavorited = false,
}: {
  service: ServiceCardItem;
  initialFavorited?: boolean;
}) {
  const [favorited, setFavorited] = useState(initialFavorited);
  const coverImage = service.gallery?.[0];

  async function toggleFavorite(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const res = await fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serviceId: service.id }),
    });
    if (res.status === 401) {
      toast.error("Please sign in to save favorite services.");
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setFavorited(data.favorited);
      toast.success(data.favorited ? "Saved to favorites" : "Removed from favorites");
    }
  }

  return (
    <Card className="group overflow-hidden border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg flex flex-col">
      <Link href={`/services/${service.slug}`} className="relative block aspect-[16/10] overflow-hidden bg-muted">
        {coverImage ? (
          <img
            src={coverImage}
            alt={service.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#FD2692]/15 via-muted to-[#0A67F2]/15">
            <span className="text-sm font-semibold text-muted-foreground">
              {service.category.name}
            </span>
          </div>
        )}

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <Badge variant="secondary" className="bg-background/90 backdrop-blur-sm text-xs font-medium">
            {service.category.name}
          </Badge>
          {service.instantBooking && (
            <Badge className="bg-emerald-500/95 text-white border-0 text-xs gap-1">
              <Zap className="h-3 w-3" />
              Instant
            </Badge>
          )}
        </div>

        <button
          type="button"
          onClick={toggleFavorite}
          aria-label="Toggle favorite"
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-background/90 backdrop-blur-sm text-muted-foreground transition-colors hover:text-[#FD2692]"
        >
          <Heart className={`h-4 w-4 ${favorited ? "fill-[#FD2692] text-[#FD2692]" : ""}`} />
        </button>
      </Link>

      <CardContent className="p-4 flex-1 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5 truncate">
            <Avatar className="h-5 w-5">
              <AvatarImage src={service.provider.avatarUrl || undefined} />
              <AvatarFallback className="text-[10px]">
                {service.provider.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="truncate font-medium text-foreground/80">
              {service.provider.businessName || service.provider.name}
            </span>
            {service.provider.isVerifiedProvider && (
              <CheckCircle2 className="h-3.5 w-3.5 text-[#0A67F2] shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            <span className="font-semibold text-foreground">
              {service.ratingAvg > 0 ? service.ratingAvg.toFixed(1) : "New"}
            </span>
            {service.ratingCount > 0 && <span>({service.ratingCount})</span>}
          </div>
        </div>

        <Link
          href={`/services/${service.slug}`}
          className="font-semibold text-base leading-snug line-clamp-2 group-hover:text-primary transition-colors"
        >
          {service.title}
        </Link>

        {service.city && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground mt-auto">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{service.city}</span>
          </div>
        )}
      </CardContent>

      <CardFooter className="border-t px-4 py-3 flex items-center justify-between bg-muted/20">
        <div>
          <span className="text-lg font-bold text-foreground">
            {formatCurrency(service.price)}
          </span>
          {service.priceType === "HOURLY" && (
            <span className="text-xs text-muted-foreground"> /hr</span>
          )}
        </div>
        <Button size="sm" asChild>
          <Link href={`/services/${service.slug}`}>Book Now</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
