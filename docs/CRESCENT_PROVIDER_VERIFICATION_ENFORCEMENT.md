# Crescent Provider Verification Enforcement

**Phase:** E2  
**Date:** 2026-12-26

## Rules Enforced
1. **Service Creation (`POST /api/services`):**
   - Unverified providers (`isVerifiedProvider === false`) may create and save `DRAFT` services (`status: "DRAFT"`).
   - Direct API attempts to publish (`status: "PUBLISHED"`) while unverified are rejected with `403` (`code: "VERIFICATION_REQUIRED"`).
2. **Service Updates & Publishing (`PATCH /api/services/[id]`):**
   - Unverified providers may edit their own `DRAFT` services, but transitioning `status` to `"PUBLISHED"` is rejected with `403` (`VERIFICATION_REQUIRED`) until KYC is approved.
3. **Public Discovery & Booking Eligibility (`GET /api/services`, `POST /api/bookings`):**
   - Public discovery filters `provider: { isActive: true, isVerifiedProvider: true }`.
   - `POST /api/bookings` rejects new bookings for unverified or suspended providers (`403`) without deleting existing services or altering historical bookings.
4. **Provider & Admin UI:**
   - `ServicesPanel` displays verification status, restriction reason, and a direct link to `/dashboard?tab=profile` (`Submit KYC Verification`).
   - `/admin/verifications` supports `APPROVED`, `RESUBMISSION_REQUIRED`, and `REJECTED` with mandatory `reviewNotes` and `AuditLog` entries.
