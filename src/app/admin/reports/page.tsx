"use client";

import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/format";

const REPORT_TYPES = [
  { id: "admin-earnings", label: "Admin Earnings" },
  { id: "provider-earnings", label: "Provider Earnings" },
  { id: "provider-sales", label: "Provider Sales" },
  { id: "service-sales", label: "Service Sales" },
  { id: "refunds", label: "Refund Report" },
  { id: "registrations", label: "Registration Report" },
] as const;

export default function AdminReportsPage() {
  const [type, setType] = useState<(typeof REPORT_TYPES)[number]["id"]>("admin-earnings");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/admin/reports?type=${type}`)
        .then((r) => (r.ok ? r.json() : { rows: [] }))
        .then((d) => setRows(d.rows || []))
        .finally(() => setLoading(false));
    }, 0);
    return () => clearTimeout(t);
  }, [type]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Financial & Marketplace Reports"
        description="Real transaction, commission, refund, and registration reports with CSV export."
        breadcrumbs={[{ label: "Finance & Reports" }, { label: "Reports" }]}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-1.5">
              <Printer className="h-4 w-4" /> Print
            </Button>
            {(type === "admin-earnings" ||
              type === "provider-earnings" ||
              type === "provider-sales" ||
              type === "service-sales") && (
              <Button variant="outline" size="sm" asChild className="gap-1.5">
                <a href={`/api/admin/reports?type=${type}&export=csv`}>
                  <Download className="h-4 w-4" /> Export CSV
                </a>
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap gap-2">
        {REPORT_TYPES.map((r) => (
          <Button
            key={r.id}
            size="sm"
            variant={type === r.id ? "default" : "outline"}
            onClick={() => setType(r.id)}
          >
            {r.label}
          </Button>
        ))}
      </div>

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {loading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Generating report...</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No records for this report.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {Object.keys(rows[0])
                      .filter((k) => k !== "id" && k !== "userId")
                      .map((col) => (
                        <TableHead key={col} className="capitalize text-xs">
                          {col.replace(/([A-Z])/g, " $1")}
                        </TableHead>
                      ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, idx) => (
                    <TableRow key={(row.id as string) || idx}>
                      {Object.entries(row)
                        .filter(([k]) => k !== "id" && k !== "userId")
                        .map(([k, val]) => (
                          <TableCell key={k} className="text-xs">
                            {typeof val === "number" &&
                            ["gross", "platformFee", "providerNet", "amount"].includes(k)
                              ? formatCurrency(val)
                              : typeof val === "object" && val !== null
                                ? JSON.stringify(val)
                                : String(val ?? "—")}
                          </TableCell>
                        ))}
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
