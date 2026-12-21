# Crescent — Super Admin Feature Audit & Implementation Tracker

**Last Updated**: 2026-12-21  
**Baseline Commit**: `445c58e`  
**Status Legend**: `NOT STARTED` | `IN PROGRESS` | `UI COMPLETE` | `BACKEND COMPLETE` | `TESTED` | `FULLY COMPLETE`

---

## 1. Architecture Summary (Pre-Expansion Audit)

### Existing Stack & Foundation
- **Frontend**: Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, shadcn/ui New York, Lucide Icons, Sonner toasts, next-themes (Light & Dark).
- **Backend & DB**: Next.js API Route Handlers + Prisma ORM + PostgreSQL (`truelysell-postgres` on `localhost:5433`).
- **Auth & RBAC**: `truelysell_session` httpOnly JWT cookie (`jose`), `bcrypt` password hashing, `UserRole` (`CUSTOMER`, `PROVIDER`, `STAFF`, `ADMIN`), `requireRole(["ADMIN"])`.
- **Existing Admin Capabilities**:
  - `/dashboard?tab=admin` (`AdminPanel`): basic 4 KPIs, commission rate & hero headline/subtitle (`PlatformSetting`), category create & toggle active, service `featured` toggle, user verify/suspend.
  - `/api/admin/overview`, `/api/admin/settings`, `/api/admin/users`, `/api/payouts` (admin mark paid), `/api/bookings` (all scope), `/api/services` (all scope).
- **Gaps Identified**:
  - No dedicated `/admin/*` multi-module shell with expandable sidebar, breadcrumbs, global search, and RBAC permission granularity.
  - Missing Prisma models/fields for: `AuditLog`, `Subcategory` (`parentId` on `Category`), `ReviewType`, `RefundRequest`, `WalletTransaction` (ledger), `Announcement`, `CmsPage`, `BlogPost`, `BlogCategory`, `BlogComment`, `Testimonial`, `FaqItem`, `Country`, `State`, `City`, `MembershipPlan`, `MembershipAddon`, `ProviderSubscription`, `RolePermission`, `AccountDeletionRequest`, `VerificationRequest`, `Coupon`, `EmailTemplate`, `SmsTemplate`, `NavigationMenu`, `AbuseReport`, `ContactMessage` status/reply.

---

## 2. Reference-to-Feature Inventory (All 66 TruelySell Admin URLs)

### Group 1: Overview & Auth
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 1 | `/admin/index.html` | `/admin` | Partial (`/dashboard?tab=admin` basic KPIs) | `/api/admin/overview` (expand) | `User`, `Service`, `Booking`, `Payment`, `Commission`, `Payout`, `RefundRequest` | `UI + BACKEND COMPLETE` |
| 2 | `/admin/signin.html` | `/login` (with `/admin` redirect) | Existing (`/login` + `requireRole(["ADMIN"])`) | `/api/auth/login` | `User`, `AuditLog` | `FULLY COMPLETE` |

### Group 2: Marketplace (Services & Categories)
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 3 | `/admin/services.html` | `/admin/services` | Partial (table in `AdminPanel` lacks approval/search/pagination) | `/api/admin/services` | `Service`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 4 | `/admin/add-service.html` | `/admin/services/new` | Missing (only provider modal exists) | `/api/admin/services` | `Service` | `UI + BACKEND COMPLETE` |
| 5 | `/admin/edit-service.html` | `/admin/services/[id]/edit` | Missing for Admin | `/api/admin/services/[id]` | `Service`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 6 | `/admin/view-service.html` | `/admin/services/[id]` | Missing for Admin | `/api/admin/services/[id]` | `Service`, `Booking`, `Review` | `UI + BACKEND COMPLETE` |
| 7 | `/admin/service-settings.html` | `/admin/service-settings` | Missing | `/api/admin/settings` | `PlatformSetting`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 8 | `/admin/categories.html` | `/admin/categories` | Partial (create + active toggle only) | `/api/admin/categories` | `Category` | `UI + BACKEND COMPLETE` |
| 9 | `/admin/sub-categories.html` | `/admin/subcategories` | Missing (`parentId` needed on `Category`) | `/api/admin/categories` | `Category` (`parentId`) | `UI + BACKEND COMPLETE` |
| 10 | `/admin/featured-services.html` | `/admin/featured-services` | Partial (toggle in `AdminPanel`) | `/api/admin/services/[id]` | `Service` | `UI + BACKEND COMPLETE` |
| 11 | `/admin/offers.html` | `/admin/offers` | Partial (public `/offers` exists; admin moderation missing) | `/api/admin/offers` | `ServiceOffer`, `OfferQuote` | `UI + BACKEND COMPLETE` |

### Group 3: Bookings & Safety
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 12 | `/admin/booking.html` | `/admin/bookings` | Partial (`BookingsPanel` lacks filters/detail/export) | `/api/admin/bookings` | `Booking`, `Payment`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 13 | `/admin/refund-request.html` | `/admin/refunds` | Missing | `/api/admin/refunds` | `RefundRequest`, `Payment`, `WalletLedger`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 14 | `/admin/abuse-reports.html` | `/admin/abuse-reports` | Missing | `/api/admin/abuse-reports` | `AbuseReport`, `AuditLog` | `UI + BACKEND COMPLETE` |

### Group 4: Users, Providers, Roles & Verification
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 15 | `/admin/users.html` | `/admin/users` | Partial (basic table in `AdminPanel`) | `/api/admin/users` | `User`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 16 | `/admin/customers.html` | `/admin/customers` | Missing filtered customer view | `/api/admin/users?role=CUSTOMER` | `User`, `Booking` | `UI + BACKEND COMPLETE` |
| 17 | `/admin/providers.html` | `/admin/providers` | Missing filtered provider view | `/api/admin/users?role=PROVIDER` | `User`, `Service`, `Payout` | `UI + BACKEND COMPLETE` |
| 18 | `/admin/roles.html` | `/admin/roles` | Missing granular role permissions matrix | `/api/admin/roles` | `RolePermission`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 19 | `/admin/verification-request.html` | `/admin/verifications` | Partial (`isVerifiedProvider` boolean only) | `/api/admin/verifications` | `VerificationRequest`, `User`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 20 | `/admin/delete-account-requests.html` | `/admin/deletion-requests` | Missing | `/api/admin/deletion-requests` | `AccountDeletionRequest`, `User`, `AuditLog` | `UI + BACKEND COMPLETE` |

### Group 5: Finance, Wallets, Payouts & Reports
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 21 | `/admin/sales-transactions.html` | `/admin/transactions` | Missing dedicated ledger view | `/api/admin/finance/transactions` | `Payment`, `Booking`, `Commission` | `UI + BACKEND COMPLETE` |
| 22 | `/admin/banktransferlist.html` | `/admin/bank-transfers` | Missing | `/api/admin/finance/bank-transfers` | `Payment`, `Booking`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 23 | `/admin/cash-on-delivery.html` | `/admin/cod` | Missing | `/api/admin/finance/cod` | `Booking`, `Payment` | `UI + BACKEND COMPLETE` |
| 24 | `/admin/wallet.html` | `/admin/wallets` | Partial (`WalletPanel` summary only) | `/api/admin/finance/wallets` | `WalletLedger`, `User`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 25 | `/admin/provider-wallet.html` | `/admin/provider-wallets` | Overlaps `#24` (filtered view in `/admin/wallets?role=PROVIDER`) | `/api/admin/finance/wallets` | `WalletLedger`, `User` | `UI + BACKEND COMPLETE` |
| 26 | `/admin/customer-wallet.html` | `/admin/customer-wallets` | Overlaps `#24` (filtered view in `/admin/wallets?role=CUSTOMER`) | `/api/admin/finance/wallets` | `WalletLedger`, `User` | `UI + BACKEND COMPLETE` |
| 27 | `/admin/payout-request.html` | `/admin/payouts` | Partial (`WalletPanel` mark paid only) | `/api/payouts`, `/api/admin/finance/payouts` | `Payout`, `Commission`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 28 | `/admin/payout-settings.html` | `/admin/payout-settings` | Missing | `/api/admin/settings` | `PlatformSetting`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 29 | `/admin/admin-earnings.html` | `/admin/reports/admin-earnings` | Missing | `/api/admin/reports?type=admin-earnings` | `Commission`, `Payment` | `UI + BACKEND COMPLETE` |
| 30 | `/admin/provider-earnings.html` | `/admin/reports/provider-earnings` | Missing | `/api/admin/reports?type=provider-earnings` | `Commission`, `Payout` | `UI + BACKEND COMPLETE` |
| 31 | `/admin/provider-sales.html` | `/admin/reports/provider-sales` | Missing | `/api/admin/reports?type=provider-sales` | `Booking`, `User` | `UI + BACKEND COMPLETE` |
| 32 | `/admin/service-sales.html` | `/admin/reports/service-sales` | Missing | `/api/admin/reports?type=service-sales` | `Booking`, `Service` | `UI + BACKEND COMPLETE` |
| 33 | `/admin/refund-report.html` | `/admin/reports/refunds` | Missing | `/api/admin/reports?type=refunds` | `RefundRequest`, `Payment` | `UI + BACKEND COMPLETE` |
| 34 | `/admin/register-report.html` | `/admin/reports/registrations` | Missing | `/api/admin/reports?type=registrations` | `User` | `UI + BACKEND COMPLETE` |

### Group 6: Membership & Subscriptions
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 35 | `/admin/membership.html` | `/admin/memberships` | Missing | `/api/admin/memberships` | `MembershipPlan`, `ProviderSubscription` | `UI + BACKEND COMPLETE` |
| 36 | `/admin/membership-addons.html` | `/admin/membership-addons` | Missing | `/api/admin/membership-addons` | `MembershipAddon` | `UI + BACKEND COMPLETE` |
| 37 | `/admin/membership-transaction.html` | `/admin/membership-transactions` | Missing | `/api/admin/membership-transactions` | `MembershipTransaction`, `ProviderSubscription` | `UI + BACKEND COMPLETE` |

### Group 7: Reviews & CMS Content
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 38 | `/admin/review.html` | `/admin/reviews` | Missing admin moderation view | `/api/admin/reviews` | `Review`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 39 | `/admin/review-type.html` | `/admin/review-types` | Missing | `/api/admin/review-types` | `ReviewType` | `UI + BACKEND COMPLETE` |
| 40 | `/admin/pages-list.html` | `/admin/pages` | Missing (static `/about`, `/terms`, `/privacy` only) | `/api/admin/cms/pages` | `CmsPage`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 41 | `/admin/page-list.html` | `/admin/pages` | Duplicate of `#40` | `/api/admin/cms/pages` | `CmsPage` | `UI + BACKEND COMPLETE` |
| 42 | `/admin/add-page.html` | `/admin/pages/new` | Missing | `/api/admin/cms/pages` | `CmsPage` | `UI + BACKEND COMPLETE` |
| 43 | `/admin/all-blog.html` | `/admin/blogs` | Missing | `/api/admin/cms/blogs` | `BlogPost`, `BlogCategory` | `UI + BACKEND COMPLETE` |
| 44 | `/admin/add-blog.html` | `/admin/blogs/new` | Missing | `/api/admin/cms/blogs` | `BlogPost` | `UI + BACKEND COMPLETE` |
| 45 | `/admin/blogs-categories.html` | `/admin/blog-categories` | Missing | `/api/admin/cms/blog-categories` | `BlogCategory` | `UI + BACKEND COMPLETE` |
| 46 | `/admin/blogs-comments.html` | `/admin/blog-comments` | Missing | `/api/admin/cms/blog-comments` | `BlogComment` | `UI + BACKEND COMPLETE` |
| 47 | `/admin/testimonials.html` | `/admin/testimonials` | Missing | `/api/admin/cms/testimonials` | `Testimonial` | `UI + BACKEND COMPLETE` |
| 48 | `/admin/faq.html` | `/admin/faqs` | Missing (public `/faq` is static) | `/api/admin/cms/faqs` | `FaqItem` | `UI + BACKEND COMPLETE` |

### Group 8: Marketing & Communication
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 49 | `/admin/coupons.html` | `/admin/coupons` | Missing | `/api/admin/coupons` | `Coupon`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 50 | `/admin/email-newsletter.html` | `/admin/newsletter` | Partial (`/api/newsletter` subscribe exists) | `/api/admin/newsletter` | `NewsletterSubscriber`, `Announcement` | `UI + BACKEND COMPLETE` |
| 51 | `/admin/announcements.html` | `/admin/announcements` | Missing | `/api/admin/announcements` | `Announcement`, `Notification` | `UI + BACKEND COMPLETE` |
| 52 | `/admin/chat.html` | `/admin/messages` | Partial (`MessagesPanel` for user's own chats) | `/api/admin/messages` | `Conversation`, `Message` | `UI + BACKEND COMPLETE` |
| 53 | `/admin/notifications.html` | `/admin/notifications` | Partial (`NotificationsPanel` for own notifications) | `/api/admin/notifications` | `Notification` | `UI + BACKEND COMPLETE` |
| 54 | `/admin/contact-messages.html` | `/admin/contact-messages` | Partial (`/api/contact` stores submissions; no admin UI) | `/api/admin/contact-messages` | `ContactMessage` | `UI + BACKEND COMPLETE` |
| 55 | `/admin/email-templates.html` | `/admin/email-templates` | Missing | `/api/admin/templates/email` | `EmailTemplate` | `UI + BACKEND COMPLETE` |
| 56 | `/admin/sms-templates.html` | `/admin/sms-templates` | Missing | `/api/admin/templates/sms` | `SmsTemplate` | `UI + BACKEND COMPLETE` |

### Group 9: Locations & Localization
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 57 | `/admin/countries.html` | `/admin/locations/countries` | Missing (`Location` is flat) | `/api/admin/locations/countries` | `Country` | `UI + BACKEND COMPLETE` |
| 58 | `/admin/states.html` | `/admin/locations/states` | Missing | `/api/admin/locations/states` | `State` | `UI + BACKEND COMPLETE` |
| 59 | `/admin/cities.html` | `/admin/locations/cities` | Missing | `/api/admin/locations/cities` | `City` | `UI + BACKEND COMPLETE` |
| 60 | `/admin/localization.html` | `/admin/localization` | Missing | `/api/admin/settings` | `PlatformSetting` | `UI + BACKEND COMPLETE` |

### Group 10: Website & System Settings
| # | Reference URL | Crescent Route | Existing / Partial / Missing | Backend API(s) | Prisma Model(s) | Status |
|---|---|---|---|---|---|---|
| 61 | `/admin/website-settings.html` | `/admin/website-settings` | Partial (`PlatformSetting` hero title/subtitle only) | `/api/admin/settings` | `PlatformSetting`, `AuditLog` | `UI + BACKEND COMPLETE` |
| 62 | `/admin/menu-management.html` | `/admin/menus` | Missing | `/api/admin/menus` | `NavigationMenu` | `UI + BACKEND COMPLETE` |
| 63 | `/admin/create-menu.html` | `/admin/menus/new` | Overlaps `#62` (modal/subroute) | `/api/admin/menus` | `NavigationMenu` | `UI + BACKEND COMPLETE` |
| 64 | `/admin/plugins-manager.html` | `/admin/plugins` | Missing | `/api/admin/plugins` | `PlatformSetting` | `UI + BACKEND COMPLETE` |
| 65 | `/admin/cachesystem.html` | `/admin/cache` | Missing | `/api/admin/cache` | `AuditLog` | `UI + BACKEND COMPLETE` |
| 66 | `/admin/account-settings.html` | `/admin/account-settings` | Partial (`ProfilePanel` exists) | `/api/auth/me`, `/api/admin/account` | `User`, `AuditLog` | `UI + BACKEND COMPLETE` |
