"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, Users, Settings, FolderPlus, Star, Briefcase, DollarSign, Percent, ArrowUpRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/cards/stat-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/format";
import { toast } from "sonner";

interface AdminOverview {
  metrics: {
    totalUsers: number;
    totalProviders: number;
    totalServices: number;
    totalBookings: number;
    grossRevenue: number;
    platformCommissions: number;
  };
  users: {
    id: string;
    name: string;
    email: string;
    role: string;
    businessName: string | null;
    isVerifiedProvider: boolean;
    isActive: boolean;
  }[];
  services: {
    id: string;
    title: string;
    price: string | number;
    status: string;
    featured: boolean;
    category: { name: string };
    provider: { name: string; businessName: string | null };
  }[];
  categories: {
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
  }[];
  settings: Record<string, { rate?: number; text?: string }>;
}

export function AdminPanel() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [commissionRate, setCommissionRate] = useState("10");
  const [heroTitle, setHeroTitle] = useState("Connect with Nearby Top-rated Professional");
  const [heroSubtitle, setHeroSubtitle] = useState(
    "We can connect you to the right Service, first time and every time."
  );
  const [catName, setCatName] = useState("");

  async function loadOverview() {
    const res = await fetch("/api/admin/overview");
    if (res.ok) {
      const json = await res.json();
      setData(json);
      if (json.settings?.commissionRate?.rate !== undefined) {
        setCommissionRate(String(json.settings.commissionRate.rate));
      }
      if (json.settings?.heroTitle?.text) {
        setHeroTitle(json.settings.heroTitle.text);
      }
      if (json.settings?.heroSubtitle?.text) {
        setHeroSubtitle(json.settings.heroSubtitle.text);
      }
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function toggleVerify(userId: string, current: boolean) {
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, isVerifiedProvider: !current }),
    });
    if (res.ok) {
      toast.success("Provider verification updated");
      loadOverview();
    }
  }

  async function toggleActive(userId: string, current: boolean) {
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, isActive: !current }),
    });
    if (res.ok) {
      toast.success("User status updated");
      loadOverview();
    }
  }

  async function savePlatformSettings(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commissionRate: { rate: Number(commissionRate) },
        heroTitle: { text: heroTitle },
        heroSubtitle: { text: heroSubtitle },
      }),
    });
    if (res.ok) {
      toast.success("Commission rate saved");
    }
  }

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: catName.trim() }),
    });
    if (res.ok) {
      toast.success("Category created");
      setCatName("");
      loadOverview();
    }
  }

  async function toggleCategory(id: string, isActive: boolean) {
    const res = await fetch("/api/categories", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isActive: !isActive }),
    });
    if (res.ok) {
      toast.success("Category updated");
      loadOverview();
    }
  }

  async function toggleServiceFeatured(id: string, featured: boolean) {
    const res = await fetch(`/api/services/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ featured: !featured }),
    });
    if (res.ok) {
      toast.success("Service featured status updated");
      loadOverview();
    }
  }

  const m = data?.metrics;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
        <div>
          <p className="text-sm font-semibold">Crescent Super Admin Control Panel</p>
          <p className="text-xs text-muted-foreground">
            Access full marketplace operations, approvals, finance ledger, CMS, coupons, and audit logs.
          </p>
        </div>
        <Button asChild size="sm" className="gap-1.5 shrink-0">
          <Link href="/admin">
            Open Super Admin <ArrowUpRight className="h-4 w-4" />
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Users"
          value={m?.totalUsers ?? 0}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="Providers"
          value={m?.totalProviders ?? 0}
          icon={<Briefcase className="h-4 w-4" />}
        />
        <StatCard
          label="Gross Revenue"
          value={formatCurrency(m?.grossRevenue ?? 0)}
          icon={<DollarSign className="h-4 w-4" />}
        />
        <StatCard
          label="Platform Commissions"
          value={formatCurrency(m?.platformCommissions ?? 0)}
          icon={<Percent className="h-4 w-4" />}
          highlight
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Settings className="h-4 w-4 text-primary" /> Platform &amp; Homepage Settings
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={savePlatformSettings} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="comm-rate">Platform Commission (%)</Label>
                <Input
                  id="comm-rate"
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={commissionRate}
                  onChange={(e) => setCommissionRate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hero-title">Homepage Hero Headline</Label>
                <Input
                  id="hero-title"
                  value={heroTitle}
                  onChange={(e) => setHeroTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="hero-sub">Homepage Hero Subtitle</Label>
                <Input
                  id="hero-sub"
                  value={heroSubtitle}
                  onChange={(e) => setHeroSubtitle(e.target.value)}
                />
              </div>
              <Button type="submit">Save Rate</Button>
            </form>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <FolderPlus className="h-4 w-4 text-primary" /> Dynamic Categories
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={createCategory} className="flex items-end gap-3">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="cat-name">New Category Name</Label>
                <Input
                  id="cat-name"
                  placeholder="e.g. Pet Grooming"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                />
              </div>
              <Button type="submit">Create</Button>
            </form>

            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto pt-1">
              {(data?.categories || []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleCategory(c.id, c.isActive)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    c.isActive
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "bg-muted text-muted-foreground line-through"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-primary" /> Service Moderation
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Service</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead className="text-right">Featured</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.services || []).slice(0, 10).map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.title}</TableCell>
                    <TableCell>{s.category.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {s.provider.businessName || s.provider.name}
                    </TableCell>
                    <TableCell>{formatCurrency(s.price)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant={s.featured ? "default" : "outline"}
                        onClick={() => toggleServiceFeatured(s.id, s.featured)}
                        className="gap-1"
                      >
                        <Star className="h-3.5 w-3.5" />
                        {s.featured ? "Featured" : "Feature"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" /> User &amp; Provider Management
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.users || []).map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">
                      {u.businessName || u.name}
                      {u.isVerifiedProvider && (
                        <ShieldCheck className="inline ml-1.5 h-4 w-4 text-primary" />
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{u.email}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{u.role}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.isActive ? "default" : "destructive"}>
                        {u.isActive ? "Active" : "Suspended"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      {u.role === "PROVIDER" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => toggleVerify(u.id, u.isVerifiedProvider)}
                        >
                          {u.isVerifiedProvider ? "Unverify" : "Verify"}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleActive(u.id, u.isActive)}
                      >
                        {u.isActive ? "Suspend" : "Activate"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
