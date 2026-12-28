"use client";

import { useEffect, useState } from "react";
import { Check, Copy, KeyRound, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export function TotpManagerCard() {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);

  const [setupData, setSetupData] = useState<{
    qrCodeDataUrl: string;
    manualEntryKey: string;
  } | null>(null);
  const [setupCode, setSetupCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);

  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) {
          setEnabled(Boolean(d.user.totpEnabled));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function startSetup() {
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/2fa/setup", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not start 2FA setup");
        return;
      }
      setSetupData({
        qrCodeDataUrl: data.qrCodeDataUrl,
        manualEntryKey: data.manualEntryKey,
      });
      setRecoveryCodes(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function verifySetup(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/2fa/verify-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: setupCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Verification failed");
        return;
      }
      setEnabled(true);
      setSetupData(null);
      setSetupCode("");
      setRecoveryCodes(data.recoveryCodes || []);
      toast.success("Two-factor authentication is now enabled.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDisable(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/2fa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: disablePassword,
          code: disableCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to disable 2FA");
        return;
      }
      setEnabled(false);
      setDisablePassword("");
      setDisableCode("");
      setRecoveryCodes(null);
      toast.success("Two-factor authentication disabled and other sessions revoked.");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyCodes() {
    if (!recoveryCodes) return;
    await navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setCopied(true);
    toast.success("Recovery codes copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-6 text-sm text-muted-foreground">
          Loading two-factor authentication status...
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Two-Factor Authentication (TOTP)
          </CardTitle>
          <CardDescription>
            Protect your Crescent administrative account with an authenticator app and single-use recovery codes.
          </CardDescription>
        </div>
        <Badge variant={enabled ? "default" : "secondary"}>
          {enabled ? "Enabled" : "Not Enabled"}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        {recoveryCodes && recoveryCodes.length > 0 && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <KeyRound className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                Save Your Single-Use Recovery Codes
              </div>
              <Button type="button" variant="outline" size="sm" onClick={copyCodes}>
                {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy Codes"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              These codes are shown only once. Store them securely offline in case you lose your authenticator device.
            </p>
            <div className="grid grid-cols-2 gap-2 font-mono text-xs">
              {recoveryCodes.map((c) => (
                <div key={c} className="rounded bg-background/80 px-2.5 py-1.5 border">
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}

        {!enabled && !setupData && (
          <Button type="button" onClick={startSetup} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Set Up Two-Factor Authentication
          </Button>
        )}

        {!enabled && setupData && (
          <form onSubmit={verifySetup} className="space-y-4">
            <div className="flex flex-col sm:flex-row items-start gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={setupData.qrCodeDataUrl}
                alt="Crescent 2FA QR Code"
                className="h-44 w-44 rounded-lg border bg-white p-2"
              />
              <div className="space-y-2 text-sm">
                <p className="text-muted-foreground">
                  Scan this QR code with Google Authenticator, 1Password, or Authy, or enter the setup key manually:
                </p>
                <div className="rounded bg-muted px-3 py-1.5 font-mono text-xs break-all">
                  {setupData.manualEntryKey}
                </div>
              </div>
            </div>
            <div className="max-w-xs space-y-1.5">
              <Label htmlFor="setupCode">Verification Code</Label>
              <Input
                id="setupCode"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="123456"
                required
                value={setupCode}
                onChange={(e) => setSetupCode(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Verify &amp; Enable 2FA
              </Button>
              <Button type="button" variant="outline" onClick={() => setSetupData(null)}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {enabled && (
          <form onSubmit={handleDisable} className="space-y-3 border-t pt-4">
            <div className="flex items-center gap-2 text-sm font-medium text-destructive">
              <ShieldAlert className="h-4 w-4" />
              Disable Two-Factor Authentication
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg">
              <div className="space-y-1.5">
                <Label htmlFor="disablePassword">Current Password</Label>
                <Input
                  id="disablePassword"
                  type="password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="disableCode">6-Digit Code</Label>
                <Input
                  id="disableCode"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  required
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" variant="destructive" size="sm" disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Disable 2FA
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
