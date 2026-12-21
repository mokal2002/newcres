"use client";

import { useEffect, useState } from "react";
import { User as UserIcon, Users, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

interface ProfileUser {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  bio: string | null;
  city: string | null;
  country: string | null;
  businessName: string | null;
  role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN";
}

export function ProfilePanel({ user }: { user: ProfileUser }) {
  const [firstName, setFirstName] = useState(user.firstName || "");
  const [lastName, setLastName] = useState(user.lastName || "");
  const [phone, setPhone] = useState(user.phone || "");
  const [city, setCity] = useState(user.city || "");
  const [businessName, setBusinessName] = useState(user.businessName || "");
  const [bio, setBio] = useState(user.bio || "");
  const [saving, setSaving] = useState(false);

  const [staff, setStaff] = useState<{ id: string; name: string; email?: string | null; role: string | null; userId?: string | null }[]>([]);
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState("Technician");

  useEffect(() => {
    if (user.role === "PROVIDER" || user.role === "ADMIN") {
      fetch("/api/staff")
        .then((r) => (r.ok ? r.json() : { staff: [] }))
        .then((d) => setStaff(d.staff || []));
    }
  }, [user.role]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName,
          phone,
          city,
          businessName: user.role === "PROVIDER" ? businessName : undefined,
          bio,
        }),
      });
      if (!res.ok) {
        toast.error("Failed to save profile");
        return;
      }
      toast.success("Profile updated!");
    } finally {
      setSaving(false);
    }
  }

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffName.trim()) return;
    const res = await fetch("/api/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: staffName,
        email: staffEmail || undefined,
        password: staffPassword || undefined,
        role: staffRole,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      setStaff((prev) => [d.member, ...prev]);
      setStaffName("");
      setStaffEmail("");
      setStaffPassword("");
      toast.success(staffEmail && staffPassword ? "Staff account created with login access" : "Staff member added");
    } else {
      toast.error(d.error || "Could not add staff");
    }
  }

  async function removeStaff(id: string) {
    const res = await fetch(`/api/staff?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      setStaff((prev) => prev.filter((s) => s.id !== id));
      toast.success("Staff member removed");
    }
  }

  return (
    <div className="space-y-6">
      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserIcon className="h-5 w-5 text-primary" /> Profile Settings
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="space-y-4 max-w-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="p-fn">First Name</Label>
                <Input id="p-fn" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-ln">Last Name</Label>
                <Input id="p-ln" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
            </div>

            {user.role === "PROVIDER" && (
              <div className="space-y-1.5">
                <Label htmlFor="p-biz">Business Name</Label>
                <Input
                  id="p-biz"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="p-phone">Phone</Label>
                <Input id="p-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-city">City</Label>
                <Input id="p-city" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="p-bio">Bio</Label>
              <Textarea id="p-bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} />
            </div>

            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {(user.role === "PROVIDER" || user.role === "ADMIN") && (
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" /> Staff Management
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={addStaff} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <Input
                placeholder="Staff name *"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
              />
              <Input
                placeholder="Role (e.g. Electrician)"
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value)}
              />
              <Input
                type="email"
                placeholder="Login email (optional)"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
              />
              <Input
                type="password"
                minLength={8}
                placeholder="Password (min 8)"
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
              />
              <Button type="submit" className="gap-1.5">
                <Plus className="h-4 w-4" /> Add Staff
              </Button>
            </form>

            <div className="space-y-2">
              {staff.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-lg border px-4 py-2.5"
                >
                  <div>
                    <p className="font-medium text-sm">{m.name}</p>
                    <p className="text-xs text-muted-foreground">{m.role}</p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => removeStaff(m.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
