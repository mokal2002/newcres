"use client";

import { useEffect, useState } from "react";
import { Wallet, ArrowUpRight, CheckCircle2, DollarSign, Percent, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/cards/stat-card";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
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
import { formatCurrency, formatDate } from "@/lib/format";
import { toast } from "sonner";

interface WalletData {
  summary: {
    totalGross: number;
    totalFees: number;
    totalNet: number;
    availableBalance: number;
    totalPaidOut: number;
  };
  payouts: {
    id: string;
    amount: string | number;
    status: string;
    method: string;
    createdAt: string;
    provider?: { name: string; businessName: string | null };
  }[];
}

export function WalletPanel({ role }: { role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN" }) {
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  const [data, setData] = useState<WalletData | null>(null);
  const [requesting, setRequesting] = useState(false);

  async function loadWallet() {
    const scope = isAdmin ? "all" : "mine";
    const res = await fetch(`/api/payouts?scope=${scope}`);
    if (res.ok) {
      setData(await res.json());
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadWallet();
    }, 0);
    return () => clearTimeout(t);
  }, [role]);

  async function requestPayout() {
    setRequesting(true);
    try {
      const res = await fetch("/api/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "BANK_TRANSFER" }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || "Payout request failed");
        return;
      }
      toast.success("Payout request submitted!");
      loadWallet();
    } finally {
      setRequesting(false);
    }
  }

  async function processPayout(payoutId: string, status: "PAID" | "REJECTED") {
    const res = await fetch("/api/payouts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payoutId, status }),
    });
    if (res.ok) {
      toast.success(`Payout marked as ${status}`);
      loadWallet();
    }
  }

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Gross Revenue"
          value={formatCurrency(summary?.totalGross ?? 0)}
          icon={<DollarSign className="h-4 w-4" />}
        />
        <StatCard
          label="Platform Fees"
          value={formatCurrency(summary?.totalFees ?? 0)}
          icon={<Percent className="h-4 w-4" />}
        />
        <StatCard
          label="Available Balance"
          value={formatCurrency(summary?.availableBalance ?? 0)}
          icon={<TrendingUp className="h-4 w-4" />}
          highlight
        />
        <StatCard
          label="Total Paid Out"
          value={formatCurrency(summary?.totalPaidOut ?? 0)}
          icon={<Wallet className="h-4 w-4" />}
        />
      </div>

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-primary" /> Payout History
          </CardTitle>
          {role === "PROVIDER" && (
            <Button
              size="sm"
              onClick={requestPayout}
              disabled={requesting || (summary?.availableBalance ?? 0) <= 0}
              className="gap-1.5"
            >
              <ArrowUpRight className="h-4 w-4" /> Request Payout
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!data?.payouts.length ? (
            <EmptyStateCard
              icon={<Wallet className="h-6 w-6" />}
              title="No payouts yet"
              description="Completed earnings and payout requests will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  {isAdmin && <TableHead>Provider</TableHead>}
                  <TableHead>Method</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  {isAdmin && <TableHead className="text-right">Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.payouts.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="text-xs">{formatDate(p.createdAt)}</TableCell>
                    {isAdmin && (
                      <TableCell>{p.provider?.businessName || p.provider?.name}</TableCell>
                    )}
                    <TableCell className="text-xs">{p.method.replaceAll("_", " ")}</TableCell>
                    <TableCell className="font-semibold">{formatCurrency(p.amount)}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{p.status}</Badge>
                    </TableCell>
                    {isAdmin && (
                      <TableCell className="text-right">
                        {p.status === "PENDING" && (
                          <Button
                            size="sm"
                            onClick={() => processPayout(p.id, "PAID")}
                            className="gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Mark Paid
                          </Button>
                        )}
                      </TableCell>
                    )}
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
