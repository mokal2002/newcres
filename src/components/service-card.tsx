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

const FALLBACK_IMAGES = [
  "/images/service-thumb-03.jpg",
  "/images/provider-40.jpg",
  "/images/provider-41.jpg",
  "/images/provider-42.jpg",
  "/images/provider-43.jpg",
  "/images/provider-44.jpg",
  "/images/provider-45.jpg",
];

function getFallbackImage(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_IMAGES[hash % FALLBACK_IMAGES.length];
}

export function ServiceCard({
  service,
  initialFavorited = false,
}: {
  service: ServiceCardItem;
  initialFavorited?: boolean;
}) {
  const [favorited, setFavorited] = useState(initialFavorited);
  const coverImage = service.gallery?.[0] || getFallbackImage(service.slug);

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
    <Card className="group overflow-hidden rounded-2xl border bg-card transition-all duration-200 hover:shadow-lg flex flex-col">
      <Link
        href={`/services/${service.slug}`}
        className="relative block aspect-[16/10] overflow-hidden bg-muted"
      >
        <img
          src={coverImage}
          alt={service.title}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <Badge className="bg-white/95 text-[#002229] border-0 text-[11px] font-semibold">
            {service.category.name}
          </Badge>
          {service.instantBooking && (
            <Badge className="bg-[#004958] text-white border-0 text-[11px] gap-1">
              <Zap className="h-3 w-3" />
              Instant
            </Badge>
          )}
        </div>

        <button
          type="button"
          onClick={toggleFavorite}
          aria-label="Toggle favorite"
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-700 transition-colors hover:text-rose-600"
        >
          <Heart className={`h-4 w-4 ${favorited ? "fill-rose-500 text-rose-500" : ""}`} />
        </button>
      </Link>

      <CardContent className="p-4 flex-1 flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1 truncate font-medium text-foreground/80">
            {service.provider.businessName || service.provider.name}
            {service.provider.isVerifiedProvider && (
              <CheckCircle2 className="h-3.5 w-3.5 text-[#004958] dark:text-[#1491a8] shrink-0" />
            )}
          </span>
          <span className="flex items-center gap-1 font-semibold text-foreground shrink-0">
            <Star className="h-3.5 w-3.5 fill-foreground text-foreground" />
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
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{service.city}</span>
          </div>
        )}

        <div className="mt-auto pt-3 border-t flex items-center justify-between">
          <div>
            <span className="text-lg font-bold">{formatCurrency(service.price)}</span>
            {service.priceType === "HOURLY" && (
              <span className="text-xs text-muted-foreground"> /hr</span>
            )}
          </div>
          <Link
            href={`/services/${service.slug}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#004958] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#003945] transition-colors"
          >
            Book <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
