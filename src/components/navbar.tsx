"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  Menu,
  LogOut,
  LayoutDashboard,
  User as UserIcon,
  Briefcase,
  LayoutGrid,
  ChevronDown,
  Lock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/theme-toggle";
import { toast } from "sonner";

export interface NavUser {
  id: string;
  name: string;
  email: string;
  role: "CUSTOMER" | "PROVIDER" | "ADMIN";
  avatarUrl?: string | null;
}

const navLinks = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About Us" },
  { href: "/services", label: "Services" },
  { href: "/providers", label: "Providers" },
  { href: "/faq", label: "FAQ" },
  { href: "/contact", label: "Contact Us" },
];

const quickCategories = [
  { slug: "appliance", name: "Appliance" },
  { slug: "car-wash", name: "Car Wash" },
  { slug: "carpentry", name: "Carpentry" },
  { slug: "cleaning", name: "Cleaning" },
  { slug: "electrical", name: "Electrical" },
  { slug: "plumbing", name: "Plumbing" },
];

export function Navbar({ user }: { user: NavUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    toast.success("Signed out successfully");
    router.push("/");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur-md">
      <div className="container mx-auto flex h-18 items-center justify-between px-4 gap-4">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center shrink-0">
            <img
              src="/images/logo.svg"
              alt="TruelySell"
              className="h-8 w-auto dark:hidden"
            />
            <img
              src="/images/logo-white.svg"
              alt="TruelySell"
              className="h-8 w-auto hidden dark:block"
            />
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="secondary"
                size="sm"
                className="hidden lg:inline-flex items-center gap-1.5 rounded-lg bg-muted/80 hover:bg-muted text-xs font-medium px-3 h-9"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Categories
                <ChevronDown className="h-3.5 w-3.5 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              {quickCategories.map((cat) => (
                <DropdownMenuItem key={cat.slug} asChild>
                  <Link href={`/categories/${cat.slug}`} className="cursor-pointer">
                    {cat.name}
                  </Link>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/categories" className="cursor-pointer font-medium text-primary">
                  View All Categories
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <nav className="hidden md:flex items-center gap-1 lg:gap-2">
          {navLinks.map((link) => {
            const active =
              link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`relative px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "text-[#FD2692]"
                    : "text-foreground/80 hover:text-[#FD2692]"
                }`}
              >
                {link.label}
                {active && (
                  <span className="absolute bottom-0 left-3 right-3 h-0.5 rounded-full bg-[#FD2692]" />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <ThemeToggle />

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="relative h-9 gap-2 rounded-full pl-2 pr-3">
                  <Avatar className="h-7 w-7">
                    <AvatarImage src={user.avatarUrl || undefined} alt={user.name} />
                    <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                      {user.name.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden sm:inline text-sm font-medium">{user.name}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium leading-none">{user.name}</p>
                    <p className="text-xs leading-none text-muted-foreground">{user.email}</p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/dashboard" className="cursor-pointer">
                    <LayoutDashboard className="mr-2 h-4 w-4" />
                    Dashboard ({user.role.toLowerCase()})
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard?tab=profile" className="cursor-pointer">
                    <UserIcon className="mr-2 h-4 w-4" />
                    Profile Settings
                  </Link>
                </DropdownMenuItem>
                {user.role === "PROVIDER" && (
                  <DropdownMenuItem asChild>
                    <Link href="/dashboard?tab=services" className="cursor-pointer">
                      <Briefcase className="mr-2 h-4 w-4" />
                      My Services
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-destructive focus:text-destructive cursor-pointer"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <Button variant="secondary" asChild className="gap-1.5 rounded-lg bg-muted hover:bg-muted/80">
                <Link href="/login">
                  <Lock className="h-3.5 w-3.5" />
                  Sign In
                </Link>
              </Button>
              <Button
                asChild
                className="gap-1.5 rounded-lg bg-gradient-to-r from-[#FD2692] to-[#4F46E5] text-white hover:opacity-95 shadow-sm"
              >
                <Link href="/register">
                  <UserIcon className="h-3.5 w-3.5" />
                  Join Us
                </Link>
              </Button>
            </div>
          )}

          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Open menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72">
              <SheetTitle className="text-left font-bold text-lg mb-4">
                Truely<span className="text-[#FD2692]">Sell</span>
              </SheetTitle>
              <div className="flex flex-col gap-2">
                {navLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setOpen(false)}
                    className="px-3 py-2 rounded-lg text-sm font-medium hover:bg-muted"
                  >
                    {link.label}
                  </Link>
                ))}
                {!user && (
                  <div className="mt-4 flex flex-col gap-2 border-t pt-4">
                    <Button variant="outline" asChild onClick={() => setOpen(false)}>
                      <Link href="/login">Sign In</Link>
                    </Button>
                    <Button asChild onClick={() => setOpen(false)}>
                      <Link href="/register">Join Us</Link>
                    </Button>
                  </div>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
