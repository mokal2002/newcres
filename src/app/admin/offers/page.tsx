"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/format";
import { toast } from "sonner";

interface OfferRow {
  id: string;
  title: string;
  budget: string | number | null;
  location: string | null;
  status: string;
  createdAt: string;
  customer: { name: string; email: string };
  category?: { name: string } | null;
  _count: { quotes: number };
}

export default function AdminOffersPage() {
  const [offers, setOffers] = useState<OfferRow[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/offers");
      if (res.ok) {
        const d = await res.json();
        setOffers(d.offers || []);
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

  async function updateStatus(id: string, status: "OPEN" | "CLOSED") {
    const res = await fetch("/api/admin/offers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) {
      toast.success(`Offer marked ${status}`);
      load();
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Service Offers & Requests"
        description="Monitor custom customer requests and provider quotes."
        breadcrumbs={[{ label: "Marketplace" }, { label: "Offers" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading offers...</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Budget</TableHead>
                    <TableHead>Quotes</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {offers.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="font-medium text-sm">{o.title}</TableCell>
                      <TableCell className="text-xs">{o.customer.name}</TableCell>
                      <TableCell className="text-xs">{o.category?.name || "—"}</TableCell>
                      <TableCell className="text-xs font-semibold">
                        {o.budget ? formatCurrency(o.budget) : "—"}
                      </TableCell>
                      <TableCell className="text-xs">{o._count.quotes}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{o.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(o.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        {o.status === "OPEN" ? (
                          <Button size="sm" variant="outline" onClick={() => updateStatus(o.id, "CLOSED")}>
                            Close
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => updateStatus(o.id, "OPEN")}>
                            Reopen
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
