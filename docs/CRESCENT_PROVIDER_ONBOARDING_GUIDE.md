# Crescent Provider Onboarding & Verification Guide

**Phase:** D — Real-World Pilot Preparation  
**Applies to:** Service Providers, Administrators, Super Administrators

---

## 1. Provider Registration & Profile Setup

1. Register at `/register` selecting the **Provider** role, or sign in to an existing provider account.
2. Open **Dashboard → Profile & Settings** (`/dashboard?tab=profile`) and complete:
   - **Business Name** (`businessName`), **First & Last Name**, **Phone**, **City**, **Country**, and **Bio**.
   - **Service Area Indian PIN Codes** (`servicePinCodes`): 6-digit Indian postal PIN codes starting with `1–9` (validated via `normalizePinCodes()`).

## 2. Provider Onboarding Checklist

The Provider Dashboard displays an automated **Provider Onboarding Checklist** (`ProviderOnboardingChecklist`) tracking 6 milestones with deep links to each section:
1. Complete business profile & contact phone (`/dashboard?tab=profile`)
2. Set supported Indian service PIN codes (`/dashboard?tab=profile`)
3. Submit private KYC / business verification (`/dashboard?tab=profile`)
4. Create & publish your first service with pricing (`/dashboard?tab=services`)
5. Configure weekly availability & working hours (`/dashboard?tab=availability`)
6. Add staff members (optional for solo professionals) (`/dashboard?tab=staff`)

## 3. Private KYC Verification Lifecycle

- **Upload & Storage:** Under **Profile & Settings → Provider Verification**, providers select a document type (`ID_CARD`, `PASSPORT`, `BUSINESS_LICENSE`, `INSURANCE`) and upload a file (`PDF`/`JPG`/`PNG`/`WEBP`) via `POST /api/upload` (`folder=verifications`) or supply a document reference.
- **Privacy Controls:** Verification files are stored in the private `verifications` folder with `.meta.json` ownership sidecars and served via `GET /api/uploads/verifications/...` with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and `Content-Disposition: attachment`. Only the owning provider and `ADMIN`/`SUPER_ADMIN` can access them (`401` unauthenticated, `403` other users/providers/staff).
- **Verification States:**
  - `Not submitted` -> `PENDING` (on `POST /api/provider/verification`)
  - `APPROVED` -> sets `User.isVerifiedProvider = true`
  - `RESUBMISSION_REQUIRED` -> sets `User.isVerifiedProvider = false` and displays `reviewNotes` (required corrections) to the provider for resubmission
  - `REJECTED` -> sets `User.isVerifiedProvider = false` and displays `reviewNotes` (rejection reason)

## 4. Admin Verification Queue (`/admin/verifications`)

1. Authorized `ADMIN` and `SUPER_ADMIN` users open `/admin/verifications`.
2. Click **View Private Document** to inspect the uploaded KYC document.
3. Enter **Review Notes** (mandatory for `Request Resubmission` and `Reject`).
4. Click **Approve**, **Request Resubmission**, or **Reject**. Every decision updates `VerificationRequest` and `User.isVerifiedProvider` atomically and records an `AuditLog` entry (`VERIFICATION_APPROVED`, `VERIFICATION_RESUBMISSION_REQUIRED`, or `VERIFICATION_REJECTED`).

## 5. Service Publishing & Booking Rules

- Providers can create draft services (`DRAFT`) or published services (`PUBLISHED`) under **Dashboard → Services** (`POST /api/services`), automatically scoped to their authenticated `providerId`.
- Services support `FIXED`, `HOURLY`, and `STARTING_FROM` pricing types, plus `inheritProviderPinCodes` or service-specific `servicePinCodes`.
- Only `PUBLISHED` services appear in public marketplace discovery (`/services`) and accept customer bookings (`POST /api/bookings`).
- **Pilot Operational Policy:** During the controlled pilot, admins may moderate or unpublish unverified providers' services via `/admin/services` if KYC is pending or rejected.
