"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface FeaturedItem {
  id: string;
  title: string;
  price: string | number;
  featured: boolean;
  category: { name: string };
  provider: { name: string; businessName: string | null };
}

export default function AdminFeaturedServicesPage() {
  const [items, setItems] = useState<FeaturedItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/services?featured=true");
      if (res.ok) {
        const d = await res.json();
        setItems(d.services || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function unfeature(id: string) {
    const res = await fetch(`/api/admin/services/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ featured: false }),
    });
    if (res.ok) {
      toast.success("Removed from featured services");
      load();
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Featured Services"
        description="Curate which services are highlighted in Crescent's homepage and featured sections."
        breadcrumbs={[{ label: "Marketplace" }, { label: "Featured Services" }]}
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/services">Manage All Services</Link>
          </Button>
        }
      />

      {loading ? (
        <p className="text-sm text-muted-foreground py-8 text-center">Loading featured services...</p>
      ) : items.length === 0 ? (
        <EmptyStateCard
          icon={<Star className="h-6 w-6" />}
          title="No featured services"
          description="Mark services as featured from the All Services page to promote them here."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <Card key={item.id} className="rounded-2xl border-border/80 shadow-xs">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant="secondary" className="mb-1.5">
                      {item.category.name}
                    </Badge>
                    <h3 className="font-semibold text-base">{item.title}</h3>
                    <p className="text-xs text-muted-foreground">
                      {item.provider.businessName || item.provider.name}
                    </p>
                  </div>
                  <span className="font-bold text-sm">{formatCurrency(item.price)}</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-border/60">
                  <Button size="sm" variant="ghost" asChild>
                    <Link href={`/admin/services/${item.id}`}>View</Link>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => unfeature(item.id)}>
                    Unfeature
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
