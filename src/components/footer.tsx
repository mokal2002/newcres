import Link from "next/link";
import { FooterNewsletter } from "@/components/footer-newsletter";

export function Footer() {
  return (
    <footer className="bg-[#001d24] text-white mt-auto border-t border-white/10">
      <div className="container mx-auto px-4 py-16">
        <div className="mb-12 flex flex-col md:flex-row md:items-center justify-between gap-6 border-b border-white/10 pb-10">
          <div className="space-y-2">
            <Link href="/" className="inline-flex items-center gap-2.5 font-bold text-2xl">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#004958] text-white border border-white/20">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                  <path d="M15.2 4.5a7.5 7.5 0 1 0 4.3 13.6 6.2 6.2 0 0 1-4.3-13.6Z" />
                </svg>
              </span>
              <span>Crescent</span>
            </Link>
            <p className="text-sm text-white/65 max-w-sm">
              On-demand local services, instant scheduling, and verified professionals.
            </p>
          </div>
          <div className="w-full max-w-sm space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-white/70">
              Subscribe for updates
            </p>
            <FooterNewsletter />
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-sm">
          <div>
            <h3 className="font-semibold mb-4 text-white">Company</h3>
            <ul className="space-y-2.5 text-white/65">
              <li>
                <Link href="/about" className="hover:text-white transition-colors">
                  About us
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-white transition-colors">
                  Contact support
                </Link>
              </li>
              <li>
                <Link href="/faq" className="hover:text-white transition-colors">
                  Help &amp; FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4 text-white">Products</h3>
            <ul className="space-y-2.5 text-white/65">
              <li>
                <Link href="/services" className="hover:text-white transition-colors">
                  Book a service
                </Link>
              </li>
              <li>
                <Link href="/categories" className="hover:text-white transition-colors">
                  Categories
                </Link>
              </li>
              <li>
                <Link href="/offers" className="hover:text-white transition-colors">
                  Custom requests
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4 text-white">Professionals</h3>
            <ul className="space-y-2.5 text-white/65">
              <li>
                <Link href="/providers" className="hover:text-white transition-colors">
                  Browse pros
                </Link>
              </li>
              <li>
                <Link href="/register?role=PROVIDER" className="hover:text-white transition-colors">
                  Become a provider
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-white transition-colors">
                  Provider portal
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold mb-4 text-white">Contact</h3>
            <ul className="space-y-2.5 text-white/65 text-xs">
              <li>367 Hillcrest Lane, Irvine, CA</li>
              <li>(888) 888-8888</li>
              <li>support@crescent.com</li>
            </ul>
          </div>
        </div>

        <div className="mt-14 border-t border-white/10 pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-white/55">
          <p>&copy; {new Date().getFullYear()} Crescent Technologies. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <Link href="/privacy" className="hover:text-white">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-white">
              Terms
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
