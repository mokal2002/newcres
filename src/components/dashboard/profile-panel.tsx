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

  const [staff, setStaff] = useState<{ id: string; name: string; role: string | null }[]>([]);
  const [staffName, setStaffName] = useState("");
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
      body: JSON.stringify({ name: staffName, role: staffRole }),
    });
    if (res.ok) {
      const d = await res.json();
      setStaff((prev) => [d.member, ...prev]);
      setStaffName("");
      toast.success("Staff member added");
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
      <Card>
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
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" /> Staff Management
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={addStaff} className="flex flex-wrap gap-3">
              <Input
                placeholder="Staff member name"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                className="max-w-xs"
              />
              <Input
                placeholder="Role (e.g. Senior Electrician)"
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value)}
                className="max-w-xs"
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
