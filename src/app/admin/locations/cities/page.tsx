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

export default function AdminCitiesPage() {
  const [cities, setCities] = useState<{ id: string; name: string; isActive: boolean; state: { name: string; country: { name: string } } }[]>([]);
  const [states, setStates] = useState<{ id: string; name: string; country: { name: string } }[]>([]);
  const [name, setName] = useState("");
  const [stateId, setStateId] = useState("");

  async function load() {
    const res = await fetch("/api/admin/locations?kind=cities");
    if (res.ok) {
      const d = await res.json();
      setCities(d.cities || []);
      setStates(d.states || []);
      if (d.states?.[0] && !stateId) setStateId(d.states[0].id);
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
      body: JSON.stringify({ kind: "city", name, stateId }),
    });
    if (res.ok) { toast.success("City added"); setName(""); load(); }
  }

  async function toggle(id: string, isActive: boolean) {
    await fetch("/api/admin/locations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "city", id, isActive: !isActive }) });
    load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Cities" description="Manage service cities linked to states/regions." breadcrumbs={[{ label: "Locations & Locale" }, { label: "Cities" }]} />
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardContent className="p-5 space-y-4">
          <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={stateId} onChange={(e) => setStateId(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              {states.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.country.name})</option>)}
            </select>
            <Input required placeholder="City Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" disabled={!stateId}><Plus className="h-4 w-4 mr-1" /> Add City</Button>
          </form>
          <Table>
            <TableHeader><TableRow><TableHead>City</TableHead><TableHead>State / Region</TableHead><TableHead>Country</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {cities.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium text-sm">{c.name}</TableCell>
                  <TableCell className="text-xs">{c.state.name}</TableCell>
                  <TableCell className="text-xs">{c.state.country.name}</TableCell>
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
