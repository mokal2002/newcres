"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

export default function AdminCountriesPage() {
  const [countries, setCountries] = useState<{ id: string; name: string; code: string; dialCode: string | null; isActive: boolean; _count: { states: number } }[]>([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [dialCode, setDialCode] = useState("");

  async function load() {
    const res = await fetch("/api/admin/locations?kind=countries");
    if (res.ok) setCountries((await res.json()).countries || []);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/locations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "country", name, code, dialCode }),
    });
    if (res.ok) { toast.success("Country added"); setName(""); setCode(""); setDialCode(""); load(); }
    else toast.error("Failed to add country");
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/locations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "country", id, isActive: !isActive }) });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Countries" description="Manage supported countries for Crescent listings and providers." breadcrumbs={[{ label: "Locations & Locale" }, { label: "Countries" }]} />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5 space-y-4">
          <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input required placeholder="Country Name (e.g. United Kingdom)" value={name} onChange={(e) => setName(e.target.value)} />
            <Input required placeholder="ISO Code (e.g. GB)" value={code} onChange={(e) => setCode(e.target.value)} />
            <Input placeholder="Dial Code (e.g. +44)" value={dialCode} onChange={(e) => setDialCode(e.target.value)} />
            <Button type="submit"><Plus className="h-4 w-4 mr-1" /> Add Country</Button>
          </form>
          <Table>
            <TableHeader><TableRow><TableHead>Country</TableHead><TableHead>Code</TableHead><TableHead>Dial</TableHead><TableHead>States</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {countries.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium text-sm">{c.name}</TableCell>
                  <TableCell className="font-mono text-xs">{c.code}</TableCell>
                  <TableCell className="text-xs">{c.dialCode || "—"}</TableCell>
                  <TableCell className="text-xs">{c._count.states}</TableCell>
                  <TableCell><button type="button" onClick={() => toggle(c.id, c.isActive)}><Badge variant={c.isActive ? "default" : "secondary"}>{c.isActive ? "Active" : "Inactive"}</Badge></button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
