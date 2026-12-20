import Link from "next/link";

export function BrandLogo({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/"
      className={`inline-flex items-center gap-2.5 font-bold text-xl tracking-tight ${className}`}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-slate-900 to-indigo-600 text-white shadow-sm shrink-0">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
          <path d="M15.2 4.5a7.5 7.5 0 1 0 4.3 13.6 6.2 6.2 0 0 1-4.3-13.6Z" />
        </svg>
      </span>
      <span className="text-foreground tracking-tight">
        Crescent<span className="text-primary">.</span>
      </span>
    </Link>
  );
}
