"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Monitor, Smartphone, ShieldCheck, LogOut, RefreshCw } from "lucide-react";
import { toast } from "sonner";

interface SessionItem {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

function formatDevice(ua: string | null): { label: string; isMobile: boolean } {
  if (!ua) return { label: "Web Browser Session", isMobile: false };
  const isMobile = /mobile|android|iphone|ipad/i.test(ua);
  const browser = /edg/i.test(ua)
    ? "Edge"
    : /chrome|crios/i.test(ua)
      ? "Chrome"
      : /firefox|fxios/i.test(ua)
        ? "Firefox"
        : /safari/i.test(ua)
          ? "Safari"
          : "Browser";
  const os = /windows/i.test(ua)
    ? "Windows"
    : /mac os|macintosh/i.test(ua)
      ? "macOS"
      : /android/i.test(ua)
        ? "Android"
        : /iphone|ipad|ios/i.test(ua)
          ? "iOS"
          : /linux/i.test(ua)
            ? "Linux"
            : "Unknown OS";
  return { label: `${browser} on ${os}`, isMobile };
}

export function SessionsManagerCard() {
  const router = useRouter();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/sessions");
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions || []);
      }
    } catch {
      toast.error("Failed to load active sessions");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/sessions")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.sessions) {
          setSessions(data.sessions);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function revokeOne(id: string, isCurrent: boolean) {
    setRevokingId(id);
    try {
      const res = await fetch(`/api/auth/sessions?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Failed to revoke session");
        return;
      }
      toast.success(isCurrent ? "Current session revoked" : "Session revoked");
      if (isCurrent) {
        router.push("/login");
        router.refresh();
        return;
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } finally {
      setRevokingId(null);
    }
  }

  async function revokeOtherSessions() {
    setRevokingOthers(true);
    try {
      const res = await fetch("/api/auth/sessions?scope=others", {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Failed to revoke other sessions");
        return;
      }
      const data = await res.json();
      toast.success(
        data.revokedCount > 0
          ? `Signed out ${data.revokedCount} other session(s)`
          : "No other active sessions"
      );
      await loadSessions();
    } finally {
      setRevokingOthers(false);
    }
  }

  const hasOtherSessions = sessions.some((s) => !s.isCurrent);

  return (
    <Card className="rounded-2xl border-border/80 shadow-xs">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" /> Active Sessions
        </CardTitle>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadSessions()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {hasOtherSessions && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void revokeOtherSessions()}
              disabled={revokingOthers}
            >
              <LogOut className="h-3.5 w-3.5 mr-1.5" />
              {revokingOthers ? "Signing out..." : "Sign out other sessions"}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Manage your active signed-in devices. Revoking a session immediately invalidates its authentication token.
        </p>

        {loading && sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">Loading active sessions...</p>
        ) : sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">No active sessions found.</p>
        ) : (
          <div className="divide-y divide-border/60 rounded-xl border border-border/70">
            {sessions.map((s) => {
              const device = formatDevice(s.userAgent);
              const Icon = device.isMobile ? Smartphone : Monitor;
              return (
                <div
                  key={s.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5"
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-lg bg-muted p-2 text-muted-foreground">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{device.label}</span>
                        {s.isCurrent && (
                          <Badge variant="secondary" className="text-[11px]">
                            Current session
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Last active: {new Date(s.lastSeenAt).toLocaleString()}
                        {s.ipAddress ? ` · Network: ${s.ipAddress}` : ""}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={revokingId === s.id}
                    onClick={() => void revokeOne(s.id, s.isCurrent)}
                  >
                    {revokingId === s.id
                      ? "Revoking..."
                      : s.isCurrent
                        ? "Sign out"
                        : "Revoke"}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
