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
  reviewNotes?: string | null;
  createdAt?: string;
  user: { id: string; name: string; email: string; businessName: string | null };
}

export default function AdminVerificationsPage() {
  const [requests, setRequests] = useState<VerificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notesById, setNotesById] = useState<Record<string, string>>({});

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

  async function decide(id: string, status: "APPROVED" | "REJECTED" | "RESUBMISSION_REQUIRED") {
    const reviewNotes = (notesById[id] || "").trim();
    if ((status === "REJECTED" || status === "RESUBMISSION_REQUIRED") && !reviewNotes) {
      toast.error("Please enter review notes before rejecting or requesting resubmission.");
      return;
    }
    const res = await fetch("/api/admin/verifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, reviewNotes: reviewNotes || undefined }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success(`Verification ${status.toLowerCase().replaceAll("_", " ")}`);
      load();
    } else {
      toast.error(d.error || "Decision failed");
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
                    <TableHead>Document</TableHead>
                    <TableHead>Status &amp; Notes</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-xs font-medium">
                        {r.user.businessName || r.user.name} ({r.user.email})
                      </TableCell>
                      <TableCell className="text-xs space-y-1">
                        <div>{r.documentType}</div>
                        {r.documentUrl && (
                          <a
                            href={r.documentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary underline text-[11px]"
                          >
                            View Private Document
                          </a>
                        )}
                      </TableCell>
                      <TableCell className="space-y-1.5 max-w-[240px]">
                        <Badge variant="secondary">{r.status.replaceAll("_", " ")}</Badge>
                        {r.reviewNotes && (
                          <p className="text-[11px] text-muted-foreground">{r.reviewNotes}</p>
                        )}
                        {r.status === "PENDING" && (
                          <input
                            type="text"
                            placeholder="Review notes / rejection reason..."
                            value={notesById[r.id] || ""}
                            onChange={(e) => setNotesById((p) => ({ ...p, [r.id]: e.target.value }))}
                            className="h-7 w-full rounded border border-input bg-background px-2 text-xs"
                          />
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {r.status === "PENDING" && (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button size="sm" onClick={() => decide(r.id, "APPROVED")}>
                              Approve
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => decide(r.id, "RESUBMISSION_REQUIRED")}>
                              Request Resubmission
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => decide(r.id, "REJECTED")}>
                              Reject
                            </Button>
                          </div>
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
