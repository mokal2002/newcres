"use client";

import Link from "next/link";
import { useState } from "react";
import { Heart, MapPin, Star, Zap, CheckCircle2, ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
  // Use category photo as primary, or vary cleanly by slug hash if multiple share a generic category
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
    <Card className="group overflow-hidden rounded-2xl border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl flex flex-col">
      <Link
        href={`/services/${service.slug}`}
        className="relative block aspect-[16/10] overflow-hidden bg-muted"
      >
        <img
          src={coverImage}
          alt={service.title}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <Badge className="bg-white/95 text-slate-900 border-0 text-[11px] font-semibold shadow-xs">
            {service.category.name}
          </Badge>
          {service.instantBooking && (
            <Badge className="bg-primary text-primary-foreground border-0 text-[11px] gap-1 shadow-xs">
              <Zap className="h-3 w-3" />
              Instant
            </Badge>
          )}
        </div>

        <button
          type="button"
          onClick={toggleFavorite}
          aria-label="Toggle favorite"
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-700 transition-colors hover:text-rose-500 shadow-xs"
        >
          <Heart className={`h-4 w-4 ${favorited ? "fill-rose-500 text-rose-500" : ""}`} />
        </button>

        <div className="absolute left-3 bottom-3 rounded-lg bg-slate-950/85 backdrop-blur-md px-2.5 py-1 text-white text-sm font-bold">
          {formatCurrency(service.price)}
          {service.priceType === "HOURLY" && (
            <span className="text-[11px] font-normal text-slate-300"> /hr</span>
          )}
        </div>
      </Link>

      <CardContent className="p-4 flex-1 flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1 truncate font-medium text-foreground/80">
            {service.provider.businessName || service.provider.name}
            {service.provider.isVerifiedProvider && (
              <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />
            )}
          </span>
          <span className="flex items-center gap-1 font-semibold text-foreground shrink-0">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {service.ratingAvg > 0 ? service.ratingAvg.toFixed(1) : "4.9"}
          </span>
        </div>

        <Link
          href={`/services/${service.slug}`}
          className="font-bold text-base leading-snug line-clamp-2 group-hover:text-primary transition-colors"
        >
          {service.title}
        </Link>

        {service.city && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">{service.city}</span>
          </div>
        )}

        <div className="mt-auto pt-3 border-t flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Upfront price</span>
          <Link
            href={`/services/${service.slug}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 dark:bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary transition-colors"
          >
            Book <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
