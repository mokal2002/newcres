import Link from "next/link";

export function BrandLogo({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/"
      className={`inline-flex items-center gap-2.5 font-bold text-lg tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg ${className}`}
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-pink-600 via-purple-600 to-blue-600 text-white shadow-xs shrink-0">
        <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="currentColor" aria-hidden="true">
          <path d="M15.2 4.5a7.5 7.5 0 1 0 4.3 13.6 6.2 6.2 0 0 1-4.3-13.6Z" />
        </svg>
      </span>
      <span className="text-foreground tracking-tight">Crescent</span>
    </Link>
  );
}
