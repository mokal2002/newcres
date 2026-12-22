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
  const [imgError, setImgError] = useState(false);
  const coverImage =
    !imgError && service.gallery?.[0]
      ? service.gallery[0]
      : getServicePhoto(service.slug, service.category.slug);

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
    <Card className="group py-0 gap-0 overflow-hidden rounded-2xl border-border/80 bg-card shadow-xs transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:border-primary/30 flex flex-col">
      {/* Inset Rounded Image Container */}
      <div className="p-2.5 pb-0 relative">
        <Link
          href={`/services/${service.slug}`}
          className="relative block aspect-[16/10] overflow-hidden rounded-xl bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img
            src={coverImage}
            alt={service.title}
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/10 pointer-events-none" />
        </Link>

        <div className="absolute left-5 top-5 flex items-center gap-1.5 pointer-events-none">
          <Badge
            variant="secondary"
            className="bg-white/95 text-slate-900 dark:bg-slate-950/85 dark:text-slate-100 backdrop-blur-md shadow-xs border-0 text-[11px] font-medium"
          >
            {service.category.name}
          </Badge>
          {service.instantBooking && (
            <Badge className="bg-gradient-to-r from-pink-600 to-purple-600 text-white backdrop-blur-md border-0 gap-1 shadow-xs text-[11px] font-medium">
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
          className="absolute right-5 top-5 h-8 w-8 rounded-full bg-white/90 text-slate-700 hover:bg-white hover:text-pink-600 dark:bg-slate-950/85 dark:text-slate-200 dark:hover:bg-slate-900 backdrop-blur-md shadow-xs transition-colors"
        >
          <Heart className={`h-4 w-4 ${favorited ? "fill-destructive text-destructive" : ""}`} />
        </Button>
      </div>

      {/* Content Section */}
      <CardContent className="px-4 pt-3.5 pb-3 flex-1 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <Avatar className="h-5 w-5 border border-border/60">
              <AvatarImage src={service.provider.avatarUrl || "/images/avatar-50.jpg"} />
              <AvatarFallback className="text-[10px] bg-secondary text-secondary-foreground font-semibold">
                {service.provider.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="truncate font-medium text-muted-foreground">
              {service.provider.businessName || service.provider.name}
            </span>
            {service.provider.isVerifiedProvider && (
              <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0 font-medium text-foreground">
            <Star className="h-3.5 w-3.5 fill-warning text-warning" />
            <span>{service.ratingAvg > 0 ? service.ratingAvg.toFixed(1) : "4.9"}</span>
            {service.ratingCount > 0 && (
              <span className="text-muted-foreground font-normal">({service.ratingCount})</span>
            )}
          </div>
        </div>

        <Link
          href={`/services/${service.slug}`}
          className="font-semibold text-[15px] leading-snug line-clamp-2 text-foreground group-hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        >
          {service.title}
        </Link>

        {service.city && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-auto pt-0.5">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary/80" />
            <span className="truncate">{service.city}</span>
          </div>
        )}
      </CardContent>

      {/* Seamless Footer */}
      <CardFooter className="px-4 pb-4 pt-2 flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-[11px] text-muted-foreground leading-none mb-0.5">
            {service.priceType === "STARTING_FROM" ? "Starting from" : "Fixed rate"}
          </span>
          <div className="flex items-baseline gap-1">
            <span className="text-lg font-bold tracking-tight text-foreground">
              {formatCurrency(service.price)}
            </span>
            {service.priceType === "HOURLY" && (
              <span className="text-xs text-muted-foreground">/hr</span>
            )}
          </div>
        </div>
        <Button size="sm" asChild className="rounded-full px-4 gap-1.5 shadow-xs group/btn">
          <Link href={`/services/${service.slug}`}>
            Book Now
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
