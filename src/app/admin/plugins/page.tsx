"use client";

import { useEffect, useState } from "react";
import { Plug } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

interface IntegrationItem {
  key: string;
  name: string;
  configured: boolean;
  enabled: boolean;
  details: string;
}

export default function AdminPluginsPage() {
  const [items, setItems] = useState<IntegrationItem[]>([]);

  async function load() {
    const res = await fetch("/api/admin/system?kind=plugins");
    if (res.ok) setItems((await res.json()).integrations || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function toggle(key: string, enabled: boolean) {
    const res = await fetch("/api/admin/system", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "plugin", key, enabled }),
    });
    if (res.ok) { toast.success("Integration updated"); load(); }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Plugins & Integrations"
        description="View environment configuration health and enable/disable supported Crescent integrations."
        breadcrumbs={[{ label: "Website & System" }, { label: "Plugins & Integrations" }]}
      />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {items.map((item) => (
          <Card key={item.key} className="rounded-2xl border-border/80 shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2"><Plug className="h-4 w-4 text-primary" /> {item.name}</CardTitle>
              <Switch checked={item.enabled} onCheckedChange={(v) => toggle(item.key, v)} />
            </CardHeader>
            <CardContent className="space-y-3">
              <Badge variant={item.configured ? "default" : "secondary"}>
                {item.configured ? "Credentials Configured" : "Not Configured (Sandbox/Disabled)"}
              </Badge>
              <p className="text-xs text-muted-foreground">{item.details}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
