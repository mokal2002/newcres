"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [useRecovery, setUseRecovery] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Sign in failed");
        return;
      }
      if (data.requiresTwoFactor && data.challengeToken) {
        setChallengeToken(data.challengeToken);
        toast.info("Enter your two-factor authentication code to continue.");
        return;
      }
      if (data.requiresTwoFactorEnrollment) {
        toast.warning("Two-factor authentication enrollment is required for admin access.");
        router.push("/admin/account-settings");
        router.refresh();
        return;
      }
      toast.success(`Welcome back, ${data.user.name}!`);
      router.push("/dashboard");
      router.refresh();
    } catch {
      toast.error("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify2fa(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeToken) return;
    setLoading(true);
    try {
      const res = await fetch("/api/auth/2fa/login-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          useRecovery
            ? { challengeToken, recoveryCode: recoveryCode.trim() }
            : { challengeToken, code: totpCode.trim() }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Two-factor verification failed");
        return;
      }
      toast.success(`Welcome back, ${data.user.name}!`);
      router.push("/dashboard");
      router.refresh();
    } catch {
      toast.error("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <BrandLogo className="justify-center text-2xl" />
        </div>

        <Card className="shadow-lg">
          {challengeToken ? (
            <>
              <CardHeader>
                <div className="flex items-center gap-2 text-primary mb-1">
                  <ShieldCheck className="h-5 w-5" />
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Two-Factor Authentication
                  </span>
                </div>
                <CardTitle className="text-2xl">Verify Your Identity</CardTitle>
                <CardDescription>
                  {useRecovery
                    ? "Enter one of your single-use Crescent recovery codes."
                    : "Enter the 6-digit verification code from your authenticator app."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleVerify2fa} className="space-y-4">
                  {useRecovery ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="recoveryCode">Recovery Code</Label>
                      <Input
                        id="recoveryCode"
                        type="text"
                        placeholder="XXXXX-XXXXX"
                        required
                        autoComplete="one-time-code"
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value)}
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="totpCode">Authenticator Code</Label>
                      <Input
                        id="totpCode"
                        type="text"
                        inputMode="numeric"
                        placeholder="123456"
                        maxLength={6}
                        required
                        autoComplete="one-time-code"
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                      />
                    </div>
                  )}

                  <Button type="submit" disabled={loading} className="w-full">
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Verify &amp; Sign In
                  </Button>
                </form>

                <div className="mt-4 flex flex-col gap-2 text-center text-sm">
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecovery((prev) => !prev);
                      setTotpCode("");
                      setRecoveryCode("");
                    }}
                    className="inline-flex items-center justify-center gap-1.5 text-primary hover:underline"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {useRecovery ? "Use authenticator code instead" : "Use a recovery code instead"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChallengeToken(null);
                      setTotpCode("");
                      setRecoveryCode("");
                    }}
                    className="inline-flex items-center justify-center gap-1.5 text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to email &amp; password
                  </button>
                </div>
              </CardContent>
            </>
          ) : (
            <>
              <CardHeader>
                <CardTitle className="text-2xl">Sign In</CardTitle>
                <CardDescription>
                  Access your bookings, messages, and marketplace dashboard
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="you@example.com"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">Password</Label>
                      <Link
                        href="/forgot-password"
                        className="text-xs text-primary hover:underline"
                      >
                        Forgot password?
                      </Link>
                    </div>
                    <Input
                      id="password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <Button type="submit" disabled={loading} className="w-full">
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Sign In
                  </Button>
                </form>

                <p className="mt-6 text-center text-sm text-muted-foreground">
                  Don&apos;t have an account?{" "}
                  <Link href="/register" className="text-primary font-medium hover:underline">
                    Create one
                  </Link>
                </p>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
