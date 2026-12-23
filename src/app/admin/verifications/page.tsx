"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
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
import { toast } from "sonner";

interface VerificationRow {
  id: string;
  documentType: string;
  documentUrl: string | null;
  status: string;
  user: { id: string; name: string; email: string; businessName: string | null };
}

export default function AdminVerificationsPage() {
  const [requests, setRequests] = useState<VerificationRow[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/verifications");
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

  async function decide(id: string, status: "APPROVED" | "REJECTED") {
    const res = await fetch("/api/admin/verifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) {
      toast.success(`Verification ${status.toLowerCase()}`);
      load();
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Provider Verification Requests"
        description="Review submitted KYC/business documents and approve verified provider badges."
        breadcrumbs={[{ label: "Users & Providers" }, { label: "Verification Requests" }]}
      />

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Loading requests...</p>
          ) : requests.length === 0 ? (
            <EmptyStateCard
              icon={<ShieldCheck className="h-6 w-6" />}
              title="No verification requests"
              description="Provider document verification submissions will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Provider</TableHead>
                    <TableHead>Document Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs font-medium">
                        {r.user.businessName || r.user.name} ({r.user.email})
                      </TableCell>
                      <TableCell className="text-xs">{r.documentType}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{r.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right space-x-2">
                        {r.status === "PENDING" && (
                          <>
                            <Button size="sm" onClick={() => decide(r.id, "APPROVED")}>
                              Approve
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => decide(r.id, "REJECTED")}>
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
    </div>
  );
}
