"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

const ALL_PERMISSIONS = [
  "browse_services",
  "create_bookings",
  "post_offers",
  "write_reviews",
  "manage_own_profile",
  "manage_services",
  "manage_staff",
  "accept_bookings",
  "request_payouts",
  "reply_reviews",
  "view_assigned_bookings",
  "update_job_status",
  "manage_users",
  "manage_categories",
  "manage_bookings",
  "manage_finance",
  "manage_cms",
  "manage_marketing",
  "manage_settings",
  "view_audit_logs",
];

interface RoleItem {
  role: string;
  permissions: string[];
}

export default function AdminRolesPage() {
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/roles");
      if (res.ok) {
        const d = await res.json();
        setRoles(d.roles || []);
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

  function togglePerm(roleName: string, perm: string) {
    setRoles((prev) =>
      prev.map((r) => {
        if (r.role !== roleName) return r;
        const has = r.permissions.includes(perm);
        return {
          ...r,
          permissions: has ? r.permissions.filter((p) => p !== perm) : [...r.permissions, perm],
        };
      })
    );
  }

  async function saveRole(r: RoleItem) {
    const res = await fetch("/api/admin/roles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(r),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success(`Permissions saved for ${r.role}`);
    } else {
      toast.error(d.error || "Failed to save permissions");
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Roles & Permissions"
        description="View permission matrices for all roles. Editing permissions requires SUPER_ADMIN."
        breadcrumbs={[{ label: "Users & Providers" }, { label: "Roles & Permissions" }]}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground py-8 text-center">Loading roles...</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {roles.map((r) => (
            <Card key={r.role} className="rounded-2xl border-border/80 shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">{r.role}</CardTitle>
                  <Badge variant="secondary">{r.permissions.length} enabled</Badge>
                </div>
                <Button size="sm" onClick={() => saveRole(r)}>
                  Save
                </Button>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ALL_PERMISSIONS.map((perm) => (
                  <label
                    key={perm}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-xs cursor-pointer hover:bg-muted/40"
                  >
                    <span className="truncate font-mono">{perm}</span>
                    <Switch
                      checked={r.permissions.includes(perm)}
                      onCheckedChange={() => togglePerm(r.role, perm)}
                    />
                  </label>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
