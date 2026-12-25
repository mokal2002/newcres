"use client";

import { useEffect, useState } from "react";
import { MapPin, Plus, Pencil, Trash2, Star, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyStateCard } from "@/components/cards/empty-state-card";
import { formatCustomerAddress } from "@/lib/address";
import { toast } from "sonner";

export interface SavedAddressItem {
  id: string;
  label: string;
  recipientName: string | null;
  phone: string | null;
  houseNumber: string;
  building: string | null;
  street: string;
  landmark: string | null;
  city: string;
  state: string;
  country: string;
  pinCode: string;
  instructions: string | null;
  isDefault: boolean;
}

const EMPTY_FORM = {
  label: "Home",
  recipientName: "",
  phone: "",
  houseNumber: "",
  building: "",
  street: "",
  landmark: "",
  city: "",
  state: "",
  country: "India",
  pinCode: "",
  instructions: "",
  isDefault: false,
};

function AddressFormBody({
  initial,
  onClose,
  onSaved,
}: {
  initial?: SavedAddressItem | null;
  onClose: () => void;
  onSaved: (address: SavedAddressItem) => void;
}) {
  const [form, setForm] = useState(() =>
    initial
      ? {
          label: initial.label || "Home",
          recipientName: initial.recipientName || "",
          phone: initial.phone || "",
          houseNumber: initial.houseNumber || "",
          building: initial.building || "",
          street: initial.street || "",
          landmark: initial.landmark || "",
          city: initial.city || "",
          state: initial.state || "",
          country: initial.country || "India",
          pinCode: initial.pinCode || "",
          instructions: initial.instructions || "",
          isDefault: initial.isDefault,
        }
      : EMPTY_FORM
  );
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const url = initial ? `/api/addresses/${initial.id}` : "/api/addresses";
      const method = initial ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not save address");
        return;
      }
      toast.success(initial ? "Address updated" : "Address saved");
      onSaved(data.address);
      onClose();
    } catch {
      toast.error("Failed to save address");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="addr-label">Label *</Label>
              <select
                id="addr-label"
                value={["Home", "Work", "Other"].includes(form.label) ? form.label : "Other"}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="Home">Home</option>
                <option value="Work">Work</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="addr-pin">Indian PIN Code *</Label>
              <Input
                id="addr-pin"
                required
                maxLength={6}
                pattern="^[1-9][0-9]{5}$"
                placeholder="e.g. 400001"
                value={form.pinCode}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="addr-recipient">Recipient Name</Label>
              <Input
                id="addr-recipient"
                placeholder="Contact person"
                value={form.recipientName}
                onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="addr-phone">Contact Phone</Label>
              <Input
                id="addr-phone"
                placeholder="+91 9876543210"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="addr-house">House / Flat No. *</Label>
              <Input
                id="addr-house"
                required
                placeholder="Flat 402"
                value={form.houseNumber}
                onChange={(e) => setForm({ ...form, houseNumber: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="addr-building">Building / Society</Label>
              <Input
                id="addr-building"
                placeholder="Sea View Towers"
                value={form.building}
                onChange={(e) => setForm({ ...form, building: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="addr-street">Street / Locality *</Label>
              <Input
                id="addr-street"
                required
                placeholder="Marine Drive"
                value={form.street}
                onChange={(e) => setForm({ ...form, street: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="addr-landmark">Landmark</Label>
              <Input
                id="addr-landmark"
                placeholder="Near Air India Building"
                value={form.landmark}
                onChange={(e) => setForm({ ...form, landmark: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label htmlFor="addr-city">City *</Label>
              <Input
                id="addr-city"
                required
                placeholder="Mumbai"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="addr-state">State *</Label>
              <Input
                id="addr-state"
                required
                placeholder="Maharashtra"
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="addr-country">Country</Label>
              <Input
                id="addr-country"
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="addr-instructions">Delivery / Access Instructions</Label>
            <Textarea
              id="addr-instructions"
              rows={2}
              placeholder="Gate code, parking notes, etc."
              value={form.instructions}
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
            />
          </div>

          <label className="flex items-center gap-2 text-sm cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              className="rounded border-input"
            />
            <span>Set as default service address</span>
          </label>

          <Button type="submit" disabled={saving} className="w-full">
            {saving ? "Saving..." : initial ? "Update Address" : "Save Address"}
          </Button>
        </form>
  );
}

export function AddressFormDialog({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: SavedAddressItem | null;
  onSaved: (address: SavedAddressItem) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit Saved Address" : "Add New Address"}</DialogTitle>
        </DialogHeader>
        {open && (
          <AddressFormBody
            key={initial?.id || "new"}
            initial={initial}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SavedAddressesPanel() {
  const [addresses, setAddresses] = useState<SavedAddressItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SavedAddressItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedAddressItem | null>(null);

  async function loadAddresses() {
    setLoading(true);
    try {
      const res = await fetch("/api/addresses");
      const data = await res.json();
      setAddresses(data.addresses || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/addresses")
      .then((res) => res.json())
      .then((data) => {
        if (active) setAddresses(data.addresses || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function setDefault(id: string) {
    const res = await fetch(`/api/addresses/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDefault: true }),
    });
    if (res.ok) {
      toast.success("Default address updated");
      void loadAddresses();
    } else {
      toast.error("Could not update default address");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/addresses/${deleteTarget.id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Address deleted");
      setDeleteTarget(null);
      void loadAddresses();
    } else {
      toast.error("Could not delete address");
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <MapPin className="h-5 w-5 text-primary" /> Saved Addresses
        </CardTitle>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
          className="gap-1.5"
        >
          <Plus className="h-4 w-4" /> Add Address
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading saved addresses...</p>
        ) : addresses.length === 0 ? (
          <EmptyStateCard
            icon={<MapPin className="h-6 w-6" />}
            title="No saved addresses yet"
            description="Save your Home or Work addresses for faster booking and PIN code validation."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {addresses.map((addr) => (
              <div
                key={addr.id}
                className={`rounded-xl border p-4 space-y-2 transition-colors ${
                  addr.isDefault ? "border-primary/50 bg-primary/5" : "border-border/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{addr.label}</span>
                    {addr.isDefault && (
                      <Badge variant="secondary" className="gap-1 text-[10px]">
                        <CheckCircle2 className="h-3 w-3 text-primary" /> Default
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {!addr.isDefault && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Set as default"
                        onClick={() => setDefault(addr.id)}
                        className="h-7 px-2 text-xs gap-1"
                      >
                        <Star className="h-3.5 w-3.5" /> Default
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${addr.label} address`}
                      onClick={() => {
                        setEditing(addr);
                        setDialogOpen(true);
                      }}
                      className="h-7 w-7"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${addr.label} address`}
                      onClick={() => setDeleteTarget(addr)}
                      className="h-7 w-7 text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                {(addr.recipientName || addr.phone) && (
                  <p className="text-xs font-medium text-foreground">
                    {[addr.recipientName, addr.phone].filter(Boolean).join(" • ")}
                  </p>
                )}
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {formatCustomerAddress(addr)}
                </p>
                {addr.instructions && (
                  <p className="text-[11px] text-muted-foreground italic">
                    Note: {addr.instructions}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        <AddressFormDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          initial={editing}
          onSaved={() => void loadAddresses()}
        />

        <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete {deleteTarget?.label} Address?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Existing bookings will keep their original address snapshot. This only removes the saved address from your address book.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={confirmDelete}>
                Delete Address
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
