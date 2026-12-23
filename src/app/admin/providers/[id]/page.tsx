"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, MapPin, Briefcase, Users, Calendar, Star, Wallet } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCurrency, formatDate } from "@/lib/format";

interface ProviderDetailResponse {
  provider: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    businessName: string | null;
    city: string | null;
    country: string | null;
    address: string | null;
    isVerifiedProvider: boolean;
    isActive: boolean;
    walletBalance: string | number;
    servicePinCodes: string[];
    createdAt: string;
    services: {
      id: string;
      title: string;
      slug: string;
      status: string;
      price: string | number;
      servicePinCodes: string[];
      inheritProviderPinCodes: boolean;
      category: { name: string };
      _count: { bookings: number; reviews: number };
    }[];
    staffMembers: {
      id: string;
      name: string;
      email: string | null;
      phone: string | null;
      role: string | null;
      isActive: boolean;
      _count: { bookings: number };
    }[];
    providerBookings: {
      id: string;
      bookingNumber: string;
      status: string;
      paymentStatus: string;
      staffAssignmentStatus: string;
      servicePinCode: string | null;
      startDate: string;
      timeSlot: string | null;
      totalPrice: string | number;
      service: { id: string; title: string };
      customer: { name: string; email: string };
      staff: { name: string; role: string | null } | null;
    }[];
    payouts: { id: string; amount: string | number; status: string; method: string; createdAt: string }[];
  };
  reviews: { id: string; rating: number; comment: string; status: string; createdAt: string; author: { name: string }; service: { title: string } }[];
  financialSummary: { grossAmount: number; feeAmount: number; netAmount: number; commissionCount: number };
  auditLogs: { id: string; action: string; entityType: string; createdAt: string; admin: { name: string } }[];
}

export default function AdminProviderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<ProviderDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/admin/providers/${id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setData(d))
        .finally(() => setLoading(false));
    }, 0);
    return () => clearTimeout(t);
  }, [id]);

  if (loading) {
    return <p className="text-sm text-muted-foreground p-8">Loading provider oversight...</p>;
  }
  if (!data?.provider) {
    return <p className="text-sm text-destructive p-8">Provider not found.</p>;
  }

  const p = data.provider;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={p.businessName || p.name}
        description={`${p.email} • ${p.city || "Local"}`}
        breadcrumbs={[
          { label: "Users & Access", href: "/admin/providers" },
          { label: "Providers", href: "/admin/providers" },
          { label: p.businessName || p.name },
        ]}
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/providers">
              <ArrowLeft className="h-4 w-4 mr-1" /> Back to Providers
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Status &amp; Verification</p>
              <div className="flex gap-1.5 mt-1">
                <Badge variant={p.isActive ? "default" : "destructive"}>{p.isActive ? "Active" : "Suspended"}</Badge>
                {p.isVerifiedProvider && (
                  <Badge variant="secondary" className="gap-1">
                    <ShieldCheck className="h-3 w-3" /> Verified
                  </Badge>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Wallet Balance / Net</p>
            <p className="text-xl font-bold mt-1">{formatCurrency(p.walletBalance)}</p>
            <p className="text-[11px] text-muted-foreground">Gross: {formatCurrency(data.financialSummary.grossAmount)}</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Services &amp; Staff</p>
            <p className="text-xl font-bold mt-1">{p.services.length} svcs • {p.staffMembers.length} staff</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Service Area PINs</p>
            <p className="text-sm font-medium mt-1">
              {p.servicePinCodes.length > 0 ? p.servicePinCodes.join(", ") : "Unrestricted"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="services" className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-muted/60 p-1">
          <TabsTrigger value="services" className="gap-1.5"><Briefcase className="h-3.5 w-3.5" /> Services ({p.services.length})</TabsTrigger>
          <TabsTrigger value="staff" className="gap-1.5"><Users className="h-3.5 w-3.5" /> Staff ({p.staffMembers.length})</TabsTrigger>
          <TabsTrigger value="bookings" className="gap-1.5"><Calendar className="h-3.5 w-3.5" /> Bookings ({p.providerBookings.length})</TabsTrigger>
          <TabsTrigger value="reviews" className="gap-1.5"><Star className="h-3.5 w-3.5" /> Reviews ({data.reviews.length})</TabsTrigger>
          <TabsTrigger value="finance" className="gap-1.5"><Wallet className="h-3.5 w-3.5" /> Payouts &amp; Audit</TabsTrigger>
        </TabsList>

        <TabsContent value="services" className="space-y-3">
          {p.services.map((s) => (
            <Card key={s.id} className="rounded-xl border-border/80">
              <CardContent className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Link href={`/admin/services/${s.id}`} className="font-semibold text-sm hover:text-primary">
                      {s.title}
                    </Link>
                    <Badge variant="outline" className="text-[10px]">{s.status}</Badge>
                    <Badge variant="secondary" className="text-[10px]">{s.category.name}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatCurrency(s.price)} • {s._count.bookings} bookings •{" "}
                    <MapPin className="inline h-3 w-3" />{" "}
                    {s.servicePinCodes.length > 0 ? s.servicePinCodes.join(", ") : s.inheritProviderPinCodes ? "Inherits provider PINs" : "Unrestricted"}
                  </p>
                </div>
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/admin/services/${s.id}`}>Inspect</Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="staff" className="space-y-3">
          {p.staffMembers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No staff members registered.</p>
          ) : (
            p.staffMembers.map((st) => (
              <Card key={st.id} className="rounded-xl border-border/80">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-sm">{st.name} <Badge variant={st.isActive ? "default" : "secondary"} className="ml-2 text-[10px]">{st.isActive ? "Active" : "Inactive"}</Badge></p>
                    <p className="text-xs text-muted-foreground mt-0.5">{st.role || "Technician"} • {st.email || "No email"} • {st.phone || "No phone"}</p>
                  </div>
                  <span className="text-xs font-medium">{st._count.bookings} bookings</span>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="bookings" className="space-y-3">
          {p.providerBookings.map((b) => (
            <Card key={b.id} className="rounded-xl border-border/80">
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-sm">
                    {b.service.title} <span className="font-mono text-xs text-muted-foreground">({b.bookingNumber})</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Customer: {b.customer.name} • {formatDate(b.startDate)} {b.timeSlot || ""} • PIN: {b.servicePinCode || "—"} • Staff: {b.staff ? `${b.staff.name} (${b.staffAssignmentStatus})` : "Unassigned"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{formatCurrency(b.totalPrice)}</span>
                  <Badge variant="outline" className="text-[10px]">{b.paymentStatus}</Badge>
                  <Badge variant="secondary" className="text-[10px]">{b.status}</Badge>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="reviews" className="space-y-3">
          {data.reviews.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reviews yet.</p>
          ) : (
            data.reviews.map((r) => (
              <Card key={r.id} className="rounded-xl border-border/80">
                <CardContent className="p-4">
                  <p className="text-sm font-semibold">{r.service.title} — {r.rating} ★ ({r.status})</p>
                  <p className="text-xs text-muted-foreground mt-1">{r.comment}</p>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="finance" className="space-y-4">
          <Card className="rounded-xl border-border/80">
            <CardHeader><CardTitle className="text-base">Recent Payouts</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              {p.payouts.length === 0 ? (
                <p className="text-muted-foreground">No payout requests.</p>
              ) : (
                p.payouts.map((po) => (
                  <div key={po.id} className="flex justify-between border-b pb-1.5">
                    <span>{formatDate(po.createdAt)} • {po.method}</span>
                    <span className="font-semibold">{formatCurrency(po.amount)} ({po.status})</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
          <Card className="rounded-xl border-border/80">
            <CardHeader><CardTitle className="text-base">Audit Logs</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              {data.auditLogs.length === 0 ? (
                <p className="text-muted-foreground">No admin audit events recorded.</p>
              ) : (
                data.auditLogs.map((al) => (
                  <div key={al.id} className="flex justify-between border-b pb-1.5">
                    <span>{al.action} ({al.entityType}) by {al.admin.name}</span>
                    <span className="text-muted-foreground">{formatDate(al.createdAt, true)}</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
