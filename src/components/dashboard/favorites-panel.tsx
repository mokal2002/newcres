"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Heart, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface FavoriteItem {
  id: string;
  service: {
    id: string;
    title: string;
    slug: string;
    price: string | number;
    category: { name: string };
  } | null;
}

export function FavoritesPanel() {
  const [items, setItems] = useState<FavoriteItem[]>([]);

  async function loadFavorites() {
    const res = await fetch("/api/favorites");
    if (res.ok) {
      const data = await res.json();
      setItems(data.favorites || []);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadFavorites();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function removeFavorite(serviceId: string) {
    const res = await fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serviceId }),
    });
    if (res.ok) {
      toast.success("Removed from favorites");
      loadFavorites();
    }
  }

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Heart className="h-5 w-5 text-primary" /> Saved Favorites
        </CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <EmptyStateCard
            icon={<Heart className="h-6 w-6" />}
            title="No saved services yet"
            description="Click the heart icon on any service card to save it here for quick booking."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map(
              (f) =>
                f.service && (
                  <div
                    key={f.id}
                    className="rounded-xl border border-border/80 bg-card p-4 flex items-center justify-between gap-3 hover:shadow-xs transition-all"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/services/${f.service.slug}`}
                        className="font-semibold text-sm hover:text-primary truncate block"
                      >
                        {f.service.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {f.service.category.name} • {formatCurrency(f.service.price)}
                      </p>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive shrink-0"
                      onClick={() => removeFavorite(f.service!.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
