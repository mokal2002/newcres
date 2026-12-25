"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  LayoutDashboard,
  CalendarCheck,
  Briefcase,
  Wallet,
  MessageSquare,
  Bell,
  Heart,
  Settings,
  ExternalLink,
  ShieldCheck,
  Users,
  Clock,
  CalendarDays,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BookingsPanel } from "./bookings-panel";
import { ServicesPanel } from "./services-panel";
import { StaffPanel } from "./staff-panel";
import { AvailabilityPanel } from "./availability-panel";
import { ProviderCalendarPanel } from "./provider-calendar-panel";
import { WalletPanel } from "./wallet-panel";
import { MessagesPanel } from "./messages-panel";
import { AdminPanel } from "./admin-panel";
import { ProfilePanel } from "./profile-panel";
import { ProviderOnboardingChecklist } from "./provider-onboarding-checklist";
import { NotificationsPanel } from "./notifications-panel";
import { FavoritesPanel } from "./favorites-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface DashboardUser {
  id: string;
  name: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  bio: string | null;
  city: string | null;
  country: string | null;
  businessName: string | null;
  servicePinCodes?: string[];
  role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN";
}

const triggerClass =
  "shrink-0 lg:w-full lg:justify-start gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground data-[state=active]:!bg-primary data-[state=active]:!text-primary-foreground data-[state=active]:shadow-xs transition-none";

export function DashboardShell({ user }: { user: DashboardUser }) {
  const searchParams = useSearchParams();
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const defaultTab =
    searchParams.get("tab") || (isAdmin ? "admin" : "bookings");

  return (
    <div className="container mx-auto px-4 py-8">
      <Tabs defaultValue={defaultTab} orientation="vertical" className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Super Admin-style Vertical Sidebar */}
        <aside className="w-full lg:w-64 shrink-0 rounded-2xl border border-border/80 bg-card shadow-xs overflow-hidden lg:sticky lg:top-24">
          <div className="p-4 border-b border-border/80 bg-muted/30">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-pink-600 via-purple-600 to-blue-600 text-white font-bold text-sm shadow-xs shrink-0">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm truncate">{user.name}</p>
                <p className="text-xs text-muted-foreground truncate">{user.email}</p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <Badge variant="secondary" className="text-[10px]">
                {user.role}
              </Badge>
              <span className="text-[11px] text-muted-foreground">Workspace</span>
            </div>
          </div>

          <TabsList className="flex flex-row lg:flex-col overflow-x-auto lg:overflow-visible h-auto w-full bg-transparent p-2.5 gap-1 justify-start">
            {isAdmin && (
              <TabsTrigger value="admin" className={triggerClass}>
                <LayoutDashboard className="h-4 w-4 shrink-0" />
                <span>Admin Overview</span>
              </TabsTrigger>
            )}
            <TabsTrigger value="bookings" className={triggerClass}>
              <CalendarCheck className="h-4 w-4 shrink-0" />
              <span>Bookings</span>
            </TabsTrigger>
            {(user.role === "PROVIDER" || isAdmin) && (
              <TabsTrigger value="services" className={triggerClass}>
                <Briefcase className="h-4 w-4 shrink-0" />
                <span>Services</span>
              </TabsTrigger>
            )}
            {user.role === "PROVIDER" && (
              <>
                <TabsTrigger value="calendar" className={triggerClass}>
                  <CalendarDays className="h-4 w-4 shrink-0" />
                  <span>Scheduling Calendar</span>
                </TabsTrigger>
                <TabsTrigger value="availability" className={triggerClass}>
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>Availability &amp; Hours</span>
                </TabsTrigger>
                <TabsTrigger value="staff" className={triggerClass}>
                  <Users className="h-4 w-4 shrink-0" />
                  <span>Staff Management</span>
                </TabsTrigger>
              </>
            )}
            {(user.role === "PROVIDER" || isAdmin) && (
              <TabsTrigger value="wallet" className={triggerClass}>
                <Wallet className="h-4 w-4 shrink-0" />
                <span>Wallet &amp; Payouts</span>
              </TabsTrigger>
            )}
            <TabsTrigger value="messages" className={triggerClass}>
              <MessageSquare className="h-4 w-4 shrink-0" />
              <span>Messages</span>
            </TabsTrigger>
            <TabsTrigger value="notifications" className={triggerClass}>
              <Bell className="h-4 w-4 shrink-0" />
              <span>Notifications</span>
            </TabsTrigger>
            <TabsTrigger value="favorites" className={triggerClass}>
              <Heart className="h-4 w-4 shrink-0" />
              <span>Favorites</span>
            </TabsTrigger>
            <TabsTrigger value="profile" className={triggerClass}>
              <Settings className="h-4 w-4 shrink-0" />
              <span>Profile &amp; Settings</span>
            </TabsTrigger>
          </TabsList>

          <div className="hidden lg:block p-3 border-t border-border/80 space-y-2">
            {isAdmin && (
              <Button variant="secondary" size="sm" asChild className="w-full justify-start gap-2">
                <Link href="/admin">
                  <ShieldCheck className="h-4 w-4" /> Super Admin Panel
                </Link>
              </Button>
            )}
            <Button variant="outline" size="sm" asChild className="w-full justify-start gap-2">
              <Link href="/">
                <ExternalLink className="h-3.5 w-3.5" /> View Marketplace
              </Link>
            </Button>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Welcome, {user.name}
              </h1>
              <p className="text-sm text-muted-foreground mt-0.5">
                Manage your{" "}
                {user.role === "PROVIDER"
                  ? "Crescent services, bookings, and wallet"
                  : isAdmin
                  ? "Crescent marketplace platform"
                  : "Crescent bookings, messages, and profile"}
              </p>
            </div>
          </div>

          {user.role === "PROVIDER" && <ProviderOnboardingChecklist user={user} />}

          {isAdmin && (
            <TabsContent value="admin" className="mt-0">
              <AdminPanel />
            </TabsContent>
          )}

          <TabsContent value="bookings" className="mt-0">
            <BookingsPanel role={user.role} />
          </TabsContent>

          {(user.role === "PROVIDER" || isAdmin) && (
            <TabsContent value="services" className="mt-0">
              <ServicesPanel userId={user.id} role={user.role} />
            </TabsContent>
          )}

          {user.role === "PROVIDER" && (
            <>
              <TabsContent value="calendar" className="mt-0">
                <ProviderCalendarPanel />
              </TabsContent>
              <TabsContent value="availability" className="mt-0">
                <AvailabilityPanel />
              </TabsContent>
              <TabsContent value="staff" className="mt-0">
                <StaffPanel />
              </TabsContent>
            </>
          )}

          {(user.role === "PROVIDER" || isAdmin) && (
            <TabsContent value="wallet" className="mt-0">
              <WalletPanel role={user.role} />
            </TabsContent>
          )}

          <TabsContent value="messages" className="mt-0">
            <MessagesPanel currentUserId={user.id} />
          </TabsContent>

          <TabsContent value="notifications" className="mt-0">
            <NotificationsPanel />
          </TabsContent>

          <TabsContent value="favorites" className="mt-0">
            <FavoritesPanel />
          </TabsContent>

          <TabsContent value="profile" className="mt-0">
            <ProfilePanel user={user} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
