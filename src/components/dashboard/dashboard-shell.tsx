"use client";

import { useSearchParams } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BookingsPanel } from "./bookings-panel";
import { ServicesPanel } from "./services-panel";
import { WalletPanel } from "./wallet-panel";
import { MessagesPanel } from "./messages-panel";
import { AdminPanel } from "./admin-panel";
import { ProfilePanel } from "./profile-panel";
import { NotificationsPanel } from "./notifications-panel";
import { FavoritesPanel } from "./favorites-panel";
import { Badge } from "@/components/ui/badge";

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
  role: "CUSTOMER" | "PROVIDER" | "STAFF" | "ADMIN" | "SUPER_ADMIN";
}

export function DashboardShell({ user }: { user: DashboardUser }) {
  const searchParams = useSearchParams();
  const isAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const defaultTab =
    searchParams.get("tab") || (isAdmin ? "admin" : "bookings");

  return (
    <div className="container mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Welcome, {user.name}
            </h1>
            <Badge variant="secondary">
              {user.role}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your {user.role === "PROVIDER" ? "Crescent services, bookings, and wallet" : isAdmin ? "Crescent marketplace platform" : "Crescent bookings, messages, and profile"}
          </p>
        </div>
      </div>

      <Tabs defaultValue={defaultTab} className="space-y-6">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-muted/60 p-1">
          {isAdmin && <TabsTrigger value="admin">Admin Overview</TabsTrigger>}
          <TabsTrigger value="bookings">Bookings</TabsTrigger>
          {(user.role === "PROVIDER" || isAdmin) && (
            <TabsTrigger value="services">Services</TabsTrigger>
          )}
          {(user.role === "PROVIDER" || isAdmin) && (
            <TabsTrigger value="wallet">Wallet &amp; Payouts</TabsTrigger>
          )}
          <TabsTrigger value="messages">Messages</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
          <TabsTrigger value="favorites">Favorites</TabsTrigger>
          <TabsTrigger value="profile">Profile &amp; Settings</TabsTrigger>
        </TabsList>

        {isAdmin && (
          <TabsContent value="admin">
            <AdminPanel />
          </TabsContent>
        )}

        <TabsContent value="bookings">
          <BookingsPanel role={user.role} />
        </TabsContent>

        {(user.role === "PROVIDER" || isAdmin) && (
          <TabsContent value="services">
            <ServicesPanel userId={user.id} role={user.role} />
          </TabsContent>
        )}

        {(user.role === "PROVIDER" || isAdmin) && (
          <TabsContent value="wallet">
            <WalletPanel role={user.role} />
          </TabsContent>
        )}

        <TabsContent value="messages">
          <MessagesPanel currentUserId={user.id} />
        </TabsContent>

        <TabsContent value="notifications">
          <NotificationsPanel />
        </TabsContent>

        <TabsContent value="favorites">
          <FavoritesPanel />
        </TabsContent>

        <TabsContent value="profile">
          <ProfilePanel user={user} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
