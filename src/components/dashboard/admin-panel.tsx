"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, Users, Settings, FolderPlus } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  settings: Record<string, { rate?: number; currency?: string }>;
}

export function AdminPanel() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [commissionRate, setCommissionRate] = useState("10");
  const [catName, setCatName] = useState("");

  async function loadOverview() {
    const res = await fetch("/api/admin/overview");
    if (res.ok) {
      const json = await res.json();
      setData(json);
      if (json.settings?.commissionRate?.rate !== undefined) {
        setCommissionRate(String(json.settings.commissionRate.rate));
      }
    }
  }

  useEffect(() => {
    loadOverview();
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

  async function saveCommission(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commissionRate: { rate: Number(commissionRate) },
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
    }
  }

  const m = data?.metrics;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Total Users</p>
            <p className="text-2xl font-bold mt-1">{m?.totalUsers ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Providers</p>
            <p className="text-2xl font-bold mt-1">{m?.totalProviders ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Gross Revenue</p>
            <p className="text-2xl font-bold mt-1">{formatCurrency(m?.grossRevenue ?? 0)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Platform Commissions</p>
            <p className="text-2xl font-bold text-primary mt-1">
              {formatCurrency(m?.platformCommissions ?? 0)}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Settings className="h-4 w-4 text-primary" /> Commission Configuration
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveCommission} className="flex items-end gap-3">
              <div className="flex-1 space-y-1.5">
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
              <Button type="submit">Save Rate</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <FolderPlus className="h-4 w-4 text-primary" /> Add Category
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={createCategory} className="flex items-end gap-3">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="cat-name">Category Name</Label>
                <Input
                  id="cat-name"
                  placeholder="e.g. Pet Grooming"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                />
              </div>
              <Button type="submit">Create</Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" /> User &amp; Provider Management
          </CardTitle>
        </CardHeader>
        <CardContent>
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
                      <ShieldCheck className="inline ml-1.5 h-4 w-4 text-[#0A67F2]" />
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
        </CardContent>
      </Card>
    </div>
  );
}
