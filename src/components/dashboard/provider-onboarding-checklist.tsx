"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, ArrowRight, ClipboardCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
  href: string;
}

export function ProviderOnboardingChecklist({
  user,
}: {
  user: {
    businessName: string | null;
    phone: string | null;
    city: string | null;
    servicePinCodes?: string[];
  };
}) {
  const [items, setItems] = useState<ChecklistItem[] | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/provider/verification").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/services?scope=provider").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/provider/availability").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/staff").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([ver, svcs, avail, stf]) => {
        if (!active) return;
        const serviceCount = Array.isArray(svcs?.services) ? svcs.services.length : 0;
        const hasWorkingHours = Boolean(
          avail?.workingHours && Object.keys(avail.workingHours).length > 0
        );
        const hasStaff = Array.isArray(stf?.staff) && stf.staff.length > 0;
        const verSubmitted = Boolean(ver?.isVerifiedProvider || ver?.requests?.length > 0);
        const verApproved = Boolean(ver?.isVerifiedProvider);

        setItems([
          {
            id: "profile",
            label: "Complete business profile & contact phone",
            done: Boolean(user.businessName && user.phone && user.city),
            href: "/dashboard?tab=profile",
          },
          {
            id: "pins",
            label: "Set supported Indian service PIN codes",
            done: Boolean(user.servicePinCodes && user.servicePinCodes.length > 0),
            href: "/dashboard?tab=profile",
          },
          {
            id: "verification",
            label: verApproved
              ? "Business verification approved"
              : verSubmitted
              ? "Verification submitted (awaiting admin review)"
              : "Submit private KYC / business verification",
            done: verApproved,
            href: "/dashboard?tab=profile",
          },
          {
            id: "service",
            label: "Create & publish your first service with pricing",
            done: serviceCount > 0,
            href: "/dashboard?tab=services",
          },
          {
            id: "availability",
            label: "Configure weekly availability & working hours",
            done: hasWorkingHours,
            href: "/dashboard?tab=availability",
          },
          {
            id: "staff",
            label: "Add staff members (optional for solo pros)",
            done: hasStaff,
            href: "/dashboard?tab=staff",
          },
        ]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.businessName, user.city, user.phone, user.servicePinCodes]);

  if (!items) return null;
  const completedCount = items.filter((i) => i.done).length;
  if (completedCount === items.length) return null;

  return (
    <Card className="rounded-2xl border-primary/20 bg-primary/5 shadow-xs">
      <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-primary" /> Provider Onboarding Checklist
        </CardTitle>
        <Badge variant="secondary">
          {completedCount} / {items.length} Complete
        </Badge>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/80 px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                ) : (
                  <Circle className="h-4 w-4 text-muted-foreground shrink-0" />
                )}
                <span className={item.done ? "line-through text-muted-foreground truncate" : "font-medium truncate"}>
                  {item.label}
                </span>
              </div>
              {!item.done && (
                <Button size="sm" variant="ghost" asChild className="h-6 px-2 shrink-0">
                  <Link href={item.href}>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
