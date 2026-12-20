"use client";

import { useEffect, useState } from "react";
import { Wallet, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

export function WalletPanel({ role }: { role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" }) {
  const [data, setData] = useState<WalletData | null>(null);
  const [requesting, setRequesting] = useState(false);

  async function loadWallet() {
    const scope = role === "ADMIN" ? "all" : "mine";
    const res = await fetch(`/api/payouts?scope=${scope}`);
    if (res.ok) {
      setData(await res.json());
    }
  }

  useEffect(() => {
    loadWallet();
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
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Gross Revenue</p>
            <p className="text-2xl font-bold mt-1">{formatCurrency(summary?.totalGross ?? 0)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Platform Fees</p>
            <p className="text-2xl font-bold mt-1">{formatCurrency(summary?.totalFees ?? 0)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Available Balance</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">
              {formatCurrency(summary?.availableBalance ?? 0)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-muted-foreground">Total Paid Out</p>
            <p className="text-2xl font-bold mt-1">{formatCurrency(summary?.totalPaidOut ?? 0)}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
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
            <p className="text-sm text-muted-foreground py-6 text-center">No payouts yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  {role === "ADMIN" && <TableHead>Provider</TableHead>}
                  <TableHead>Method</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  {role === "ADMIN" && <TableHead className="text-right">Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.payouts.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="text-xs">{formatDate(p.createdAt)}</TableCell>
                    {role === "ADMIN" && (
                      <TableCell>{p.provider?.businessName || p.provider?.name}</TableCell>
                    )}
                    <TableCell className="text-xs">{p.method.replaceAll("_", " ")}</TableCell>
                    <TableCell className="font-semibold">{formatCurrency(p.amount)}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{p.status}</Badge>
                    </TableCell>
                    {role === "ADMIN" && (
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}
