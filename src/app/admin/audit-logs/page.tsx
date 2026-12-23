"use client";

import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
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
import { formatDate } from "@/lib/format";

interface AuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  status: string;
  createdAt: string;
  admin: { name: string; email: string };
}

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/admin/audit-logs?page=${page}`)
        .then((r) => (r.ok ? r.json() : { logs: [], totalPages: 1 }))
        .then((d) => {
          setLogs(d.logs || []);
          setTotalPages(d.totalPages || 1);
        })
        .finally(() => setLoading(false));
    }, 0);
    return () => clearTimeout(t);
  }, [page]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Admin Audit Logs"
        description="Immutable trail of privileged Super Admin actions, approvals, and financial updates."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Audit Logs" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-6">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading audit trail...</p>
          ) : logs.length === 0 ? (
            <EmptyStateCard
              icon={<Shield className="h-6 w-6" />}
              title="No audit events recorded yet"
              description="Privileged admin mutations will appear here automatically."
            />
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Timestamp</TableHead>
                      <TableHead>Admin</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Entity</TableHead>
                      <TableHead>Reason / Notes</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {formatDate(l.createdAt, true)}
                        </TableCell>
                        <TableCell className="text-xs font-medium">{l.admin.name}</TableCell>
                        <TableCell className="font-mono text-xs">{l.action}</TableCell>
                        <TableCell className="text-xs">
                          {l.entityType} {l.entityId ? `(${l.entityId.slice(0, 8)}...)` : ""}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                          {l.reason || "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant={l.status === "SUCCESS" ? "secondary" : "destructive"}>
                            {l.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {totalPages > 1 && (
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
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
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
