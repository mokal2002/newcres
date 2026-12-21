"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  LayoutDashboard,
  Store,
  CalendarCheck,
  Users,
  Wallet,
  Crown,
  FileText,
  Megaphone,
  MessageSquare,
  Globe,
  Settings,
  ChevronDown,
  ChevronRight,
  Search,
  Menu,
  Moon,
  Sun,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { ADMIN_NAV_GROUPS, type AdminNavGroup } from "./admin-nav-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const iconMap: Record<AdminNavGroup["iconName"], React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Store,
  CalendarCheck,
  Users,
  Wallet,
  Crown,
  FileText,
  Megaphone,
  MessageSquare,
  Globe,
  Settings,
};

function SidebarContent({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  const initialOpen = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const g of ADMIN_NAV_GROUPS) {
      map[g.id] = g.items.some(
        (item) => pathname === item.href || (item.href !== "/admin" && pathname.startsWith(item.href))
      );
    }
    if (!Object.values(map).some(Boolean)) {
      map["overview"] = true;
    }
    return map;
  }, [pathname]);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(initialOpen);

  function toggleGroup(id: string) {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-4 border-b border-border/80 flex items-center justify-between">
        <Link href="/admin" className="flex items-center gap-2.5" onClick={onNavigate}>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <span className="font-bold tracking-tight text-base block leading-none">Crescent</span>
            <span className="text-[11px] text-muted-foreground font-medium">Super Admin</span>
          </div>
        </Link>
        <Badge variant="secondary" className="text-[10px]">
          ADMIN
        </Badge>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
        {ADMIN_NAV_GROUPS.map((group) => {
          const Icon = iconMap[group.iconName];
          const isOpen = Boolean(openGroups[group.id]);
          const hasActive = group.items.some(
            (item) =>
              pathname === item.href || (item.href !== "/admin" && pathname.startsWith(item.href))
          );

          return (
            <div key={group.id} className="space-y-1">
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                className={cn(
                  "w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors",
                  hasActive
                    ? "bg-secondary/80 text-secondary-foreground"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  {group.label}
                </span>
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>

              {isOpen && (
                <div className="pl-5 space-y-0.5">
                  {group.items.map((item) => {
                    const active =
                      pathname === item.href ||
                      (item.href !== "/admin" && pathname.startsWith(item.href));
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={onNavigate}
                        className={cn(
                          "block px-3 py-1.5 rounded-lg text-xs transition-colors",
                          active
                            ? "bg-primary text-primary-foreground font-medium shadow-xs"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        )}
                      >
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="p-3 border-t border-border/80 space-y-1.5">
        <Button variant="outline" size="sm" asChild className="w-full justify-start gap-2">
          <Link href="/" onClick={onNavigate}>
            <ExternalLink className="h-3.5 w-3.5" /> View Marketplace
          </Link>
        </Button>
      </div>
    </div>
  );
}

export function AdminShell({
  user,
  children,
}: {
  user: { id: string; name: string; email: string; role: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState("");

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const matches: { label: string; group: string; href: string }[] = [];
    for (const g of ADMIN_NAV_GROUPS) {
      for (const item of g.items) {
        if (
          item.label.toLowerCase().includes(q) ||
          g.label.toLowerCase().includes(q) ||
          (item.keywords && item.keywords.includes(q))
        ) {
          matches.push({ label: item.label, group: g.label, href: item.href });
        }
      }
    }
    return matches.slice(0, 8);
  }, [query]);

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-border/80 bg-card sticky top-0 h-screen">
        <SidebarContent pathname={pathname} />
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 border-b border-border/80 bg-card/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="lg:hidden shrink-0">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="p-0 w-72">
                <SidebarContent pathname={pathname} onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>

            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to module (e.g. refunds, coupons, users)..."
                className="pl-9 h-9 rounded-full bg-muted/50"
              />
              {searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-11 z-50 rounded-xl border border-border bg-card shadow-lg p-1.5 space-y-0.5">
                  {searchResults.map((res) => (
                    <button
                      key={res.href}
                      type="button"
                      onClick={() => {
                        setQuery("");
                        router.push(res.href);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs hover:bg-muted flex items-center justify-between"
                    >
                      <span className="font-medium">{res.label}</span>
                      <span className="text-[11px] text-muted-foreground">{res.group}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Toggle theme"
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>
            <Button variant="outline" size="sm" asChild className="hidden sm:inline-flex">
              <Link href="/dashboard">User Dashboard</Link>
            </Button>
            <div className="hidden md:flex flex-col text-right pl-2 border-l border-border/80">
              <span className="text-xs font-semibold leading-tight">{user.name}</span>
              <span className="text-[11px] text-muted-foreground leading-tight">{user.email}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {children}
        </main>
      </div>
    </div>
  );
}
