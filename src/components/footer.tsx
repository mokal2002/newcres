import Link from "next/link";
import { Mail, Phone, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function Footer() {
  return (
    <footer className="border-t bg-muted/40 mt-auto">
      <div className="container mx-auto px-4 py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-5">
          <div>
            <h3 className="font-semibold text-sm mb-4">Product</h3>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li>
                <Link href="/about" className="hover:text-[#FD2692] transition-colors">
                  About Us
                </Link>
              </li>
              <li>
                <Link href="/services" className="hover:text-[#FD2692] transition-colors">
                  Browse Services
                </Link>
              </li>
              <li>
                <Link href="/categories" className="hover:text-[#FD2692] transition-colors">
                  Categories
                </Link>
              </li>
              <li>
                <Link href="/providers" className="hover:text-[#FD2692] transition-colors">
                  Providers
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-sm mb-4">Support</h3>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li>
                <Link href="/faq" className="hover:text-[#FD2692] transition-colors">
                  FAQ
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-[#FD2692] transition-colors">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-[#FD2692] transition-colors">
                  Terms &amp; Conditions
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-[#FD2692] transition-colors">
                  Privacy Policy
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-sm mb-4">For Provider</h3>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              <li>
                <Link
                  href="/register?role=PROVIDER"
                  className="hover:text-[#FD2692] transition-colors"
                >
                  Become a Provider
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-[#FD2692] transition-colors">
                  Provider Dashboard
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-[#FD2692] transition-colors">
                  Provider Sign In
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-sm mb-4">Contact Info</h3>
            <ul className="space-y-3 text-sm text-muted-foreground">
              <li className="flex items-start gap-2">
                <MapPin className="h-4 w-4 text-[#FD2692] shrink-0 mt-0.5" />
                <span>367 Hillcrest Lane, Irvine, CA</span>
              </li>
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-[#FD2692] shrink-0" />
                <span>(888) 888-8888</span>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#FD2692] shrink-0" />
                <span>support@truelysell.com</span>
              </li>
            </ul>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border bg-card p-4 space-y-3 shadow-xs">
              <h4 className="font-semibold text-sm">SignUp For Subscription</h4>
              <div className="flex gap-2">
                <Input placeholder="Enter Email Address" className="h-9 text-xs" />
                <Button
                  size="sm"
                  className="bg-gradient-to-r from-[#FD2692] to-[#4F46E5] text-white shrink-0"
                >
                  Subscribe
                </Button>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-muted-foreground">Download Our App</span>
              <div className="flex items-center gap-2">
                <img src="/images/app-store.svg" alt="App Store" className="h-8 w-auto" />
                <img src="/images/google-play.svg" alt="Google Play" className="h-8 w-auto" />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 border-t pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>Copyright &copy; {new Date().getFullYear()} - All Rights Reserved TruelySell</p>
          <div className="flex items-center gap-4">
            <Link href="/terms" className="hover:text-foreground">
              Terms of Service
            </Link>
            <Link href="/privacy" className="hover:text-foreground">
              Privacy Policy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
