import Link from "next/link";
import { Mail, Phone, MapPin } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { FooterNewsletter } from "@/components/footer-newsletter";

export function Footer() {
  return (
    <footer className="border-t bg-muted/40 mt-auto">
      <div className="container mx-auto px-4 py-14">
        <div className="mb-10 flex flex-col md:flex-row md:items-center justify-between gap-6 border-b pb-8">
          <BrandLogo />
          <div className="w-full max-w-sm space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground">
              Subscribe to Crescent updates
            </p>
            <FooterNewsletter />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-sm">
          <div>
            <h3 className="font-semibold mb-4">Company</h3>
            <ul className="space-y-2.5 text-muted-foreground">
              <li>
                <Link href="/about" className="hover:text-foreground transition-colors">
                  About us
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-foreground transition-colors">
                  Terms &amp; conditions
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-foreground transition-colors">
                  Privacy policy
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4">For customers</h3>
            <ul className="space-y-2.5 text-muted-foreground">
              <li>
                <Link href="/services" className="hover:text-foreground transition-colors">
                  Browse services
                </Link>
              </li>
              <li>
                <Link href="/categories" className="hover:text-foreground transition-colors">
                  Categories
                </Link>
              </li>
              <li>
                <Link href="/offers" className="hover:text-foreground transition-colors">
                  Post a request
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-foreground transition-colors">
                  Contact us
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4">For partners</h3>
            <ul className="space-y-2.5 text-muted-foreground">
              <li>
                <Link href="/register?role=PROVIDER" className="hover:text-foreground transition-colors">
                  Register as a professional
                </Link>
              </li>
              <li>
                <Link href="/providers" className="hover:text-foreground transition-colors">
                  Verified pros
                </Link>
              </li>
              <li>
                <Link href="/faq" className="hover:text-foreground transition-colors">
                  Partner FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4">Contact info</h3>
            <ul className="space-y-2.5 text-xs text-muted-foreground">
              <li className="flex items-start gap-2">
                <MapPin className="h-3.5 w-3.5 text-[#004958] dark:text-[#1491a8] shrink-0 mt-0.5" />
                <span>367 Hillcrest Lane, Irvine, CA</span>
              </li>
              <li className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-[#004958] dark:text-[#1491a8] shrink-0" />
                <span>(888) 888-8888</span>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-[#004958] dark:text-[#1491a8] shrink-0" />
                <span>support@crescent.com</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 border-t pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <p>&copy; {new Date().getFullYear()} Crescent. All rights reserved.</p>
          <div className="flex items-center gap-5">
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground">
              Terms
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
