"use client";

import { useEffect, useState } from "react";
import { Users, Plus, Search, Pencil, Trash2, CheckCircle2, Clock, CalendarRange } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";

interface StaffBookingSummary {
  id: string;
  bookingNumber: string;
  status: string;
  staffAssignmentStatus: string;
  startDate: string;
  timeSlot: string | null;
  servicePinCode: string | null;
  service: { title: string };
}

interface StaffItem {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string | null;
  isActive: boolean;
  userId: string | null;
  workingHours?: Record<string, { enabled?: boolean; start?: string; end?: string }> | null;
  leaveDates?: string[];
  serviceIds?: string[];
  completedJobs: number;
  pendingJobs: number;
  recentBookings: StaffBookingSummary[];
}

const STAFF_DAYS = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];
const STAFF_TIMES = ["08:00 AM", "09:00 AM", "10:00 AM", "12:00 PM", "02:00 PM", "05:00 PM", "06:00 PM", "08:00 PM"];

export function StaffPanel() {
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [activeFilter, setActiveFilter] = useState<"all" | "true" | "false">("all");

  // Add staff form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState("Technician");
  const [password, setPassword] = useState("");
  const [adding, setAdding] = useState(false);

  // Edit dialog state
  const [editing, setEditing] = useState<StaffItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editRole, setEditRole] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Schedule & skills dialog state
  const [providerServices, setProviderServices] = useState<{ id: string; title: string }[]>([]);
  const [schedTarget, setSchedTarget] = useState<StaffItem | null>(null);
  const [schedSkills, setSchedSkills] = useState<string[]>([]);
  const [schedLeaves, setSchedLeaves] = useState<string[]>([]);
  const [leaveInput, setLeaveInput] = useState("");
  const [schedHours, setSchedHours] = useState<Record<string, { enabled: boolean; start: string; end: string }>>({});
  const [savingSched, setSavingSched] = useState(false);
  const [schedConflicts, setSchedConflicts] = useState<{ bookingNumber: string; reason: string }[]>([]);

  async function loadStaff() {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (activeFilter !== "all") sp.set("active", activeFilter);
      const res = await fetch(`/api/staff?${sp.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setStaff(d.staff || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      void loadStaff();
      fetch("/api/services?scope=mine&limit=50")
        .then((r) => (r.ok ? r.json() : { services: [] }))
        .then((d) => setProviderServices(d.services || []));
    }, 0);
    return () => clearTimeout(t);
  }, [activeFilter]);

  function openScheduleDialog(m: StaffItem) {
    setSchedTarget(m);
    setSchedSkills(m.serviceIds || []);
    setSchedLeaves(m.leaveDates || []);
    setLeaveInput("");
    setSchedConflicts([]);
    const base: Record<string, { enabled: boolean; start: string; end: string }> = {};
    for (const d of STAFF_DAYS) {
      const existing = m.workingHours?.[d.key];
      base[d.key] = {
        enabled: existing?.enabled !== false,
        start: existing?.start || "09:00 AM",
        end: existing?.end || "06:00 PM",
      };
    }
    setSchedHours(base);
  }

  async function saveSchedule(confirmConflicts = false) {
    if (!schedTarget) return;
    setSavingSched(true);
    try {
      const res = await fetch("/api/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: schedTarget.id,
          workingHours: schedHours,
          leaveDates: schedLeaves,
          serviceIds: schedSkills,
          confirmConflicts,
        }),
      });
      const d = await res.json();
      if (res.status === 409 && d.requiresConfirmation) {
        setSchedConflicts(d.conflicts || []);
        return;
      }
      if (!res.ok) {
        toast.error(d.error || "Failed to update staff schedule");
        return;
      }
      toast.success(`Schedule & skills saved for ${schedTarget.name}`);
      setSchedTarget(null);
      setSchedConflicts([]);
      void loadStaff();
    } finally {
      setSavingSched(false);
    }
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    setAdding(true);
    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email: email || undefined,
          phone: phone || undefined,
          role,
          password: password || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast.error(d.error || "Failed to add staff member");
        return;
      }
      toast.success("Staff member added");
      setName("");
      setEmail("");
      setPhone("");
      setRole("Technician");
      setPassword("");
      loadStaff();
    } finally {
      setAdding(false);
    }
  }

  async function handleToggleActive(member: StaffItem) {
    const res = await fetch("/api/staff", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: member.id, isActive: !member.isActive }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Failed to update staff status");
      return;
    }
    toast.success(member.isActive ? "Staff deactivated" : "Staff activated");
    loadStaff();
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    try {
      const res = await fetch("/api/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editing.id,
          name: editName,
          phone: editPhone || null,
          role: editRole || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast.error(d.error || "Failed to update staff");
        return;
      }
      toast.success("Staff details updated");
      setEditing(null);
      loadStaff();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this staff member? Active unassigned jobs will be returned to unassigned.")) return;
    const res = await fetch(`/api/staff?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast.error(d.error || "Failed to remove staff");
      return;
    }
    toast.success("Staff member removed");
    loadStaff();
  }

  const allAssignments = staff.flatMap((m) =>
    m.recentBookings.map((b) => ({ ...b, staffName: m.name, staffRole: m.role }))
  );

  return (
    <div className="space-y-6">
      <Tabs defaultValue="manage" className="space-y-5">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-muted/60 p-1">
          <TabsTrigger value="manage">Manage Staff</TabsTrigger>
          <TabsTrigger value="add">Add Staff</TabsTrigger>
          <TabsTrigger value="assignments">Staff Assignments</TabsTrigger>
        </TabsList>

        <TabsContent value="manage" className="space-y-4">
          <Card className="rounded-2xl border-border/80 shadow-xs">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Users className="h-5 w-5 text-primary" /> Team Directory
              </CardTitle>
              <CardDescription>Search, edit, activate, or deactivate your staff members.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    loadStaff();
                  }}
                  className="flex flex-1 gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Search by name, email, phone, or role..."
                      className="pl-9"
                    />
                  </div>
                  <Button type="submit" variant="secondary">Search</Button>
                </form>

                <select
                  value={activeFilter}
                  onChange={(e) => setActiveFilter(e.target.value as "all" | "true" | "false")}
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="all">All Status</option>
                  <option value="true">Active Only</option>
                  <option value="false">Inactive Only</option>
                </select>
              </div>

              {loading ? (
                <p className="text-sm text-muted-foreground py-8 text-center">Loading staff...</p>
              ) : staff.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center">
                  No staff members found. Use the &quot;Add Staff&quot; tab to invite your first team member.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {staff.map((m) => (
                    <Card key={m.id} className="rounded-xl border-border/80">
                      <CardContent className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-semibold text-sm">{m.name}</p>
                              <Badge variant={m.isActive ? "default" : "secondary"} className="text-[10px]">
                                {m.isActive ? "Active" : "Inactive"}
                              </Badge>
                              {m.userId && (
                                <Badge variant="outline" className="text-[10px]">Login Enabled</Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {m.role || "Technician"} {m.email ? `• ${m.email}` : ""} {m.phone ? `• ${m.phone}` : ""}
                            </p>
                          </div>
                          <Switch
                            checked={m.isActive}
                            onCheckedChange={() => handleToggleActive(m)}
                            aria-label={`Toggle active status for ${m.name}`}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground pt-1 border-t border-border/50">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5 text-amber-500" /> {m.pendingJobs} active
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> {m.completedJobs} done
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {m.serviceIds && m.serviceIds.length > 0 ? `${m.serviceIds.length} skill(s)` : "All services"}
                          </Badge>
                          {(m.leaveDates?.length || 0) > 0 && (
                            <Badge variant="secondary" className="text-[10px]">
                              {m.leaveDates?.length} leave day(s)
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap justify-end gap-2">
                          <Button size="sm" variant="secondary" onClick={() => openScheduleDialog(m)}>
                            <CalendarRange className="h-3.5 w-3.5 mr-1" /> Schedule &amp; Skills
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditing(m);
                              setEditName(m.name);
                              setEditPhone(m.phone || "");
                              setEditRole(m.role || "");
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                          </Button>
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => handleDelete(m.id)}>
                            <Trash2 className="h-3.5 w-3.5 mr-1" /> Remove
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="add">
          <Card className="rounded-2xl border-border/80 shadow-xs max-w-2xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Plus className="h-5 w-5 text-primary" /> Add Team Member
              </CardTitle>
              <CardDescription>
                Create a staff profile and optional login credentials so they can accept assigned jobs.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddStaff} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="st-name">Full Name</Label>
                    <Input id="st-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul Verma" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="st-role">Role / Specialty</Label>
                    <Input id="st-role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Senior Electrician" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="st-email">Email (for login)</Label>
                    <Input id="st-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="rahul@company.in" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="st-phone">Phone</Label>
                    <Input id="st-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="st-pass">Initial Login Password (min 8 chars, optional)</Label>
                  <Input id="st-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Set a password to enable Staff Dashboard login" />
                </div>
                <Button type="submit" disabled={adding}>
                  {adding ? "Adding..." : "Add Staff Member"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="assignments">
          <Card className="rounded-2xl border-border/80 shadow-xs">
            <CardHeader>
              <CardTitle className="text-lg">Staff Assignments</CardTitle>
              <CardDescription>Track booking assignments and staff acceptance status.</CardDescription>
            </CardHeader>
            <CardContent>
              {allAssignments.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center">
                  No staff assignments yet. Assign staff directly from your Bookings tab.
                </p>
              ) : (
                <div className="space-y-3">
                  {allAssignments.map((a) => (
                    <div
                      key={`${a.id}-${a.staffName}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border/70 p-3.5 text-sm"
                    >
                      <div>
                        <p className="font-medium">
                          {a.service.title} <span className="font-mono text-xs text-muted-foreground">({a.bookingNumber})</span>
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Assigned to <strong>{a.staffName}</strong> • {formatDate(a.startDate)} {a.timeSlot || ""}
                          {a.servicePinCode ? ` • PIN ${a.servicePinCode}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">{a.status}</Badge>
                        <Badge
                          variant={a.staffAssignmentStatus === "ACCEPTED" ? "default" : "secondary"}
                          className="text-[10px]"
                        >
                          Staff: {a.staffAssignmentStatus}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(schedTarget)} onOpenChange={(o) => !o && setSchedTarget(null)}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Schedule &amp; Skills — {schedTarget?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-5 text-sm">
            {/* Service Skills */}
            <div className="space-y-2">
              <Label className="font-semibold">Qualified Services (leave unchecked for all services)</Label>
              {providerServices.length === 0 ? (
                <p className="text-xs text-muted-foreground">No services created yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto rounded-lg border p-2.5">
                  {providerServices.map((svc) => {
                    const checked = schedSkills.includes(svc.id);
                    return (
                      <label key={svc.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSchedSkills((prev) =>
                              e.target.checked ? [...prev, svc.id] : prev.filter((id) => id !== svc.id)
                            )
                          }
                        />
                        <span className="truncate">{svc.title}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Weekly Hours */}
            <div className="space-y-2">
              <Label className="font-semibold">Weekly Working Hours</Label>
              <div className="space-y-2">
                {STAFF_DAYS.map((d) => {
                  const row = schedHours[d.key] || { enabled: true, start: "09:00 AM", end: "06:00 PM" };
                  return (
                    <div key={d.key} className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5">
                      <div className="flex items-center gap-2 w-20">
                        <Switch
                          checked={row.enabled}
                          onCheckedChange={(c) =>
                            setSchedHours((prev) => ({ ...prev, [d.key]: { ...row, enabled: c } }))
                          }
                        />
                        <span className="text-xs font-medium">{d.label}</span>
                      </div>
                      {row.enabled ? (
                        <div className="flex items-center gap-1.5">
                          <select
                            value={row.start}
                            onChange={(e) =>
                              setSchedHours((prev) => ({ ...prev, [d.key]: { ...row, start: e.target.value } }))
                            }
                            className="h-8 rounded border border-input bg-background px-2 text-xs"
                          >
                            {STAFF_TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                          <span className="text-xs text-muted-foreground">–</span>
                          <select
                            value={row.end}
                            onChange={(e) =>
                              setSchedHours((prev) => ({ ...prev, [d.key]: { ...row, end: e.target.value } }))
                            }
                            className="h-8 rounded border border-input bg-background px-2 text-xs"
                          >
                            {STAFF_TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Off</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Leave Dates */}
            <div className="space-y-2">
              <Label className="font-semibold">Staff Leave / Unavailable Dates</Label>
              <div className="flex gap-2">
                <Input
                  type="date"
                  value={leaveInput}
                  onChange={(e) => setLeaveInput(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (leaveInput && !schedLeaves.includes(leaveInput)) {
                      setSchedLeaves((prev) => [...prev, leaveInput].sort());
                      setLeaveInput("");
                    }
                  }}
                >
                  Add Leave
                </Button>
              </div>
              {schedLeaves.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {schedLeaves.map((dt) => (
                    <Badge key={dt} variant="secondary" className="gap-1.5 text-xs">
                      {dt}
                      <button
                        type="button"
                        onClick={() => setSchedLeaves((prev) => prev.filter((x) => x !== dt))}
                        className="text-destructive font-bold"
                        aria-label={`Remove leave ${dt}`}
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {schedConflicts.length > 0 && (
              <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 space-y-1.5">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {schedConflicts.length} upcoming assigned booking(s) conflict with this schedule:
                </p>
                {schedConflicts.map((c) => (
                  <p key={c.bookingNumber} className="text-xs text-muted-foreground">
                    • {c.bookingNumber}: {c.reason}
                  </p>
                ))}
                <Button size="sm" onClick={() => saveSchedule(true)} disabled={savingSched}>
                  Confirm Save &amp; Preserve Existing Bookings
                </Button>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setSchedTarget(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => saveSchedule(false)} disabled={savingSched}>
                {savingSched ? "Saving..." : "Save Schedule & Skills"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Staff Member</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input required value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Role / Specialty</Label>
              <Input value={editRole} onChange={(e) => setEditRole(e.target.value)} />
            </div>
            <Button type="submit" disabled={savingEdit} className="w-full">
              {savingEdit ? "Saving..." : "Save Changes"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
