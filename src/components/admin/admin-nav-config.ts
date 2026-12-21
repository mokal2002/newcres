export interface AdminNavItem {
  label: string;
  href: string;
  keywords?: string;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  iconName:
    | "LayoutDashboard"
    | "Store"
    | "CalendarCheck"
    | "Users"
    | "Wallet"
    | "Crown"
    | "FileText"
    | "Megaphone"
    | "MessageSquare"
    | "Globe"
    | "Settings";
  items: AdminNavItem[];
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    iconName: "LayoutDashboard",
    items: [
      { label: "Dashboard", href: "/admin", keywords: "kpi analytics revenue bookings" },
      { label: "Audit Logs", href: "/admin/audit-logs", keywords: "security history actions" },
    ],
  },
  {
    id: "marketplace",
    label: "Marketplace",
    iconName: "Store",
    items: [
      { label: "All Services", href: "/admin/services", keywords: "listings approve publish" },
      { label: "Add Service", href: "/admin/services/new", keywords: "create service" },
      { label: "Categories", href: "/admin/categories", keywords: "category hierarchy" },
      { label: "Subcategories", href: "/admin/subcategories", keywords: "child categories" },
      { label: "Service Settings", href: "/admin/service-settings", keywords: "rules price limits" },
      { label: "Featured Services", href: "/admin/featured-services", keywords: "featured homepage" },
      { label: "Service Offers", href: "/admin/offers", keywords: "custom requests quotes" },
    ],
  },
  {
    id: "bookings",
    label: "Bookings & Safety",
    iconName: "CalendarCheck",
    items: [
      { label: "All Bookings", href: "/admin/bookings", keywords: "orders schedule invoice" },
      { label: "Refund Requests", href: "/admin/refunds", keywords: "refunds disputes" },
      { label: "Abuse Reports", href: "/admin/abuse-reports", keywords: "moderation safety" },
    ],
  },
  {
    id: "users",
    label: "Users & Providers",
    iconName: "Users",
    items: [
      { label: "All Users", href: "/admin/users", keywords: "accounts suspend" },
      { label: "Customers", href: "/admin/customers", keywords: "buyers clients" },
      { label: "Providers", href: "/admin/providers", keywords: "pros businesses" },
      { label: "Roles & Permissions", href: "/admin/roles", keywords: "rbac permissions" },
      { label: "Verification Requests", href: "/admin/verifications", keywords: "kyc id verify" },
      { label: "Deletion Requests", href: "/admin/deletion-requests", keywords: "gdpr delete account" },
    ],
  },
  {
    id: "finance",
    label: "Finance & Reports",
    iconName: "Wallet",
    items: [
      { label: "Transactions", href: "/admin/transactions", keywords: "sales payments stripe" },
      { label: "Bank Transfers", href: "/admin/bank-transfers", keywords: "wire transfer manual" },
      { label: "Cash on Delivery", href: "/admin/cod", keywords: "cod offline" },
      { label: "Wallets & Ledger", href: "/admin/wallets", keywords: "customer provider wallet balance" },
      { label: "Payout Requests", href: "/admin/payouts", keywords: "withdrawals provider payouts" },
      { label: "Payout Settings", href: "/admin/payout-settings", keywords: "minimum payout schedule" },
      { label: "Financial Reports", href: "/admin/reports", keywords: "earnings sales csv export" },
    ],
  },
  {
    id: "membership",
    label: "Membership",
    iconName: "Crown",
    items: [
      { label: "Membership Plans", href: "/admin/memberships", keywords: "subscriptions tiers" },
      { label: "Membership Add-ons", href: "/admin/membership-addons", keywords: "addons" },
      { label: "Membership Transactions", href: "/admin/membership-transactions", keywords: "billing renewals" },
    ],
  },
  {
    id: "content",
    label: "Reviews & Content",
    iconName: "FileText",
    items: [
      { label: "Reviews", href: "/admin/reviews", keywords: "ratings moderation" },
      { label: "Review Types", href: "/admin/review-types", keywords: "criteria" },
      { label: "CMS Pages", href: "/admin/pages", keywords: "about terms privacy pages" },
      { label: "Blog Posts", href: "/admin/blogs", keywords: "articles content" },
      { label: "Blog Categories", href: "/admin/blog-categories", keywords: "topics" },
      { label: "Blog Comments", href: "/admin/blog-comments", keywords: "moderation" },
      { label: "Testimonials", href: "/admin/testimonials", keywords: "quotes social proof" },
      { label: "FAQs", href: "/admin/faqs", keywords: "questions help" },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    iconName: "Megaphone",
    items: [
      { label: "Coupons", href: "/admin/coupons", keywords: "promo codes discounts" },
      { label: "Newsletter", href: "/admin/newsletter", keywords: "subscribers campaigns" },
      { label: "Announcements", href: "/admin/announcements", keywords: "system broadcast" },
    ],
  },
  {
    id: "communication",
    label: "Communication",
    iconName: "MessageSquare",
    items: [
      { label: "Messages", href: "/admin/messages", keywords: "chat conversations" },
      { label: "Notifications", href: "/admin/notifications", keywords: "alerts" },
      { label: "Contact Messages", href: "/admin/contact-messages", keywords: "inquiries support" },
      { label: "Email Templates", href: "/admin/email-templates", keywords: "smtp templates" },
      { label: "SMS Templates", href: "/admin/sms-templates", keywords: "sms alerts" },
    ],
  },
  {
    id: "locations",
    label: "Locations & Locale",
    iconName: "Globe",
    items: [
      { label: "Countries", href: "/admin/locations/countries", keywords: "geo" },
      { label: "States / Regions", href: "/admin/locations/states", keywords: "geo" },
      { label: "Cities", href: "/admin/locations/cities", keywords: "geo" },
      { label: "Localization", href: "/admin/localization", keywords: "currency timezone date" },
    ],
  },
  {
    id: "system",
    label: "Website & System",
    iconName: "Settings",
    items: [
      { label: "Website Settings", href: "/admin/website-settings", keywords: "branding seo footer" },
      { label: "Menu Management", href: "/admin/menus", keywords: "navigation links" },
      { label: "Cache System", href: "/admin/cache", keywords: "revalidate clear cache" },
      { label: "Plugins & Integrations", href: "/admin/plugins", keywords: "stripe smtp status" },
      { label: "Account Settings", href: "/admin/account-settings", keywords: "profile password" },
    ],
  },
];
