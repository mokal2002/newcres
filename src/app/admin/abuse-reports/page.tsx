"use client";

import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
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

interface AbuseRow {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  status: string;
  createdAt: string;
  reporter: { name: string; email: string };
}

export default function AdminAbuseReportsPage() {
  const [reports, setReports] = useState<AbuseRow[]>([]);
  const [loading, setLoading] = useState(true);

  async function load(showSpinner = true) {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch("/api/admin/abuse-reports");
      if (res.ok) {
        const d = await res.json();
        setReports(d.reports || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/admin/abuse-reports")
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (active && d) setReports(d.reports || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function updateReport(id: string, status: "RESOLVED" | "DISMISSED") {
    const res = await fetch("/api/admin/abuse-reports", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) {
      toast.success(`Report ${status.toLowerCase()}`);
      load();
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Abuse Reports"
        description="Review and resolve user, service, or review safety reports."
        breadcrumbs={[{ label: "Bookings & Safety" }, { label: "Abuse Reports" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading reports...</p>
          ) : reports.length === 0 ? (
            <EmptyStateCard
              icon={<ShieldAlert className="h-6 w-6" />}
              title="No abuse reports"
              description="Marketplace safety reports will appear here for moderation."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reporter</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reports.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs font-medium">{r.reporter.name}</TableCell>
                      <TableCell className="text-xs">
                        {r.targetType} ({r.targetId.slice(0, 8)}...)
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.reason}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{r.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                      <TableCell className="text-right space-x-1">
                        {r.status !== "RESOLVED" && (
                          <Button size="sm" variant="outline" onClick={() => updateReport(r.id, "RESOLVED")}>
                            Resolve
                          </Button>
                        )}
                        {r.status !== "DISMISSED" && (
                          <Button size="sm" variant="ghost" onClick={() => updateReport(r.id, "DISMISSED")}>
                            Dismiss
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
