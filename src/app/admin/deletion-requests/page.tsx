"use client";

import { useEffect, useState } from "react";
import { UserX } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";

interface DeletionRow {
  id: string;
  reason: string | null;
  status: string;
  createdAt: string;
  user: { id: string; name: string; email: string; role: string };
}

export default function AdminDeletionRequestsPage() {
  const [requests, setRequests] = useState<DeletionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<{ id: string; status: "COMPLETED" | "REJECTED" } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/deletion-requests");
      if (res.ok) {
        const d = await res.json();
        setRequests(d.requests || []);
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

  async function confirmDecision() {
    if (!target) return;
    const res = await fetch("/api/admin/deletion-requests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(target),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Action failed");
      return;
    }
    toast.success("Deletion request updated");
    setTarget(null);
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Account Deletion Requests"
        description="Safely review user account deletion requests while preserving financial ledger integrity."
        breadcrumbs={[{ label: "Users & Providers" }, { label: "Deletion Requests" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading requests...</p>
          ) : requests.length === 0 ? (
            <EmptyStateCard
              icon={<UserX className="h-6 w-6" />}
              title="No account deletion requests"
              description="User-submitted account closure requests will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Requested</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs font-medium">
                        {r.user.name} ({r.user.email})
                      </TableCell>
                      <TableCell className="text-xs">{r.user.role}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.reason || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{r.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                      <TableCell className="text-right space-x-2">
                        {r.status === "PENDING" && (
                          <>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => setTarget({ id: r.id, status: "COMPLETED" })}
                            >
                              Deactivate Account
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setTarget({ id: r.id, status: "REJECTED" })}
                            >
                              Reject
                            </Button>
                          </>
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

      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(o) => !o && setTarget(null)}
        title={target?.status === "COMPLETED" ? "Deactivate User Account" : "Reject Deletion Request"}
        description={
          target?.status === "COMPLETED"
            ? "Deactivates the user's account and blocks login while preserving historical financial/booking records."
            : "Reject this account deletion request?"
        }
        destructive={target?.status === "COMPLETED"}
        confirmLabel="Confirm"
        onConfirm={confirmDecision}
      />
    </div>
  );
}
