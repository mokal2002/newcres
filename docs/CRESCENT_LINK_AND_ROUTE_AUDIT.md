# Crescent — Complete Link & Route Audit

**Audit Date**: 2026-12-21  
**Static Scan Result**: `0` placeholder links (`href="#"`, `href=""`) or no-op `onClick={() => {}}` handlers found across `src/**/*.tsx`.  
**Total App Page Routes**: 73  
**Total API Route Handlers**: 46  

---

## 1. Public & Authentication Routes (16 Pages)
| Route | Purpose | Auth Required | Verified |
|---|---|---|---|
| `/` | Homepage, hero search, categories, popular services, CTA | Public | Yes |
| `/services` | Service search, category/location/price/sort filters, pagination | Public | Yes |
| `/services/[slug]` | Service gallery, overview, provider card, booking widget, reviews, related services | Public | Yes |
| `/categories` | Service categories directory | Public | Yes |
| `/categories/[slug]` | Category-filtered services | Public | Yes |
| `/providers` | Verified service providers directory | Public | Yes |
| `/providers/[id]` | Provider profile, bio, published services | Public | Yes |
| `/offers` | Custom service requests & provider quote board | Public (auth to post/quote) | Yes |
| `/about` | About Crescent | Public | Yes |
| `/contact` | Support contact form (`/api/contact`) | Public | Yes |
| `/faq` | Frequently asked questions | Public | Yes |
| `/terms` | Terms & conditions | Public | Yes |
| `/privacy` | Privacy policy | Public | Yes |
| `/login` | Sign in page | Public | Yes |
| `/register` | Customer & Provider (`?role=PROVIDER`) registration | Public | Yes |
| `/forgot-password` & `/reset-password` | Password reset request & token reset | Public | Yes |

---

## 2. Role Dashboard (`/dashboard`) & Tabs
| Tab / Control | Roles Allowed | Backend Endpoint | Verified |
|---|---|---|---|
| `admin` (Admin Overview) | `ADMIN` | `/api/admin/overview`, `/api/admin/settings`, `/api/admin/users` | Yes |
| `bookings` | `CUSTOMER`, `PROVIDER`, `STAFF`, `ADMIN` | `/api/bookings`, `/api/bookings/[id]`, `/api/payments/checkout`, `/api/reviews` | Yes |
| `services` | `PROVIDER`, `ADMIN` | `/api/services`, `/api/services/[id]`, `/api/upload` | Yes |
| `wallet` | `PROVIDER`, `ADMIN` | `/api/payouts` | Yes |
| `messages` | All authenticated | `/api/messages` | Yes |
| `notifications` | All authenticated | `/api/notifications` | Yes |
| `favorites` | All authenticated | `/api/favorites` | Yes |
| `profile` | All authenticated (+ Staff management for `PROVIDER`/`ADMIN`) | `/api/auth/me`, `/api/staff` | Yes |

---

## 3. Super Admin Control Panel (`/admin/*` — 56 Pages)
Protected at layout level (`src/app/admin/layout.tsx`: redirects unauthenticated to `/login`, non-`ADMIN` to `/dashboard`).
- **Overview**: `/admin`, `/admin/audit-logs`
- **Marketplace**: `/admin/services`, `/admin/services/new`, `/admin/services/[id]`, `/admin/services/[id]/edit`, `/admin/categories`, `/admin/subcategories`, `/admin/service-settings`, `/admin/featured-services`, `/admin/offers`
- **Bookings & Safety**: `/admin/bookings`, `/admin/refunds`, `/admin/abuse-reports`
- **Users & Providers**: `/admin/users`, `/admin/customers`, `/admin/providers`, `/admin/roles`, `/admin/verifications`, `/admin/deletion-requests`
- **Finance & Reports**: `/admin/transactions`, `/admin/bank-transfers`, `/admin/cod`, `/admin/wallets`, `/admin/payouts`, `/admin/payout-settings`, `/admin/reports`
- **Membership**: `/admin/memberships`, `/admin/membership-addons`, `/admin/membership-transactions`
- **Reviews & Content**: `/admin/reviews`, `/admin/review-types`, `/admin/pages`, `/admin/blogs`, `/admin/blog-categories`, `/admin/blog-comments`, `/admin/testimonials`, `/admin/faqs`
- **Marketing**: `/admin/coupons`, `/admin/newsletter`, `/admin/announcements`
- **Communication**: `/admin/messages`, `/admin/notifications`, `/admin/contact-messages`, `/admin/email-templates`, `/admin/sms-templates`
- **Locations & Locale**: `/admin/locations/countries`, `/admin/locations/states`, `/admin/locations/cities`, `/admin/localization`
- **Website & System**: `/admin/website-settings`, `/admin/menus`, `/admin/cache`, `/admin/plugins`, `/admin/account-settings`

---

## 4. Navigation & Interactive Element Audit
- **Navbar** (`src/components/navbar.tsx`): Brand logo (`/`), primary pills (`/services`, `/categories`, `/providers`, `/offers`), Theme Toggle, Login (`/login`), Sign Up (`/register`), User Menu (`/dashboard`, `/dashboard?tab=profile`, `/dashboard?tab=services`, Logout `/api/auth/logout`), Mobile Sheet drawer.
- **Footer** (`src/components/footer.tsx`): Company links (`/about`, `/faq`, `/terms`, `/privacy`), Customers & Partners links (`/services`, `/categories`, `/providers`, `/offers`, `/register?role=PROVIDER`, `/contact`), Newsletter form (`/api/newsletter`).
- **Admin Sidebar** (`src/components/admin/admin-shell.tsx`): All 11 expandable groups, global module search jump-box, theme toggle, User Dashboard link (`/dashboard`), View Marketplace link (`/`), mobile Sheet drawer.
