"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  Briefcase,
  Calendar,
  DollarSign,
  Percent,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldAlert,
  Wallet,
  RotateCcw,
  ArrowRight,
  UserPlus,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { StatCard } from "@/components/cards/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/format";

interface OverviewData {
  metrics: {
    totalUsers: number;
    totalCustomers: number;
    totalProviders: number;
    activeProviders: number;
    pendingVerifications: number;
    totalServices: number;
    pendingServices: number;
    totalBookings: number;
    completedBookings: number;
    cancelledBookings: number;
    pendingBookings: number;
    newRegistrations: number;
    pendingPayouts: number;
    pendingRefunds: number;
    grossRevenue: number;
    providerEarnings: number;
    platformCommissions: number;
  };
  users: {
    id: string;
    name: string;
    email: string;
    role: string;
    businessName: string | null;
    isVerifiedProvider: boolean;
    createdAt: string;
  }[];
  recentBookings: {
    id: string;
    bookingNumber: string;
    status: string;
    paymentStatus: string;
    totalPrice: string | number;
    createdAt: string;
    service: { title: string };
    customer: { name: string };
    provider: { name: string; businessName: string | null };
  }[];
  recentTransactions: {
    id: string;
    amount: string | number;
    status: string;
    method: string;
    createdAt: string;
    user: { name: string };
    booking: { bookingNumber: string };
  }[];
  pendingQueue: {
    services: { id: string; title: string; price: string | number; provider: { name: string; businessName: string | null } }[];
    verifications: { id: string; documentType: string; user: { name: string; businessName: string | null } }[];
    payouts: { id: string; amount: string | number; method: string; provider: { name: string; businessName: string | null } }[];
  };
  activitySeries: { date: string; bookings: number; revenue: number }[];
}

export default function SuperAdminOverviewPage() {
  const [range, setRange] = useState("30d");
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/admin/overview?range=${range}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setData(d))
        .finally(() => setLoading(false));
    }, 0);
    return () => clearTimeout(t);
  }, [range]);

  const m = data?.metrics;
  const maxRevenue = Math.max(1, ...(data?.activitySeries.map((a) => a.revenue) || [1]));
  const maxBookings = Math.max(1, ...(data?.activitySeries.map((a) => a.bookings) || [1]));

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Super Admin Overview"
        description="Real-time marketplace metrics, revenue, booking activity, and pending approval queues."
        breadcrumbs={[{ label: "Overview" }]}
        actions={
          <div className="flex items-center gap-1.5 bg-muted/60 p-1 rounded-xl border border-border/80">
            {[
              { id: "7d", label: "7 Days" },
              { id: "30d", label: "30 Days" },
              { id: "90d", label: "90 Days" },
              { id: "all", label: "All Time" },
            ].map((opt) => (
              <Button
                key={opt.id}
                size="sm"
                variant={range === opt.id ? "default" : "ghost"}
                onClick={() => setRange(opt.id)}
                className="h-7 px-3 text-xs rounded-lg"
              >
                {opt.label}
              </Button>
            ))}
          </div>
        }
      />

      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          {/* Primary Financial & Marketplace KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Gross Marketplace Sales"
              value={formatCurrency(m?.grossRevenue ?? 0)}
              icon={<DollarSign className="h-4 w-4" />}
              highlight
            />
            <StatCard
              label="Platform Commissions"
              value={formatCurrency(m?.platformCommissions ?? 0)}
              icon={<Percent className="h-4 w-4" />}
              highlight
            />
            <StatCard
              label="Provider Earnings"
              value={formatCurrency(m?.providerEarnings ?? 0)}
              icon={<Wallet className="h-4 w-4" />}
            />
            <StatCard
              label="Total Bookings"
              value={m?.totalBookings ?? 0}
              icon={<Calendar className="h-4 w-4" />}
            />
          </div>

          {/* Secondary Operational KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-4">
            <StatCard label="Customers" value={m?.totalCustomers ?? 0} icon={<Users className="h-4 w-4" />} />
            <StatCard
              label="Active Providers"
              value={`${m?.activeProviders ?? 0}/${m?.totalProviders ?? 0}`}
              icon={<Briefcase className="h-4 w-4" />}
            />
            <StatCard
              label="Completed"
              value={m?.completedBookings ?? 0}
              icon={<CheckCircle2 className="h-4 w-4" />}
            />
            <StatCard
              label="Pending / Active"
              value={m?.pendingBookings ?? 0}
              icon={<Clock className="h-4 w-4" />}
            />
            <StatCard
              label="Cancelled"
              value={m?.cancelledBookings ?? 0}
              icon={<XCircle className="h-4 w-4" />}
            />
            <StatCard
              label="New Signups"
              value={m?.newRegistrations ?? 0}
              icon={<UserPlus className="h-4 w-4" />}
            />
          </div>

          {/* Action Queue Badges */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Link href="/admin/services?status=PENDING">
              <Card className="py-0 rounded-2xl border-border/80 shadow-xs hover:border-primary/40 transition-colors">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Pending Services</p>
                    <p className="text-xl font-bold mt-0.5">{m?.pendingServices ?? 0}</p>
                  </div>
                  <Briefcase className="h-5 w-5 text-primary" />
                </CardContent>
              </Card>
            </Link>
            <Link href="/admin/verifications">
              <Card className="py-0 rounded-2xl border-border/80 shadow-xs hover:border-primary/40 transition-colors">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Pending Verifications</p>
                    <p className="text-xl font-bold mt-0.5">{m?.pendingVerifications ?? 0}</p>
                  </div>
                  <ShieldAlert className="h-5 w-5 text-primary" />
                </CardContent>
              </Card>
            </Link>
            <Link href="/admin/payouts">
              <Card className="py-0 rounded-2xl border-border/80 shadow-xs hover:border-primary/40 transition-colors">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Pending Payouts</p>
                    <p className="text-xl font-bold mt-0.5">{m?.pendingPayouts ?? 0}</p>
                  </div>
                  <Wallet className="h-5 w-5 text-primary" />
                </CardContent>
              </Card>
            </Link>
            <Link href="/admin/refunds">
              <Card className="py-0 rounded-2xl border-border/80 shadow-xs hover:border-primary/40 transition-colors">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Pending Refunds</p>
                    <p className="text-xl font-bold mt-0.5">{m?.pendingRefunds ?? 0}</p>
                  </div>
                  <RotateCcw className="h-5 w-5 text-primary" />
                </CardContent>
              </Card>
            </Link>
          </div>

          {/* Real Database Activity Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle className="text-base">Revenue Activity (Last 14 Active Days)</CardTitle>
              </CardHeader>
              <CardContent>
                {!data?.activitySeries.length ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">
                    No revenue activity in this date range.
                  </p>
                ) : (
                  <div className="flex items-end gap-2 h-40 pt-4">
                    {data.activitySeries.map((pt) => {
                      const pct = Math.max(8, Math.round((pt.revenue / maxRevenue) * 100));
                      return (
                        <div key={pt.date} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                          <div
                            title={`${pt.date}: ${formatCurrency(pt.revenue)}`}
                            className="w-full rounded-t-md bg-primary/85 hover:bg-primary transition-all"
                            style={{ height: `${pct}%` }}
                          />
                          <span className="text-[10px] text-muted-foreground truncate w-full text-center">
                            {pt.date.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader>
                <CardTitle className="text-base">Booking Volume (Last 14 Active Days)</CardTitle>
              </CardHeader>
              <CardContent>
                {!data?.activitySeries.length ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">
                    No bookings in this date range.
                  </p>
                ) : (
                  <div className="flex items-end gap-2 h-40 pt-4">
                    {data.activitySeries.map((pt) => {
                      const pct = Math.max(8, Math.round((pt.bookings / maxBookings) * 100));
                      return (
                        <div key={pt.date} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                          <div
                            title={`${pt.date}: ${pt.bookings} bookings`}
                            className="w-full rounded-t-md bg-accent-foreground/80 hover:bg-accent-foreground transition-all"
                            style={{ height: `${pct}%` }}
                          />
                          <span className="text-[10px] text-muted-foreground truncate w-full text-center">
                            {pt.date.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Recent Bookings & Recent Transactions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Recent Bookings</CardTitle>
                <Button variant="ghost" size="sm" asChild className="gap-1">
                  <Link href="/admin/bookings">
                    View all <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Booking</TableHead>
                        <TableHead>Service</TableHead>
                        <TableHead>Amount</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(data?.recentBookings || []).map((b) => (
                        <TableRow key={b.id}>
                          <TableCell className="font-mono text-xs">{b.bookingNumber}</TableCell>
                          <TableCell className="text-xs max-w-[160px] truncate">
                            {b.service.title}
                          </TableCell>
                          <TableCell className="text-xs font-semibold">
                            {formatCurrency(b.totalPrice)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="text-[10px]">
                              {b.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Recent Transactions</CardTitle>
                <Button variant="ghost" size="sm" asChild className="gap-1">
                  <Link href="/admin/transactions">
                    View all <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Booking</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Amount</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(data?.recentTransactions || []).map((t) => (
                        <TableRow key={t.id}>
                          <TableCell className="font-mono text-xs">
                            {t.booking.bookingNumber}
                          </TableCell>
                          <TableCell className="text-xs">{t.user.name}</TableCell>
                          <TableCell className="text-xs font-semibold">
                            {formatCurrency(t.amount)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="text-[10px]">
                              {t.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Recent Registrations */}
          <Card className="rounded-2xl border-border/80 shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Recent Registrations</CardTitle>
              <Button variant="ghost" size="sm" asChild className="gap-1">
                <Link href="/admin/users">
                  Manage users <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Joined</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(data?.users || []).slice(0, 6).map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="text-sm font-medium">
                          {u.businessName || u.name}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{u.email}</TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[10px]">
                            {u.role}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDate(u.createdAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
