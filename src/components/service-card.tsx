"use client";

import Link from "next/link";
import { useState } from "react";
import { Heart, MapPin, Star, Zap, CheckCircle2, ArrowUpRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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

const CATEGORY_IMAGES: Record<string, string> = {
  cleaning: "/images/services/cleaning.jpg",
  plumbing: "/images/services/plumbing.jpg",
  electrical: "/images/services/electrical.jpg",
  appliance: "/images/services/appliance.jpg",
  computer: "/images/services/appliance.jpg",
  "car-wash": "/images/services/carwash.jpg",
  carpentry: "/images/services/carpentry.jpg",
  construction: "/images/services/carpentry.jpg",
  interior: "/images/services/carpentry.jpg",
};

function getCategoryImage(slug: string): string {
  return CATEGORY_IMAGES[slug] || "/images/services/cleaning.jpg";
}

export function ServiceCard({
  service,
  initialFavorited = false,
}: {
  service: ServiceCardItem;
  initialFavorited?: boolean;
}) {
  const [favorited, setFavorited] = useState(initialFavorited);
  const coverImage = service.gallery?.[0] || getCategoryImage(service.category.slug);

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
    <Card className="group overflow-hidden rounded-2xl border bg-card transition-all duration-200 hover:-translate-y-1 hover:shadow-xl flex flex-col">
      <Link
        href={`/services/${service.slug}`}
        className="relative block aspect-[16/10] overflow-hidden bg-muted"
      >
        <img
          src={coverImage}
          alt={service.title}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <Badge className="bg-background/90 text-foreground backdrop-blur-md border-0 text-[11px] font-medium">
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
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-background/90 backdrop-blur-md text-muted-foreground transition-colors hover:text-rose-500"
        >
          <Heart className={`h-4 w-4 ${favorited ? "fill-rose-500 text-rose-500" : ""}`} />
        </button>

        <div className="absolute left-3 bottom-3 rounded-lg bg-[#002b34]/90 backdrop-blur-md px-2.5 py-1 text-white text-sm font-bold">
          {formatCurrency(service.price)}
          {service.priceType === "HOURLY" && (
            <span className="text-[11px] font-normal text-slate-300"> /hr</span>
          )}
        </div>
      </Link>

      <CardContent className="p-4 flex-1 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5 truncate">
            <Avatar className="h-5 w-5">
              <AvatarImage src={service.provider.avatarUrl || "/images/avatar-50.jpg"} />
              <AvatarFallback className="text-[10px]">
                {service.provider.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="truncate font-medium text-foreground/80">
              {service.provider.businessName || service.provider.name}
            </span>
            {service.provider.isVerifiedProvider && (
              <CheckCircle2 className="h-3.5 w-3.5 text-primary shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            <span className="font-semibold text-foreground">
              {service.ratingAvg > 0 ? service.ratingAvg.toFixed(1) : "4.9"}
            </span>
          </div>
        </div>

        <Link
          href={`/services/${service.slug}`}
          className="font-semibold text-base leading-snug line-clamp-2 group-hover:text-primary transition-colors"
        >
          {service.title}
        </Link>

        <div className="mt-auto pt-2 border-t flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1 truncate">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">{service.city || "Local & Remote"}</span>
          </span>
          <Link
            href={`/services/${service.slug}`}
            className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline shrink-0"
          >
            Book <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
