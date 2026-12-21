"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export default function AdminCachePage() {
  const [running, setRunning] = useState(false);
  const [lastCleared, setLastCleared] = useState<string[]>([]);

  async function revalidateAll() {
    setRunning(true);
    try {
      const res = await fetch("/api/admin/system", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "revalidate" }),
      });
      const d = await res.json();
      if (res.ok) {
        setLastCleared(d.revalidated || []);
        toast.success("Next.js page caches revalidated");
      }
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Cache System"
        description="Safely revalidate dynamic Next.js marketplace routes after bulk configuration changes."
        breadcrumbs={[{ label: "Website & System" }, { label: "Cache System" }]}
      />
      <Card className="rounded-2xl border-border/80 shadow-xs max-w-xl">
        <CardHeader><CardTitle className="text-base">Route Cache Revalidation</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Clears cached server renders for Homepage, Services, Categories, Providers, and Offers and records an audit log entry.
          </p>
          <Button onClick={revalidateAll} disabled={running} className="gap-2">
            <RefreshCw className={`h-4 w-4 ${running ? "animate-spin" : ""}`} />
            {running ? "Revalidating..." : "Revalidate Marketplace Cache"}
          </Button>
          {lastCleared.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2">
              {lastCleared.map((p) => <Badge key={p} variant="secondary">{p}</Badge>)}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
