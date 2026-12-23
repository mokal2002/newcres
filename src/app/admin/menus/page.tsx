"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

export default function AdminMenusPage() {
  const [menus, setMenus] = useState<{ id: string; label: string; href: string; location: string; isVisible: boolean }[]>([]);
  const [label, setLabel] = useState("");
  const [href, setHref] = useState("/");
  const [location, setLocation] = useState("HEADER");

  async function load() {
    const res = await fetch("/api/admin/system?kind=menus");
    if (res.ok) setMenus((await res.json()).menus || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/system", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "menu", label, href, location }),
    });
    const d = await res.json();
    if (res.ok) { toast.success("Menu link added"); setLabel(""); setHref("/"); load(); }
    else toast.error(d.error || "Invalid menu link");
  }

  async function toggle(id: string, isVisible: boolean) {
    await fetch("/api/admin/system", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "menu", id, isVisible: !isVisible }) });
    load();
  }

  async function remove(id: string) {
    await fetch(`/api/admin/system?id=${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Menu Management" description="Manage navigation links for header and footer sections." breadcrumbs={[{ label: "Website & System" }, { label: "Menu Management" }]} />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5 space-y-4">
          <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input required placeholder="Label (e.g. Services)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <Input required placeholder="Path (/services or https://...)" value={href} onChange={(e) => setHref(e.target.value)} />
            <select value={location} onChange={(e) => setLocation(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="HEADER">Header</option>
              <option value="FOOTER">Footer</option>
            </select>
            <Button type="submit"><Plus className="h-4 w-4 mr-1" /> Add Menu</Button>
          </form>
          <Table>
            <TableHeader><TableRow><TableHead>Label</TableHead><TableHead>URL</TableHead><TableHead>Location</TableHead><TableHead>Visible</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {menus.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium text-sm">{m.label}</TableCell>
                  <TableCell className="font-mono text-xs">{m.href}</TableCell>
                  <TableCell><Badge variant="outline">{m.location}</Badge></TableCell>
                  <TableCell><button type="button" onClick={() => toggle(m.id, m.isVisible)}><Badge variant={m.isVisible ? "default" : "secondary"}>{m.isVisible ? "Visible" : "Hidden"}</Badge></button></TableCell>
                  <TableCell className="text-right"><Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(m.id)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
