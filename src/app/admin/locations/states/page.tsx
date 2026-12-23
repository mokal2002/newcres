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

export default function AdminStatesPage() {
  const [states, setStates] = useState<{ id: string; name: string; isActive: boolean; country: { name: string }; _count: { cities: number } }[]>([]);
  const [countries, setCountries] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState("");
  const [countryId, setCountryId] = useState("");

  async function load() {
    const res = await fetch("/api/admin/locations?kind=states");
    if (res.ok) {
      const d = await res.json();
      setStates(d.states || []);
      setCountries(d.countries || []);
      if (d.countries?.[0] && !countryId) setCountryId(d.countries[0].id);
    }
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
      body: JSON.stringify({ kind: "state", name, countryId }),
    });
    if (res.ok) { toast.success("State added"); setName(""); load(); }
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/locations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "state", id, isActive: !isActive }) });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="States / Regions" description="Manage states and regions within active countries." breadcrumbs={[{ label: "Locations & Locale" }, { label: "States / Regions" }]} />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5 space-y-4">
          <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={countryId} onChange={(e) => setCountryId(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              {countries.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Input required placeholder="State / Region Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" disabled={!countryId}><Plus className="h-4 w-4 mr-1" /> Add State</Button>
          </form>
          <Table>
            <TableHeader><TableRow><TableHead>State / Region</TableHead><TableHead>Country</TableHead><TableHead>Cities</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {states.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium text-sm">{s.name}</TableCell>
                  <TableCell className="text-xs">{s.country.name}</TableCell>
                  <TableCell className="text-xs">{s._count.cities}</TableCell>
                  <TableCell><button type="button" onClick={() => toggle(s.id, s.isActive)}><Badge variant={s.isActive ? "default" : "secondary"}>{s.isActive ? "Active" : "Inactive"}</Badge></button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
