"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, ShieldCheck } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  businessName: string | null;
  city: string | null;
  isVerifiedProvider: boolean;
  isActive: boolean;
  walletBalance: string | number;
  createdAt: string;
  _count: { services: number; customerBookings: number; providerBookings: number };
}

export function UsersManager({
  roleFilter,
  title,
  description,
}: {
  roleFilter?: "CUSTOMER" | "PROVIDER";
  title: string;
  description: string;
}) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [q, setQ] = useState("");
  const [role, setRole] = useState(roleFilter || "");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ page: String(page) });
      if (q.trim()) sp.set("q", q.trim());
      if (role) sp.set("role", role);
      const res = await fetch(`/api/admin/users?${sp.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setUsers(d.users || []);
        setTotalPages(d.totalPages || 1);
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
  }, [page, role]);

  async function updateUser(userId: string, payload: Record<string, unknown>, msg: string) {
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...payload }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Update failed");
      return;
    }
    toast.success(msg);
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={title}
        description={description}
        breadcrumbs={[{ label: "Users & Providers" }, { label: title }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                load();
              }}
              className="flex-1 flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search name, email, or business..."
                  className="pl-9"
                />
              </div>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </form>

            {!roleFilter && (
              <select
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All Roles</option>
                <option value="CUSTOMER">Customers</option>
                <option value="PROVIDER">Providers</option>
                <option value="STAFF">Staff</option>
                <option value="ADMIN">Admins</option>
                <option value="SUPER_ADMIN">Super Admins</option>
              </select>
            )}
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading users...</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Activity</TableHead>
                    <TableHead>Wallet</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Joined</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium text-sm">
                        {u.businessName || u.name}
                        {u.isVerifiedProvider && (
                          <ShieldCheck className="inline ml-1.5 h-4 w-4 text-primary" />
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{u.email}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px]">
                          {u.role}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {u.role === "PROVIDER"
                          ? `${u._count.services} svcs • ${u._count.providerBookings} jobs`
                          : `${u._count.customerBookings} bookings`}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">
                        {formatCurrency(u.walletBalance)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={u.isActive ? "default" : "destructive"} className="text-[10px]">
                          {u.isActive ? "Active" : "Suspended"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(u.createdAt)}
                      </TableCell>
                      <TableCell className="text-right space-x-1.5 whitespace-nowrap">
                        {!roleFilter && (
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            onChange={(e) =>
                              updateUser(
                                u.id,
                                { role: e.target.value },
                                `Role updated to ${e.target.value}`
                              )
                            }
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                          >
                            <option value="CUSTOMER">CUSTOMER</option>
                            <option value="PROVIDER">PROVIDER</option>
                            <option value="STAFF">STAFF</option>
                            <option value="ADMIN">ADMIN</option>
                            <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                          </select>
                        )}
                        {u.role === "PROVIDER" && (
                          <>
                            <Button size="sm" variant="secondary" asChild>
                              <Link href={`/admin/providers/${u.id}`}>Overview</Link>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                updateUser(
                                  u.id,
                                  { isVerifiedProvider: !u.isVerifiedProvider },
                                  u.isVerifiedProvider ? "Provider unverified" : "Provider verified"
                                )
                              }
                            >
                              {u.isVerifiedProvider ? "Unverify" : "Verify"}
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            updateUser(
                              u.id,
                              { isActive: !u.isActive },
                              u.isActive ? "User suspended" : "User activated"
                            )
                          }
                        >
                          {u.isActive ? "Suspend" : "Activate"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
