"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/format";

interface SubTx {
  id: string;
  amount: string | number;
  status: string;
  method: string;
  reference: string | null;
  createdAt: string;
  subscription: {
    plan: { name: string };
    provider: { name: string; businessName: string | null };
  };
}

export default function AdminMembershipTransactionsPage() {
  const [transactions, setTransactions] = useState<SubTx[]>([]);

  useEffect(() => {
    fetch("/api/admin/memberships?kind=transactions")
      .then((r) => (r.ok ? r.json() : { transactions: [] }))
      .then((d) => setTransactions(d.transactions || []));
  }, []);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Membership Transactions"
        description="Subscription billing history and manual plan assignments."
        breadcrumbs={[{ label: "Membership" }, { label: "Transactions" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5">
          {transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No membership transactions yet.</p>
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Reference</TableHead><TableHead>Provider</TableHead><TableHead>Plan</TableHead><TableHead>Amount</TableHead><TableHead>Status</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
              <TableBody>
                {transactions.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-mono text-xs">{t.reference || t.id.slice(0, 8)}</TableCell>
                    <TableCell className="text-xs">{t.subscription.provider.businessName || t.subscription.provider.name}</TableCell>
                    <TableCell className="text-xs">{t.subscription.plan.name}</TableCell>
                    <TableCell className="text-xs font-semibold">{formatCurrency(t.amount)}</TableCell>
                    <TableCell><Badge variant="secondary">{t.status}</Badge></TableCell>
                    <TableCell className="text-xs">{formatDate(t.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
