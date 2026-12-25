"use client";

import { useEffect, useState } from "react";
import { User as UserIcon, Users, Plus, Trash2, KeyRound, ShieldCheck, UserX, MapPin } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { SessionsManagerCard } from "@/components/security/sessions-manager-card";
import { SavedAddressesPanel } from "@/components/dashboard/saved-addresses-panel";

interface ProfileUser {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  bio: string | null;
  address?: string | null;
  city: string | null;
  country: string | null;
  businessName: string | null;
  servicePinCodes?: string[];
  isVerifiedProvider?: boolean;
  role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN";
}

export function ProfilePanel({ user }: { user: ProfileUser }) {
  const [firstName, setFirstName] = useState(user.firstName || "");
  const [lastName, setLastName] = useState(user.lastName || "");
  const [phone, setPhone] = useState(user.phone || "");
  const [address, setAddress] = useState(user.address || "");
  const [city, setCity] = useState(user.city || "");
  const [country, setCountry] = useState(user.country || "");
  const [businessName, setBusinessName] = useState(user.businessName || "");
  const [bio, setBio] = useState(user.bio || "");
  const [pinCodes, setPinCodes] = useState<string[]>(user.servicePinCodes || []);
  const [pinInput, setPinInput] = useState("");
  const [savingPins, setSavingPins] = useState(false);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPw, setChangingPw] = useState(false);

  const [verStatus, setVerStatus] = useState<{
    isVerifiedProvider: boolean;
    requests: { id: string; status: string; documentType: string; reviewNotes?: string | null }[];
  } | null>(null);
  const [docType, setDocType] = useState("ID_CARD");
  const [docUrl, setDocUrl] = useState("");
  const [docNotes, setDocNotes] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const [delReason, setDelReason] = useState("");
  const [delRequests, setDelRequests] = useState<{ id: string; status: string; reason: string | null }[]>([]);

  const [staff, setStaff] = useState<{ id: string; name: string; email?: string | null; role: string | null; userId?: string | null }[]>([]);
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState("Technician");

  useEffect(() => {
    if (user.role === "PROVIDER" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") {
      fetch("/api/staff")
        .then((r) => (r.ok ? r.json() : { staff: [] }))
        .then((d) => setStaff(d.staff || []));
    }
    if (user.role === "PROVIDER") {
      fetch("/api/provider/verification")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setVerStatus(d));
    }
    if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      fetch("/api/account/deletion-request")
        .then((r) => (r.ok ? r.json() : { requests: [] }))
        .then((d) => setDelRequests(d.requests || []));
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
          address,
          city,
          country,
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

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setChangingPw(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast.error(d.error || "Password update failed");
        return;
      }
      toast.success("Password updated successfully");
      setCurrentPassword("");
      setNewPassword("");
    } finally {
      setChangingPw(false);
    }
  }

  async function submitVerification(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/provider/verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ documentType: docType, documentUrl: docUrl, notes: docNotes }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Verification submission failed");
      return;
    }
    toast.success("Verification documents submitted for review");
    setDocUrl("");
    setDocNotes("");
    fetch("/api/provider/verification").then((r) => {
      if (r.ok) r.json().then(setVerStatus);
    });
  }

  async function savePinCodes(nextPins: string[]) {
    setSavingPins(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ servicePinCodes: nextPins }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast.error(d.error || "Failed to update PIN codes");
        return;
      }
      setPinCodes(d.user?.servicePinCodes || nextPins);
      toast.success("Service area PIN codes saved");
    } finally {
      setSavingPins(false);
    }
  }

  async function addPinCode(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!/^[1-9][0-9]{5}$/.test(cleaned)) {
      toast.error("Enter a valid 6-digit Indian PIN code (e.g. 400001).");
      return;
    }
    if (pinCodes.includes(cleaned)) {
      toast.error("PIN code already added.");
      return;
    }
    await savePinCodes([...pinCodes, cleaned]);
    setPinInput("");
  }

  async function submitDeletion(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/account/deletion-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: delReason }),
    });
    const d = await res.json();
    if (!res.ok) {
      toast.error(d.error || "Could not submit deletion request");
      return;
    }
    toast.success("Account deletion request submitted");
    setDelReason("");
    setDelRequests((prev) => [d.request, ...prev]);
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="p-phone">Phone</Label>
                <Input id="p-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-city">City</Label>
                <Input id="p-city" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-country">Country</Label>
                <Input id="p-country" value={country} onChange={(e) => setCountry(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="p-addr">Street Address</Label>
              <Input id="p-addr" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="123 High Street" />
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

      {(user.role === "PROVIDER" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && (
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-primary" /> Service Area Indian PIN Codes
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Define the 6-digit Indian postal PIN codes where your services are available. Services with &quot;Inherit Provider PIN Codes&quot; enabled automatically serve these areas.
            </p>
            <form onSubmit={addPinCode} className="flex gap-2 max-w-sm">
              <Input
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                maxLength={6}
                placeholder="e.g. 400001"
              />
              <Button type="submit" disabled={savingPins}>
                <Plus className="h-4 w-4 mr-1" /> Add PIN
              </Button>
            </form>
            {pinCodes.length === 0 ? (
              <p className="text-xs text-muted-foreground">No PIN code restrictions configured yet (all locations accepted).</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {pinCodes.map((pin) => (
                  <Badge key={pin} variant="secondary" className="gap-1.5 px-3 py-1">
                    {pin}
                    <button
                      type="button"
                      onClick={() => savePinCodes(pinCodes.filter((p) => p !== pin))}
                      aria-label={`Remove PIN ${pin}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      ×
                    </button>
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {(user.role === "PROVIDER" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && (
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

      <SavedAddressesPanel />

      {user.role === "PROVIDER" && (
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" /> Provider Verification
            </CardTitle>
            <Badge variant={verStatus?.isVerifiedProvider ? "default" : "secondary"}>
              {verStatus?.isVerifiedProvider ? "Verified Pro" : "Unverified"}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4 max-w-2xl">
            {verStatus?.requests?.[0] && (
              <div className="rounded-lg border p-3 bg-muted/30 space-y-1 text-xs">
                <p className="text-muted-foreground">
                  Latest submission ({verStatus.requests[0].documentType}):{" "}
                  <strong className="text-foreground">
                    {verStatus.requests[0].status.replaceAll("_", " ")}
                  </strong>
                </p>
                {verStatus.requests[0].reviewNotes && (
                  <p className="text-amber-600 dark:text-amber-400">
                    Reviewer feedback: {verStatus.requests[0].reviewNotes}
                  </p>
                )}
              </div>
            )}
            {!verStatus?.isVerifiedProvider && (
              <form onSubmit={submitVerification} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="ID_CARD">Government ID</option>
                    <option value="PASSPORT">Passport</option>
                    <option value="BUSINESS_LICENSE">Business License</option>
                    <option value="INSURANCE">Liability Insurance</option>
                  </select>
                  <Input
                    required
                    placeholder="Upload below or paste document URL"
                    value={docUrl}
                    onChange={(e) => setDocUrl(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
                    {uploadingDoc ? "Uploading..." : "Upload Private KYC File (PDF/JPG/PNG)"}
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      className="hidden"
                      disabled={uploadingDoc}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingDoc(true);
                        try {
                          const fd = new FormData();
                          fd.append("folder", "verifications");
                          fd.append("file", file);
                          const up = await fetch("/api/upload", { method: "POST", body: fd });
                          const ud = await up.json();
                          if (!up.ok) {
                            toast.error(ud.error || "Upload failed");
                          } else {
                            setDocUrl(ud.file.url);
                            toast.success("Private verification file uploaded");
                          }
                        } finally {
                          setUploadingDoc(false);
                        }
                      }}
                    />
                  </label>
                </div>
                <Input
                  placeholder="Notes for reviewer (optional)"
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                />
                <Button type="submit" size="sm" disabled={uploadingDoc}>Submit Verification</Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="rounded-2xl border-border/80 shadow-xs">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" /> Change Password
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={changePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl">
            <Input
              type="password"
              required
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <Input
              type="password"
              required
              minLength={8}
              placeholder="New password (min 8)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Button type="submit" disabled={changingPw}>
              {changingPw ? "Updating..." : "Update Password"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <SessionsManagerCard />

      {user.role !== "ADMIN" && user.role !== "SUPER_ADMIN" && (
        <Card className="rounded-2xl border-border/80 shadow-xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <UserX className="h-5 w-5" /> Request Account Deletion
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 max-w-2xl">
            {delRequests.some((r) => r.status === "PENDING") ? (
              <p className="text-xs text-muted-foreground">
                Your account deletion request is currently <strong>PENDING</strong> admin review.
              </p>
            ) : (
              <form onSubmit={submitDeletion} className="flex flex-col sm:flex-row gap-3">
                <Input
                  required
                  minLength={5}
                  placeholder="Reason for closing your account..."
                  value={delReason}
                  onChange={(e) => setDelReason(e.target.value)}
                />
                <Button type="submit" variant="destructive" size="sm" className="shrink-0">
                  Submit Deletion Request
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
