"use client";

import { useEffect, useState } from "react";
import { Wallet, PlusCircle } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

interface WalletUser {
  id: string;
  name: string;
  email: string;
  role: string;
  businessName: string | null;
  walletBalance: string | number;
}

interface LedgerRow {
  id: string;
  type: string;
  amount: string | number;
  balanceAfter: string | number;
  reason: string;
  createdAt: string;
  user: { name: string; email: string; role: string };
}

export default function AdminWalletsPage() {
  const [users, setUsers] = useState<WalletUser[]>([]);
  const [ledgers, setLedgers] = useState<LedgerRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [roleTab, setRoleTab] = useState<"ALL" | "CUSTOMER" | "PROVIDER">("ALL");
  const [adjustUser, setAdjustUser] = useState<WalletUser | null>(null);
  const [type, setType] = useState<"CREDIT" | "DEBIT">("CREDIT");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function load(targetPage = page) {
    const res = await fetch(`/api/admin/finance?view=wallets&page=${targetPage}`);
    if (res.ok) {
      const d = await res.json();
      setUsers(d.users || []);
      setLedgers(d.ledgers || []);
      setTotalPages(d.totalPages || 1);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function submitAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustUser) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: adjustUser.id,
          type,
          amount: Number(amount),
          reason,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast.error(d.error || "Ledger adjustment failed");
        return;
      }
      toast.success("Wallet ledger entry recorded");
      setAdjustUser(null);
      setAmount("");
      setReason("");
      load();
    } finally {
      setSubmitting(false);
    }
  }

  const filteredUsers =
    roleTab === "ALL" ? users : users.filter((u) => u.role === roleTab);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Wallets & Ledger"
        description="Inspect customer and provider wallet balances. All adjustments require an audited ledger reason."
        breadcrumbs={[{ label: "Finance & Reports" }, { label: "Wallets & Ledger" }]}
      />

      <div className="flex gap-2">
        {(["ALL", "CUSTOMER", "PROVIDER"] as const).map((t) => (
          <Button
            key={t}
            size="sm"
            variant={roleTab === t ? "default" : "outline"}
            onClick={() => setRoleTab(t)}
          >
            {t === "ALL" ? "All Wallets" : t === "CUSTOMER" ? "Customer Wallets" : "Provider Wallets"}
          </Button>
        ))}
      </div>

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Wallet className="h-4 w-4 text-primary" /> Account Balances
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Balance</TableHead>
                  <TableHead className="text-right">Audited Adjustment</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium text-xs">{u.businessName || u.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{u.email}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="text-[10px]">
                        {u.role}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-semibold text-xs">
                      {formatCurrency(u.walletBalance)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        onClick={() => setAdjustUser(u)}
                      >
                        <PlusCircle className="h-3.5 w-3.5" /> Adjust
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {totalPages > 1 && (
              <div className="flex items-center justify-end gap-2 mt-4">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => {
                    const next = Math.max(1, page - 1);
                    setPage(next);
                    void load(next);
                  }}
                >
                  Previous
                </Button>
                <span className="text-xs text-muted-foreground">
                  Page {page} of {totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => {
                    const next = Math.min(totalPages, page + 1);
                    setPage(next);
                    void load(next);
                  }}
                >
                  Next
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader>
          <CardTitle className="text-base">Recent Ledger Entries</CardTitle>
        </CardHeader>
        <CardContent>
          {ledgers.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">No ledger entries yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Balance After</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledgers.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(l.createdAt, true)}
                      </TableCell>
                      <TableCell className="text-xs font-medium">{l.user.name}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{l.type}</Badge>
                      </TableCell>
                      <TableCell className="text-xs font-semibold">{formatCurrency(l.amount)}</TableCell>
                      <TableCell className="text-xs">{formatCurrency(l.balanceAfter)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{l.reason}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(adjustUser)} onOpenChange={(o) => !o && setAdjustUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Audited Wallet Adjustment — {adjustUser?.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitAdjust} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as "CREDIT" | "DEBIT")}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="CREDIT">Credit (+)</option>
                <option value="DEBIT">Debit (-)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="w-amt">Amount (INR)</Label>
              <Input
                id="w-amt"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="w-rsn">Audit Reason (Mandatory)</Label>
              <Input
                id="w-rsn"
                required
                minLength={4}
                placeholder="e.g. Goodwill credit for delayed service"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Recording..." : "Record Ledger Entry"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
