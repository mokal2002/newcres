"use client";

import Link from "next/link";
import { useState } from "react";
import { Heart, MapPin, Star, Zap, CheckCircle2, ArrowRight } from "lucide-react";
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

const SERVICE_PHOTOS = [
  "/images/services/cleaning.jpg",
  "/images/services/appliance.jpg",
  "/images/services/carwash.jpg",
  "/images/services/carpentry.jpg",
  "/images/services/plumbing.jpg",
  "/images/services/electrical.jpg",
];

const CATEGORY_IMAGES: Record<string, string> = {
  cleaning: "/images/services/cleaning.jpg",
  plumbing: "/images/services/plumbing.jpg",
  electrical: "/images/services/electrical.jpg",
  appliance: "/images/services/appliance.jpg",
  computer: "/images/services/appliance.jpg",
  "car-wash": "/images/services/carwash.jpg",
  carpentry: "/images/services/carpentry.jpg",
  construction: "/images/services/carpentry.jpg",
  interior: "/images/services/cleaning.jpg",
};

function getServicePhoto(slug: string, categorySlug: string): string {
  if (CATEGORY_IMAGES[categorySlug] && categorySlug !== "general-services") {
    return CATEGORY_IMAGES[categorySlug];
  }
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return SERVICE_PHOTOS[hash % SERVICE_PHOTOS.length];
}

export function ServiceCard({
  service,
  initialFavorited = false,
}: {
  service: ServiceCardItem;
  initialFavorited?: boolean;
}) {
  const [favorited, setFavorited] = useState(initialFavorited);
  const coverImage = service.gallery?.[0] || getServicePhoto(service.slug, service.category.slug);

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
    <Card className="group overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md flex flex-col">
      <Link
        href={`/services/${service.slug}`}
        className="relative block aspect-[16/10] overflow-hidden bg-muted"
      >
        <img
          src={coverImage}
          alt={service.title}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <Badge variant="secondary" className="bg-card/95 text-card-foreground backdrop-blur-sm shadow-xs">
            {service.category.name}
          </Badge>
          {service.instantBooking && (
            <Badge className="bg-accent text-accent-foreground border-0 gap-1 shadow-xs">
              <Zap className="h-3 w-3" />
              Instant
            </Badge>
          )}
        </div>

        <Button
          type="button"
          size="icon"
          variant="secondary"
          onClick={toggleFavorite}
          aria-label="Toggle favorite"
          className="absolute right-3 top-3 h-8 w-8 rounded-full bg-card/90 text-muted-foreground hover:text-destructive backdrop-blur-sm shadow-xs"
        >
          <Heart className={`h-4 w-4 ${favorited ? "fill-destructive text-destructive" : ""}`} />
        </Button>
      </Link>

      <CardContent className="p-4 flex-1 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5 truncate">
            <Avatar className="h-5 w-5">
              <AvatarImage src={service.provider.avatarUrl || "/images/avatar-50.jpg"} />
              <AvatarFallback className="text-[10px] bg-secondary text-secondary-foreground">
                {service.provider.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="truncate font-medium text-foreground">
              {service.provider.businessName || service.provider.name}
            </span>
            {service.provider.isVerifiedProvider && (
              <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />
            )}
          </div>
          <span className="flex items-center gap-1 font-medium text-foreground shrink-0">
            <Star className="h-3.5 w-3.5 fill-warning text-warning" />
            <span>{service.ratingAvg > 0 ? service.ratingAvg.toFixed(1) : "4.9"}</span>
            {service.ratingCount > 0 && (
              <span className="text-muted-foreground font-normal">({service.ratingCount})</span>
            )}
          </span>
        </div>

        <Link
          href={`/services/${service.slug}`}
          className="font-semibold text-base leading-snug line-clamp-2 group-hover:text-primary transition-colors"
        >
          {service.title}
        </Link>

        {service.city && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground mt-auto">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">{service.city}</span>
          </div>
        )}
      </CardContent>

      <CardFooter className="border-t px-4 py-3 flex items-center justify-between bg-muted/30">
        <div>
          <span className="text-base font-bold text-foreground">
            {formatCurrency(service.price)}
          </span>
          {service.priceType === "HOURLY" && (
            <span className="text-xs text-muted-foreground"> /hr</span>
          )}
        </div>
        <Button size="sm" asChild className="gap-1">
          <Link href={`/services/${service.slug}`}>
            Book <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
